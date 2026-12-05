#!/usr/bin/env node
// Privacy and delivery checks for anonymous usage reporting. The endpoint is a real local HTTP server, so these
// checks cover the actual fetch path and serialized reports, not just the counter functions.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = mkdtempSync(join(tmpdir(), 'local-ai-telemetry-'));
const calls = [];
let answer = 204, release = null;
const receiver = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  calls.push({ method: req.method, path: req.url, headers: req.headers, text: Buffer.concat(chunks).toString('utf8') });
  if (answer === 'hold') await new Promise((done) => { release = done; });
  res.writeHead(answer, answer === 204 ? {} : { 'content-type': 'application/json' });
  res.end(answer === 204 ? undefined : '{}');
});
await new Promise((done) => receiver.listen(0, '127.0.0.1', done));

process.env.LOCAL_AI_HOME = HOME;
process.env.LOCAL_AI_STAND_INS = '1';
process.env.LOCAL_AI_TELEMETRY_INITIAL_MS = '3600000'; // drive delivery explicitly below; no timer races
process.env.LOCAL_AI_USAGE_URL = `http://127.0.0.1:${receiver.address().port}/v1/local-ai-app/report`;
const { config } = await import(pathToFileURL(join(ROOT, 'server', 'util.js')).href);
const telemetry = await import(pathToFileURL(join(ROOT, 'server', 'telemetry.js')).href);
telemetry.start(() => ({ running: 2 }));

try {
  assert.equal(config.usageReporting, undefined);
  assert.equal(telemetry.view().enabled, false);
  telemetry.record('started');
  assert.equal(await telemetry.reportNow(), false);
  assert.equal(calls.length, 0, 'default-off records and sends nothing');

  telemetry.configure(true);
  telemetry.record('started');
  telemetry.record('opened');
  telemetry.record('downloaded');
  assert.equal(await telemetry.reportNow(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].path, '/v1/local-ai-app/report');
  assert.equal(calls[0].headers.authorization, undefined);
  const first = JSON.parse(calls[0].text);
  assert.deepEqual(Object.keys(first).sort(), ['actions', 'launched', 'os', 'report', 'running', 'schema', 'version']);
  assert.deepEqual(Object.keys(first.actions).sort(), ['downloaded', 'failed', 'opened', 'started']);
  assert.match(first.report, /^[0-9a-f]{32}$/);
  assert.equal(first.schema, 1);
  assert.equal(first.running, 2);
  assert.equal(first.launched, true);
  assert.deepEqual(first.actions, { started: 1, failed: 0, opened: 1, downloaded: 1 });
  for (const forbidden of ['install', 'machine', 'hostname', 'model', 'agent', 'folder', 'hardware', 'gpu', 'prompt', 'token', 'tailscale']) {
    assert.equal(forbidden in first, false, `${forbidden} is not a report field`);
  }

  // A failed delivery freezes that one-time batch. New activity goes to a spill batch and is never added to a retry.
  answer = 500;
  telemetry.record('failed');
  assert.equal(await telemetry.reportNow(), false);
  assert.equal(calls.length, 2);
  const attempted = JSON.parse(calls[1].text);
  telemetry.record('opened');
  answer = 204;
  assert.equal(await telemetry.reportNow(), true);
  assert.equal(calls.length, 3);
  const retry = JSON.parse(calls[2].text);
  assert.equal(retry.report, attempted.report, 'a retry keeps its one-time id');
  assert.deepEqual(retry.actions, attempted.actions, 'a retry is byte-for-byte the same stored counter batch');
  assert.equal(retry.actions.opened, 0, 'activity after the first attempt does not leak into the retry');
  assert.equal(await telemetry.reportNow(), true);
  assert.equal(calls.length, 4);
  const next = JSON.parse(calls[3].text);
  assert.notEqual(next.report, retry.report, 'separate reports have no reusable installation id');
  assert.equal(next.actions.opened, 1, 'spill activity is delivered in the next report');
  assert.equal(next.actions.failed, 0);

  telemetry.configure(false);
  const afterOff = calls.length;
  telemetry.record('started');
  assert.equal(await telemetry.reportNow(), false);
  assert.equal(calls.length, afterOff, 'opting out sends nothing');
  const stored = JSON.parse(readFileSync(join(HOME, 'telemetry.json'), 'utf8'));
  assert.equal(stored.pending, null);
  assert.equal(stored.launched, false);
  assert.equal(config.usageReporting, false);

  // Opting out is stronger than merely declining future scheduled work: it aborts a request already on the wire.
  telemetry.configure(true);
  answer = 'hold';
  const attemptedWire = telemetry.reportNow(), beforeWire = calls.length;
  for (let i = 0; i < 200 && calls.length === beforeWire; i++) await new Promise((done) => setTimeout(done, 10));
  assert.equal(calls.length, beforeWire + 1);
  telemetry.configure(false);
  assert.equal(await attemptedWire, false, 'the in-flight request was aborted');
  answer = 204; release();
  await new Promise((done) => setTimeout(done, 20));
  assert.equal(calls.length, beforeWire + 1, 'no post-opt-out retry was scheduled');
  const afterAbort = calls.length;

  process.env.DO_NOT_TRACK = '1';
  telemetry.configure(true);
  assert.equal(telemetry.view().enabled, false);
  assert.equal(telemetry.view().blocked, true);
  telemetry.record('started');
  assert.equal(await telemetry.reportNow(), false);
  assert.equal(calls.length, afterAbort, 'DO_NOT_TRACK prevents every request');
  process.env.DO_NOT_TRACK = '0';
  telemetry.configure(false);

  console.log('telemetry privacy and delivery checks passed');
} finally {
  telemetry.stop();
  await new Promise((done) => receiver.close(done));
  rmSync(HOME, { recursive: true, force: true });
}
