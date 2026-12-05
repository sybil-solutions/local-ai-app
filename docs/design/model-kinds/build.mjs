// Writes the mock screens: one HTML fragment per artboard under canvas/project/, and canvas.json that lays them out.
// The fragments are static (no scripts) and share mock.css. `node build.mjs` writes them again; `node build.mjs shots`
// also writes preview/<name>.html, whole pages that a browser can photograph.
// Every number on these screens is a made-up sample, except where README.md gives its source.
/* global process, console, URL */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const here = new URL('.', import.meta.url).pathname;
const out = `${here}canvas/project/`;
const CSS = readFileSync(`${here}mock.css`, 'utf8');
const FONT = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700&display=swap">';
const dovePath = /class="dove"[^>]*><path fill="currentColor" d="([^"]+)"/.exec(readFileSync(`${here}../../../web/components/icons.js`, 'utf8'))[1];
const DOVE = `<svg class="dove" viewBox="0 0 75.7 100"><path fill="currentColor" d="${dovePath}"/></svg>`;

// Icons, drawn like the app's: a 24 grid, 1.6 lines, the colour of the text around them.
const PATHS = {
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', grow: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', down: '<path d="M6 9l6 6 6-6"/>', right: '<path d="M9 6l6 6-6 6"/>', left: '<path d="M15 6l-6 6 6 6"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  vision: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  think: '<path d="M9 18h6M10 22h4"/><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"/>',
  tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  blocks: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  wave: '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>', lines: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>', pause: '<path d="M8.5 5v14M15.5 5v14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
};
const ic = (name, size = 16, w = 1.6) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`;

// ---- pieces every screen shares ----
const LIVE = '<div class="nlive"><i></i><span>Qwen3.6 27B</span><em>84 tok/s</em></div>';
const nav = (on, live = LIVE, create = true) => `<div class="nav"><div class="mark chip">${DOVE}<span class="who">workstation</span></div><div class="nlinks">${['Home', 'Models', ...(create ? ['Create'] : []), 'Agents', 'Machines', 'Usage', 'Settings'].map((n) => `<span${n === on ? ' class="on"' : ''}>${n}</span>`).join('')}</div><div class="nr">${live}<span class="fsb">${ic('shrink')}</span></div></div>`;
const label = (t, style = '') => `<div class="label"${style && ` style="${style}"`}>${t}</div>`;
const seg = (list, on, no = []) => `<div class="seg">${list.map((v) => `<span class="${v === on ? 'on' : no.includes(v) ? 'no' : ''}">${v}</span>`).join('')}</div>`;
const useg = (list, on, style = '') => `<div class="useg"${style && ` style="${style}"`}>${list.map((v) => `<span${v === on ? ' class="on"' : ''}>${v}</span>`).join('')}</div>`;
const kv = (rows, small = true) => `<div class="kv${small ? ' small' : ''}">${rows.map(([k, v]) => `<span class="label">${k}</span><b>${v}</b>`).join('')}</div>`;
const btn = (t, kind = '', style = '') => `<div class="btn ${kind}"${style && ` style="${style}"`}>${t}</div>`;
const KINDS = ['Images', 'Video', 'Speech', 'Transcribe'];
const mrun = (name, where, act = 'Change') => `<div class="mrun"><span><b><i></i>${name}</b>${where}</span><span class="vact">${act}</span></div>`;

// Stand-ins for what an image model made: parts of the app's two pictures, in different light.
const LOOKS = {
  dusk: 'sepia(.9) hue-rotate(-28deg) saturate(1.7) brightness(.82)', night: 'grayscale(.5) brightness(.5) contrast(1.25)', day: 'none',
  gold: 'sepia(.8) saturate(1.3) brightness(.95)', ink: 'grayscale(1) contrast(1.3) brightness(.9)', sea: 'hue-rotate(-35deg) saturate(.8) brightness(.8)',
};
const pic = (img, x, y, zoom, look = 'day', cls = 'pic') => `<div class="${cls}" style="background-image:url(img/${img}.jpg);background-position:${x}% ${y}%;background-size:${zoom}%;filter:${LOOKS[look]}"></div>`;
const tile = (inner, cls = '', style = '') => `<div class="tile ${cls}"${style && ` style="${style}"`}>${inner}</div>`;
const BATCH = [['clouds', 30, 40, 260, 'dusk'], ['clouds', 72, 30, 300, 'dusk'], ['clouds', 55, 70, 280, 'dusk']];
const EARLIER = [['fresco', 52, 45, 520, 'gold'], ['clouds', 10, 80, 240, 'night'], ['fresco', 84, 30, 480, 'day'], ['clouds', 80, 60, 330, 'day'], ['fresco', 20, 60, 420, 'ink'], ['clouds', 45, 15, 380, 'sea'],
  ['clouds', 60, 55, 220, 'ink'], ['fresco', 90, 62, 600, 'gold'], ['clouds', 25, 25, 420, 'gold'], ['fresco', 12, 40, 560, 'day'], ['clouds', 90, 90, 300, 'night'], ['fresco', 64, 50, 700, 'ink']];

// A sound, as bars. The same seed draws the same sound; `played` of it is bright.
function wave(n, played, seed, h = 44) {
  let x = seed; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const bars = Array.from({ length: n }, (_, i) => { const a = Math.max(0.12, Math.abs(Math.sin(i / 5 + seed)) * 0.55 + rnd() * 0.45) * (rnd() > 0.93 ? 0.2 : 1); const bh = Math.max(2, a * h); return `<rect x="${i * 5}" y="${(h - bh) / 2}" width="3" height="${bh}" rx="1.5" fill="${i / n < played ? '#f2efe9' : '#4a4845'}"/>`; });
  return `<svg class="wave" viewBox="0 0 ${n * 5} ${h}" width="100%" height="${h}" preserveAspectRatio="none">${bars.join('')}</svg>`;
}

const boards = {};
const add = (file, title, w, h, html, paged = true) => { boards[file] = { title, w, h, html: `${FONT}\n<style>\n${CSS}</style>\n<div class="ab${paged ? ' paged' : ''}">\n${html}\n</div>\n` }; };
const page = (inner) => `<div class="page">${inner}</div>`;
const W = 1280, H = 760;

// What runs, in the top bar's pill. One model runs at a time, as today.
const pill = (name, rate) => `<div class="nlive"><i></i><span>${name}</span>${rate ? `<em>${rate}</em>` : ''}</div>`;

// ================= Create: one layout for every kind =================
// Left: the model, one box, at most two choices, one button. Right: what is being made, then what was made earlier.
const create = (left, right, live, flip) => `${nav('Create', live)}${page(`<div class="csplit${flip ? ' flip' : ''}"><div class="cleft">${left}</div><div class="cmade">${right}</div></div>`)}`;
const made = (now, nowNote, nowInner, earlierNote, earlierInner) => `<div class="rowh"><b>${now}</b><span class="label">${nowNote}</span></div>${nowInner}<div class="rowh" style="margin-top:10px"><b>Earlier</b><span class="label">${earlierNote}</span></div>${earlierInner}`;
const grid = (cols, inner) => `<div class="tiles" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${inner}</div>`;
const PROMPT = 'Storm clouds over the sea at dusk, the last light under them, oil painting';
const IMG = pill('Z-Image Turbo', '3.1 s/image');

add('Create-images.html', 'Create: images', W, H, create(`${useg(KINDS, 'Images')}
${mrun('Z-Image Turbo', 'Running · 16 GB')}
${label('Describe the image')}<div class="box ask">${PROMPT}</div>
${label('Shape · 1024 × 1024')}${seg(['Square', 'Wide', 'Tall'], 'Square')}
${label('How many')}${seg([1, 2, 4], 4)}
${kv([['Steps', '8'], ['Seed', 'A new one each time'], ['Guidance', 'Not used by this model']])}
<div class="sp"></div>${btn('Cancel', 'neg full')}<div class="after">2 of 4 made · about 5 s left</div>`,
made('Now', 'Image 3 of 4 · step 5 of 8', grid(4, `${tile(pic(...BATCH[0]))}${tile(pic(...BATCH[1]))}${tile(`${pic(...BATCH[2], 'pic soft')}<span class="cap">5 of 8</span><div class="tbar"><i style="width:62%"></i></div>`)}${tile('<div class="mid">Waiting</div>')}`),
  '214 images · 1.9 GB on this machine', grid(6, EARLIER.map((e) => tile(pic(...e))).join(''))), IMG));

add('Create-image-open.html', 'Create: one image, opened', W, H, create(
  `<div style="align-self:flex-start;display:flex;align-items:center;gap:4px;color:var(--muted);font-size:13px">${ic('left', 14)}Images</div><div class="tile" style="width:560px;flex:none">${pic(...BATCH[0])}</div><div class="sp"></div>`,
  `<div class="rowh"><b>Today, 14:02</b><span class="label">1 of 4</span></div>
