// Keep all generated files on one native taxonomy fingerprint.
if (process.argv.length > 2) throw new Error("Use scripts/taxonomy/build-cn-taxonomy.mjs for explicit build options");
process.argv.push("--write", "--require-all-packs");
await import("./taxonomy/build-cn-taxonomy.mjs");
