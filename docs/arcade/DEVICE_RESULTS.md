# Arcade: device results

Measurements behind `docs/ARCADE_PLAN.md` §7.6 (body input) and §7.10 (performance and the TV checks). Newest first.

## How to measure a device

Open **`/arcade/device-check`** on the device (on the web, `<site>/arcade/device-check`; in the app, the game picker links to it when body input is chosen: "体感玩不起来？检查一下设备"). Press 开始检查 and stand in front of the camera. The page runs:
1. **Device:** browser, viewport, device pixel ratio, screen, cores, memory.
2. **WebGL2:** whether `getContext('webgl2')` succeeds, the GPU's renderer string and the largest texture (TV check step 2).
3. **Cameras listed:** how many the browser lists before permission, and their names after (TV check step 1).
4. **Opening the camera** at 640×480 on its own: time to the first frame, the size delivered, and frames per second over 5 s (TV check step 1).
5. **Pose model, looking for 1 person, then for 2:** cold start, then p50 and p95 time per frame over 55 warm frames, the frames per second the model managed, and the most people it saw (the `numPoses` measurement of §7.6).

Then press 复制结果 and paste the JSON into a new entry below. The page keeps nothing and sends nothing.

## Entries

### 2026-11-29 to 12-01 · the TV (SKG M3G2 meeting display), test app

- **The device:** Amlogic T982 (4× Cortex-A55 at 1.92 GHz, Mali-G52), 4 GB, Android 13, WebView 101 (Chromium 101). Its only display mode is **3840×2160 at 30 Hz**, so 30 fps is the ceiling. The page is CSS 960×540 at DPR 4. SurfaceFlinger composes the whole screen on the GPU every frame, because of the TV's own floating overlays (side arrows, 返回白板).
- **How:** the side-by-side test app `cc.pitun.learn.tvtest` (`android/README.md`), driven over adb, with the page measured over DevTools. A photo of a person stood in for the child where noted: the debug option `image` replaces each camera frame after its conversion. The owner played body rounds on 11-30 and 12-01 and read the `[arcade-perf]` lines from logcat.
- **Steps 1–2:**
  - **WebGL2:** works.
  - **The camera** (UGREEN 2K, USB, camera id 0) opens through `getUserMedia` in the app. It offers 1920×1080 down to 320×240, with ranges of 15–30 and 30–30 fps, and delivers **25 fps** in either range.
  - **Testing caveat:** with DevTools attached, `getUserMedia` never returns (it never reaches `onPermissionRequest`), so the camera page was tested by taps only.
