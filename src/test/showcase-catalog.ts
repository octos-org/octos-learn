export function showcaseEntry(packId: string, version = "0.1.3") {
  const base = `/api/learn/course-packs/${packId}/${version}`;
  return {
    packId, version, title: packId, description: "Interactive lesson", locale: "en-US",
    subject: "math", grade: "highschool-mathematics", durationSeconds: 180,
    minimumPlayerVersion: "0.2.0", archiveBytes: 1000, archiveSha256: "a".repeat(64),
    recommended: true, featured: false,
    archiveUrl: base + "/archive.ocpack", manifestUrl: base + "/manifest.json",
    thumbnailUrl: base + "/files/thumbnail.svg",
    capabilities: { offlinePlayback: true, offlineNarration: true, interactiveWhiteboard: true, liveAi: "optional" },
  };
}

export function showcaseCatalog() {
  return {
    schemaVersion: 1, generatedAt: "2026-09-30T00:00:00Z",
    packs: Array.from({ length: 9 }, (_, index) => ({
      ...showcaseEntry(index < 3 ? `linear-${index}` : `course-${index}`),
      gradeStage: index < 3 ? "middle" : "high", featured: index === 5,
    })),
  };
}
