// Images: make a picture from a description, or change one you have. One page: on the left the model, one box, at
// most two choices and one button; on the right what is being made, then what was made before. Everything it does
// goes through the services its manifest lists (extension.json); it is written with the kit and nothing else.
import { ago, attrs, Button, data, html, KeyValue, Label, Line, Note, ProgressBar, Row, Segmented } from '/kit.js';

const MAKE = '/v1/images/generations', EDIT = '/v1/images/edits';
const SHAPES = [['1024x1024', 'Square'], ['1216x832', 'Wide'], ['832x1216', 'Tall']];
const COUNTS = [['1', '1'], ['2', '2'], ['4', '4']];
const start = (m) => ({ mode: 'make', shape: SHAPES[0][0], count: '1', source: null, open: null, lib: null, ...m });
const mem = (ctx) => Object.assign(ctx.memory, start(ctx.memory));

// The image models this machine can start, and the one that is running or on its way.
const models = (ctx) => ctx.snap.groups.flatMap((g) => g.more || []).filter((r) => r.kind === 'image');
const mine = (ctx) => ctx.snap.runs.find((r) => r.kind === 'image') || null;
const other = (ctx) => ctx.snap.runs.find((r) => r.kind !== 'image' && !r.external && r.phase !== 'failed') || null;
const working = (m) => (m.lib?.working || []).filter((w) => !w.error);

// The left side while no model is ready: which one, and the button that starts it.
function Starting(ctx, m) {
  const r = mine(ctx), list = models(ctx);
  if (r?.phase === 'failed') return html`${Note(`${r.name} did not start: ${r.view?.line || r.error || 'see the engine’s output'}`)}${Button({ label: 'Try again', act: ctx.act('start'), kind: 'go', data: { id: r.recipe, again: r.id } })}${Button({ label: 'Back', act: ctx.act('stop'), data: { id: r.id } })}`;
  if (r) return html`${Label(r.name)}${Line(r.view?.line || 'Starting')}${ProgressBar(r.progress ?? r.view?.p ?? 0)}${Button({ label: 'Cancel', act: ctx.act('stop'), kind: 'neg', data: { id: r.id } })}`;
  if (!list.length) return Note(`No image model has been tested on ${ctx.snap.groups[0]?.name || 'this machine'} yet.`);
  const pick = list.find((x) => x.id === m.model) || list[0], busy = other(ctx);
  return html`${list.map((x) => Row({ act: ctx.act('pick'), data: { id: x.id }, name: x.name, sub: [x.engine, x.ready ? 'Downloaded' : x.sizeGb ? `${Math.round(x.sizeGb)} GB to download` : 'To download'].join(' · '), right: x.id === pick.id ? 'Selected' : '' }))}
    ${busy && Note(`${busy.name} is running. One model runs at a time on this machine’s GPU.`)}
    ${Button({ label: busy ? `Stop ${busy.name} and start` : pick.ready ? 'Start' : 'Download and start', act: ctx.act('start'), kind: 'go', data: { id: pick.id, room: busy ? 1 : '' } })}`;
}

// The left side once a model is ready: the box, the choices, the button.
function Form(ctx, m, r) {
  const busy = working(m).length > 0, edit = m.mode === 'edit', src = m.source;
  const source = edit && html`<div class="ximg-src">${src ? html`<img src="${src.item ? ctx.picture(src.item) || '' : src.data}" alt="">` : html`<span>No picture yet</span>`}
    <label class="btn">Choose a picture<input type="file" accept="image/png,image/jpeg,image/webp"${data({ pick: ctx.act('file') })} hidden></label></div>`;
  return html`${Segmented({ choices: [['make', 'Make'], ['edit', 'Edit']], on: m.mode, act: ctx.act('set'), data: { k: 'mode' } })}
    ${source}
    ${Label(edit ? 'What to change' : 'Describe the picture')}
    <textarea class="field ximg-box" rows="5"${data({ f: ctx.f('prompt') })} spellcheck="true" aria-label="${edit ? 'What to change' : 'Describe the picture'}"${attrs({ placeholder: edit ? 'Make it night, with a full moon' : 'A white dove over a mountain lake at sunrise' })}>${ctx.form.prompt}</textarea>
    ${!edit && html`${Label('Shape')}${Segmented({ choices: SHAPES, on: m.shape, act: ctx.act('set'), data: { k: 'shape' } })}`}
    ${Label('How many')}${Segmented({ choices: COUNTS, on: m.count, act: ctx.act('set'), data: { k: 'count' } })}
    ${Button({ label: busy ? 'Working…' : edit ? 'Edit' : 'Make', act: ctx.act('make'), kind: 'go', disabled: busy })}
    <div class="ximg-foot"><span>${r.name}</span><button class="link"${data({ act: ctx.act('stop'), id: r.id })}>Stop</button></div>`;
}

