// Extensions in the page. One that is added on this computer brings pages: each page's module is loaded from
// /ext/<id>/ (files this computer checked against the app's own list, server/extensions.js) and takes its place among
// the app's screens, its buttons among the app's actions. A module exports:
//   screen(ctx)        the page's markup, built with the kit (web/kit.js)
//   acts               what its buttons do: { name: (data, ctx, element) => … }. A button says ctx.act('name').
//   light              names of acts that only change what is shown, and so never wait for one another
//   load(ctx)          what the page fetches when it opens, and again when what it made has changed
// `ctx` is all a page is given: the machine being shown, its own view of itself, the services it asked for
// (ctx.api reaches only its own routes), and a place to keep what it remembers.
import { ACTS, go, LIGHT, LOAD } from './actions.js';
import { Button } from './components/controls.js';
import { CloseBar, Head, Note } from './components/layout.js';
import { MORE } from './desktop.js';
import { html } from './html.js';
import { SCREENS } from './screens.js';
import { api, D, here, isFull, s, scoped, send } from './state.js';
import { render } from './view.js';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const loaded = new Map(); // extension id -> { version, pages, seen }
const pictures = new Map(); // a library item on a machine -> its address in this page, once fetched

function contextOf(id) {
  const memory = {};
  const ctx = {
    id, memory, go, render: () => render(true),
    get snap() { return D(); },
    get machine() { return here(); },
    get wide() { return isFull(); },
    // This extension on the machine being shown, or null when that machine has not added it.
    get ext() { return (D().extensions || []).find((x) => x.id === id && x.added) || null; },
    // What is typed into a field named ctx.f('prompt') is read back as ctx.form.prompt.
    f: (name) => `${id}.${name}`,
    form: new Proxy({}, { get: (_, k) => s.form[`${id}.${String(k)}`] || '', set: (_, k, v) => { s.form[`${id}.${String(k)}`] = v; return true; } }),
    act: (name) => `${id}.${name}`,
    api: (path, method = 'GET', body) => send(scoped(`ext/${id}/${path}`), method, body),
    // Starts a model of this extension's kind. A GPU can take a few seconds to show as free after a stop.
    start: async (recipe) => {
      for (let tries = 0; ; tries++) {
        try { return await send(scoped(`ext/${id}/start`), 'POST', { recipe }); } catch (e) { if (e.status !== 409 || !/free GPU|on the processor/.test(e.message) || tries >= 6) throw e; await sleep(1500); }
      }
    },
    // Stops whatever model the machine is running, at the person's press: the app does it, not the extension.
    makeRoom: () => ACTS.stop(),
    // A picture in the library, as an address an <img> can show. The first time it is asked for it is fetched (with
    // the key, which an <img> can't send) and the page is drawn again when it has come.
    picture: (item) => {
      const k = `${s.dev} ${id} ${item}`, hit = pictures.get(k);
      if (hit) return hit.url;
      const entry = { url: null };
      pictures.set(k, entry);
      fetch(`/api/${scoped(`ext/${id}/library/${item}`)}`, { headers: { authorization: `Bearer ${s.key}` } })
        .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`Could not load a picture (${res.status})`))))
        .then((blob) => { entry.url = URL.createObjectURL(blob); render(true); }, () => { pictures.delete(k); });
      return null;
    },
  };
  return ctx;
}

// A page in the panel's shape: the bar, its name, then what the module draws. A machine that has not added the
// extension says so instead.
const framed = (x, page, body) => html`${CloseBar()}${Head(page.label)}${body}`;
const missing = (x) => html`${Note(`${x.name} is not added on ${here()}.`)}${s.dev !== -1 && Button({ label: 'Use this computer', act: 'use', data: { dev: -1 } })}`;

function drop(id) {
  const had = loaded.get(id);
  if (!had) return;
  for (const p of had.pages) { delete SCREENS[p.id]; delete LOAD[p.id]; if (s.nav === p.id) go('home'); }
  for (const k of Object.keys(ACTS)) if (k.startsWith(`${id}.`)) { delete ACTS[k]; LIGHT.delete(k); }
  loaded.delete(id);
}

// Called with every snapshot. Pages follow what this computer has added; a page that is open is told when what its
// extension made has changed, so it can fetch its library again.
export function sync() {
  const mine = (s.snap.extensions || []).filter((x) => x.added);
  for (const id of [...loaded.keys()]) if (!mine.some((x) => x.id === id && x.version === loaded.get(id).version)) drop(id);
  for (const x of mine) {
    if (!loaded.has(x.id)) {
      const ctx = contextOf(x.id), entry = { version: x.version, pages: x.pages, seen: '' };
      loaded.set(x.id, entry);
      for (const p of x.pages) {
        SCREENS[p.id] = () => framed(x, p, Note('Loading'));
        if (p.style && !document.querySelector(`link[href^="/ext/${x.id}/${p.style}"]`)) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `/ext/${x.id}/${p.style}?v=${x.version}` }));
        import(`/ext/${x.id}/${p.module}?v=${x.version}`).then(({ default: mod }) => {
          if (loaded.get(x.id) !== entry) return;
          SCREENS[p.id] = () => framed(x, p, ctx.ext ? mod.screen(ctx) : missing(x));
          LOAD[p.id] = () => ctx.ext && mod.load?.(ctx);
          for (const [name, run] of Object.entries(mod.acts || {})) ACTS[`${x.id}.${name}`] = (d, el) => run(d, ctx, el);
          for (const name of mod.light || []) LIGHT.add(`${x.id}.${name}`);
          if (s.nav === p.id) Promise.resolve(LOAD[p.id]()).catch(() => {});
          render(true);
        }, (e) => { SCREENS[p.id] = () => framed(x, p, Note(`This page could not be loaded: ${e.message}`)); render(true); });
      }
    }
    const entry = loaded.get(x.id), there = (D()?.extensions || []).find((y) => y.id === x.id && y.added), now = there ? `${s.dev} ${there.made.total} ${there.working}` : '';
    if (entry.seen !== now) { entry.seen = now; const open = x.pages.find((p) => p.id === s.nav); if (open) Promise.resolve(LOAD[open.id]?.()).catch(() => {}); }
  }
  MORE.length = 0;
  for (const x of mine) for (const p of x.pages) if (p.nav) MORE.push([p.id, p.label, p.id]);
}
// A file chosen in an extension's page: <input type="file" data-pick="images.pick"> runs that act with the input.
document.addEventListener('change', async (e) => {
  const act = e.target.dataset?.pick;
  if (!act || !ACTS[act]) return;
  try { await ACTS[act](e.target.dataset, e.target); } catch (err) { s.note = err.message; }
  render(true);
});
// Adding and removing, from Settings › Extensions. These act on this computer: a page is drawn by the machine you
// are sitting at.
ACTS.extadd = (d) => send(`extensions/${d.id}`, 'POST');
ACTS.extremove = (d) => api(`extensions/${d.id}`, { method: 'DELETE' });
