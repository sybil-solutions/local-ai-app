// Model weights: downloaded from Hugging Face, resumable, checked against their checksums, and mounted read-only into engines.
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Worker } from 'node:worker_threads';
import { setTimeout as delay } from 'node:timers/promises';
import { at, event, own, readJson, together, writeJson } from './util.js';

// LOCAL_AI_MODELS may name several folders. Downloads go to the first; the others hold weights you already have and
// are only ever read (see `matches`).
const [MODELS = at('models'), ...LOOK] = (process.env.LOCAL_AI_MODELS || '').split(delimiter).filter(Boolean);
const HF_HOME = process.env.HF_HOME || join(homedir(), '.cache/huggingface');
const HF = process.env.HF_ENDPOINT || 'https://huggingface.co';
const tokenFile = join(HF_HOME, 'token');
const hfToken = () => process.env.HF_TOKEN || (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : '');
const hfHeaders = () => (hfToken() ? { authorization: `Bearer ${hfToken()}` } : {});
export const tokenHint = () => (hfToken() ? hfToken().slice(-4) : null);
export function saveToken(token) {
  mkdirSync(HF_HOME, { recursive: true });
  writeFileSync(tokenFile, String(token || '').trim(), { mode: 0o600 });
}

// A file's name in a listing from the network must be a plain path inside the repo (a/b/c.bin). Anything else could
// be written wherever this user can write, so one such name refuses the whole download.
export const safeName = (path) => typeof path === 'string' && /^[\w.@+-]+(\/[\w.@+-]+)*$/.test(path) && !path.split('/').some((part) => part === '..' || part === '.');

async function hfFiles(repo, revision, signal) {
  const files = [], pages = new Set(), names = new Set();
  let url = `${HF}/api/models/${repo}/tree/${revision}?recursive=true`;
  while (url) {
    if (pages.has(url)) throw new Error(`${repo} repeated a file listing page`);
    pages.add(url);
    const res = await fetch(url, { headers: hfHeaders(), signal });
    if (res.status === 401 || res.status === 403) throw new Error(`${repo} is gated: add a token to ${join(HF_HOME, 'token')}`);
    if (!res.ok) throw new Error(`Hugging Face answered ${res.status} for ${repo}`);
    for (const f of (await res.json()).filter((x) => x.type === 'file')) {
      if (!safeName(f.path) || !Number.isSafeInteger(f.size) || f.size < 0) throw new Error(`${repo} lists an invalid file, so nothing was downloaded`);
      if (names.has(f.path)) throw new Error(`${repo} lists ${f.path} twice`);
      names.add(f.path);
      files.push(f);
    }
    // The next page is asked for with the token, so it must be on the same server as this one.
    const next = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get('link') || '')?.[1];
    url = next && new URL(next, url).origin === new URL(HF).origin ? new URL(next, url).href : null;
    if (next && !url) throw new Error(`${repo}: the file list continues on another server, so nothing was downloaded`);
  }
  return files;
}

// A file's checksum, worked out on a thread of its own: weights are hundreds of gigabytes, several files are read at
// once, and the app goes on answering meanwhile. `start` is hashed in front of the file (git's header for a blob);
// `onBytes` hears each piece read.
const HASHER = `const { parentPort, workerData: d } = require('node:worker_threads'), { createHash } = require('node:crypto'), { openSync, readSync, closeSync } = require('node:fs');
const hash = createHash(d.kind).update(d.start), piece = Buffer.allocUnsafe(1 << 23), fd = openSync(d.file, 'r');
for (let n; (n = readSync(fd, piece, 0, piece.length, null)) > 0;) { hash.update(n === piece.length ? piece : piece.subarray(0, n)); parentPort.postMessage(n); }
closeSync(fd);
parentPort.postMessage(hash.digest('hex'));`;
const digest = (file, signal, { kind = 'sha256', start = '', onBytes } = {}) => new Promise((done, failed) => {
  if (signal?.aborted) { failed(signal.reason); return; }
  const worker = new Worker(HASHER, { eval: true, workerData: { file, kind, start } }), stop = () => { worker.terminate(); failed(signal.reason); };
  signal?.addEventListener('abort', stop, { once: true });
  worker.on('message', (m) => (typeof m === 'number' ? onBytes?.(m) : done(m)));
  worker.on('error', failed);
  worker.on('exit', () => { signal?.removeEventListener('abort', stop); failed(new Error(`Could not read ${file}`)); }); // a no-op once it has answered
});

