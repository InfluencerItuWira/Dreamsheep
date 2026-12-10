import { readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

export async function quarantineInvalidSpool({ spoolFile, deadLetterFile = `${spoolFile}.dead-letter.json`, isValid = (row) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.message_id) }) {
  const rows = JSON.parse(await readFile(spoolFile, "utf8"));
  const invalid = rows.filter((row) => !isValid(row));
  const valid = rows.filter((row) => isValid(row));
  if (invalid.length === 0) return { moved: 0, remaining: valid.length, deadLetterFile };
  const temporary = `${spoolFile}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(valid));
  await rename(temporary, spoolFile);
  let existing = [];
  try { existing = JSON.parse(await readFile(deadLetterFile, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  await writeFile(deadLetterFile, JSON.stringify([...existing, ...invalid]));
  return { moved: invalid.length, remaining: valid.length, deadLetterFile };
}
