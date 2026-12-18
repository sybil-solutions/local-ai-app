// Fixed stream times and replies. No real engine, GPU, requests or user files.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = process.env.LOCAL_AI_HOME = mkdtempSync(join(tmpdir(), 'local-ai-speed-'));
process.env.LOCAL_AI_REGISTRY = 'https://fixture.invalid/catalog';
const { fetch, performance } = globalThis;
const id = 'demo';
try {
  writeFileSync(join(home, 'speeds.json'), JSON.stringify({ demo: { c1: 999 } }));
  writeFileSync(join(home, 'loads.json'), '{"demo":111}');
  const { launchId, loadSeconds, measure, registrySweep, saveLoad, speedOf } = await import('../server/speed.js');
  const hash = '4c51637f9c03548592ba8de7fbff2ee0bcef025cc8e8ada1d27983ba0e57a596'; // Python lab.launch_hash on the Unicode setup below
  const source = { launch: { seqs: 8, image: 'fake', setup: '2 × GPU 🚦', ctx: 8192 },
    proof: [{ gates: 'load chat reasoning tools context speed', launch_sha256: hash, log: 'sha256:0123456789abcdef', sweep: 'sha256:' + 'c'.repeat(64) }],
    sweep: { schema: 'local-ai-registry/stream-sweep/1', launch_sha256: hash, proof_log: 'sha256:0123456789abcdef', sha256: 'c'.repeat(64),
      waves: 3, at: '2026-12-01T00:00:00Z', levels: [1, 2, 4, 8].map((c) => ({ concurrency: c, decode_tps: 20 * c, wall_tps: 18 * c, ttft_ms: 50 })) } };
  assert.deepEqual(registrySweep(source), { labWaves: 3, c1: 20, c2: 40, c4: 80, c8: 160, ttft: 0.05, at: source.sweep.at });
  for (const change of [
    (r) => { r.launch.ctx++; }, (r) => { r.proof[0].proxy = 'other'; }, (r) => { r.sweep.waves = 1; },
    (r) => { r.sweep.levels.pop(); }, (r) => { r.sweep.levels[0].decode_tps = Infinity; },
    (r) => { r.sweep.levels[0].concurrency = 2; }, (r) => { r.sweep.sha256 = 'f'.repeat(64); },
    (r) => { r.proof[0].log = 'sha256:0000000000000000'; }, (r) => { r.proof[0].gates = 'chat'; },
  ]) {
    const altered = structuredClone(source);
    change(altered);
    assert.equal(registrySweep(altered), null);
  }
  const { find, refresh } = await import('../server/recipes.js');
  const { runs } = await import('../server/runs.js');
  const { measureNow } = await import('../server/health.js');
  async function current(rev) {
    const launch = { image: 'demo', seqs: 2, weights: { revision: rev.repeat(40) } };
    globalThis.fetch = async () => Response.json({ cards: {}, recipes: { demo: { launch } } });
    await refresh();
    return launchId(find(id));
  }
  const launch = await current('a');
  assert.match(launch, /^[a-f0-9]{64}$/);
  assert.equal(launch, launchId({ notes: 'new', launch: { weights: find(id).launch.weights, seqs: 2, image: 'demo' } }));
  assert.notEqual(launch, launchId({ launch: { ...find(id).launch, args: ['--batch', '1'] } }));
  assert.equal(speedOf(id, launch), null);
  assert.equal(loadSeconds(id, launch), null);
  saveLoad(id, launch, 12);
  assert.equal(loadSeconds(id, launch), 12);

  // The fake operates in lockstep. Only the first answer of each group advances the clock.
  async function test(seqs, { fail, cancel, counts = true } = {}) {
    const controller = new AbortController();
    const levels = [];
    let level = 0, time = 1000, call = 0, active = 0, peak = 0;
    globalThis.performance = { now: () => time };
    globalThis.fetch = async (url, opts) => {
      assert.equal(url, 'https://fixture.invalid/v1/chat/completions');
      assert.equal(JSON.parse(opts.body).stream_options.include_usage, true);
      opts.signal.throwIfAborted();
      if (level === fail) return { ok: false, status: 503 };
      const span = ++call === 3 ? 500 : 1000;
      const lead = active++ === 0;
      peak = Math.max(peak, active);
      async function* body() {
        const part = (content, usage) => Buffer.from('data: ' + JSON.stringify({ choices: [{ delta: { content } }], usage }) + '\n');
        if (lead) time += 100;
        yield part('first');
        await Promise.resolve(); // let all concurrent readers timestamp their first token
        if (lead) time += span;
        yield part('last', counts ? { completion_tokens: 17 } : undefined);
        active--;
      }
      return { ok: true, body: body() };
    };
    const result = await measure({ id, launch, url: 'https://fixture.invalid', model: 'test', seqs, signal: controller.signal,
      onLevel(c) { level = c; levels.push(c); if (c === cancel) controller.abort(); } });
    assert.equal(active, 0);
    return { result, levels, peak, call };
  }
  const single = await test(1);
  assert.deepEqual(single.levels, [1]);
  assert.equal(single.call, 3);
  assert.equal(single.result.c2, undefined);
  const two = await test(3);
  assert.deepEqual(two.levels, [1, 2]);
  assert.equal(two.peak, 2);
  assert.equal(two.call, 7);
  assert.equal(two.result.c1, 24); // (16 + 32) / 2
  assert.equal(two.result.ttft, 0.1);
  assert.equal(two.result.c2, 32);
  assert.deepEqual(two.result.waves[1].map((w) => w.total), [16, 32]);
  const full = await test(16);
  assert.equal(full.call, 31);
  assert.deepEqual(full.levels, [1, 2, 4, 8]);
  assert.equal(full.peak, 8);
  assert.equal(full.result.c8, 128);
  assert.equal(full.result.exact, true);
  assert.equal((await test(1, { counts: false })).result.exact, false);
  const partial = await test(8, { fail: 4 });
  assert.deepEqual(partial.levels, [1, 2, 4]);
  assert.equal(partial.result.failedAt, 4);
  assert.equal(partial.result.c2, 32);
  assert.equal(partial.result.c4, undefined);
  await assert.rejects(test(8, { cancel: 2 }), { name: 'AbortError' });
  await assert.rejects(test(8, { fail: 1 }), /503/);
  assert.equal(speedOf(id, launch), partial.result);
  const saved = JSON.parse(readFileSync(join(home, 'speeds.json')));
  assert.equal(saved.demo.c1, 999); // old unbound history remains available for inspection
  assert.deepEqual(saved[JSON.stringify([id, launch, partial.result.suite])], partial.result);
  assert.equal(partial.result.warmups, 1);
  const restarted = await import('../server/speed.js?restart');
  assert.deepEqual(restarted.speedOf(id, launch), partial.result);

  const changed = await current('b');
  assert.notEqual(changed, launch);
  assert.equal(speedOf(id, changed), null);
  assert.equal(loadSeconds(id, changed), null);
  for (const old of [undefined, launch]) {
    runs.set(100, { id: 100, phase: 'ready', recipe: id, launchId: old });
    assert.throws(() => measureNow(100), { status: 409, message: /Restart/ });
  }
  console.log('Speed sweeps, cancellation, partial failures and launch identity passed');
} finally {
  globalThis.fetch = fetch;
  globalThis.performance = performance;
  rmSync(home, { recursive: true, force: true });
}