// Check both Git LFS objects and ordinary files such as tokenizer and configuration JSON.
const info = (file) => statSync(file, { throwIfNoEntry: false });
async function matches(path, file, signal, onBytes) {
  const st = info(path);
  if (!st?.isFile() || st.size !== file.size) return false;
  const options = file.lfs ? { onBytes } : { kind: 'sha1', start: `blob ${file.size}\0`, onBytes };
  return await digest(path, signal, options) === (file.lfs?.oid || file.oid);
}

async function fetchFile(repo, revision, file, dest, onBytes, signal) {
  const target = join(dest, file.path);
  if (!target.startsWith(`${dest}${sep}`)) throw new Error(`${file.path} would be written outside ${dest}`); // checked when listed; checked again where it is written
  mkdirSync(dirname(target), { recursive: true });
  const part = `${target}.part`;
  for (let attempt = 1; ; attempt++) {
    try {
      signal.throwIfAborted();
      const partial = info(part)?.size || 0;
      const have = partial <= file.size ? partial : 0;
      onBytes(0);
      if (have < file.size) {
        const res = await fetch(`${HF}/${repo}/resolve/${revision}/${file.path}`, { headers: { ...hfHeaders(), range: `bytes=${have}-` }, signal });
        if (![200, 206].includes(res.status)) throw new Error(`download answered ${res.status}`);
        const resume = res.status === 206;
        if (resume) onBytes(have);
        let received = resume ? have : 0;
        const count = new Transform({ transform(chunk, _, next) {
          received += chunk.length;
          if (received > file.size) return next(new Error(`${file.path} exceeds its listed size`));
          onBytes(chunk.length); next(null, chunk);
        } });
        await pipeline(Readable.fromWeb(res.body), count, createWriteStream(part, { flags: resume ? 'a' : 'w' }), { signal });
      } else {
        onBytes(have);
        if (!existsSync(part)) writeFileSync(part, '');
      }
      if (!(await matches(part, file, signal))) { writeFileSync(part, ''); throw new Error(`${file.path} failed its checksum`); }
      signal.throwIfAborted();
      return renameSync(part, target);
    } catch (e) {
      if (signal.aborted || ['ENOSPC', 'EACCES', 'EROFS'].includes(e.code) || attempt >= 4) throw e;
      event('warn', 'download.retry', { file: file.path, attempt, error: e.message });
      await delay(2000 * attempt, undefined, { signal });
    }
  }
}

