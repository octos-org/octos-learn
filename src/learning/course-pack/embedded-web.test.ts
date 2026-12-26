import { Blob } from "node:buffer";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { showcaseEntry } from "@/test/showcase-catalog";
import { resetEmbeddedCoursePackCatalogCache } from "./course-pack-catalog";
import { loadPublishedCoursePack } from "./course-pack-loader";
import { readStoredCoursePack } from "./course-pack-store";

const archive = readFileSync(resolve(__dirname, "fixtures/physics-smoke-0.0.1.ocpack"));
const digest = createHash("sha256").update(archive).digest("hex");
const pack = { ...showcaseEntry("physics-smoke", "0.0.1"), archiveSha256: digest, archiveBytes: archive.length };
const catalog = { schemaVersion: 1, generatedAt: "fixture", packs: [pack] };
const open = () => loadPublishedCoursePack(pack.packId, pack.version, undefined, digest);

beforeEach(() => {
  // fake-indexeddb uses Node structuredClone, which cannot clone jsdom Blobs.
  vi.stubGlobal("Blob", Blob);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("catalog.json")
    ? Response.json(catalog) : new Response(archive)));
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetEmbeddedCoursePackCatalogCache();
});

it.each(["404", "offline"])("installs verified Web bytes and reopens from IndexedDB when the archive is %s", async failure => {
  expect((await open()).isEmbedded).toBe(true);
  expect((await readStoredCoursePack(pack.packId, pack.version))?.archiveSha256).toBe(digest);
  resetEmbeddedCoursePackCatalogCache();
  const unavailable = vi.fn(async (url: string) => {
    if (failure === "offline") throw new Error("offline");
    return url.endsWith("catalog.json") ? Response.json(catalog) : new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", unavailable);
  expect((await open()).pack.archiveSha256).toBe(digest);
  expect(unavailable).toHaveBeenCalledExactlyOnceWith("/course-packs/embedded/catalog.json", expect.anything());
});

it("never uses installed bytes that differ from the reviewed digest", async () => {
  await open();
  resetEmbeddedCoursePackCatalogCache();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => url.endsWith("catalog.json")
    ? Response.json({ ...catalog, packs: [{ ...pack, archiveSha256: "b".repeat(64) }] })
    : new Response(null, { status: 404 })));
  await expect(loadPublishedCoursePack(pack.packId, pack.version)).rejects.toThrow(/404/u);
});

it("does not install a guest preview", async () => {
  const guest = await loadPublishedCoursePack(pack.packId, pack.version, undefined, undefined, true);
  expect(guest.isEmbedded).toBe(true);
  expect(await readStoredCoursePack(pack.packId, pack.version)).toBeNull();
});
