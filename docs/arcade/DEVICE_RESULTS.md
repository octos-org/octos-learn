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

### The TV (SKG M3G2, Android 13, WebView 101, Mali-G52)

Not run yet: the TV is not ready (decision 20). Steps 1 and 2 above are TV checks steps 1 and 2 (§7.10); `dumpsys media.camera` (camera ids, hardware level) is added by hand. Step 3 (load: p50/p95 frame time, long frames, 10 minutes of rounds at DPR 4 with pose running, thermal drop, memory) runs with the full games once the TV is here.