const size = (n, scale) => (scale >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.round(n / 1e6)} MB`);
const weightsOf = (launch) => [].concat(launch.weights || []).filter(Boolean);
const weightDir = (w) => (w.layout === 'hub' ? join(HF_HOME, 'hub', `models--${w.repo.replace('/', '--')}`, 'snapshots', w.revision) : join(MODELS, `${w.repo.split('/').pop()}-${w.revision.slice(0, 8)}`));
const weightMount = (w) => (w.path ? `${w.path}:${w.at}:ro` : w.layout === 'hub' ? `${join(HF_HOME, 'hub')}:${w.at}/hub:ro` : `${dirOf(w)}:${w.at}:ro`);

// A timestamp or folder name cannot prove that all shards still exist. Save each
// verified file's identity so state refreshes only need metadata, even offline.
const foundFile = at('found.json'), found = Object.assign(Object.create(null), readJson(foundFile, {}));
const keyOf = (w) => `${w.repo}@${w.revision}${w.files ? `#${w.files}` : ''}${w.layout === 'hub' ? ':hub' : ''}`;
const candidates = (w) => w.layout === 'hub' ? [] : LOOK.map((dir) => join(dir, w.repo.split('/').pop()));
function stamp(path) {
  const s = statSync(path, { bigint: true, throwIfNoEntry: false });
  return s?.isFile() ? [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':') : null;
}
function foundAt(w) {
  const hit = own(found, keyOf(w));
  if (!Array.isArray(hit?.files) || !hit.files.length || (hit.path !== weightDir(w) && !candidates(w).includes(hit.path))) return null;
  try {
    return hit.files.every(([file, mark]) => mark && safeName(file) && mark === stamp(join(hit.path, file))) ? hit.path : null;
  } catch { return null; } // an unavailable mount or invalid old receipt
}
function remember(w, path, files) {
  const verified = files.map((f) => {
    const current = stamp(join(path, f.path));
    if (!current || current !== f.checked) throw new Error(`${f.path} changed during verification`);
    return [f.path, current];
  });
  const key = keyOf(w), receipt = { path, at: new Date().toISOString(), files: verified };
  writeJson(foundFile, { ...found, [key]: receipt });
  found[key] = receipt;
}

export const dirOf = (w) => w.path || foundAt(w) || weightDir(w);
export const mounts = (launch) => [...new Set(weightsOf(launch).map((w) => `--volume=${weightMount(w)}`)), ...(weightsOf(launch).some((w) => w.layout === 'hub') ? ['--env=HF_HUB_OFFLINE=1'] : [])];
export function pathProblem(launch) {
  const missing = weightsOf(launch).find((w) => w.path && !existsSync(w.path));
  return missing ? `Weights folder ${missing.path} does not exist. Restore it or edit the recipe’s path` : null;
}
// Share metadata lookups between recipes for the same weights in one snapshot.
export function readiness(launch, cache = new Map()) {
  let check = false;
  for (const w of weightsOf(launch)) {
    if (w.path) {
      if (!existsSync(w.path)) return { ready: false, check: false };
      continue;
    }
    const key = keyOf(w);
    if (!cache.has(key)) cache.set(key, foundAt(w) ? 'ready' : [weightDir(w), ...candidates(w)].some(existsSync) ? 'check' : 'absent');
    if (cache.get(key) === 'absent') return { ready: false, check: false };
    if (cache.get(key) === 'check') check = true;
  }
  return { ready: !check, check };
}
export const onDisk = (launch) => readiness(launch).ready;

// A plan lists every required file before a single transfer starts.
async function wanted(w, signal) {
  const only = new Set(String(w.files || '').split(',').filter(Boolean));
  const files = (await hfFiles(w.repo, w.revision, signal)).filter((f) => !only.size || only.has(f.path));
  if (!files.length || (only.size && files.length !== only.size)) throw new Error(`${w.repo} is missing some recipe files`);
  for (const f of files) {
    if (!(f.lfs ? /^[a-f0-9]{64}$/.test(f.lfs.oid) : /^[a-f0-9]{40}$/.test(f.oid))) throw new Error(`${w.repo} has no checksum for ${f.path}`);
  }
  return files;
}

async function checkFolder(dir, files, signal, report) {
  const total = files.reduce((n, f) => n + f.size, 0), pending = [...files];
  let done = 0, told = 0;
  const onBytes = (n) => {
    done += n;
    if (Date.now() - told < 250) return;
    told = Date.now();
    report({ detail: `Checking ${dir}: ${size(done, total)} of ${size(total, total)}`, progress: total ? Math.min(1, done / total) : 1 });
  };
  await together(signal, Array.from({ length: 4 }, () => async (either) => {
    for (let f = pending.shift(); f; f = pending.shift()) {
      either.throwIfAborted();
      const path = join(dir, f.path), before = stamp(path);
      f.checked = before && await matches(path, f, either, onBytes) && before === stamp(path) ? before : null;
    }
  }));
  return files.find((f) => !f.checked);
}

async function plan(w, signal, report) {
  report({ phase: 'weights', detail: `Listing ${w.repo}`, progress: 0 });
  const files = await wanted(w, signal);
  for (const dir of candidates(w)) {
    if (!info(dir)?.isDirectory()) continue;
    const different = await checkFolder(dir, files, signal, report);
    if (!different) {
      remember(w, dir, files);
      event('info', 'weights.found', { repo: w.repo, folder: dir, files: files.length });
      return null;
    }
    event('warn', 'weights.differ', { repo: w.repo, folder: dir, file: different.path });
  }
  const dest = weightDir(w);
  mkdirSync(dest, { recursive: true });
  await checkFolder(dest, files, signal, report);
  return { w, dest, files };
}

// One reservation per filesystem, including model and draft repositories and
// the Hugging Face hub if it shares that disk. Only usable partials count.
const reserved = new Map(), busy = new Map();
async function transfers(plans, signal) {
  const targets = new Map(), disks = new Map();
  for (const { w, dest, files } of plans) {
    const dev = statSync(dest).dev;
    if (!disks.has(dev)) disks.set(dev, { dev, dest, needed: 0 });
    const disk = disks.get(dev);
    for (const f of files) {
      const path = join(dest, f.path), prior = targets.get(path);
      if (prior) {
        if (prior.w.repo !== w.repo || prior.w.revision !== w.revision) throw new Error(`Two different weights use ${path}`);
        prior.copies.push(f);
        continue;
      }
      const job = { w, dest, file: f, copies: [f] };
      targets.set(path, job);
      if (f.checked) continue;
      const part = path + '.part', bytes = info(part)?.size || 0;
      const usable = bytes < f.size || (bytes === f.size && await matches(part, f, signal));
      disk.needed += f.size - (usable ? bytes : 0);
    }
  }
  for (const path of targets.keys()) if (targets.has(path + '.part')) throw new Error(`A partial download would overwrite ${path}.part`);
  for (const { dev, dest, needed } of disks.values()) {
    const space = statfsSync(dest);
    const free = Math.max(0, space.bavail * space.bsize - (reserved.get(dev) || 0));
    if (free < needed) throw new Error(`Needs ${(needed / 1e9).toFixed(2)} GB free in ${dest}. Only ${(free / 1e9).toFixed(2)} GB available`);
  }
  for (const { dev, needed } of disks.values()) reserved.set(dev, (reserved.get(dev) || 0) + needed);
  return {
    jobs: [...targets.values()].filter((job) => !job.file.checked),
    release() {
      for (const { dev, needed } of disks.values()) {
        const left = reserved.get(dev) - needed;
        if (left) reserved.set(dev, left);
        else reserved.delete(dev);
      }
    },
  };
}

async function fetchAll(jobs, signal, report) {
  const total = jobs.reduce((n, job) => n + job.file.size, 0), pending = [...jobs];
  let told = 0, done = 0;
  await together(signal, Array.from({ length: 4 }, () => async (either) => {
    for (let job = pending.shift(); job; job = pending.shift()) {
      const { w, file, dest, copies } = job;
      let bytes = 0;
      const onBytes = (n) => {
        if (n === 0) { done -= bytes; bytes = 0; }
        else { done += n; bytes += n; }
        if (Date.now() - told < 250 && done < total) return;
        told = Date.now();
        report({ detail: `${size(done, total)} of ${size(total, total)}`, progress: total ? Math.min(1, done / total) : 1 });
      };
      await fetchFile(w.repo, w.revision, file, dest, onBytes, either);
      const mark = stamp(join(dest, file.path));
      for (const copy of copies) copy.checked = mark;
    }
  }));
}

// Claim all folders together so launches sharing weights in opposite order cannot deadlock.
export async function download(launch, signal, report) {
  const why = pathProblem(launch);
  if (why) throw new Error(why);
  const items = new Map(weightsOf(launch).filter((w) => !w.path).map((w) => [keyOf(w), w]));
  const dirs = [...new Set([...items.values()].map(weightDir))];
  signal.throwIfAborted();
  for (let lock; (lock = dirs.map((d) => busy.get(d)).find(Boolean)); ) {
    report({ phase: 'weights', detail: 'Waiting for another download of these weights', progress: null });
    await new Promise((resolve, reject) => {
      const cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
      lock.then(() => { signal.removeEventListener('abort', cancel); resolve(); });
    });
    signal.throwIfAborted();
  }
  let unlock;
  const lock = new Promise((resolve) => { unlock = resolve; });
  for (const d of dirs) busy.set(d, lock);
  try {
    const plans = [];
    for (const w of items.values()) {
      if (foundAt(w)) continue;
      const entry = await plan(w, signal, report);
      if (entry) plans.push(entry);
    }
    const batch = await transfers(plans, signal);
    try {
      await fetchAll(batch.jobs, signal, report);
      signal.throwIfAborted();
      for (const { w, dest, files } of plans) remember(w, dest, files);
      return batch.jobs.length > 0;
    } finally { batch.release(); }
  } finally {
    for (const d of dirs) busy.delete(d);
    unlock();
  }
}
