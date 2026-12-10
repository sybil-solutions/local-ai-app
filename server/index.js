// The server. One port serves the web app, the API in ROUTES below, and a long-polled snapshot of everything on this machine.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { fileURLToPath } from 'node:url';
import * as agents from './agents.js';
import * as engine from './engine.js';
import * as extensions from './extensions.js';
import * as machines from './machines.js';
import * as recipes from './recipes.js';
import { answer, publish, rememberTarget, sized } from './snapshot.js';
import * as speed from './speed.js';
import { sendStatic } from './static.js';
import * as telemetry from './telemetry.js';
import * as update from './update.js';
import * as usage from './usage.js';
import { activePicture, at, config, event, fail, HOST, imageType, listPictures, picturePath, PORT, saveConfig, sleep } from './util.js';
import * as weights from './weights.js';

// Sent with everything. The page may load only what this server serves (plus pictures in a model card), run only its
// own scripts, and can't be put inside another page. A browser on another site can't read what is served here.
const GUARD = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin',
};
const JSON_TYPE = { 'content-type': 'application/json' };
let shared = null; // this machine's tailnet address, once the app is also listening there


const cleanText = (v, max) => (typeof v === 'string' && ![...v].some((c) => c.charCodeAt(0) < 32) ? v.trim().slice(0, max) : '');
const APIS = new Set(['chat', 'responses', 'messages']);
function parseTarget(t) {
  if (!t || typeof t !== 'object' || Array.isArray(t)) fail(400, 'Invalid model target');
  const url = typeof t.url === 'string' && /^https?:\/\/[A-Za-z0-9._:[\]-]+$/.test(t.url) ? t.url : '';
  let parsed = null;
  try { parsed = url ? new URL(url) : null; } catch { /* rejected below */ }
  if (!parsed || parsed.origin !== url) fail(400, 'Invalid model address');
  const model = cleanText(t.model, 200);
  if (!model) fail(400, 'Missing model name');
  const id = Number.isInteger(t.id) && t.id > 0 && t.id <= 65535 ? t.id : (+parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
  const apis = Array.isArray(t.apis) ? t.apis.filter((a) => typeof a === 'string' && APIS.has(a)) : null;
  return { url, model, name: cleanText(t.name, 200) || model, device: cleanText(t.device, 120) || parsed.hostname, id, ctx: Number.isInteger(t.ctx) && t.ctx >= 0 ? t.ctx : 0, vision: !!t.vision, apis: apis?.length ? apis : null };
}

async function openAgent({ b }) {
  if (typeof b.agent !== 'string' || !b.agent) fail(400, 'Choose an agent');
  const on = b.on === undefined || b.on === null || b.on === 'self' || b.on === -1 || b.on === '-1' ? 'self'
    : (Number.isInteger(b.on) && b.on >= 0) || (typeof b.on === 'string' && /^\d+$/.test(b.on)) ? +b.on : fail(404, 'No such device');
  if (on !== 'self') {
    const peer = config.devices[on] || fail(404, 'No such device');
    let body;
    if (String(b.device) === String(on)) {
      body = { agent: b.agent, device: 'self', port: b.port };
    } else {
      const all = await sized(), target = all.find((t) => String(t.deviceIndex) === String(b.device) && t.id === b.port) || fail(404, 'That model is not ready');
      let url = target.url;
      if (target.deviceIndex === 'self') {
        engine.cancelMeasure(target.id);
        const peerHost = new URL(peer.url).hostname;
        if (!/^(127\.|::1$|localhost$)/.test(peerHost)) {
          const r = engine.listRuns().find((x) => x.id === target.id);
          if (r?.reachable === false) fail(409, `${hostname()} is not sharing this model on your network. Turn on Tailscale to run an agent on ${peer.name}`);
          const host = shared || (!/^(127\.|0\.0\.0\.0$)/.test(HOST) ? HOST : (await machines.self())?.ip);
          if (!host) fail(409, `${hostname()} is not reachable from ${peer.name}. Turn on Tailscale to run an agent there on this model`);
          url = `http://${host}:${target.id}`;
        }
      }
      body = { agent: b.agent, target: { url, model: target.model, name: target.name, device: target.device, id: target.id, ctx: target.ctx || 0, vision: !!target.vision, apis: target.apis || null } };
    }
    const out = await machines.forward(on, 'POST', 'open', body);
    let data = {};
    try { data = JSON.parse(out.body.toString('utf8')); } catch { /* handled below */ }
    if (out.status >= 400) fail(out.status, data?.error || `${peer.name} answered ${out.status}`);
    return data;
  }
  const folder = typeof b.folder === 'string' && b.folder ? b.folder : config.folder;
  if (b.target !== undefined) {
    const clean = parseTarget(b.target);
    let all = await sized();
    let target = all.find((t) => t.url === clean.url && t.model === clean.model);
    if (!target) { target = rememberTarget(clean); all = await sized(); target = all.find((t) => t.key === target.key) || target; }
    agents.syncPi(all);
    const out = await agents.open(b.agent, target, folder, all);
    if (out?.opened) telemetry.record('opened');
    return out;
  }
  const all = await sized(), target = all.find((t) => String(t.deviceIndex) === String(b.device) && t.id === b.port);
  if (!target) {
    const d = machines.views().find((x) => String(x.i) === String(b.device));
    if (d?.state?.runs.some((r) => r.phase === 'ready' && r.id === b.port && r.reachable === false)) fail(409, `That model is only listening locally on ${d.name}. Switch Run on to ${d.name}, or turn on Tailscale there`);
    fail(404, 'That model is not ready');
  }
  agents.syncPi(all);
  if (target.deviceIndex === 'self') engine.cancelMeasure(target.id);
  const out = await agents.open(b.agent, target, folder, all);
  if (out?.opened) telemetry.record('opened');
  return out;
}

async function endpoints() {
  const me = shared || !/^127\./.test(HOST) ? await machines.self() : null;
  const runs = engine.listRuns().filter((r) => r.phase === 'ready').map((r) => ({ id: r.id, name: r.name, local: `${r.url}/v1`, tailnet: me && r.reachable !== false ? `http://${me.name}:${r.id}/v1` : null, apis: r.apis }));
  return { runs, key: config.key, sources: await usage.sources(engine.all()) };
}

const BLOCKS = ['hands', 'models', 'stats', 'usage', 'gpus']; // what Home can show
const validImage = (type, buf) => buf.length > 0 && buf.length <= 8e6 && imageType(buf) === type;
function writeAtomic(file, data) { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, data, { mode: 0o600 }); renameSync(tmp, file); }
async function saveSettings({ b }) {
  const drop = [];
  if (typeof b.terminal === 'string') await agents.setTerminal(b.terminal);
  for (const k of ['folder', 'agent']) if (typeof b[k] === 'string') config[k] = b[k];
  if (['clouds', 'fresco', 'own', 'none'].includes(b.background)) config.background = b.background;
  if (['gray', 'color'].includes(b.tone)) config.tone = b.tone;
  if (Array.isArray(b.home?.order) && Array.isArray(b.home?.on)) {
    // Only Home's own blocks, each once; one the page left out goes to the end, switched off.
    const order = [...new Set(b.home.order.filter((k) => BLOCKS.includes(k)))];
    config.home = { order: [...order, ...BLOCKS.filter((k) => !order.includes(k))], on: BLOCKS.filter((k) => b.home.on.includes(k)) };
  }
  if (typeof b.autoUpdate === 'boolean') { const on = b.autoUpdate && !config.autoUpdate; config.autoUpdate = b.autoUpdate; if (on) setTimeout(update.check, 0); } // switched on: an update already out starts now
  if (typeof b.usageReporting === 'boolean') telemetry.configure(b.usageReporting);
  if ('hfToken' in b) weights.saveToken(b.hfToken);
  if (typeof b.picture === 'string') {
    const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(b.picture) || fail(400, 'Choose a picture');
    const data = Buffer.from(m[2], 'base64'), now = Date.now(), pics = listPictures();
    if (!validImage(m[1], data)) fail(400, 'Choose a valid picture');
    if (typeof b.replaceId === 'string') {
      const hit = pics.find((p) => p.id === b.replaceId) || fail(404, 'Picture not found');
      writeAtomic(picturePath(hit), data);
      Object.assign(hit, { type: m[1], at: now });
      if (hit.id === 'legacy') config.picture = { type: m[1], at: now };
      else if (config.picture?.id === hit.id) config.picture = hit;
    } else {
      mkdirSync(at('backgrounds'), { recursive: true, mode: 0o700 });
      if (config.picture && !config.picture.id && existsSync(at('background'))) {
        const old = { id: randomBytes(6).toString('hex'), type: config.picture.type, at: config.picture.at || now, name: 'Your picture' };
        copyFileSync(at('background'), at('backgrounds', old.id));
        drop.push(at('background'));
        config.pictures = [old, ...(Array.isArray(config.pictures) ? config.pictures : [])];
      }
      const entry = { id: randomBytes(6).toString('hex'), type: m[1], at: now, name: cleanText(b.name, 60) || 'Picture' };
      writeAtomic(at('backgrounds', entry.id), data);
      config.pictures = [...(Array.isArray(config.pictures) ? config.pictures : []), entry];
      while (config.pictures.length > 24) drop.push(picturePath(config.pictures.shift()));
      Object.assign(config, { background: 'own', picture: entry });
    }
  }
  if (typeof b.pictureId === 'string') {
    const hit = listPictures().find((p) => p.id === b.pictureId);
    if (hit) Object.assign(config, { background: 'own', picture: hit.id === 'legacy' ? { type: hit.type, at: hit.at } : hit });
  }
  if (typeof b.removePicture === 'string') {
    const pics = listPictures(), hit = pics.find((p) => p.id === b.removePicture);
    if (hit) {
      drop.push(picturePath(hit));
      if (hit.id !== 'legacy' && Array.isArray(config.pictures)) config.pictures = config.pictures.filter((p) => p.id !== hit.id);
      if ((config.picture?.id || 'legacy') === hit.id) {
        const next = pics.find((p) => p.id !== hit.id) || null;
        config.picture = next ? (next.id === 'legacy' ? { type: next.type, at: next.at } : next) : null;
        if (!next && config.background === 'own') config.background = 'clouds';
      }
    }
  }
  saveConfig();
  for (const file of drop) if (file) rmSync(file, { force: true });
  return { ok: true };
}