// One picture, opened: the picture, what was asked for, and what can be done with it.
function Opened(ctx, m, item) {
  const url = ctx.picture(item.id), a = item.about || {};
  return html`<div class="ximg-open"><button class="link ximg-back"${data({ act: ctx.act('close') })}>Back to all pictures</button>
    <div class="ximg-big">${url ? html`<img src="${url}" alt="">` : Line('Loading')}</div>
    ${a.prompt && html`<div class="box">${a.prompt}</div>`}
    ${KeyValue([['Made', ago(item.at)], ['Model', a.model || '—'], ['Took', a.seconds ? `${a.seconds} s` : '—']], { small: true })}
    <div class="ximg-acts">${Button({ label: 'Edit this', act: ctx.act('editthis'), kind: 'go', data: { id: item.id } })}${url && html`<a class="btn" href="${url}" download="image-${item.id}.${item.type.split('/')[1]}">Save</a>`}${Button({ label: 'Remove', act: ctx.act('remove'), kind: 'neg', data: { id: item.id } })}</div></div>`;
}

// The right side: what is being made, what went wrong, then everything made, newest first.
function Library(ctx, m) {
  if (!m.lib) return Line('Loading');
  const tile = (i) => { const url = ctx.picture(i.id); return html`<button class="ximg-tile"${data({ act: ctx.act('open'), id: i.id })} aria-label="Open the picture${i.about?.prompt ? `: ${i.about.prompt.slice(0, 80)}` : ''}">${url && html`<img src="${url}" alt="" loading="lazy">`}</button>`; };
  const job = (w) => (w.error
    ? html`<div class="ximg-tile bad"><span>${w.error}</span><button class="link"${data({ act: ctx.act('remove'), id: w.id })}>Dismiss</button></div>`
    : html`<div class="ximg-tile busy"><span>${w.about?.mode === 'edit' ? 'Editing' : 'Making'}…</span><small>${w.about?.prompt || ''}</small><i class="instbar"></i></div>`);
  if (!m.lib.items.length && !m.lib.working.length) return Note('What you make appears here, and stays on this machine.');
  return html`<div class="ximg-grid">${m.lib.working.map(job)}${m.lib.items.map(tile)}</div>`;
}

export default {
  screen(ctx) {
    const m = mem(ctx), r = mine(ctx), item = m.open && m.lib?.items.find((i) => i.id === m.open);
    if (item) return Opened(ctx, m, item);
    return html`<div class="ximg"><div class="ximg-left">${r?.phase === 'ready' ? Form(ctx, m, r) : Starting(ctx, m)}</div><div class="ximg-right">${Library(ctx, m)}</div></div>`;
  },
  async load(ctx) { mem(ctx).lib = await ctx.api('library'); ctx.render(); },
  light: ['set', 'pick', 'open', 'close'],
  acts: {
    set: (d, ctx) => { mem(ctx)[d.k] = d.v; },
    pick: (d, ctx) => { mem(ctx).model = d.id; },
    open: (d, ctx) => { mem(ctx).open = d.id; },
    close: (d, ctx) => { mem(ctx).open = null; },
    start: async (d, ctx) => { if (d.again) await ctx.api(`runs/${d.again}`, 'DELETE'); if (d.room) await ctx.makeRoom(); await ctx.start(d.id); },
    stop: (d, ctx) => ctx.api(`runs/${d.id}`, 'DELETE'),
    // A picture from this computer, to edit. It is read here and sent with the request; nothing is kept until then.
    file: (d, ctx, input) => new Promise((done, failed) => {
      const file = input.files?.[0];
      if (!file) return done();
      if (file.size > 8e6) return failed(new Error('That picture is larger than 8 MB'));
      const reader = new FileReader();
      reader.onload = () => { mem(ctx).source = { data: reader.result }; done(); };
      reader.onerror = () => failed(new Error('Could not read that picture'));
      return reader.readAsDataURL(file);
    }),
    editthis: (d, ctx) => { Object.assign(mem(ctx), { mode: 'edit', source: { item: d.id }, open: null }); ctx.form.prompt = ''; },
    remove: async (d, ctx) => { const m = mem(ctx); await ctx.api(`library/${d.id}`, 'DELETE'); if (m.open === d.id) m.open = null; if (m.source?.item === d.id) m.source = null; m.lib = await ctx.api('library'); },
    make: async (d, ctx) => {
      const m = mem(ctx), prompt = ctx.form.prompt.trim(), edit = m.mode === 'edit', n = +m.count;
      if (!prompt) throw new Error(edit ? 'Say what to change' : 'Describe the picture first');
      if (edit && !m.source) throw new Error('Choose a picture to edit');
      await ctx.api('engine', 'POST', edit
        ? { route: EDIT, body: { prompt, n }, images: [m.source], about: { prompt, mode: 'edit', ...(m.source.item ? { from: m.source.item } : {}) } }
        : { route: MAKE, body: { prompt, n, size: m.shape }, about: { prompt, mode: 'make', size: m.shape } });
      m.lib = await ctx.api('library');
    },
  },
};
