import { createHash } from 'node:crypto';
import { at, event, own, readJson, stable, together, writeJson } from './util.js';

const speedsFile = at('speeds.json');
const loadsFile = at('loads.json');
const speeds = Object.assign(Object.create(null), readJson(speedsFile, {}));
const loads = Object.assign(Object.create(null), readJson(loadsFile, {}));
const LEVELS = [1, 2, 4, 8];
const WAVES = 2;
const SUITE = 'local-ai/stream/2';

// Recipe names survive engine and weight changes. Bind observations to the
// launch that ran, even when a refresh happens during startup or measurement.
const ids = new WeakMap();
export function launchId(recipe) {
  if (!recipe?.launch) return null;
  if (!ids.has(recipe)) {
    const key = stable([recipe.card, recipe.model, recipe.engine, recipe.weights, recipe.launch]);
    ids.set(recipe, createHash('sha256').update(key).digest('hex'));
  }
  return ids.get(recipe);
}
// A new launch never overwrites an older launch's measurements.
const speedKey = (id, launch) => JSON.stringify([id, launch, SUITE]);
export function speedOf(id, launch) {
  const hit = own(speeds, speedKey(id, launch));
  return launch && hit?.launch === launch && hit.suite === SUITE ? hit : null;
}

// A registry sweep has its own prompt, repetitions and identity. Never persist
// it as a local test or fill gaps in a partially completed local measurement.
export function registrySweep(recipe) {
  const sweep = recipe?.sweep, proof = recipe?.proof?.[0], launch = recipe?.launch;
  if (!launch || !proof || sweep?.schema !== 'local-ai-registry/stream-sweep/1' ||
      proof.legacy || proof.reported || proof.proxy || proof.failed || proof.withdrawn ||
      proof.gates !== 'load chat reasoning tools context speed' ||
      !/^[a-f0-9]{64}$/.test(sweep.sha256) || proof.sweep !== `sha256:${sweep.sha256}` ||
      !/^sha256:[a-f0-9]{16}$/.test(proof.log) || sweep.proof_log !== proof.log ||
      !Number.isInteger(sweep.waves) || sweep.waves < 3 || sweep.waves > 10 || !Array.isArray(sweep.levels)) return null;
  // Match lab.launch_hash, which escapes non-ASCII UTF-16 code units in sorted JSON.
  const text = stable(launch).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  if (sweep.launch_sha256 !== proof.launch_sha256 || proof.launch_sha256 !== createHash('sha256').update(text).digest('hex')) return null;
  const levels = LEVELS.filter((c) => c <= (launch.seqs ?? 1));
  if (!levels.length || levels.length !== sweep.levels.length) return null;
  const result = { labWaves: sweep.waves, at: sweep.at };
  for (const [i, level] of levels.entries()) {
    const row = sweep.levels[i];
    if (row?.concurrency !== level || !Number.isFinite(row.decode_tps) || row.decode_tps <= 0 ||
        !Number.isFinite(row.wall_tps) || row.wall_tps <= 0 || !Number.isFinite(row.ttft_ms) || row.ttft_ms < 0) return null;
    result[`c${level}`] = row.decode_tps;
    if (level === 1) result.ttft = row.ttft_ms / 1000;
  }
  return result;
}

export const loadSeconds = (id, launch) => launch && own(loads, id)?.launch === launch ? loads[id].seconds : null;
export function saveLoad(id, launch, seconds) {
  if (!launch) return;
  loads[id] = { launch, seconds };
  try { writeJson(loadsFile, loads); }
  catch (e) { event('warn', 'load.save.failed', { id, error: e.message }); }
}

function median(list) {
  const sorted = [...list].sort((a, b) => a - b), mid = Math.floor(sorted.length / 2);
  return list.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// One streamed answer: when its first and last token arrived, and how many the engine says it wrote. The request
// asks for a short story and lets the model end it by itself: no limit is put on the answer's length.
async function answer(url, model, signal) {
  const started = performance.now();
  const res = await fetch(`${url}/v1/chat/completions`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer local' }, signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
    body: JSON.stringify({ model, stream: true, stream_options: { include_usage: true }, temperature: 0.7,
      messages: [{ role: 'user', content: `[${Math.random().toString(36).slice(2)}] Write a story of about 200 words about a lighthouse keeper.` }] }),
  });
  if (!res.ok) throw new Error(`engine answered ${res.status}`);
  let first = 0, last = 0, chunks = 0, reported = null, tail = '';
  const decoder = new TextDecoder();
  for await (const part of res.body) {
    const lines = (tail + decoder.decode(part, { stream: true })).split('\n');
    tail = lines.pop();
    const now = performance.now();
    for (const line of lines) {
      if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
      let data;
      try { data = JSON.parse(line.slice(5)); } catch { continue; }
      if (Number.isSafeInteger(data.usage?.completion_tokens) && data.usage.completion_tokens > 0) reported = data.usage.completion_tokens;
      const delta = data.choices?.[0]?.delta;
      if (delta && (delta.content || delta.reasoning_content || delta.reasoning)) { first ||= now; last = now; chunks++; }
    }
  }
  if (!first || last === first) throw new Error('engine wrote nothing to time');
  return { started, first, last, tokens: reported ?? chunks, exact: reported !== null };
}

// C is the total tokens a second across C requests at once, timed from the first token to the last.
async function wave(url, model, c, signal) {
  const all = await together(signal, Array.from({ length: c }, () => (either) => answer(url, model, either)));
  const seconds = (Math.max(...all.map((a) => a.last)) - Math.min(...all.map((a) => a.first))) / 1000;
  const tokens = all.reduce((n, a) => n + a.tokens - 1, 0);
  if (tokens <= 0 || seconds <= 0) throw new Error('engine returned no measurable tokens');
  return { tokens, seconds, total: tokens / seconds, ttft: median(all.map((a) => a.first - a.started)) / 1000, exact: all.every((a) => a.exact) };
}

export async function measure({ id, launch, url, model, seqs, signal, onLevel }) {
  await answer(url, model, signal); // the first answer after a load is always slow, so it does not count
  const result = { suite: SUITE, launch, warmups: 1, at: new Date().toISOString(), exact: true, waves: {} };
  for (const c of LEVELS.filter((level) => level <= Math.max(1, seqs || 1))) {
    onLevel(c);
    const waves = [];
    try {
      for (let i = 0; i < WAVES; i++) waves.push(await wave(url, model, c, signal));
    } catch (e) {
      if (signal.aborted || c === 1) throw e;
      result.failedAt = c;
      event('warn', 'speed.incomplete', { id, concurrency: c, error: e.message });
      break;
    }
    result.waves[c] = waves;
    result[`c${c}`] = Math.round(median(waves.map((w) => w.total)) * 10) / 10;
    if (c === 1) result.ttft = Math.round(median(waves.map((w) => w.ttft)) * 100) / 100;
    result.exact &&= waves.every((w) => w.exact);
  }
  signal.throwIfAborted();
  if (launch) {
    const key = speedKey(id, launch);
    writeJson(speedsFile, { ...speeds, [key]: result });
    speeds[key] = result;
  }
  event('info', 'speed.measured', { id, launch, c1: result.c1, c2: result.c2, c4: result.c4, c8: result.c8 });
  return result;
}
