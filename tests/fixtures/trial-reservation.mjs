import { parentPort, workerData } from "node:worker_threads";
import { TrialStore } from "../../services/byok/trial-store.mjs";

const { path, limit, token, code, start } = workerData;
const store = token ? new TrialStore(path, limit) : null;
parentPort.postMessage("ready");
Atomics.wait(start, 0, 0);
if (store) {
  try {
    parentPort.postMessage(store.spend(token) ?? "spent");
  } finally { store.close(); }
} else {
  process.argv = [process.execPath, "trial-codes.mjs", "revoke", "--db", path, "--code", code];
  await import("../../scripts/trial-codes.mjs");
  parentPort.postMessage("revoked");
}
