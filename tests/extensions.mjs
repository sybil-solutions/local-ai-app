#!/usr/bin/env node
// Extensions, checked on the real server. The list in the app (server/extensions.lock.json) is what extensions/ holds.
// Before one is added it has no page, no files and no routes. Added, its files are the ones the list names, its
// manifest is not handed out, and it can ask only for what the manifest lists: a model of its own kind, an engine
// route it named, a service it uses. Removed, all of that is gone again. A copy of the app whose extension file was
// changed after the list was written refuses to add it; a copy without the files downloads them from its release
// and refuses those too when they are not the files the list names.
// Usage: node tests/extensions.mjs   (exit code 0 when every check passed)
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), TMP = mkdtempSync(join(tmpdir(), 'local-ai-extensions-'));
const LOCK = JSON.parse(readFileSync(join(ROOT, 'server', 'extensions.lock.json'), 'utf8'));
let failed = 0, port = 29700 + Math.floor(Math.random() * 300);
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : `: ${detail}`}`); if (!ok) failed++; };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// A copy of the app in a folder of its own, started with a home of its own. `change` may alter the copy first.
async function boot(name, change = () => {}, env = {}) {
  const dir = join(TMP, name), home = join(TMP, `${name}-home`), at = ++port;
  mkdirSync(home, { recursive: true });
  for (const part of ['server', 'web', 'extensions', 'package.json']) cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  change(dir);
  const server = spawn(process.execPath, [join(dir, 'server', 'index.js')], { cwd: dir, stdio: 'ignore', env: { ...process.env, LOCAL_AI_HOME: home, LOCAL_AI_PORT: String(at), LOCAL_AI_SHARE: '0', LOCAL_AI_STAND_INS: '1', ...env } });
  const base = `http://127.0.0.1:${at}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* not up yet */ } await sleep(100); }
  const key = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')).key;
  const call = async (method, path, body) => { const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: res.status, type: res.headers.get('content-type'), bytes: Buffer.from(await res.arrayBuffer()) }; };
  const json = async (...args) => { const out = await call(...args); try { return { ...out, ...JSON.parse(out.bytes.toString('utf8')) }; } catch { return out; } };
  const state = async () => { for (let i = 0; i < 50; i++) { const s = await json('GET', '/api/state?v=-1'); if (s.extensions) return s; await sleep(100); } return {}; };
  return { call, json, state, stop: () => server.kill() };
}

