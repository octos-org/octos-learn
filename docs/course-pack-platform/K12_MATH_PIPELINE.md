# K–12 math CoursePacks

Run from the repository root with Node 22, frozen pnpm dependencies, Playwright Chromium and FFmpeg on PATH. The syllabus fixes the 46 Chinese lessons in display order. Local builds default to `.local-course-packs/k12-math-v1`. Keep generated audio, archives, review images and credentials outside Git.

## Offline review

Create `scratch/map.json` with one entry per selected pack. Paths are relative to the map.

```json
{
  "g4-inclusion-exclusion-venn": {
    "jsonl": "venn.jsonl",
    "audioDir": "audio"
  }
}
```

Use a complete canonical lesson and one MP3 per narrated beat, in order, starting with `audio/venn-1.mp3`. The default track uses these local recordings. FFmpeg changes their tempos for the two alternate tracks. Omit `audioDir` to generate silence of three different lengths. Both options test routing and timing only. They do not establish voice quality or speaker identity. Missing clips fail the run. The map disables Coach and paid synthesis for the whole selection. The CLI rejects a map combined with `doubao`.

```sh
node scripts/k12-flagship/build-course-packs.mjs \
  --only g4-inclusion-exclusion-venn --stage all --resume \
  --offline-fixture-map scratch/map.json --tts-provider silent-fixture
```

Prepare the local snapshot after packaging. This replaces generated web assets. Run the browser check before any build that resets those assets.

```sh
out=.local-course-packs/k12-math-v1
OCTOS_WEB_COURSE_PACK_DIR="$out" OCTOS_EMBEDDED_PACKS_JSON="$out/embedded-course-packs.json" \
  node scripts/prepare-embedded-course-assets.mjs --web
node scripts/k12-flagship/verify-showcase.mjs "$out/review"
```

For a focused run, append a prepared pack ID after the review directory, for example `node scripts/k12-flagship/verify-showcase.mjs scratch/review g10-sine-transform`.

The verifier starts Vite on a temporary loopback port and closes it on exit. Playwright isolates both guest and signed-in pages from external services. It checks the bilingual cards, teacher selection, matching portraits, audio requests, decoded durations, speed changes and the opening visual at four guest viewport sizes. It checks native artwork when a native card opens the lesson and drags the slider when a widget opens it. The signed-in check reopens one installed archive for all three teachers. The desktop run checks every course with every teacher at 2×. It compares the digest of the MP3 decoded for playback with the selected track and saves a board screenshot per combination. One desktop run continues to completion, preferring `g10-sine-transform` when selected. It withholds the second alternate MP3, checks the decoded hash and duration for every beat, and measures the opening visual’s effective opacity during the sine lesson’s math marks. The simulated public catalog uses the prepared pack IDs. With multiple packs it also checks that a withdrawn ID disappears. This check does not query the deployed public catalog. A normal `pnpm build` clears the prepared showcase and retains the local source archives.

## Production inputs

**Generation and speech can incur charges.** Use only after approval. Supply credentials through the process environment. Keep keys out of shell arguments, fixture maps, lockfiles and Vite variables.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Gemini credential passed only to the Coach child for generation |
| `OLL_MODEL` | Required approved Gemini model ID, supplied privately for the run |
| `OCTOS_LEARN_TTS_API_KEY` | Volcengine speech API key with access to `seed-tts-2.0` |

Set `--coach-bin` to Learning Coach's Node `main` file. The adapter calls `oll_generate_lesson` with `OLL_PROVIDER=gemini`, `OLL_THINKING_LEVEL=MEDIUM`, Chinese input and sandbox widgets enabled. The response must include a finished lesson in the isolated workspace. The adapter accepts canonical JSONL or normalizes the final authoring JSON using OLL. It checks that widget HTML hashes survive conversion. Only numeric counts, a settings check and widget hashes are retained in `generation.json`. Raw process logs are discarded.

The v3 unidirectional request uses the product's API-key authentication, Chinese language setting and 24 kHz MP3 format. Every narrated beat uses all three Seed TTS 2.0 speakers in `TEACHER_VOICES`. The pipeline suite compares their IDs with the product teacher catalog.

| Teacher | Speaker | Storage |
| --- | --- | --- |
| 阿澜 | `zh_male_taocheng_uranus_bigtts` | Default recording inside `archive.ocpack` |
| 窦鸢 | `zh_female_xiaohe_uranus_bigtts` | `voices/doudou/` |
| 苏绯 | `zh_female_zhixingnv_uranus_bigtts` | `voices/sufei/` |

