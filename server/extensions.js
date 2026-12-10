// Extensions: what Local AI can do beyond text models, added one at a time. An extension is a folder of a manifest
// (extension.json) and a few files of the page. It brings no code for this server. What it may do here is what its
// manifest asks for from the services below, and nothing else:
//   runs      start and stop models of its kinds
//   engine    ask the running model of its kind for something, on the routes it names
//   library   keep what was made, on this machine, up to a size
//   usage     count what was made, by day
//   settings  a few settings of its own
// Which extensions exist is a list inside the app (extensions.lock.json): each one's version, and the size and
// SHA-256 of each of its files, as they were when they were read through and this version of the app was released. A
// file is used only when it is exactly the file the list names. So an extension is trusted as far as the app that
// names it and no further, wherever its files were fetched from; a changed extension takes a new release of the app.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import * as engine from './engine.js';
import { find, kindOf } from './recipes.js';
import * as release from './release.js';
import { at, config, event, fail, imageType, own, PAYLOAD, readJson, saveConfig, writeJson } from './util.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCK = JSON.parse(readFileSync(join(HERE, 'extensions.lock.json'), 'utf8'));
const APP = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8')).version;
// A copy of the app that is its repository has the extensions' files beside it, and takes them from there (they are
// checked against the list all the same). Every other copy downloads them from the app's own release.
const SOURCE = join(PAYLOAD, 'extensions');
const SERVICES = ['runs', 'engine', 'library', 'usage', 'settings'];
const TYPES = { js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json' };
const FILE = /^[a-z][a-z0-9-]{0,40}\.(js|css|svg|json)$/, ID = /^[a-z][a-z0-9-]{1,30}$/, KIND = /^[a-z]{2,20}$/, ROUTE = /^\/v1\/[a-z]+(\/[a-z]+){0,3}$/;
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const text = (v, max) => (typeof v === 'string' && v.length <= max && ![...v].some((c) => c.charCodeAt(0) < 32) ? v : null);

let notify = () => {};
export const onChange = (fn) => { notify = fn; };

// A manifest, read strictly: anything that is not what this app knows how to use is a reason not to add it. Its
// words are only ever shown as text.
function manifestOf(id, lock, data) {
  const m = JSON.parse(data.toString('utf8')), bad = (why) => { throw new Error(`Its manifest ${why}`); };
  if (m?.schema !== 1 || m.kit !== 1) bad('is for another version of Local AI');
  if (m.id !== id || m.version !== lock.version) bad('is not the one this version of Local AI names');
  const name = text(m.name, 40) || bad('has no name'), line = text(m.line, 120) || '';
  const kinds = Array.isArray(m.kinds) && m.kinds.length <= 4 && m.kinds.every((k) => typeof k === 'string' && KIND.test(k) && k !== 'text') ? m.kinds : bad('names a kind of model this app can’t give it');
  const uses = Array.isArray(m.uses) && m.uses.every((u) => SERVICES.includes(u)) ? m.uses : bad('asks for something this app does not give');
  const file = (f, end) => (typeof f === 'string' && f.endsWith(end) && own(lock.files, f) ? f : bad(`names a file (${String(f).slice(0, 40)}) that is not one of its own`));
  const pages = Array.isArray(m.pages) && m.pages.length <= 4 ? m.pages.map((p) => ({
    id: typeof p?.id === 'string' && ID.test(p.id) ? p.id : bad('has a page without an id'), label: text(p.label, 24) || bad('has a page without a name'),
    module: file(p.module, '.js'), style: p.style === undefined ? null : file(p.style, '.css'), nav: p.nav === true,
  })) : bad('has too many pages');
  const routes = m.engine === undefined ? [] : Array.isArray(m.engine?.routes) && m.engine.routes.length <= 8 && m.engine.routes.every((r) => typeof r === 'string' && ROUTE.test(r)) ? m.engine.routes : bad('names an engine route this app will not pass on');
  const limitGb = m.library === undefined ? 20 : Number.isFinite(m.library?.limitGb) && m.library.limitGb > 0 && m.library.limitGb <= 500 ? m.library.limitGb : bad('asks for a library of no size');
  const opens = (p) => (pages.some((x) => x.id === p) ? p : bad('opens a page it does not have'));
  return {
    id, version: lock.version, name, line, kinds, uses, pages, routes, limitGb,
    usage: m.usage ? { unit: text(m.usage.unit, 16) || bad('counts in no unit'), label: text(m.usage.label, 24) || name } : null,
    home: m.home ? { button: text(m.home.button, 24) || bad('has a Home button without a name'), opens: opens(m.home.opens) } : null,
    panel: m.panel ? { button: text(m.panel.button, 24) || name, opens: opens(m.panel.opens) } : null,
  };
}

// The extensions that are added, each with its manifest and its files held in memory as they were when checked. A
// file changed on disk afterwards is not what is served.
const added = new Map();
function load(id, dir) {
  const lock = own(LOCK, id) || fail(404, 'No such extension'), files = new Map();
  for (const [name, want] of Object.entries(lock.files)) {
    if (!FILE.test(name)) throw new Error(`${name} is not a file an extension may have`);
    const data = readFileSync(join(dir, name));
    if (data.length !== want.size || sha256(data) !== want.sha256) throw new Error(`${name} is not the file this version of Local AI names`);
    files.set(name, { data, type: TYPES[name.split('.').pop()], tag: `"${want.sha256.slice(0, 16)}"` });
  }
  return { ...manifestOf(id, lock, files.get('extension.json')?.data || fail(500, 'It has no manifest')), files };
}
// At start: what was added before is read again and checked again. One whose files no longer match (the app was
// updated and names a newer version, or a file was changed) is fetched again in the background.
export function start() {
  for (const id of Object.keys(config.extensions || {})) {
    if (!own(LOCK, id)) continue; // one this version of the app no longer has: its page is gone, what it made is kept
    try { added.set(id, load(id, at('extensions', id))); } catch (e) {
      event('warn', 'extension.stale', { id, error: e.message });
      add(id).catch((err) => event('error', 'extension.failed', { id, error: err.message }));
    }
  }
}

const jobs = new Map(); // id of the extension being fetched -> true
export async function add(id) {
  const lock = own(LOCK, id) || fail(404, 'No such extension');
  if (jobs.has(id)) fail(409, `${lock.name} is already being added`);
  jobs.set(id, true); notify();
  const dir = at('extensions', id), fresh = `${dir}.new`;
  try {
    rmSync(fresh, { recursive: true, force: true });
    mkdirSync(fresh, { recursive: true, mode: 0o700 });
    for (const [name, want] of Object.entries(lock.files)) {
      if (!FILE.test(name)) throw new Error(`${name} is not a file an extension may have`);
      const here = join(SOURCE, id, name), asset = `ext-${id}-${name}`;
      const from = existsSync(here) ? here : await release.download({ version: APP, files: { [asset]: want } }, asset);
      const data = readFileSync(from);
      if (data.length !== want.size || sha256(data) !== want.sha256) throw new Error(`${name} is not the file this version of Local AI names, so ${lock.name} was not added`);
      writeFileSync(join(fresh, name), data, { mode: 0o600 });
    }
    const ext = load(id, fresh);
    rmSync(dir, { recursive: true, force: true });
    renameSync(fresh, dir);
    added.set(id, ext);
    config.extensions = { ...config.extensions, [id]: { version: lock.version } };
    saveConfig();
    event('info', 'extension.added', { id, version: lock.version });
    return { ok: true };
  } catch (e) {
    rmSync(fresh, { recursive: true, force: true });
    fail(e.status || 502, e.message);
    return null;
  } finally { jobs.delete(id); notify(); }
}
// Removing takes the page and its code away. What it made stays where it is, and is there again if it is added back.
export function remove(id) {
  if (!own(LOCK, id)) fail(404, 'No such extension');
  added.delete(id);
  rmSync(at('extensions', id), { recursive: true, force: true });
  if (config.extensions) { delete config.extensions[id]; saveConfig(); }
  event('info', 'extension.removed', { id });
  return { ok: true };
}

// The kinds of model this machine has added besides text.
export const kinds = () => [...added.values()].flatMap((x) => x.kinds);
// What the app shows: every extension this version has, and for one that is added, what the page needs to draw it.
export function view() {
  return Object.entries(LOCK).map(([id, lock]) => {
    const x = added.get(id), lib = x && libraryOf(id);
    return { id, name: lock.name, line: lock.line, version: lock.version, added: !!x, adding: jobs.has(id),
      ...(x ? { kinds: x.kinds, uses: x.uses, pages: x.pages, usage: x.usage, home: x.home, panel: x.panel, made: { today: lib.days[today()] || 0, total: Object.values(lib.days).reduce((n, d) => n + d, 0) }, working: [...work.values()].filter((w) => w.ext === id && !w.error).length } : {}) };
  });
}

// An extension's own files, at /ext/<id>/<file>. They are code and styles, the same for everyone, so like the page's
// own files they need no key.
export function sendFile(req, res, path) {
  const m = /^\/ext\/([a-z][a-z0-9-]{1,30})\/([a-z][a-z0-9.-]{0,44})$/.exec(path), file = m && added.get(m[1])?.files.get(m[2]);
  if (!file || m[2] === 'extension.json') fail(404, 'Not found');
  const headers = { 'content-type': file.type, 'cache-control': 'no-cache', etag: file.tag };
  if (req.headers['if-none-match'] === file.tag) { res.writeHead(304, headers); return res.end(); }
  res.writeHead(200, headers);
  return res.end(file.data);
}

// ---- The services. Each begins by asking whether this extension is added and listed that service.
const need = (id, service) => { const x = added.get(id) || fail(404, 'That extension is not added on this machine'); return x.uses.includes(service) ? x : fail(403, `${x.name} does not use that`); };
const today = () => new Date().toISOString().slice(0, 10);
const runOf = (x) => engine.all().find((r) => x.kinds.includes(r.kind) && r.phase === 'ready') || null;

// runs: models of the extension's kinds, and no others.
export function startRun(id, b) {
  const x = need(id, 'runs'), recipe = typeof b.recipe === 'string' && find(b.recipe);
  if (!recipe || !x.kinds.includes(kindOf(recipe))) fail(400, `Choose a model for ${x.name}`);
  return engine.start(b.recipe, b.gpus);
}
export function stopRun(id, runId) {
  const x = need(id, 'runs'), r = engine.all().find((y) => y.id === +runId);
  if (!r || !x.kinds.includes(r.kind)) fail(404, 'No such run');
  return engine.remove(r.id);
}

// library: what was made. Each item is a file named by this server, with a record beside the others in index.json:
// when, how large, what kind of picture, and what the extension said about it (`about`, a few short strings).
const libraries = new Map();
function libraryOf(id) {
  if (!libraries.has(id)) {
    const saved = readJson(at('library', id, 'index.json'), {});
    libraries.set(id, { items: Array.isArray(saved.items) ? saved.items.filter((i) => /^[a-f0-9]{16}$/.test(i?.id) && existsSync(at('library', id, i.id))) : [], days: saved.days && typeof saved.days === 'object' ? saved.days : {} });
  }
  return libraries.get(id);
}
function saveLibrary(id) { mkdirSync(at('library', id), { recursive: true, mode: 0o700 }); writeJson(at('library', id, 'index.json'), libraries.get(id)); }
const about = (v) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).slice(0, 8).filter(([k, val]) => /^[a-z]{1,16}$/.test(k) && (typeof val === 'string' || typeof val === 'number')).map(([k, val]) => [k, typeof val === 'string' ? val.slice(0, 2000) : val]));
// Only a picture is kept: its bytes say what it is, whatever it was called.
function keep(x, data, notes) {
  const type = imageType(data) || fail(502, 'The engine sent something that is not a picture, so it was not kept');
  const lib = libraryOf(x.id), used = lib.items.reduce((n, i) => n + i.size, 0);
  if (used + data.length > x.limitGb * 1e9) fail(507, `${x.name}’s library is full (${x.limitGb} GB). Remove some of it first`);
  const item = { id: randomBytes(8).toString('hex'), type, size: data.length, at: Date.now(), about: about(notes) };
  mkdirSync(at('library', x.id), { recursive: true, mode: 0o700 });
  writeFileSync(at('library', x.id, item.id), data, { mode: 0o600 });
  lib.items.unshift(item);
  if (x.uses.includes('usage')) lib.days[today()] = (lib.days[today()] || 0) + 1;
  saveLibrary(x.id);
  return item;
}
export function library(id) {
  const x = need(id, 'library'), lib = libraryOf(id);
  return { items: lib.items, working: [...work.values()].filter((w) => w.ext === id).map(({ id: job, since, error, about: notes }) => ({ id: job, since, error, about: notes })), bytes: lib.items.reduce((n, i) => n + i.size, 0), limit: x.limitGb * 1e9 };
}
const itemOf = (id, itemId) => libraryOf(id).items.find((i) => i.id === itemId) || fail(404, 'It is no longer in the library');
export function sendItem(id, itemId, res) {
  need(id, 'library');
  const item = itemOf(id, itemId);
  res.writeHead(200, { 'content-type': item.type, 'cache-control': 'private, max-age=31536000, immutable', 'content-length': item.size });
  res.end(readFileSync(at('library', id, item.id)));
}
export function removeItem(id, itemId) {
  need(id, 'library');
  if (work.delete(itemId)) return { ok: true }; // a piece of work that failed, dismissed
  const lib = libraryOf(id), item = itemOf(id, itemId);
  lib.items = lib.items.filter((i) => i !== item);
  rmSync(at('library', id, item.id), { force: true });
  saveLibrary(id);
  return { ok: true };
}

