// Tiny fake Hub and simulated disk limits. All writes stay in a private temporary directory.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const home = fs.mkdtempSync(join(tmpdir(), 'local-ai-weights-'));
const primary = join(home, 'managed'), extra = join(home, 'external'), hf = join(home, 'hf');
const { statfsSync, statSync } = fs, { fetch } = globalThis;
const bytes = Buffer.from('12345678');
const shard = { type: 'file', path: 'shard.bin', size: bytes.length, lfs: { oid: createHash('sha256').update(bytes).digest('hex') } };
const config = { type: 'file', path: 'config.json', size: bytes.length, oid: createHash('sha1').update('blob 8\0').update(bytes).digest('hex') };
const weight = (name) => ({ repo: 'org/' + name, revision: 'a'.repeat(40), at: '/model/' + name });

try {
  Object.assign(process.env, { LOCAL_AI_HOME: home, LOCAL_AI_MODELS: [primary, extra].join(delimiter),
    HF_HOME: hf, HF_ENDPOINT: 'https://fixture.invalid', HF_TOKEN: '' });
  let free = 8, secondDrive = false, listings = 0, tree = [shard], pause;
  const transfers = [];
  fs.statfsSync = () => ({ bavail: free, bsize: 1 });
  fs.statSync = (path, opts) => {
    const st = statSync(path, opts);
    if (secondDrive && st?.isDirectory() && String(path).startsWith(hf)) st.dev = 99999;
    return st;
  };
  syncBuiltinESMExports();
  globalThis.fetch = async (url, opts) => {
    assert.equal(new URL(url).origin, 'https://fixture.invalid');
    if (url.includes('/api/models/')) { listings++; return Response.json(tree); }
    assert.ok(url.includes('/resolve/'));
    const offset = Number(/^bytes=(\d+)-$/.exec(opts.headers.range)[1]);
    transfers.push(offset);
    if (pause) await pause();
    return new Response(bytes.subarray(offset), { status: offset ? 206 : 200 });
  };
  const weights = await import('../server/weights.js');
  const get = (items, signal = new AbortController().signal) => weights.download({ weights: items }, signal, () => {});
  const ready = (item) => weights.onDisk({ weights: item });
  const dir = (item) => weights.dirOf(item);
  const target = (item) => join(dir(item), shard.path);
  const stage = (item, content, suffix = '') => {
    fs.mkdirSync(dir(item), { recursive: true });
    fs.writeFileSync(target(item) + suffix, content);
  };
  const before = weight('primary');
  await assert.rejects(get([before, { path: join(home, 'unmounted') }]), /does not exist/);
  assert.equal(listings, 0);
  assert.equal(await get(before), true);
  assert.equal(ready(before), true);
  assert.equal(await get(before), false);
  assert.equal(listings, 1);
  assert.deepEqual(transfers, [0]);
  fs.unlinkSync(target(before));
  assert.equal(ready(before), false);
  await get(before);
  assert.equal(ready(before), true);
  assert.deepEqual(transfers, [0, 0]);
  assert.deepEqual(fs.readFileSync(target(before)), bytes);

  transfers.length = 0;
  const external = weight('external');
  const folder = join(extra, 'external');
  fs.mkdirSync(folder, { recursive: true });
  assert.deepEqual(weights.readiness({ weights: external }), { check: true, ready: false });
  fs.writeFileSync(join(folder, shard.path), bytes);
  assert.equal(await get(external), false);
  assert.equal(dir(external), folder);
  assert.equal(ready(external), true);
  assert.equal(await get(external), false);
  fs.writeFileSync(join(folder, shard.path), 'abcdefgh');
  assert.equal(ready(external), false);
  assert.equal(await get(external), true);
  assert.notEqual(dir(external), folder);
  assert.equal(fs.readFileSync(join(folder, shard.path), 'utf8'), 'abcdefgh');
  assert.deepEqual(transfers, [0]);

  transfers.length = 0;
  const bad = weight('bad'), huge = weight('oversized'), model = weight('model'), draft = weight('draft');
  stage(bad, 'wrong size');
  stage(huge, 'oversized part', '.part');
  free = 0;
  await assert.rejects(get(bad), /GB free/);
  assert.equal(fs.readFileSync(target(bad), 'utf8'), 'wrong size');
  stage(bad, 'sameSize');
  await assert.rejects(get(bad), /GB free/);
  await assert.rejects(get(huge), /GB free/);
  free = 8;
  await assert.rejects(get([model, draft]), /GB free/);
  assert.equal(fs.existsSync(target(model)), false);
  const hub = { ...draft, layout: 'hub' };
  await assert.rejects(get([model, hub]), /GB free/);
  assert.deepEqual(transfers, []);
  secondDrive = true;
  await get([model, hub]);
  assert.equal(ready([model, hub]), true);
  assert.deepEqual(transfers, [0, 0]);
  assert.equal(weights.mounts({ weights: [hub, hub] }).length, 2); // one mount and the offline flag

  const resume = weight('resume');
  stage(resume, '12345', '.part');
  free = 3;
  await get(resume);
  assert.equal(transfers.at(-1), 5);
  assert.deepEqual(fs.readFileSync(target(resume)), bytes);
  free = 8;
  const small = weight('small');
  tree = [config];
  fs.mkdirSync(dir(small), { recursive: true });
  fs.writeFileSync(join(dir(small), config.path), 'abcdefgh');
  await get(small);
  assert.deepEqual(fs.readFileSync(join(dir(small), config.path)), bytes);
  tree = [];
  await assert.rejects(get(draft), /missing/);
  tree = [shard, shard];
  await assert.rejects(get(draft), /twice/);
  tree = [shard];
  await assert.rejects(get([draft, { ...draft, files: 'missing.bin' }]), /missing/);
  assert.equal(ready(draft), false);

  // The pending transfer reserves its disk. Other recipes sharing its weights
  // wait, while one that would oversubscribe free space fails before writing.
  transfers.length = 0;
  const same = weight('shared');
  let enter, finish;
  const started = new Promise((resolve) => { enter = resolve; });
  pause = () => new Promise((resolve) => { finish = resolve; enter(); });
  const first = get(same);
  await started;
  const duplicate = get([same, same]);
  const stop = new AbortController();
  const waiting = get(same, stop.signal);
  stop.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  await assert.rejects(get(draft), /GB free/);
  pause = null;
  finish();
  assert.deepEqual(await Promise.all([first, duplicate]), [true, false]);
  assert.deepEqual(transfers, [0]);
  assert.equal(await get(draft), true);
  assert.equal(await get(draft), false);
  const restarted = await import('../server/weights.js?restart');
  assert.equal(restarted.onDisk({ weights: [same, draft, small] }), true);
  fs.unlinkSync(target(draft));
  assert.equal(restarted.onDisk({ weights: draft }), false);
  console.log('Weight readiness, repair, resume, shared downloads and per-filesystem space checks passed');
} finally {
  fs.statfsSync = statfsSync;
  fs.statSync = statSync;
  syncBuiltinESMExports();
  globalThis.fetch = fetch;
  fs.rmSync(home, { recursive: true, force: true });
}