- **Pose model:**
  - **The web path** (the pose worker on the WebView's GPU) ran at 155 ms a frame on its own, but 330 ms beside a round (3 frames a second). Margin Run fell from 29 to 11 fps: both queue on the WebView's one GPU thread.
  - **The app's path** (`NativePoseBridge`: Camera2 and MediaPipe tasks-vision 0.10.32, outside the WebView), with the photo tracked:

    | | On its own | Empty room (detector every frame) | Beside a round |
    | --- | --- | --- | --- |
    | CPU, landmarks in fp16 | 110 ms | 177 ms | 226–242 ms, about 4.5 frames a second |
    | GPU (the default) | 88 ms | 106 ms | 128–148 ms, about 4.5 frames a second (started every 1.5 frame times) |

  - **On the CPU:**
    - MediaPipe runs inference on one thread. TFLite's benchmark gives the landmark model 82 ms (fp16) or 186 ms (fp32) on one core.
    - Beside a round, about 129 ms of each frame is computing and about 158 ms is waiting for a core (`/proc/…/schedstat`).
    - Priority (nice -2 to 10) changed this by about 10%, so priority isn't the fix.
  - **On the GPU:**
    - Cold start is about 2 s (the first after an install takes 10 s while the shaders compile).
    - Unlimited, the GPU path takes 6.8 frames a second, but costs Star Sketch and Up the Page about 3 fps.
  - **At the page,** frames arrive every 218 ms (p50) and are 156 ms old (GPU; 248 ms on the CPU).
  - **Not used:**
    - **A 320×240 camera:** gave pose 5.2 frames a second but no game fps, at half the detail.
    - **The 15–30 fps range:** the camera stays at 25 fps.
    - **The TV's NPU** (VeriSilicon, `/dev/galcore`): no NNAPI driver, and the vendor libraries aren't open to apps.
    - **MoveNet Lightning:** benchmarks 42 ms (int8) and 56 ms (fp16) on one core, about half the landmark model. It's the next option if pose is still too slow.
- **Sound:**
  - **The buzz:** every Web Audio stream in WebView 101 here underruns 6.3% of its samples, so the Arcade buzzed.
    - Chromium opens AAudio for low latency. The fast path is refused, the stream falls back to the normal mixer, and Chromium's buffer (2 bursts = 1920 frames) is smaller than the mixer's 2048-frame period.
    - `<audio>` elements (the lessons) are unaffected.
  - **The fix:** the app's own `AudioTrack` (`NativeSoundBridge`, 32 kHz) plays clips that the page renders offline. It ran with 0 underruns. The owner: "the audio issues are completely gone".
- **Frame rate** (fps from the page's animation frames; the screen shows at most 30):

  | Game | Tap, 4K, start | Tap, 4K, after the fixes | Tap, 1080p | Beside GPU pose, 1080p (photo) | Owner's body play, 1080p, GPU pose |
  | --- | --- | --- | --- | --- | --- |
  | Margin Run | 25.9 | 30.5 | ≥ 30 | 24.4–25.0 (19.1 before the scenery was batched) | 20.7 |
  | Paper Glider | 15.0 | 24.4 | 28.3 | 16.9–17.8 | 22.1 |
  | Star Sketch | 24.8 | 29.0 | ≥ 30 | 26.1–26.6 | not played |
  | Up the Page | 24.7 | 27.0 | ≥ 30 | 25.1–25.7 | 25.4 |

  **What made the difference:**
  - **HUD repaints:** infinite colour animations in the HUD and the answer cards repainted 4K layers every frame. They now animate opacity sheets, or hold still.
  - **Paper Glider:** dropped the 4× multisampled buffer before its watercolour pass on the low and tv tiers, and draws its clouds as instanced batches.
  - **Margin Run:** draws its scenery as instanced batches (draws a frame 256 → 158).
  - **The pose model:** moved to the GPU.
  - **Resolution:** the test app draws at 1080p.
  - **Not useful:** the `desynchronized` canvas attribute (no gain, and Margin Run lost 3 fps).
- **Body controls at this pose rate:**
  - The body control was tuned for 10–15 pose frames a second. At 4–5, the guide dot snapped and then stood still, and a choice waited for a third frame (about 440 ms after crossing the line).
  - So the guide and cards now glide over one frame interval. A choice needs 200 ms and 2 frames (the second frame here), and calibration needs 5 frames, so the 1 s hold sets the wait.
  - The owner hasn't played this version yet.
- **Not measured yet:**
  - the 10-minute soak, thermal drop and memory of step 3;
  - latency from a real movement to a selection (needs a person and a camera filming the screen).

### 2026-11-28 · this Mac, headless Chromium (Playwright), photo as the camera

- **What:** no person stood in front of a camera here. A photo of a person (MediaPipe's own sample photo, Pixabay licence, not committed) was drawn into a canvas and handed to the page as its camera, everything else real: the classic pose worker from `/avatar-runtime/`, the lite model on the CPU, the body control, the round engine and the 3D game, rendered in software (SwiftShader, so slower than any real GPU).
- **Pose model, on the device check page (no 3D scene running):**

  | Looking for | People in view | Cold start | p50 | p95 | Model fps |
  | --- | --- | --- | --- | --- | --- |
  | 1 person | 1 | 89 ms | 10 ms | 14 ms | 14.9 |
  | 2 people | 1 | 89 ms | 19.6 ms | 20.8 ms | 14.9 |
  | 1 person | 2 | 102 ms | 9.9 ms | 11.7 ms | 14.9 |
  | 2 people | 2 (both seen) | 93 ms | 19 ms | 24.5 ms | 14.9 |

  Looking for 2 people costs about twice as much, as §7.6 expected (MediaPipe skips its detector only while it already tracks as many people as it looks for). The game looks for 1 for now. Cold starts are with the model already in the browser cache.
- **Pose model during a round:** 10–16 ms per frame. The game asks for 15 frames a second; the model got about 10 here, because software WebGL keeps the main thread busy.
- **Calibration:** 1.0–1.2 s from the person appearing to "calibrated" (the 1 s hold).
- **Selecting:** with the person sliding sideways at about 1.5 m/s, a selection came 1.3–1.9 s after the move started (the walk of 1.4 shoulder widths plus the 250 ms hold). A wrong side and then crossing straight over to the right one: fixed 1.5–1.9 s after the wrong pick, inside body mode's 2.6 s fix window (the tap mode's 1.5 s would have been too short).
- **Full rounds:** Margin Run, Paper Glider and Up the Page, 20 items each, 19 right plus the one deliberate miss fixed by crossing over; the camera badge and the camera are off on the results screen.
- **Found and fixed:** the first continuity limit (0.8 shoulder widths a frame, at most 1.5 unseen) lost a quick mover when the model missed a frame. It is now 1 shoulder width a frame plus 4 a second unseen, at most 2, measured from where the child was and from where their movement was taking them; someone standing more than 2 shoulder widths away is still never taken for the child (unit tests).
- **Camera step:** the canvas "camera" gave 640×480 at 30 fps, first frame after about 60 ms. That says nothing about a real camera.
- **Not measured here:** a real camera's frame rate and time to the first frame, and the pose model with a real person moving. The owner's Mac run of `/arcade/device-check` goes here next.
