// Real cache files in a private home, with no external requests or model launches.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'local-ai-registry-'));
process.env.LOCAL_AI_HOME = home;
delete process.env.LOCAL_AI_REGISTRY;
const path = join(home, 'catalog.json');
const read = () => readFileSync(path, 'utf8');
const sha = (data) => createHash('sha256').update(data).digest('hex');
const channel = 'https://raw.githubusercontent.com/sybil-solutions/local-ai-registry/main/dist/release.json';
const schema = 'local-ai-registry/catalog/4';

function release(model, edit = () => {}) {
  const cat = { schema, sha256: sha(model), models: {}, builds: {},
    cards: { gpu: { name: 'GPU', picks: ['a'], more: [], setups: [{ cards: 1, machines: 1, picks: ['a'], more: [] }] } },
    recipes: { a: { model, card: 'gpu', launch: { port: 8000, image: 'test' } } } };
  edit(cat);
  const bytes = Buffer.from(JSON.stringify(cat) + '\n');
  const body = { files: { 'catalog.json': { bytes: bytes.length, cards: 1, recipes: 1, schema, sha256: sha(bytes) } },
    policy: { version: 1 }, schema: 'local-ai-registry/release/1' };
  return { manifest: { id: sha(JSON.stringify(body)), ...body }, bytes, cat };
}

let current = release('first');
const calls = [];
const savedFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  calls.push(url);
  if (url === channel) return current.error ? new Response(null, { status: current.error }) : Response.json(current.manifest);
  assert.equal(url, channel.replace('release.json', `catalog.json?release=${current.manifest.id}`));
  return new Response(current.bytes);
};

try {
  // A pre-upgrade catalog and edits are visible offline and remain independent.
  writeFileSync(path, JSON.stringify(release('old').cat));
  const edits = JSON.stringify({ custom: { card: 'gpu', model: 'mine', launch: { image: 'test', port: 8000 } } });
  writeFileSync(join(home, 'recipes.json'), edits);
  const recipes = await import('../server/recipes.js');
  assert.equal(recipes.find('a').model, 'old');
  assert.equal(recipes.registry().release, null);
  await Promise.all([recipes.refresh(), recipes.refresh(), recipes.refresh()]);
  assert.equal(calls.length, 2, 'concurrent refreshes must share one request pair');
  const installed = recipes.registry();
  assert.equal(installed.release, current.manifest.id);
  assert.equal(installed.id, current.manifest.id.slice(0, 12));
  assert.equal(recipes.find('a').model, 'first');
  assert.equal(recipes.find('custom').model, 'mine');
  const saved = read();
  await recipes.refresh();
  assert.equal(calls.length, 3, 'an unchanged manifest should skip the catalog');
  assert.equal(read(), saved);
  const restart = await import('../server/registry.js?restart');
  assert.deepEqual(restart.registry(), installed);

  async function rejected(match) {
    await recipes.refresh();
    assert.match(recipes.registry().error, match);
    assert.equal(recipes.registry().release, installed.release);
    assert.equal(recipes.find('a').model, 'first');
    assert.equal(read(), saved);
  }
  current = { error: 503 };
  await rejected(/503/);
  current = release('second');
  current.manifest.files['catalog.json'].sha256 = 'a'.repeat(64);
  await rejected(/invalid registry release/);
  current = release('second');
  current.bytes = current.bytes.subarray(0, -1);
  await rejected(/hash mismatch/);
  current = release('second', (c) => { c.cards.gpu.setups[0].picks = ['missing']; });
  await rejected(/single-card picks/);
  current = release('second', (c) => { c.recipes.a.launch.cards = 4; });
  await rejected(/setup/);
  current = release('second', (c) => { c.cards.gpu = null; });
  await rejected(/invalid registry card/);
  current = release('second');
  const blocked = `${path}.${process.pid}.tmp`;
  mkdirSync(blocked);
  await rejected(/EISDIR|EACCES|EPERM/);
  rmSync(blocked, { recursive: true });
  await recipes.refresh();
  assert.equal(recipes.registry().error, null);
  assert.equal(recipes.find('a').model, 'second');
  assert.equal(readFileSync(join(home, 'recipes.json'), 'utf8'), edits);

  writeFileSync(path, read().replace('"second"', '"broken"'));
  const damaged = await import('../server/registry.js?damaged');
  assert.equal(damaged.registry().count, 0);
  await damaged.refresh();
  assert.equal(damaged.registry().release, current.manifest.id);

  process.env.LOCAL_AI_REGISTRY = 'http://127.0.0.1:9999/private/catalog.json';
  const custom = await import('../server/registry.js?custom');
  assert.equal(custom.registry().count, 0, 'a different feed must not inherit the previous cache');
  globalThis.fetch = async () => Response.json({ cards: {}, recipes: { mine: { card: 'gpu' } } });
  await custom.refresh();
  assert.equal(custom.registry().count, 1);
  assert.equal(custom.registry().custom, true);
  assert.equal(custom.registry().release, null);
  assert(!read().includes('private/catalog.json'));
  globalThis.fetch = async () => Response.json({ cards: [], recipes: {} });
  await custom.refresh();
  assert.match(custom.registry().error, /unknown format/);
  assert.equal(custom.registry().count, 1);
  console.log('Registry OK. Verified updates, cold starts, corrupt responses, blocked writes, custom feeds and local edits.');
} finally {
  globalThis.fetch = savedFetch;
  rmSync(home, { recursive: true, force: true });
}
