export function shouldUseStaticModelPreview(
  requested: boolean,
  mode: string,
): boolean {
  return requested || mode === "android";
}
export function teacherArtUsesStaticPreview(mode: string): boolean {
  return mode === "android";
}