try {
  let lockOk = true;
  try { execFileSync(process.execPath, [join(ROOT, 'scripts', 'lock-extensions.mjs'), '--check'], { stdio: 'pipe' }); } catch { lockOk = false; }
  check('the list in the app is what extensions/ holds', lockOk);

  // An engine for an extension's kind of model is closed in, whatever its recipe asks for.
  const { dockerArgs } = await import('../server/docker.js');
  const args = dockerArgs({ run: { id: 18701, recipe: 'x', gpus: [0], since: 0, reachable: false }, launch: { image: 'engine:1', port: 1234, flags: ['--cap-add IPC_LOCK', '--network host'] }, name: 'local-ai-18701', bind: ['127.0.0.1', '100.64.0.1'], trusted: true, closed: true });
  const image = args.indexOf('--'), opts = args.slice(0, image);
  check('a closed engine publishes no port and is on the closed network only', !opts.some((x) => /^(--publish|-p)/.test(x)) && opts.filter((x) => x.startsWith('--network')).join() === '--network=local-ai-closed');
  check('it has no capabilities, cannot gain any, and cannot write to its file system', opts.includes('--cap-drop=ALL') && !opts.some((x) => x.startsWith('--cap-add')) && opts.includes('--security-opt=no-new-privileges') && opts.includes('--read-only'));

  const a = await boot('plain');
  let x = (await a.state()).extensions?.find((e) => e.id === 'images');
  check('a new install lists Images, not added', x && x.added === false && !x.pages);
  check('before it is added it has no files', (await a.call('GET', '/ext/images/page.js')).status === 404);
  check('before it is added it has no routes', (await a.json('GET', '/api/ext/images/library')).status === 404);
  check('adding one the app does not have is refused', (await a.json('POST', '/api/extensions/nothing')).status === 404);
  check('adding needs the key', (await fetch(`http://127.0.0.1:${port}/api/extensions/images`, { method: 'POST' })).status === 401);
  check('Images is added', (await a.json('POST', '/api/extensions/images')).ok === true);
  x = (await a.state()).extensions.find((e) => e.id === 'images');
  check('the snapshot says so, with its page', x.added && x.pages?.[0]?.id === 'images' && x.kinds.includes('image') && x.made.total === 0);
  const page = await a.call('GET', '/ext/images/page.js');
  check('its page is the file the list names', page.status === 200 && page.type === 'text/javascript' && createHash('sha256').update(page.bytes).digest('hex') === LOCK.images.files['page.js'].sha256);
  check('its manifest is not handed out', (await a.call('GET', '/ext/images/extension.json')).status === 404);
  check('a path out of its folder is not followed', (await a.call('GET', '/ext/images/..%2f..%2fpackage.json')).status === 404);
  const lib = await a.json('GET', '/api/ext/images/library');
  check('its library starts empty', lib.status === 200 && lib.items.length === 0 && lib.working.length === 0 && lib.limit === 20e9);
  check('it can’t start a text model', (await a.json('POST', '/api/ext/images/start', { recipe: 'anything/at/all' })).status === 400);
  check('it can’t stop a run that is not its own', (await a.json('DELETE', '/api/ext/images/runs/1')).status === 404);
  check('an engine route it did not name is refused', (await a.json('POST', '/api/ext/images/engine', { route: '/v1/chat/completions', body: { prompt: 'x' } })).status === 403);
  check('a route it named needs a running model', (await a.json('POST', '/api/ext/images/engine', { route: '/v1/images/generations', body: { prompt: 'x' } })).status === 409);
  check('a service it does not use is refused', (await a.json('GET', '/api/ext/images/settings')).status === 403);
  check('a picture that is not in its library is not found', (await a.call('GET', '/api/ext/images/library/0123456789abcdef')).status === 404);
  check('Images is removed', (await a.json('DELETE', '/api/extensions/images')).ok === true);
  check('removed, its files and routes are gone', (await a.call('GET', '/ext/images/page.js')).status === 404 && (await a.json('GET', '/api/ext/images/library')).status === 404 && (await a.state()).extensions[0].added === false);
  a.stop();

  const b = await boot('changed', (dir) => appendFileSync(join(dir, 'extensions', 'images', 'page.js'), '\n// one more line\n'));
  const refused = await b.json('POST', '/api/extensions/images');
  check('a file changed after the list was written is refused', refused.status === 502 && /not the file this version/.test(refused.error || ''), JSON.stringify(refused.error));
  check('and nothing of it is served', (await b.call('GET', '/ext/images/page.js')).status === 404 && (await b.state()).extensions[0].added === false);
  b.stop();

  // A copy without the files (an installed one) downloads them from its own release. `honest` is whether the
  // stand-in release serves the real files.
  let honest = true;
  const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
  const releases = createServer((req, res) => {
    const name = new RegExp(`^/download/v${version.replace(/\./g, '\\.')}/ext-images-([\\w.-]+)$`).exec(req.url)?.[1];
    if (!name || !LOCK.images.files[name]) { res.writeHead(404); return res.end(); }
    const data = readFileSync(join(ROOT, 'extensions', 'images', name));
    return res.end(honest ? data : Buffer.concat([data.subarray(0, data.length - 1), Buffer.from('X')]));
  });
  await new Promise((done) => releases.listen(0, '127.0.0.1', done));
  const c = await boot('installed', (dir) => rmSync(join(dir, 'extensions'), { recursive: true }), { LOCAL_AI_RELEASES_URL: `http://127.0.0.1:${releases.address().port}` });
  honest = false;
  const wrong = await c.json('POST', '/api/extensions/images');
  check('a download that is not the file the list names is refused', wrong.status === 502 && (await c.state()).extensions[0].added === false, JSON.stringify(wrong.error));
  honest = true;
  check('an installed copy downloads it from its release', (await c.json('POST', '/api/extensions/images')).ok === true && (await c.call('GET', '/ext/images/page.js')).status === 200);
  c.stop(); releases.close();
} finally { rmSync(TMP, { recursive: true, force: true }); }
console.log(failed ? `${failed} check(s) failed` : 'Every check passed');
process.exit(failed ? 1 : 0);