The lock pins each alternate manifest by SHA-256 and manifest byte length. Each manifest pins each beat by ID, text digest, MP3 digest, byte length and decoded duration. Web preparation verifies these fields against the archive and copies only declared files. Locks with alternate tracks require `--web` and `OCTOS_WEB_COURSE_PACK_DIR` even with an HTTPS origin. Use an archive-only lock for Android. The player fetches the selected recording one beat at a time. If a track is unavailable or fails verification, the archive supplies both the clip and its timing. Legacy locks without `voices` ignore any alternate recordings on disk. Packs without complete offline narration retain TTS fallback for non-guest playback. Guests play available recordings and read timed captions for any missing or undecodable beat. Guest playback never synthesizes speech. Only fully recorded web lessons with rate-aware audio offer a speed selector. Generated follow-ups use 1×. Returning to the recorded lesson restores the selected speed for both board and audio.

## Stages and recovery

Choose one of `--only id1,id2`, `--all` or `--reroll id`. Use `--out-dir path` for a separate run. Use a different directory for paid production and fixture work. Run one process per directory.

- `--stage generate` validates canonical events, execution support, playback checkpoints and every widget. A lesson needs at least one visual teaching node, which can be an OLL component, plugin card, plot, geometry, scene3d or sandbox_widget. Text, notes and math can accompany any of these. Canonical JSONL inputs are preserved byte for byte.
- `--stage qa` checks both native cards and widgets in mixed lessons. It replays canonical events and renders each native card in the OLL web runtime at 960×600 and 480×362. Missing or invisible drawings, invalid values and browser errors fail review. The JSON report records `nativeComponents` and `widgets`. The PNG shows the first widget when present, otherwise the first native card.
- For widgets, QA drags the native range control of each sandbox at 480×362 and 480×313 in Chromium. The iframe must send a valid `oll:ready` within the OLL runtime timeout and render the same initial state consistently without errors. Both browser checks launch Chromium with an allowlist of system environment variables. Review the SVG text intersections in `review/<packId>.json` and the 2× PNG. Bounding-box intersections are advisory. Clipping, long decimal artifacts, unresponsive sliders and browser errors fail QA. At least one state reached at creation or by `lesson.parameter.set` must show SVG motion at progress 0.5 relative to both endpoints. Equivalent numeric formats in SVG attributes count as the same geometry. A widget that requests `oll:play` must have a visible button that posts a valid request when clicked.
- `--stage tts` uses `--tts-provider doubao` by default outside fixture mode. The SHA-256 cache keys include spoken text, speaker, resource and format. The manifest hashes the original trimmed narration. FFmpeg counts decoded samples to measure milliseconds and validates each new response before it enters the speech cache. Failed requests stop the stage without automatic speech retries.
- `--stage pack` writes `<packId>/<version>/archive.ocpack` after a loader round trip. Only completed packs enter `embedded-course-packs.json`. The archive embeds a self-contained 1200 × 675 `thumbnail.svg` drawn by `poster-svg.mjs` for its syllabus ID. Web preparation extracts it under `files/`. The review PNG stays in `review/` for QA. The archive carries a local review notice. Confirm distribution rights before publication.
- `--stage all` runs the four stages sequentially for each selected course. Run the separate prepared-showcase check above afterward.

Repeat the same input options with `--resume` to reuse matching outputs in `pipeline-status.json`. The generation digest covers the syllabus entry (excluding display order) and adapter, plus the fixture content or the model ID, Coach package version and entry file. For production runs, supply the same `--coach-bin` and `OLL_MODEL` when checking prerequisites. The ledger stores the digest without these input values or credentials. A changed or missing prerequisite requires rebuilding that stage. `--max-attempts` limits Coach invocations per lesson (default 2), including interrupted attempts when resuming. `--reroll id` starts a fresh attempt budget for one course and keeps the speech cache. A provider may charge for a request interrupted before the response is saved.

## Regression tests

`pnpm test:unit` runs without launching a browser. Run `pnpm test:pipeline` separately with Playwright Chromium installed and FFmpeg on PATH. It uses synthetic Coach output and mocked speech responses. CI runs it in `e2e-smoke` after installing both tools. The prepared-showcase review above requires local course assets and runs separately.
