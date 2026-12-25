import { expect, test } from "@playwright/test";
import type { CameraState, InfiniteBoardView } from "octos-lesson-language/web-runtime";

type Point = { x: number; y: number };
type Cameras = { board: CameraState; editor: CameraState; svg: CameraState };

declare global {
  interface Window {
    inkCameraTest: {
      ready: boolean;
      view: InfiniteBoardView;
      camera(): Cameras;
      commit(x: number, y: number): Promise<{ expected: Point; displayed: Point; camera: Cameras }>;
    };
  }
}

function expectAligned({ board, editor, svg }: Cameras) {
  for (const [surface, camera] of Object.entries({ editor, svg })) {
    expect(camera.panX, `${surface} panX`).toBeCloseTo(board.panX, 3);
    expect(camera.panY, `${surface} panY`).toBeCloseTo(board.panY, 3);
    expect(camera.scale, `${surface} scale`).toBeCloseTo(board.scale, 3);
  }
}

test.use({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 4 });

for (const { navigation, transitionDelay, name } of [
  { navigation: false, transitionDelay: 0, name: "initial camera transition" },
  { navigation: true, transitionDelay: 0, name: "pan and zoom" },
  { navigation: false, transitionDelay: 900, name: "delayed initial camera transition" },
]) {
  test(`native ink starts and ends at the same screen point after ${name}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/android-ink-camera.html?transitionDelay=${transitionDelay}`);
    const settledCamera = async () => {
      await page.waitForFunction(() =>
        window.inkCameraTest?.ready && window.inkCameraTest.view.getCameraSnapshot().settled,
      );
      // Pointer-up can settle the board before its next frame notifies ink.
      return page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        return window.inkCameraTest.camera();
      });
    };
    let cameras = await settledCamera();
    if (navigation) {
      await page.evaluate(() => window.inkCameraTest.view.zoomBy(1.3));
      const zoomed = await settledCamera();
      expect(zoomed.board.scale).toBeGreaterThan(cameras.board.scale);
      expectAligned(zoomed);

      await page.mouse.move(500, 300);
      await page.mouse.down({ button: "right" });
      await page.mouse.move(570, 330, { steps: 3 });
      await page.mouse.up({ button: "right" });
      cameras = await settledCamera();
      expect(cameras.board.panX).toBeGreaterThan(zoomed.board.panX);
      expect(cameras.board.panY).toBeGreaterThan(zoomed.board.panY);
    }

    // Check before input as well, so a stroke cannot hide a stale camera by resyncing it.
    expectAligned(cameras);
    const result = await page.evaluate(() => window.inkCameraTest.commit(200, 180));
    expectAligned(result.camera);
    expect(Math.abs(result.displayed.x - result.expected.x)).toBeLessThan(.01);
    expect(Math.abs(result.displayed.y - result.expected.y)).toBeLessThan(.01);
  });
}