// A handler gets { q: query, b: JSON body, p: path parameters, req, res }. What it returns is sent as JSON; returning nothing means it answered itself.
const ROUTES = compile({
  'GET /api/state': answer,
  'POST /api/runs': ({ b }) => (typeof b.recipe === 'string' ? engine.start(recipes.allowed(b.recipe, b.approve), b.gpus) : fail(400, 'Choose a recipe')),
  'DELETE /api/runs/:id': ({ p }) => engine.remove(p.id),
  'GET /api/runs/:id/logs': ({ p, q }) => engine.logs(p.id, q.get('tail')),
  'POST /api/runs/:id/measure': ({ p }) => engine.measureNow(p.id),
  'GET /api/recipe': ({ q }) => recipes.raw(q.get('id')),
  'POST /api/recipes': ({ b }) => { const saved = recipes.save(b); speed.forget(saved.id); return saved; },
  'DELETE /api/recipes': ({ q }) => recipes.reset(q.get('id')),
  'POST /api/refresh': async () => { await recipes.refresh(); return recipes.registry(); },
  'GET /api/card': ({ q }) => recipes.card(q.get('id')),
  'GET /api/usage': () => usage.detail(engine.all()),
  'GET /api/endpoints': endpoints,
  'POST /api/open': openAgent,
  'POST /api/agents': ({ b }) => agents.change(b.id),
  'POST /api/settings': saveSettings,
  // Only a copy under test may ask for a report now. Everywhere else the app's own clock is the one sender, so
  // "about once a day" holds whoever has this machine's key.
  ...(process.env.LOCAL_AI_STAND_INS === '1' ? { 'POST /api/telemetry/report': async () => ({ sent: await telemetry.reportNow() }) } : {}),
  'GET /api/background': ({ q, res }) => {
    const pics = listPictures(), id = q.get('id'), pic = id ? pics.find((p) => p.id === id) : activePicture(pics);
    if (!pic) fail(404, 'No picture yet');
    res.writeHead(200, { 'content-type': pic.type, 'cache-control': 'no-store' });
    res.end(readFileSync(picturePath(pic)));
  },
  'GET /api/tailscale': async () => { const me = await machines.self(), peers = await machines.peers(); return { peers, stale: machines.peersAreStale(), install: me ? `curl -fsSL http://${me.ip}:${PORT}/install | bash` : null }; },
  'POST /api/tailscale/install': ({ b }) => (typeof b.ip === 'string' ? machines.install({ ip: b.ip, update: b.update === true }) : fail(400, 'Choose a machine')),
  'POST /api/devices': ({ b }) => machines.add(b),
  'DELETE /api/devices': ({ q }) => machines.remove(q.get('i')),
  'POST /api/devices/:i/update': ({ p }) => machines.updateDevice(p.i),
  'ANY /api/devices/:i/:rest': async ({ req, res, p, q, b }) => { const out = await machines.forward(+p.i, req.method, `${p.rest}${q.size ? `?${q}` : ''}`, b); res.writeHead(out.status, { 'content-type': out.type }); res.end(out.body); },
  'POST /api/docker/start': engine.startDocker,
  'POST /api/app/check': update.check,
  // A download takes minutes: it is started, and the page follows it in the snapshot. Refused at once when there is nothing to download.
  'POST /api/app/download': async () => { const job = update.download(); job.catch(() => {}); await Promise.race([job, sleep(50)]); return update.view(); },
  'POST /api/app/update': update.update,
  // Extensions (extensions.js): adding and removing one, then what one that is added may ask for.
  'POST /api/extensions/:id': ({ p }) => extensions.add(p.id),
  'DELETE /api/extensions/:id': ({ p }) => extensions.remove(p.id),
  'POST /api/ext/:id/start': ({ p, b }) => extensions.startRun(p.id, b),
  'DELETE /api/ext/:id/runs/:run': ({ p }) => extensions.stopRun(p.id, p.run),
  'POST /api/ext/:id/engine': ({ p, b }) => extensions.ask(p.id, b),
  'GET /api/ext/:id/library': ({ p }) => extensions.library(p.id),
  'GET /api/ext/:id/library/:item': ({ p, res }) => extensions.sendItem(p.id, p.item, res),
  'DELETE /api/ext/:id/library/:item': ({ p }) => extensions.removeItem(p.id, p.item),
  'GET /api/ext/:id/settings': ({ p }) => extensions.settings(p.id),
  'POST /api/ext/:id/settings': ({ p, b }) => extensions.saveSettings(p.id, b),
});

