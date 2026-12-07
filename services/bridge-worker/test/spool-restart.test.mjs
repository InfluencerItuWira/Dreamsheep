import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStore } from "../src/worker.mjs";

test("file spool survives store restart", async () => {
  const directory = await mkdtemp(join(tmpdir(), "dreamsheep-spool-"));
  const file = join(directory, "spool.json");
  const message = { message_id: "restart-1", device_id: "master-01", payload: { thi: 81 } };
  try {
    const first = await createStore(file).ready();
    await first.enqueue(message, "dreamsheep/master-01/telemetry");
    await first.close();
    const second = await createStore(file).ready();
    assert.equal(second.pending().length, 1);
    assert.equal(second.pending()[0].message_id, "restart-1");
    await second.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
