import { createHash } from "node:crypto";
import { accessSync, constants, createReadStream, existsSync, realpathSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, join, relative, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import syllabus from "../../scripts/k12-flagship/syllabus.json" with { type: "json" };

const prefix = "/api/learn/course-packs";
const packId = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const version = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;
const types = {
  ".json": "application/json; charset=utf-8", ".mp3": "audio/mpeg",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
};

function assetPath(path) {
  // Validate the raw request target before any URL normalization can erase dot segments.
  const [id, release, ...parts] = path.split("/");
  const match = version.exec(release);
  if (!packId.test(id) || !match || match[1]?.split(".").some(part => /^0\d+$/u.test(part))) return null;
  const file = parts.join("/");
  if (file === "archive.ocpack" || file === "manifest.json"
    || /^voices\/(doudou|sufei)\/(manifest\.json|segments\/[1-9]\d*\.mp3)$/u.test(file)) return path;
  if (!file.startsWith("files/")) return null;
  let suffix;
  try { suffix = decodeURIComponent(file.slice(6)); } catch { return null; }
  if (suffix.length > 512 || /[\\\p{Cc}]/u.test(suffix)
    || suffix.split("/").some(part => !part || part === "." || part === "..")) return null;
  return join(id, release, "files", suffix);
}

function readableFile(root, name) {
  const file = realpathSync(join(root, name));
  const rel = relative(root, file);
  if (!rel || isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep)) return null;
  const stat = statSync(file);
  if (!stat.isFile()) return null;
  accessSync(file, constants.R_OK);
  return { file, stat };
}

const reviewed = new Map(syllabus.map(pack => [pack.packId, pack]));

async function embeddedMetadata(root) {
  try {
    const pins = readableFile(root, "embedded-course-packs.json");
    if (!pins) return new Map();
    const { packs } = JSON.parse(await readFile(pins.file, "utf8"));
    return new Map(packs.map(pack => [`${pack.packId}@${pack.version}`, pack]));
  } catch {
    // Optional pins must never prevent serving the publisher's catalog.
    return new Map();
  }
}

function enrich(pack, pin) {
  const fallback = reviewed.get(pack.packId);
  for (const key of ["topicCategory", "gradeLabel", "gradeStage"]) {
    if (pack[key]?.trim()) continue;
    const value = [pin?.[key], fallback?.[key]].find(value =>
      typeof value === "string" && value.trim()
      && (key !== "gradeStage" || ["primary", "middle", "high", "general"].includes(value)));
    if (value) pack[key] = value;
  }
}

function publicCatalog(bytes, root, releases, pins) {
  const catalog = JSON.parse(bytes);
  catalog.packs = catalog.packs.filter(pack => {
    const archive = assetPath(`${pack.packId}/${pack.version}/archive.ocpack`);
    if (!archive) return false;
    try { return readableFile(root, join(releases, archive))?.stat.size > 0; }
    catch { return false; }
  });
  for (const pack of catalog.packs) {
    enrich(pack, pins.get(`${pack.packId}@${pack.version}`));
    const path = `/${pack.packId}/${pack.version}/`;
    const embedded = "/course-packs/embedded" + path;
    function rewrite(object, key) {
      if (typeof object?.[key] === "string" && object[key].startsWith(embedded)) {
        object[key] = prefix + path + object[key].slice(embedded.length);
      }
    }
    for (const key of ["archiveUrl", "manifestUrl", "thumbnailUrl"]) rewrite(pack, key);
    for (const track of Object.values(pack.voiceTracks ?? {})) rewrite(track, "manifestUrl");
  }
  return Buffer.from(JSON.stringify(catalog));
}

function byteRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/iu.exec(header);
  // Ignore unsupported units, multipart requests and malformed range specs.
  if (!match || (!match[1] && !match[2])) return undefined;
  if (match[1] && match[2] && Number(match[1]) > Number(match[2])) return undefined;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

function finish(response, status, headers = {}, body) {
  response.writeHead(status, headers);
  response.end(body);
  return true;
}

export function createCoursePacksHandler(options = {}) {
  const dir = options.coursePacksDir ?? (process.env.OCTOS_LEARN_COURSE_PACKS_DIR?.trim() || "");
  return async (request, response) => {
    const path = request.url?.split("?", 1)[0];
    if (!dir || !["GET", "HEAD"].includes(request.method)
      || (path !== prefix && !path?.startsWith(prefix + "/"))) return false;

    let root, catalog;
    try {
      root = realpathSync(dir);
      catalog = readableFile(root, "catalog.json");
      if (!catalog) return false;
    } catch { return false; }

    const head = request.method === "HEAD";
    const suffix = path.slice(prefix.length + 1);
    const name = suffix ? assetPath(suffix) : "catalog.json";
    if (!name) return finish(response, 404);
    // Never look for unpublished files beside a publisher's releases/ tree.
    const releases = existsSync(join(root, "releases")) ? "releases" : "";
    let file, body, size, etag;
    if (!suffix) {
      let bytes;
      try { bytes = await readFile(catalog.file); } catch { return false; }
      const pins = await embeddedMetadata(root);
      try { body = publicCatalog(bytes, root, releases, pins); } catch { return finish(response, 500, { "Cache-Control": "no-store" }); }
      size = body.length;
      etag = '"' + createHash("sha256").update(body).digest("hex") + '"';
    } else {
      try {
        const asset = readableFile(root, join(releases, name));
        if (!asset) return finish(response, 404);
        file = asset.file;
        const { stat } = asset;
        size = stat.size;
        etag = `W/"${size}-${stat.mtimeMs}-${stat.ino}"`;
      } catch { return finish(response, 404); }
    }

    const headers = {
      "Content-Type": types[extname(name).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": file ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      ETag: etag,
    };
    const streamable = /\.(ocpack|mp3)$/u.test(name);
    if (streamable) headers["Accept-Ranges"] = "bytes";
    if (request.headers["if-none-match"]?.split(",").some(value => {
      const tag = value.trim();
      return tag === "*" || tag.replace(/^W\//u, "") === etag.replace(/^W\//u, "");
    })) return finish(response, 304, headers);

    let range;
    if (!head && streamable && request.headers.range && !request.headers["if-range"]) {
      range = byteRange(request.headers.range, size);
      if (range === null) return finish(response, 416, { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" });
      if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
    }
    headers["Content-Length"] = range ? range.end - range.start + 1 : size;
    const status = range ? 206 : 200;
    if (head || body) return finish(response, status, headers, head ? undefined : body);
    response.writeHead(status, headers);
    // pipeline closes the file promptly when playback is cancelled or seeks.
    try { await pipeline(createReadStream(file, range), response); }
    catch { response.destroy(); }
    return true;
  };
}