// Routes that need no key. Health is public; the rest answer only to your own Tailscale machines.
const mine = (run) => async (ctx) => ((await machines.isMine(ctx.req)) ? run(ctx) : fail(403, 'Only your own Tailscale machines can do this without a key'));
const OPEN = compile({
  // Open to anyone who can reach the port. Given a nonce, it also proves it holds this machine's key without showing
  // it, which is how the desktop app tells this server from another program that took the port.
  'GET /api/health': ({ q }) => ({ ok: true, app: 'local-ai', ...(/^[0-9a-f]{16,128}$/.test(q.get('nonce') || '') ? { proof: createHmac('sha256', config.key).update(q.get('nonce')).digest('hex') } : {}) }),
  'POST /api/pair': mine(() => ({ key: config.key, name: hostname() })),
  'GET /install.tgz': mine(({ res }) => { res.writeHead(200, { 'content-type': 'application/gzip' }); machines.pack().stdout.pipe(res); }),
  'GET /install': mine(({ req, res }) => {
    res.writeHead(200, { 'content-type': 'text/x-shellscript' });
    res.end(`#!/bin/bash\n# Copies Local AI from the machine that served this, then installs it for this user.\nset -e\nT="$(mktemp -d)"\ncurl -fsSL http://${req.headers.host}/install.tgz | tar -xz -C "$T"\n"$T/install.sh"\n`);
  }),
});

