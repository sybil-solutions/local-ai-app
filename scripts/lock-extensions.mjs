#!/usr/bin/env node
// Writes server/extensions.lock.json from extensions/: for each extension its name, its version, and the size and
// SHA-256 of each of its files. The app uses an extension's file only when it is exactly the one this list names, so
// this is run when an extension has been changed and read through, and the list is committed with the change.
//   node scripts/lock-extensions.mjs           write the list
//   node scripts/lock-extensions.mjs --check   fail when the list is not what extensions/ holds (run by the tests)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), LOCK = join(ROOT, 'server', 'extensions.lock.json');
const lock = {};
for (const id of readdirSync(join(ROOT, 'extensions')).sort()) {
  const dir = join(ROOT, 'extensions', id), m = JSON.parse(readFileSync(join(dir, 'extension.json'), 'utf8'));
  if (m.id !== id) throw new Error(`extensions/${id}/extension.json says it is ${m.id}`);
  const files = Object.fromEntries(readdirSync(dir).sort().map((name) => { const data = readFileSync(join(dir, name)); return [name, { sha256: createHash('sha256').update(data).digest('hex'), size: data.length }]; }));
  lock[id] = { name: m.name, line: m.line, version: m.version, files };
}
const text = `${JSON.stringify(lock, null, 2)}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(LOCK, 'utf8') !== text) { console.error('server/extensions.lock.json does not match extensions/. Read the change through, then run: node scripts/lock-extensions.mjs'); process.exit(1); }
  console.log('extensions.lock.json matches extensions/');
} else { writeFileSync(LOCK, text); console.log(`Wrote ${LOCK}`); }
