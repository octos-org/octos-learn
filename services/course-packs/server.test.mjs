import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCoursePacksHandler } from "./server.mjs";

const prefix = "/api/learn/course-packs";
const release = "/g3-tree-planting/1.0.0";
const embedded = "/course-packs/embedded" + release;
const immutable = "public, max-age=31536000, immutable";
const catalog = { schemaVersion: 1, generatedAt: "local", packs: [{
  packId: "g3-tree-planting", version: "1.0.0", description: embedded,
  archiveUrl: embedded + "/archive.ocpack", manifestUrl: embedded + "/manifest.json",
  thumbnailUrl: embedded + "/files/thumbnail.svg",
  voiceTracks: {
    doudou: { manifestUrl: embedded + "/voices/doudou/manifest.json", manifestSha256: "a".repeat(64) },
    sufei: { manifestUrl: prefix + release + "/voices/sufei/manifest.json" },
  },
}] };

async function fixture(t, published = false) {
  const root = await mkdtemp(join(tmpdir(), "learn-host-"));
  const dir = join(root, "packs");
  const folder = join(dir, published ? "releases" : "", release);
  const handle = createCoursePacksHandler({ coursePacksDir: dir });
  const server = createServer(async (req, res) => {
    if (!await handle(req, res)) { res.writeHead(418); res.end(); }
  });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  await mkdir(join(folder, "files", "art"), { recursive: true });
  await writeFile(join(dir, "catalog.json"), JSON.stringify(catalog));
  await writeFile(join(folder, "archive.ocpack"), "0123456789");
  await writeFile(join(folder, "manifest.json"), "{}");
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const get = (path = "", init) => fetch(`http://127.0.0.1:${server.address().port}${prefix}${path}`, init);
  return { dir, folder, root, get, handle };
}

test("only rewrites embedded URL fields, revalidates the served JSON and reflects new publications", async t => {
  const { get, dir } = await fixture(t);
  const response = await get("?fresh");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-cache");
  const etag = response.headers.get("etag");
  assert.ok(etag);
  const [pack] = (await response.json()).packs;
  assert.equal(pack.description, embedded);
  for (const key of ["archiveUrl", "manifestUrl", "thumbnailUrl"]) {
    assert.equal(pack[key], catalog.packs[0][key].replace(embedded, prefix + release));
  }
  for (const id of ["doudou", "sufei"]) {
    assert.equal(pack.voiceTracks[id].manifestUrl, prefix + release + "/voices/" + id + "/manifest.json");
  }
  assert.equal(pack.voiceTracks.doudou.manifestSha256, "a".repeat(64));
  const head = await get("/", { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), response.headers.get("content-length"));
  assert.equal(await head.text(), "");
  const headers = { "if-none-match": `"old", W/${etag}` };
  assert.equal((await get("", { headers })).status, 304);
  await writeFile(join(dir, "catalog.json"), JSON.stringify({ ...catalog, packs: [] }));
  const updated = await get("", { headers });
  assert.equal(updated.status, 200);
  assert.notEqual(updated.headers.get("etag"), etag);
});

for (const published of [false, true]) {
  test(`catalog excludes missing or escaped archives in a ${published ? "publisher" : "flat"} tree`, async t => {
    const { get, dir, root, folder } = await fixture(t, published);
    const before = await get();
    assert.equal((await before.json()).packs.length, 1);
    const archive = join(folder, "archive.ocpack");
    await rm(archive);
    if (published) {
      await mkdir(join(dir, release), { recursive: true });
      await writeFile(join(dir, release, "archive.ocpack"), "unpublished");
    }
    const missing = await get("", { headers: { "if-none-match": before.headers.get("etag") } });
    assert.equal(missing.status, 200);
    assert.deepEqual((await missing.json()).packs, []);
    await writeFile(join(root, "outside"), "outside");
    await symlink(join(root, "outside"), archive);
    assert.deepEqual((await (await get()).json()).packs, []);
    assert.equal((await get(release + "/archive.ocpack")).status, 404);
  });
}