function compile(table) {
  return Object.entries(table).map(([key, run]) => {
    const [method, path] = key.split(' ');
    return { method, run, path: new RegExp(`^${path.replace(/\./g, '\\.').replace(':rest', '(?<rest>.+)').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`) };
  });
}
function match(routes, method, path) {
  for (const r of routes) { const m = (r.method === 'ANY' || r.method === method) && r.path.exec(path); if (m) return [r.run, m.groups || {}]; }
  return null;
}

const body = (req) => new Promise((done, reject) => {
  let size = 0;
  const chunks = [];
  req.on('data', (c) => { size += c.length; if (size > 12e6) reject(Object.assign(new Error('Request too large'), { status: 413 })); else chunks.push(c); });
  req.on('error', reject);
  req.on('end', () => {
    let parsed = null;
    try { parsed = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}; } catch { /* rejected below */ }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) done(parsed); else reject(Object.assign(new Error('Body must be a JSON object'), { status: 400 }));
  });
});


// Whether a request carries this machine's key. Compared in the same time whatever was sent, so how long a wrong
// key takes to refuse says nothing about how much of it was right.
function holdsKey(req) {
  const sent = Buffer.from(String(req.headers.authorization || '')), want = Buffer.from(`Bearer ${config.key}`);
  return sent.length === want.length && timingSafeEqual(sent, want);
}