${label('Asked for')}<div class="box">${PROMPT}</div>
${kv([['Model', 'Z-Image Turbo'], ['Size', '1024 × 1024'], ['Steps', '8'], ['Seed', '418 207 733'], ['Took', '3.1 s']])}
${btn('Save', 'go full', 'margin-top:6px')}
<div style="display:flex;gap:8px">${btn('More like this', '', 'flex:1;padding:0')}${btn('Change it', '', 'flex:1;padding:0')}</div>
${btn('Make a clip from it', 'full')}
<div class="after">Change it and Make a clip switch to the model that does it</div>
<div class="sp"></div><div class="after" style="text-decoration:underline;text-underline-offset:3px">Delete</div>`, IMG, true));

const clip = (p, len) => tile(`${p}<div class="mid"><span class="playb">${ic('play', 18)}</span></div><span class="cap r">${len}</span>`, 'wide');
add('Create-video.html', 'Create: video', W, H, create(`${useg(KINDS, 'Video')}
${mrun('Wan2.2 TI2V 5B', 'Running · 24 GB')}
${label('Describe the clip')}<div class="box ask">The clouds roll in over the water, slow camera push, lightning far off</div>
${label('Shape · 1280 × 720')}${seg(['Wide', 'Tall'], 'Wide')}
${label('Length')}${seg(['3 s', '5 s'], '5 s')}
<div class="sp"></div>${btn('Cancel', 'neg full')}<div class="after">About 4 min left</div>`,
made('Now', 'Step 22 of 50 · about 4 min left', grid(3, tile(`${pic(...BATCH[1], 'pic soft')}<span class="cap">22 of 50</span><div class="tbar"><i style="width:44%"></i></div>`, 'wide')),
  '9 clips · 310 MB on this machine', grid(3, `${clip(pic('clouds', 80, 60, 200, 'day'), '5 s')}${clip(pic('fresco', 60, 45, 260, 'gold'), '3 s')}${clip(pic('clouds', 20, 85, 230, 'night'), '5 s')}${clip(pic('clouds', 45, 30, 260, 'dusk'), '5 s')}${clip(pic('fresco', 20, 55, 300, 'ink'), '3 s')}${clip(pic('clouds', 60, 15, 300, 'sea'), '5 s')}`)), pill('Wan2.2 TI2V 5B', '44%')));

const SAY = 'The model has finished loading and is ready. Three requests are waiting, and the first one will start now.';
const heard = (text, sub) => `<div class="item"><span class="playb sm">${ic('play', 13)}</span><span class="grow"><b>${text}</b><small>${sub}</small></span><span class="vact">Save</span></div>`;
add('Create-speech.html', 'Create: speech', W, H, create(`${useg(KINDS, 'Speech')}
${mrun('Kokoro 82M', 'Running · 2 GB')}
${label('What to say')}<div class="box ask">${SAY}</div>
${label('Voice')}<div class="field"><span>Bella · American English</span>${ic('down', 14)}</div>
<div class="sp"></div>${btn('Speak', 'go full')}<div class="after">Starts playing in under a second</div>`,
made('Now', 'Bella', `<div class="player"><span class="playb on">${ic('pause', 18)}</span>${wave(110, 0.37, 7)}<span class="time">0:03 / 0:08</span></div>`,
  '31 recordings · 12 MB on this machine', `<div>${heard('Good morning. Here is what changed overnight.', 'Bella · 0:41 · today, 09:12')}${heard('Chapter one. It was the best of times, it was the worst of times', 'Emma · 6:03 · yesterday')}${heard('Your build has finished with two warnings.', 'Adam · 0:04 · yesterday')}${heard('Bonjour, et bienvenue.', 'Siwis · 0:02 · Dec 2')}</div>`), pill('Kokoro 82M')));

const past = (name, sub) => `<div class="item"><span class="grow"><b>${name}</b><small>${sub}</small></span><span class="vact">Open</span></div>`;
add('Create-transcribe.html', 'Create: transcribe', W, H, create(`${useg(KINDS, 'Transcribe')}
${mrun('Whisper large-v3 turbo', 'Running · 4 GB')}
${label('A recording')}<div class="drop"><b>standup-dec-4.m4a</b><span>42 min · drop another file to replace it</span></div>
<div class="sp"></div>${btn('Transcribe', 'go full')}${btn('Record instead', 'full')}<div class="after">About 80 s for this file</div>`,
`<div class="rowh"><b>standup-dec-4.m4a</b><span class="acts"><span class="vact">Copy</span><span class="vact">Save</span></span></div>
<div style="display:flex;flex-direction:column;gap:12px;font-size:15px;line-height:1.65;max-width:700px">
<p>Let’s start with the release. Where are we on the Windows build? It passed last night. The installer is signed, and I checked it on a clean machine this morning.</p>
<p>Good. And the update from the last version, does that keep the settings? It does now. There was one case where the background picture was lost, and that is fixed.</p>
<p>I can take the notes for the release page if someone sends me the list of changes. I will send it after this call.</p></div>
<div class="rowh" style="margin-top:14px"><b>Earlier</b><span class="label">12 texts on this machine</span></div>
<div>${past('interview-take-2.wav', '18 min · yesterday')}${past('Recorded Dec 3, 16:20', '2 min · Dec 3')}${past('lecture-07.mp3', '1 h 12 min · Dec 1')}</div>`, pill('Whisper large-v3 turbo')));

// ================= Text that is written in blocks =================
const toks = (words, cls = () => '') => `<div class="toks">${words.map((w, i) => `<u class="${cls(i)}">${w}</u>`).join('')}</div>`;
const SENT = 'The disk filled up because nothing ever deletes the old blocks , so the cache only grows .'.split(' ');
const NOISE = 'of blue the , when seven is cache and run so . to disk it up was a'.split(' ');
const HALF = [1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0];
const fr = (name, inner) => `<div class="frame"><span>${name}</span>${inner}</div>`;
const point = (head, text) => `<div><b style="display:block;font:600 18px var(--ui);letter-spacing:-.01em">${head}</b><span class="label" style="display:block;margin-top:4px;font-size:13px">${text}</span></div>`;
const TEXT = pill('Qwen3.6 27B', '84 tok/s');
add('Explain-diffusion.html', 'Two ways to write', W, H, `${nav('Models', TEXT)}${page(`<div class="pwrap wide" style="padding-top:40px">
<div class="ptitle">Two ways to write</div><div class="psub">Most text models write one word after another. A few write a whole block at once.</div>
<div class="two" style="margin-top:28px">
<div><div class="rowh"><b>One word after another</b><span class="label">Nearly every model</span></div>
${fr('Start', toks(SENT, (i) => (i < 3 ? '' : 'e')))}${fr('Middle', toks(SENT, (i) => (i < 9 ? '' : 'e')))}${fr('Done', toks(SENT))}</div>
<div><div class="rowh"><b>A whole block at once</b><span class="label">Diffusion models, like DiffusionGemma</span></div>
${fr('Start', toks(NOISE, () => 'n'))}${fr('Middle', toks(SENT.map((w, i) => (HALF[i] ? w : NOISE[i])), (i) => (HALF[i] ? '' : 'n')))}${fr('Done', toks(SENT))}</div>
</div>
<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:48px;margin-top:40px">
${point('Much faster', 'About five times the speed, for one person.')}${point('A little less exact', 'It scores below the same model written word by word.')}${point('A slower start', 'The first words wait for the first block.')}</div>
<p class="label" style="margin-top:36px;font-size:13px">In the app it is a text model like any other. It gets a mark in the list, and nothing else changes.</p>
</div>`)}`);

const cap = (icon, name) => `<span>${ic(icon, 14)}${name}</span>`;
const mitem = (name, sub, { sel, tag, caps = [], cant } = {}) => `<div class="mitem${sel ? ' sel' : ''}${cant ? ' cant' : ''}"><span class="at"><b>${name}${tag ? `<em>${tag}</em>` : ''}</b><small>${sub}</small></span><span class="ics">${caps.map((c) => ic(c, 14)).join('')}</span></div>`;
const modelsLeft = (count, on, rows) => `<div class="mleft"><div class="ptitle">Models</div><div class="psub">${count} this machine can start, newest first</div>${useg(['All', 'Text', ...KINDS], on, 'margin-top:14px')}<div class="mlist">${rows}</div></div>`;
add('Models-diffusion.html', 'Models: a diffusion model', W, H, `${nav('Models', TEXT)}${page(`<div class="msplit">
${modelsLeft(4, 'Text', `${label('2× RTX 3090 24 GB')}
${mitem('Qwen3.6 27B', 'llama.cpp · 128K', { tag: 'Running', caps: ['vision', 'think', 'tools'] })}
${mitem('DiffusionGemma 26B-A4B', 'Jun 2026 · vLLM · 256K', { sel: true, caps: ['blocks', 'vision', 'think', 'tools'] })}
${mitem('Gemma 4 26B-A4B', 'vLLM · 256K', { caps: ['vision', 'think', 'tools'] })}
${mitem('Gemma 4 12B', 'llama.cpp · 128K', { caps: ['vision', 'tools'] })}`)}
<div class="mright"><div><div class="nname">DiffusionGemma 26B-A4B</div><div class="nsub">Jun 2026 · vLLM · 256K</div></div>
<div class="mcaps">${cap('blocks', 'Writes in blocks')}${cap('vision', 'Vision')}${cap('think', 'Thinking')}${cap('tools', 'Tool calls')}</div>
<p class="label" style="font-size:13px;max-width:460px">Writes in blocks: much faster, a little less exact.</p>
${kv([['Intelligence', '52'], ['C1 speed', '742 tok/s'], ['Context', '256K'], ['Requests at once', '4'], ['GPUs', '2'], ['Download', '28 GB']])}
<div class="macts">${btn('Switch to this model', 'go')}${btn('Edit')}</div>
</div></div>`)}`);

// ================= The rest of the app =================
const stat = (v, l, live) => `<div class="stat${live ? ' live' : ''}"><b>${v}</b><span class="label">${l}</span></div>`;
add('Home-image.html', 'Home: an image model runs', W, H, `<div class="art" style="background-image:url(img/clouds.jpg);background-position:50% 40%;filter:brightness(.9) contrast(1.04)"></div><div class="navshade"></div><div class="cfade"></div>${nav('Home', IMG)}
<div class="cbot"><div class="cin"><div class="ctitle"><div class="nname">Z-Image Turbo</div><div class="nsub">Running · vLLM-Omni</div></div><div class="stats">${stat('3.1 s', 'Per image', true)}${stat('24', 'Images this run')}${stat('1,284', 'Lifetime images')}</div><div class="cright">${btn('Make images', 'go', 'min-width:150px')}${btn('Stop', 'neg')}</div></div></div>`, false);

add('Models-kinds.html', 'Models: by kind', W, H, `${nav('Models', IMG)}${page(`<div class="msplit">
${modelsLeft(3, 'Images', `${label('1× RTX 3090 24 GB')}
${mitem('Z-Image Turbo', 'vLLM-Omni · 16 GB', { sel: true, tag: 'Running' })}
${mitem('FLUX.2 klein 4B', 'vLLM-Omni · 13 GB')}
${mitem('Qwen-Image 2.1', 'vLLM-Omni · 20 GB')}
${label('Can’t be started here')}
${mitem('FLUX 3 Image Klein', 'Needs more than 24 GB on one GPU', { cant: true })}`)}
<div class="mright"><div><div class="nname">Z-Image Turbo</div><div class="nsub">vLLM-Omni · Apache 2.0</div></div>
${kv([['Per image', '3.1 s'], ['Memory', '16 GB'], ['Download', '21 GB']])}
<div class="macts">${btn('Make images', 'go')}${btn('Stop', 'neg')}</div>
${label('Model card', 'margin-top:6px')}<p style="font-size:13px;line-height:1.6;color:#d6d3cd;max-width:520px"><span style="color:var(--text);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line)">Tongyi-MAI/Z-Image-Turbo</span> · apache-2.0<br>A 6B image model made to run in few steps. It writes English and Chinese text inside images…</p>
</div></div>`)}`);

const heat = [0, 0, 1, 0, 2, 0, 0, 0, 1, 3, 0, 0, 2, 1, 0, 0, 0, 4, 2, 0, 1, 0, 3, 1, 0, 0, 2, 0, 1, 1, 0, 4, 3, 0, 0, 2, 2, 1, 0, 0, 3, 0, 0, 1, 4, 2, 0, 0, 1, 0, 2, 3, 0, 1, 0, 0, 4, 2, 1, 0, 0, 3, 1, 0, 2, 0, 0, 4, 1, 2, 0, 3, 0, 0, 1, 2, 4, 0, 1, 0, 3, 2, 0, 0];
const SHADE = ['var(--surface)', 'rgba(242,239,233,.2)', 'rgba(242,239,233,.42)', 'rgba(242,239,233,.68)', 'var(--accent)'];
const umodel = (name, n, pct) => `<div class="umodel"><span>${name}</span><b>${n}</b><span>${pct}%</span><i><u style="width:${pct}%"></u></i></div>`;
add('Usage-kinds.html', 'Usage: by kind', W, H, `${nav('Usage', IMG)}${page(`<div class="pwrap wide"><div class="ptitle">Usage</div>
<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;margin-top:16px">
<div style="display:flex;flex-direction:column;gap:10px">
${useg(['This run', 'Today', 'Month', 'All time'], 'All time', 'max-width:420px')}
<div class="tabs" style="margin-top:4px">${['Text', 'Images', 'Video', 'Speech', 'Transcribe'].map((k) => `<span${k === 'Images' ? ' class="on"' : ''}>${k}</span>`).join('')}</div>
<div class="hero" style="margin-top:10px"><b>1,284</b><span>images made on this machine · 312 this month</span></div>
${label('Growth', 'margin-top:8px')}
<svg viewBox="0 0 400 110" width="100%" height="110" preserveAspectRatio="none"><path d="M0 104 L40 100 L80 96 L120 88 L160 84 L200 66 L240 60 L280 44 L320 36 L360 18 L400 8 L400 110 L0 110Z" fill="rgba(242,239,233,.08)"/><path d="M0 104 L40 100 L80 96 L120 88 L160 84 L200 66 L240 60 L280 44 L320 36 L360 18 L400 8" fill="none" stroke="#f2efe9" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
${label('By model', 'margin-top:8px')}
<div style="display:flex;flex-direction:column;gap:10px">${umodel('Z-Image Turbo', '1,012', 79)}${umodel('Qwen-Image 2.1', '201', 16)}${umodel('FLUX.2 klein 4B', '71', 5)}</div>
</div>
<div style="display:flex;flex-direction:column;gap:10px">${label('Activity')}
<div class="tabs" style="width:300px"><span class="on">Days</span><span>Weeks</span><span>Months</span></div>
<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:6px"><span>Sep</span><span>Oct</span><span>Nov</span><span>Dec</span></div>
<div class="cal" style="grid-template-columns:repeat(12,1fr)">${heat.map((v) => `<i style="background:${SHADE[v]}"></i>`).join('')}</div>
<div style="font-size:12px;color:var(--muted)"><b style="display:block;color:var(--text);font-weight:500">Dec 5</b>24 images</div>
</div></div></div>`)}`);

// ================= Add-ons: a kind is downloaded when it is asked for =================
// A new install is today's app. Each kind is one row: Add downloads its engine and a first model, Remove deletes them.
const addon = (name, what, state, act, bar) => `<div class="item addon"><span class="grow"><b>${name}</b><small>${what}</small>${bar == null ? '' : `<div class="bar"><i style="width:${bar}%"></i></div>`}</span><span class="label">${state}</span><span class="vact${act === 'Add' ? '' : ' muted'}">${act}</span></div>`;
const ADDONS = [['Images', 'Make pictures from a description', 'Added · 30 GB', 'Remove'], ['Speech', 'Read text aloud in a voice you pick', '1.1 of 3 GB', 'Cancel', 37],
  ['Transcribe', 'Turn a recording into text', 'About 6 GB', 'Add'], ['Video', 'Make short clips from a description', 'About 33 GB', 'Add']];
add('Models-before.html', 'Before: a new install', W, H, `${nav('Models', TEXT, false)}${page(`<div class="msplit">
<div class="mleft"><div class="ptitle">Models</div><div class="psub">3 this machine can start, newest first</div><div class="mlist">${label('2× RTX 3090 24 GB')}
${mitem('Qwen3.6 27B', 'llama.cpp · 128K', { sel: true, tag: 'Running', caps: ['vision', 'think', 'tools'] })}
${mitem('Gemma 4 26B-A4B', 'vLLM · 256K', { caps: ['vision', 'think', 'tools'] })}
${mitem('Gemma 4 12B', 'llama.cpp · 128K', { caps: ['vision', 'tools'] })}
<div class="item more"><span class="grow"><b>More kinds of model</b><small>Images, video, speech, transcription</small></span><span class="vact">Add</span></div></div></div>
<div class="mright"><div><div class="nname">Qwen3.6 27B</div><div class="nsub">Running · llama.cpp · 128K</div></div>
<div class="mcaps">${cap('vision', 'Vision')}${cap('think', 'Thinking')}${cap('tools', 'Tool calls')}</div>
${kv([['Intelligence', '58'], ['C1 speed', '84 tok/s'], ['Context', '128K'], ['GPUs', '2'], ['Download', '17 GB']])}
<div class="macts">${btn('Stop', 'neg')}${btn('Edit')}</div>
</div></div>`)}`);

add('Addons.html', 'Add-ons: one row for each kind', W, H, `${nav('Settings', TEXT)}${page(`<div class="ssplit">
<div class="smenu"><span>Home screen</span><span>Background</span><span class="on">Add-ons</span><span>API endpoints</span><span>Registry</span><span>Hugging Face token</span></div>
<div><div class="ptitle">Add-ons</div><div class="psub">Local AI starts with text models. Add another kind when you want it.</div>
<div style="margin-top:20px">${ADDONS.map((a) => addon(...a)).join('')}</div>
<p class="label" style="margin-top:16px;max-width:560px;line-height:1.6">Adding a kind downloads its engine and a first model picked for this machine. Removing it frees the space and keeps what you made.</p>
</div></div>`)}`);

add('Create-first.html', 'After: only what you added', W, H, create(`${useg(['Images', `<span style="display:inline-flex;margin-right:6px">${ic('plus', 13)}</span>Add a kind`], 'Images')}
${mrun('Z-Image Turbo', 'Running · 16 GB')}
${label('Describe the image')}<div class="box ask">${PROMPT}</div>
${label('Shape · 1024 × 1024')}${seg(['Square', 'Wide', 'Tall'], 'Square')}
${label('How many')}${seg([1, 2, 4], 4)}
<div class="sp"></div>${btn('Generate', 'go full')}<div class="after">4 images · about 12 s</div>`,
`<div class="rowh"><b>Earlier</b><span class="label">8 images · 71 MB on this machine</span></div>${grid(4, EARLIER.slice(0, 8).map((e) => tile(pic(...e))).join(''))}`, IMG));

// ================= The bar panel =================
const PW = 360, PH = 640;
const ptop = (title) => (title ? `<div class="top"><span class="title">${title}</span><span class="x">${ic('close', 16)}</span></div>` : `<div class="top"><div class="mark chip">${DOVE}<span class="who">workstation</span></div><div class="topr chip"><span>${ic('grow')}</span><span>${ic('menu')}</span></div></div>`);
add('Panel-home.html', 'Panel: Home, an image model runs', PW, PH, `<div class="pn">${ptop()}<div class="part" style="background-image:url(img/clouds.jpg);background-position:50% 35%"></div>
<div class="word">Z-Image Turbo</div><div class="line">Running · vLLM-Omni</div>
<div class="stats" style="margin-top:6px">${stat('3.1 s', 'Per image', true)}${stat('8', 'Steps')}${stat('24', 'Images this run')}${stat('1,284', 'Lifetime images')}</div>
<div class="sp"></div>${btn('Make images', 'go full')}${btn('Stop', 'neg full')}</div>`, false);
add('Panel-images.html', 'Panel: images', PW, PH, `<div class="pn">${ptop('Images')}
<div class="box" style="min-height:74px">${PROMPT}</div>
${seg(['Square', 'Wide', 'Tall'], 'Square')}
${btn('Generate', 'go full')}<div class="after">4 images · about 12 s</div>
${grid(2, `${tile(pic(...BATCH[0]))}${tile(pic(...BATCH[1]))}${tile(pic(...BATCH[2]))}${tile(pic('clouds', 40, 60, 320, 'dusk'))}`)}</div>`, false);
add('Panel-speech.html', 'Panel: speech', PW, PH, `<div class="pn">${ptop('Speech')}
<div class="box" style="min-height:130px">${SAY}</div>
<div class="field"><span>Bella · American English</span>${ic('down', 14)}</div>
${btn('Speak', 'go full')}
<div class="player" style="margin-top:4px;padding:12px"><span class="playb sm on">${ic('pause', 13)}</span>${wave(40, 0.37, 7, 30)}<span class="time">0:03 / 0:08</span></div></div>`, false);
add('Panel-transcribe.html', 'Panel: transcribe', PW, PH, `<div class="pn">${ptop('Transcribe')}
<div class="rowh" style="margin-top:4px"><b style="font-size:13px">Recorded just now</b><span class="vact">Copy</span></div>
<p style="font-size:16px;line-height:1.55">So the plan for tomorrow is simple. We ship the fix in the morning, watch the numbers until noon, and if nothing moves we tell everyone it is done.</p>
<div class="sp"></div>${btn('Record', 'go full')}${btn('Choose a file', 'full')}</div>`, false);
add('Panel-addons.html', 'Panel: add-ons', PW, PH, `<div class="pn">${ptop('Add-ons')}
<div class="label" style="line-height:1.5">Local AI starts with text models. Add another kind when you want it.</div>
<div>${ADDONS.map(([name, , state, act, bar]) => `<div class="item"><span class="grow"><b>${name}</b><small>${state}</small>${bar == null ? '' : `<div class="bar" style="margin-top:6px"><i style="width:${bar}%"></i></div>`}</span><span class="vact${act === 'Add' ? '' : ' muted'}">${act}</span></div>`).join('')}</div>
<div class="sp"></div><div class="after">Each one downloads its engine and a first model</div></div>`, false);

// ================= The canvas =================
const ROWS = [
  ['Create: one layout for every kind', ['Create-images', 'Create-image-open', 'Create-video', 'Create-speech', 'Create-transcribe'], 'Every kind uses the Images layout. Left: the model, one box, at most two choices, one button. Right: what is being made, then what was made earlier.'],
  ['Add-ons: nothing is there until you add it', ['Models-before', 'Addons', 'Create-first'], 'A new install is today’s app. Adding a kind downloads its engine and a first model. Create then shows that kind, and only that kind. The other rows show a machine with all four added.'],
  ['Text that is written in blocks', ['Explain-diffusion', 'Models-diffusion'], 'A diffusion model is a text model like any other. It gets a mark in the list and one line saying what the mark means. Nothing else changes.'],
  ['The rest of the app', ['Home-image', 'Models-kinds', 'Usage-kinds'], 'One model runs at a time, as today. Home’s button and numbers follow its kind. Models and Usage get a switch for the kind.'],
  ['In the bar panel', ['Panel-home', 'Panel-images', 'Panel-speech', 'Panel-transcribe', 'Panel-addons'], 'The same screens at panel width.'],
];
const canvas = { title: 'Local AI model kinds', boards: {}, order: [], notes: {} };
let y = 0;
ROWS.forEach(([title, names, note], r) => {
  let x = 0;
  canvas.notes[`t${r}`] = { x: 0, y: y - 240, text: title, kind: 'title1' };
  canvas.notes[`n${r}`] = { x: -360, y, w: 280, text: note, fill: 'gray' };
  let tall = 0;
  for (const n of names) { const b = boards[`${n}.html`]; canvas.boards[`${n}.html`] = { x, y, w: b.w, h: b.h, title: b.title }; canvas.order.push(`${n}.html`); x += b.w + 80; tall = Math.max(tall, b.h); }
  y += tall + 360;
});
mkdirSync(out, { recursive: true });
for (const [file, b] of Object.entries(boards)) writeFileSync(out + file, b.html);
writeFileSync(`${out}canvas.json`, `${JSON.stringify(canvas, null, 1)}\n`);
if (process.argv[2] === 'shots') {
  mkdirSync(`${here}preview`, { recursive: true });
  const font = '@font-face { font-family: "Hanken Grotesk"; src: url(../../../../../web/fonts/hanken.woff2) format("woff2"); font-weight: 400 700; }';
  for (const [file, b] of Object.entries(boards)) writeFileSync(`${here}preview/${file}`, `<!doctype html><meta charset="utf-8"><base href="../canvas/project/"><style>${font} html,body{margin:0;background:#161616} #b{width:${b.w}px;height:${b.h}px}</style><div id="b">${b.html.replace(FONT, '')}</div>`);
  writeFileSync(`${here}preview/sizes.json`, JSON.stringify(Object.fromEntries(Object.entries(boards).map(([f, b]) => [f, [b.w, b.h]]))));
}
console.log(`${Object.keys(boards).length} artboards`);
