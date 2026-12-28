import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, parse } from "node:path";
import { spokenText } from "octos-lesson-language";
import { save, saveJson, sha256 } from "./lesson.mjs";
import { TEACHER_VOICES } from "./voice-tracks.mjs";
export { TEACHER_VOICES };

const resource = "seed-tts-2.0";
const endpoint = "https://openspeech.bytedance.com/api/v3/tts/unidirectional";
const format = { format: "mp3", sample_rate: 24000 };

function ffmpeg(args) {
  return execFileSync("ffmpeg", ["-v", "error", "-xerror", ...args, "pipe:1"],
    { env: { PATH: process.env.PATH }, maxBuffer: 180 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] });
}

// Count decoded mono PCM samples. MP3 bitrates and container estimates are unreliable.
export function durationMs(path) {
  // Seekable input lets the decoder discard encoder delay and trailing padding.
  const pcm = ffmpeg(["-f", "mp3", "-i", path, "-ac", "1", "-ar", "24000", "-f", "s16le"]);
  const duration = Math.round(pcm.length / 2 / 24);
  if (!duration) throw new Error("Empty MP3");
  return duration;
}

export function silentClip(seconds = 1) {
  return ffmpeg(["-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", String(seconds), "-f", "mp3"]);
}

export async function synthesize(text, speaker, cache, request = fetch) {
  const params = {
    text: spokenText(text, "zh-CN"), speaker, audio_params: format,
    additions: JSON.stringify({ explicit_language: "zh-cn" }),
  };
  const key = sha256(JSON.stringify({ resource, params }));
  const path = join(cache, key + ".mp3");
  if (existsSync(path)) return readFileSync(path);
  const apiKey = process.env.OCTOS_LEARN_TTS_API_KEY?.trim();
  if (!apiKey) throw new Error("Missing OCTOS_LEARN_TTS_API_KEY");
  let bytes;
  try {
    const response = await request(endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(30_000),
      headers: {
        "content-type": "application/json", "X-Api-Key": apiKey,
        "X-Api-Resource-Id": resource, "X-Api-Request-Id": randomUUID(),
      },
      body: JSON.stringify({ user: { uid: "byok-client" }, req_params: params }),
    });
    if (!response.ok) throw new Error();
    const audio = [];
    for (const line of (await response.text()).split(/\r?\n/u)) {
      if (!line.trim()) continue;
      const { code, data } = JSON.parse(line);
      if (code !== 0 && code !== 20000000) throw new Error();
      if (data) audio.push(Buffer.from(data, "base64"));
    }
    bytes = Buffer.concat(audio);
    if (!bytes.length) throw new Error();
  } catch {
    throw new Error("Seed TTS request failed or returned no audio");
  }
  // Decode the seekable temporary file before publishing this cache key.
  save(path, bytes, durationMs);
  return bytes;
}

// Offline variants use different tempos to exercise real decoding and timing
// without pretending to evaluate the speakers' actual voices.
function fixtureClip(fixture, index, teacherId) {
  const path = join(fixture.audioDir, parse(fixture.jsonl).name + "-" + (index + 1) + ".mp3");
  if (teacherId === "alan") return readFileSync(path);
  const tempo = teacherId === "doudou" ? "1.12" : "0.92";
  return ffmpeg(["-f", "mp3", "-i", path, "-af", "atempo=" + tempo, "-ar", "24000", "-ac", "1", "-f", "mp3"]);
}

export async function narrate({ beats }, course, directory, provider, cache, fixture, request) {
  if (provider !== "silent-fixture" && (fixture || provider !== "doubao")) {
    throw new Error("Invalid narration provider for this input");
  }
  for (const [teacherId, voiceId] of Object.entries(TEACHER_VOICES)) {
    const embedded = teacherId === "alan";
    const root = embedded ? directory : join(directory, "voices", teacherId);
    const silence = provider === "silent-fixture" && !fixture?.audioDir
      ? silentClip({ alan: 1, doudou: 1.25, sufei: 1.5 }[teacherId]) : null;
    const segments = [];
    for (const [index, beat] of beats.entries()) {
      const file = (embedded ? "narration/" : "") + "segments/" + (index + 1) + ".mp3";
      const bytes = provider === "doubao"
        ? await synthesize(beat.text, voiceId, cache, request)
        : silence ?? fixtureClip(fixture, index, teacherId);
      const path = join(root, file);
      save(path, bytes);
      segments.push({ beatId: beat.beatId, file, textSha256: beat.textSha256, durationMs: durationMs(path),
        ...(!embedded && { sha256: sha256(bytes), bytes: bytes.length }) });
    }
    if (embedded) saveJson(join(root, "narration.json"), { voiceId, segments });
    else saveJson(join(root, "manifest.json"), { schemaVersion: 1, teacherId, voiceId, segments });
  }
}