// engine: one request to the running model of the extension's kind, on a route its manifest names. It takes as long
// as the model takes (minutes, for a picture on a small card), so it is started here and followed in the library:
// while it runs it is listed under `working`, and what comes back is kept as items. Engines answer these routes with
// pictures as base64 (`data[].b64_json`); that is the one shape read so far.
//   b.route   the engine's path
//   b.body    its JSON fields. With b.images, they are sent as a form with those pictures (an edit).
//   b.images  pictures to send along: each { item } (one in this library) or { data } (a data: address)
//   b.about   what to remember about what comes back
const work = new Map();
const MAX_ANSWER = 200e6;
// The request to the engine. Not fetch: fetch gives up when no answer has started within five minutes, and a large
// model on a small card takes longer than that over one picture. This waits for as long as the engine is there.
async function post(url, headers, body) {
  if (body instanceof FormData) { const form = new Response(body); headers = { ...headers, 'content-type': form.headers.get('content-type') }; body = Buffer.from(await form.arrayBuffer()); }
  return new Promise((done, failed) => {
    const req = request(url, { method: 'POST', headers: { ...headers, 'content-length': Buffer.byteLength(body) } }, (res) => {
      const parts = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > MAX_ANSWER) req.destroy(new Error('The engine answered with too much')); else parts.push(c); });
      res.on('end', () => done({ status: res.statusCode, body: Buffer.concat(parts) }));
      res.on('error', failed);
    });
    req.on('error', failed);
    req.end(body);
  });
}
export function ask(id, b) {
  const x = need(id, 'engine');
  if (!x.routes.includes(b.route)) fail(403, `${x.name} does not use that route`);
  const r = runOf(x) || fail(409, 'Start a model first');
  if ([...work.values()].some((w) => w.ext === id && !w.error)) fail(409, 'It is still working on the last one');
  const fields = b.body && typeof b.body === 'object' && !Array.isArray(b.body) ? b.body : fail(400, 'Nothing to ask');
  const pictures = (Array.isArray(b.images) ? b.images : []).slice(0, 4).map((p) => {
    const data = typeof p?.item === 'string' ? readFileSync(at('library', id, itemOf(id, p.item).id)) : Buffer.from(/^data:image\/(?:png|jpeg|webp);base64,(.+)$/.exec(p?.data || '')?.[1] || '', 'base64');
    const type = imageType(data) || fail(400, 'Choose a picture (PNG, JPEG or WebP)');
    return new File([data], `image.${type.split('/')[1]}`, { type });
  });
  let body = JSON.stringify(fields), headers = { 'content-type': 'application/json' };
  if (pictures.length) {
    body = new FormData(); headers = {};
    for (const [k, v] of Object.entries(fields)) if (typeof v === 'string' || typeof v === 'number') body.append(k, String(v));
    for (const p of pictures) body.append('image[]', p);
  }
  const job = { id: randomBytes(8).toString('hex'), ext: id, since: Date.now(), error: null, about: about(b.about) };
  work.set(job.id, job);
  (async () => {
    const res = await post(`${r.url}${b.route}`, headers, body);
    if (res.status < 200 || res.status > 299) throw new Error(`The engine answered ${res.status}: ${res.body.toString().slice(0, 200)}`);
    const out = JSON.parse(res.body.toString('utf8')), list = Array.isArray(out?.data) ? out.data.filter((d) => typeof d?.b64_json === 'string') : [];
    if (!list.length) throw new Error('The engine answered with no picture');
    for (const d of list) keep(x, Buffer.from(d.b64_json, 'base64'), { ...job.about, model: r.name, seconds: Math.round((Date.now() - job.since) / 1000) });
    work.delete(job.id);
  })().catch((e) => { job.error = ['ECONNREFUSED', 'ECONNRESET'].includes(e.cause?.code || e.code) ? 'The model stopped before it finished' : e.message; event('warn', 'extension.ask', { id, error: e.message }); }).finally(notify);
  return { job: job.id };
}

// settings: one small object for each extension, kept with the app's own.
export const settings = (id) => { need(id, 'settings'); return own(config.extensionSettings, id) || {}; };
export function saveSettings(id, b) {
  need(id, 'settings');
  if (JSON.stringify(b).length > 4000) fail(413, 'Too much to keep as settings');
  config.extensionSettings = { ...config.extensionSettings, [id]: b };
  saveConfig();
  return { ok: true };
}