test("enriches publisher entries from reviewed metadata and matching pins without overriding published fields", async t => {
  const { get, dir } = await fixture(t, true);
  const pack = {
    packId: "g3-tree-planting", version: "1.0.0", grade: "grade-3",
    archiveUrl: prefix + release + "/archive.ocpack", manifestUrl: prefix + release + "/manifest.json",
    thumbnailUrl: prefix + release + "/files/thumbnail.svg",
  };
  const publish = () => writeFile(join(dir, "catalog.json"), JSON.stringify({ ...catalog, packs: [pack] }));
  const entry = async () => (await (await get()).json()).packs[0];
  await publish();
  assert.deepEqual(await entry(), { ...pack, topicCategory: "应用题", gradeLabel: "三年级", gradeStage: "primary" });
  await writeFile(join(dir, "embedded-course-packs.json"), JSON.stringify({ packs: [
    { ...pack, topicCategory: "植树问题", gradeLabel: "Grade 3", title: "private", recommended: false },
    { ...pack, version: "0.1.0", topicCategory: "old" },
  ] }));
  pack.gradeLabel = "三年级上";
  await publish();
  assert.deepEqual(await entry(), { ...pack, topicCategory: "植树问题", gradeStage: "primary" });
});

test("ignores Range for HEAD and unsupported or malformed ranges for GET", async t => {
  const { get } = await fixture(t, true);
  for (const [method, range] of [
    ["HEAD", "bytes=0-1"], ["HEAD", "bytes=10-"], ["GET", "items=0-1"],
    ["GET", "bytes=0-1, 4-5"], ["GET", "bytes=4-3"], ["GET", "bytes=-"],
  ]) {
    const response = await get(release + "/archive.ocpack", { method, headers: { range } });
    assert.equal(response.status, 200, range);
    assert.equal(response.headers.get("content-length"), "10");
    assert.equal(response.headers.has("content-range"), false);
    assert.equal(await response.text(), method === "HEAD" ? "" : "0123456789");
  }
});

test("streams immutable archives, handles HEAD, revalidation, bounded, open and suffix ranges", async t => {
  const { get } = await fixture(t, true);
  const path = release + "/archive.ocpack";
  const full = await get(path);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("cache-control"), immutable);
  assert.equal(full.headers.get("content-type"), "application/octet-stream");
  assert.equal(full.headers.get("accept-ranges"), "bytes");
  assert.equal(await full.text(), "0123456789");
  const etag = full.headers.get("etag");
  assert.ok(etag);
  assert.equal((await get(path, { headers: { "if-none-match": etag } })).status, 304);
  const head = await get(path, { method: "HEAD" });
  assert.equal(head.headers.get("content-length"), "10");
  assert.equal(await head.text(), "");
  for (const [range, content, bounds] of [["2-4", "234", "2-4"], ["7-", "789", "7-9"], ["-2", "89", "8-9"], ["9-99", "9", "9-9"]]) {
    const part = await get(path, { headers: { range: "bytes=" + range } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes " + bounds + "/10");
    assert.equal(part.headers.get("content-length"), String(content.length));
    assert.equal(part.headers.get("etag"), etag);
    assert.equal(await part.text(), content);
  }
  for (const range of ["10-", "20-30", "-0"]) {
    const invalid = await get(path, { headers: { range: "bytes=" + range } });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get("content-range"), "bytes */10");
  }
});

test("reads ranges across stream chunks without exposing files beside releases", async t => {
  const { dir, folder, get } = await fixture(t, true);
  const bytes = Buffer.alloc(2 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  await writeFile(join(folder, "archive.ocpack"), bytes);
  const part = await get(release + "/archive.ocpack", { headers: { range: "bytes=64000-1048575" } });
  assert.equal(part.status, 206);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), bytes.subarray(64000, 1048576));
  await mkdir(join(dir, release, "files"), { recursive: true });
  await writeFile(join(dir, release, "files/draft.svg"), "draft");
  assert.equal((await get(release + "/files/draft.svg")).status, 404);
});

