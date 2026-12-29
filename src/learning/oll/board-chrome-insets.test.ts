import { describe, expect, it } from "vitest";
import { teachingLayout, teachingCameraCeiling, teachingCameraFloor, teachingReadingScale } from "./board-chrome-insets";

describe("teaching camera range", () => {
  it("keeps desktop lessons at or above the reading scale", () => {
    expect(teachingCameraFloor(false)).toBe(teachingReadingScale(false));
    expect(teachingCameraFloor(false)).toBeLessThan(teachingCameraCeiling(false));
  });

  it("keeps the meeting-display floor below its reading scale", () => {
    expect(teachingCameraFloor(true)).toBe(.55);
    expect(teachingCameraFloor(true)).toBeLessThan(teachingReadingScale(true));
  });
});

it("switches guest composition, insets and camera together across the compact breakpoint", () => {
  expect(teachingLayout(844, 390, true)).toEqual({
    compact: true, compactGuest: true, teachingWidth: 1300, readingScale: .55, cameraFloor: .45, planningScale: .55,
  });
  expect(teachingLayout(390, 844, true)).toMatchObject({ teachingWidth: 480, cameraFloor: .45 });
  expect(teachingLayout(900, 540, true).compactGuest).toBe(true);
  expect(teachingLayout(960, 540, true)).toEqual({
    compact: false, compactGuest: false, teachingWidth: 896, readingScale: .9, cameraFloor: .9, planningScale: .72,
  });
});
