import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quarantineInvalidSpool } from "../src/dead-letter.mjs";

test("quarantines invalid message ids without deleting valid rows", async () => {
  const dir = await mkdtemp(join(tmpdir(), "dreamsheep-dead-letter-"));
  const spool = join(dir, "spool.json");
  await writeFile(spool, JSON.stringify([{ message_id: "bad-id" }, { message_id: "550e8400-e29b-41d4-a716-446655440002" }]));
  const result = await quarantineInvalidSpool({ spoolFile: spool });
  assert.equal(result.moved, 1);
  assert.equal(JSON.parse(await readFile(spool, "utf8")).length, 1);
  assert.equal(JSON.parse(await readFile(`${spool}.dead-letter.json`, "utf8")).length, 1);
  await rm(dir, { recursive: true, force: true });
});