test("serves manifests, nested thumbnails and seekable alternate audio", async t => {
  const { folder, get } = await fixture(t);
  for (const id of ["doudou", "sufei"]) {
    const voice = join(folder, "voices", id);
    await mkdir(join(voice, "segments"), { recursive: true });
    await writeFile(join(voice, "manifest.json"), "{}");
    await writeFile(join(voice, "segments/1.mp3"), "abcdef");
    const audio = await get(release + "/voices/" + id + "/segments/1.mp3", { headers: { range: "bytes=1-3" } });
    assert.equal(audio.status, 206);
    assert.equal(audio.headers.get("content-type"), "audio/mpeg");
    assert.equal(audio.headers.get("content-range"), "bytes 1-3/6");
    assert.equal(audio.headers.get("cache-control"), immutable);
    assert.equal(await audio.text(), "bcd");
  }
  for (const path of ["manifest.json", "voices/doudou/manifest.json", "voices/sufei/manifest.json"]) {
    const response = await get(release + "/" + path);
    assert.match(response.headers.get("content-type"), /^application\/json/u);
    assert.equal(response.headers.get("cache-control"), immutable);
    assert.ok(response.headers.has("etag"));
    assert.deepEqual(await response.json(), {});
  }
  for (const [name, type] of [["thumbnail.svg", "svg+xml"], ["art/a b.webp", "webp"], ["art/图.png", "png"]]) {
    await writeFile(join(folder, "files", name), "image");
    const response = await get(release + "/files/" + name);
    assert.equal(response.headers.get("content-type"), "image/" + type);
    assert.equal(response.headers.get("cache-control"), immutable);
    assert.equal(await response.text(), "image");
  }
});

test("rejects invalid identities, raw traversal, invalid voice routes and symlink escapes", async t => {
  const { root, folder, handle, get } = await fixture(t);
  await writeFile(join(root, "outside"), "outside");
  await symlink(join(root, "outside"), join(folder, "files/link"));
  for (const name of ["link", "..%2fmanifest.json", "%2e%2e%2fmanifest.json", "a%5Cb", "a%00", "%1F", "%7F", "%ZZ"]) {
    assert.equal((await get(release + "/files/" + name)).status, 404, name);
  }
  for (const path of ["/bad--id/1.0.0", "/ID/1.0.0", "/pack/01.1.1", "/pack/1.0.0-..", "/pack/1.0.0-01"]) {
    await mkdir(join(folder, "../..", path), { recursive: true });
    await writeFile(join(folder, "../..", path, "manifest.json"), "{}");
    assert.equal((await get(path + "/manifest.json")).status, 404, path);
  }
  for (const path of ["voices/other/manifest.json", "voices/doudou/segments/0.mp3", "voices/sufei/segments/01.mp3", "notes.json"]) {
    await mkdir(join(folder, path, ".."), { recursive: true });
    await writeFile(join(folder, path), "private");
    assert.equal((await get(release + "/" + path)).status, 404, path);
  }
  // Pass a raw request target directly so the HTTP client cannot normalize it first.
  const response = { writeHead: status => assert.equal(status, 404), end() {} };
  assert.equal(await handle({ method: "GET", url: prefix + release + "/files/../manifest.json" }, response), true);
});

test("falls through for unrelated paths, methods and absent or escaped catalogs", async t => {
  const { get, root, dir } = await fixture(t);
  assert.equal((await get("-other")).status, 418);
  assert.equal((await get("", { method: "POST" })).status, 418);
  assert.equal(await createCoursePacksHandler({ coursePacksDir: "" })({ method: "GET", url: prefix }), false);
  await rm(join(dir, "catalog.json"));
  assert.equal((await get()).status, 418);
  assert.equal((await get(release + "/archive.ocpack")).status, 418);
  await writeFile(join(root, "outside"), JSON.stringify(catalog));
  await symlink(join(root, "outside"), join(dir, "catalog.json"));
  assert.equal((await get()).status, 418);
});
