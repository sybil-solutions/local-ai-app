// Optional, anonymous usage reporting. There is deliberately no installation id: every daily report has a fresh,
// one-time id used only to make a retry idempotent. Reports contain coarse product telemetry, never user content.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { at, config, readJson, saveConfig, writeJson } from './util.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const FILE = at('telemetry.json');
// Tests must never reach the real counter even if fuzzing happens to enable the setting.
const URL = process.env.LOCAL_AI_STAND_INS === '1'
  ? process.env.LOCAL_AI_USAGE_URL || 'http://127.0.0.1:1/v1/local-ai-app/report'
  : 'https://usage.sybilsolutions.ai/v1/local-ai-app/report';
const ACTIONS = ['started', 'failed', 'opened', 'downloaded'];
const ID = /^[0-9a-f]{32}$/;
const SYSTEMS = new Set(['darwin', 'linux', 'win32']);
const MAX = 1000000;
const zeros = () => Object.fromEntries(ACTIONS.map((k) => [k, 0]));
const fresh = () => ({ pending: null, spill: zeros(), launched: false, nextAt: 0, fails: 0, lastAccepted: null, lastError: null });
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? Math.min(MAX, v) : 0);
const counters = (raw) => Object.fromEntries(ACTIONS.map((k) => [k, count(raw?.[k])]));
const sum = (row) => ACTIONS.reduce((n, k) => n + row[k], 0);
const random = (max) => Math.floor(randomBytes(4).readUInt32BE(0) / 2 ** 32 * max);
const initialDelay = () => process.env.LOCAL_AI_STAND_INS === '1' && Number.isInteger(+process.env.LOCAL_AI_TELEMETRY_INITIAL_MS)
  ? Math.max(0, +process.env.LOCAL_AI_TELEMETRY_INITIAL_MS) : 20000 + random(100000);
const nextPending = (actions = zeros()) => ({ id: randomBytes(16).toString('hex'), tried: false, actions });

function clean(raw) {
  const out = fresh(), p = raw?.pending;
  out.launched = raw?.launched === true;
  out.nextAt = Number.isSafeInteger(raw?.nextAt) && raw.nextAt > 0 ? raw.nextAt : 0;
  out.fails = Math.min(20, count(raw?.fails));
  out.lastAccepted = typeof raw?.lastAccepted === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(raw.lastAccepted) ? raw.lastAccepted : null;
  out.lastError = typeof raw?.lastError === 'string' ? raw.lastError.slice(0, 80) : null;
  out.spill = counters(raw?.spill);
  if (p && ID.test(p.id)) out.pending = { id: p.id, tried: p.tried === true, actions: counters(p.actions) };
  return out;
}
let state = clean(readJson(FILE, {}));
let provider = () => ({ running: 0 }), timer = null, sending = null, request = null;
const save = () => writeJson(FILE, state);
export const blocked = () => process.env.DO_NOT_TRACK === '1';
export const enabled = () => config.usageReporting === true && !blocked();
export const view = () => ({ configured: config.usageReporting === true, enabled: enabled(), blocked: blocked(), lastAccepted: state.lastAccepted, lastError: state.lastError, pending: !!state.pending });

// Actions are counted only while reporting is enabled. Nothing from before opt-in is backfilled. Once a batch has
// been attempted its counts are frozen; new actions go to a later batch so a lost acknowledgement cannot lose work.
export function record(action) {
  if (!enabled() || !ACTIONS.includes(action)) return;
  if (action === 'started') state.launched = true;
  const row = state.pending?.tried ? state.spill : (state.pending ||= nextPending()).actions;
  if (row[action] < MAX) row[action]++;
  save();
}

function schedule(at) {
  clearTimeout(timer);
  timer = null;
  if (!enabled()) return;
  timer = setTimeout(() => { reportNow().catch(() => {}); }, Math.max(0, at - Date.now()));
  timer.unref();
}

export function configure(on) {
  if ((config.usageReporting === true) === (on === true)) return view(); // said again, not changed: the batch and its time stay
  config.usageReporting = on === true;
  saveConfig();
  clearTimeout(timer); timer = null;
  if (request) request.abort();
  state = fresh();
  if (enabled()) {
    state.nextAt = Date.now() + initialDelay();
    save();
    schedule(state.nextAt);
  } else save();
  return view();
}

export function start(nextProvider) {
  provider = nextProvider || provider;
  if (enabled()) {
    if (!state.nextAt) { state.nextAt = Date.now() + initialDelay(); save(); }
    schedule(state.nextAt);
  }
}

export function stop() {
  clearTimeout(timer); timer = null;
  if (request) request.abort();
}

// Exported for the integration test and for the app's own scheduler. False means not allowed, not due, or not accepted.
// A batch is saved as tried before the request, so a crash cannot turn the same actions into a different batch.
export function reportNow() {
  if (!enabled() || !SYSTEMS.has(process.platform)) return Promise.resolve(false);
  if (sending) return sending;
  const batch = state.pending ||= nextPending();
  batch.tried = true;
  const running = count(provider()?.running);
  if (running) state.launched = true;
  save(); // freeze the batch and the launched bit before transmitting anything
  const payload = {
    schema: 1, report: batch.id, version: VERSION, os: process.platform, running,
    launched: state.launched, actions: { ...batch.actions },
  };
  request = new AbortController();
  sending = (async () => {
    try {
      const res = await fetch(URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.any([request.signal, AbortSignal.timeout(10000)]) });
      if (res.status !== 204) throw new Error(`status ${res.status}`);
      // Turning reporting off aborts the request and clears state. An acknowledgement that races that is not a new
      // licence to schedule another report or to restore the batch that was just cleared locally.
      if (!enabled() || state.pending?.id !== batch.id) return true;
      state.pending = null;
      const spill = state.spill;
      state.spill = zeros();
      if (sum(spill)) state.pending = nextPending(spill);
      state.lastAccepted = new Date().toISOString();
      state.lastError = null;
      state.fails = 0;
      state.nextAt = Date.now() + 22 * 3600e3 + random(4 * 3600e3);
      save();
      schedule(state.nextAt);
      return true;
    } catch {
      if (enabled() && state.pending?.id === batch.id) {
        state.lastError = 'Report not accepted; will retry';
        // Asked again after a quarter of an hour, then twice as long each time, up to a day: a report the counter
        // will never take is not sent to it all day long.
        state.nextAt = Date.now() + Math.min(24 * 3600e3, 15 * 60e3 * 2 ** state.fails) + random(15 * 60e3);
        state.fails = Math.min(20, state.fails + 1);
        save();
        schedule(state.nextAt);
      }
      return false;
    } finally {
      sending = null; request = null;
    }
  })();
  return sending;
}
