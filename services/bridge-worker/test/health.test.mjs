import test from "node:test";
import assert from "node:assert/strict";
import { startHealthServer } from "../src/health.mjs";

test("health endpoint reports worker state", async () => {
  const server = startHealthServer({ port: 0, getStatus: () => ({ ok: true, spool: 0 }) });
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, spool: 0 });
  await new Promise((resolve) => server.close(resolve));
});