async function handle(req, res) {
  for (const [name, value] of Object.entries(GUARD)) res.setHeader(name, value);
  try {
    // The request's path is put after a fixed origin, so nothing in it is ever read as a host (a path beginning //
    // would be, and one that is no host at all would be an error instead of a page that is not there).
    const url = new URL(`http://local${req.url.startsWith('/') ? '' : '/'}${req.url}`), open = match(OPEN, req.method, url.pathname);
    if (!open && url.pathname.startsWith('/ext/')) return extensions.sendFile(req, res, url.pathname);
    if (!open && !url.pathname.startsWith('/api/')) return await sendStatic(req, res, url.pathname);
    if (!open && !holdsKey(req)) fail(401, 'Enter this device\'s key');
    const [run, p] = open || match(ROUTES, req.method, url.pathname) || fail(404, 'Unknown route');
    const result = await run({ req, res, p, q: url.searchParams, b: req.method === 'GET' ? {} : await body(req) });
    if (result === undefined) return undefined;
    res.writeHead(200, JSON_TYPE);
    res.end(JSON.stringify(result));
    if (!open && req.method !== 'GET') publish().catch((e) => event('error', 'publish.failed', { error: e.message })); // something was changed: say so at once
    return undefined;
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) event('error', 'http.error', { path: req.url, error: e.message });
    if (!res.headersSent) res.writeHead(status, JSON_TYPE);
    return res.end(JSON.stringify({ error: e.message }));
  }
}

// With Tailscale up, the app and its engines also answer on this machine's tailnet address, so your other machines can use them.
// The app answers on up to three addresses (this machine's own, loopback beside it, the tailnet's), each with a
// listener made here. A connection is kept for five minutes after its last request, not five seconds. Opening one to
// a machine far away takes a round trip before the request can even be sent (0.2 s across a continent, more when a
// packet is lost), so a press on a connected machine's page should find the connection it used a moment ago still open.
const listener = () => Object.assign(createServer(handle), { keepAliveTimeout: 300e3 });

async function share() {
  const me = !process.env.LOCAL_AI_HOST && process.env.LOCAL_AI_SHARE !== '0' && await machines.self();
  if (!me || shared === me.ip) return;
  shared = me.ip;
  listener().once('error', (e) => { shared = null; event('warn', 'server.tailnet', { error: e.message }); })
    .listen(PORT, me.ip, () => { engine.shareOn(me.ip, [me.name, me.name.split('.')[0]]); event('info', 'server.shared', { ip: me.ip }); });
}

export async function start() {
  const server = listener();
  await new Promise((done, reject) => { server.once('error', reject); server.listen(PORT, HOST, done); });
  if (!/^(127\.|0\.0\.0\.0$)/.test(HOST)) listener().once('error', (e) => event('warn', 'server.loopback', { error: e.message })).listen(PORT, '127.0.0.1');
  const every = (ms, fn) => setInterval(() => fn().catch?.((e) => event('error', 'loop.failed', { error: e.message })), ms);
  let queued = false;
  const soon = () => { if (!queued) { queued = true; setTimeout(() => { queued = false; publish().catch((e) => event('error', 'publish.failed', { error: e.message })); }, 150); } };
  for (const part of [engine, agents, update, machines, extensions]) part.onChange(soon);
  extensions.start();
  machines.follow();
  recipes.refresh();
  update.waitFor(() => engine.all().some((r) => r.busy));
  setTimeout(update.check, 15000); // as T3 Code does: once it has settled, then every four hours
  await share();
  await engine.tick();
  await publish();
  telemetry.start(() => ({ running: engine.listRuns().filter((r) => r.phase === 'ready').length }));
  every(2000, async () => { await engine.tick(); await publish(); });
  every(3000, async () => agents.syncPi(await sized()));
  every(30000, async () => { usage.flush(); await share(); });
  every(3600e3, recipes.refresh);
  every(4 * 3600e3, update.check);
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => { telemetry.stop(); usage.flush(); process.exit(0); });
  event('info', 'server.started', { host: HOST, port: PORT });
  return { server, url: `http://127.0.0.1:${PORT}`, key: config.key, stop: () => { telemetry.stop(); usage.flush(); } };
}

// Started as a program (not imported by the desktop app). Compared as real paths: the one it was started by may go through a link.
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) start().catch((e) => { event('error', 'server.fatal', { error: e.message }); process.exit(1); });
