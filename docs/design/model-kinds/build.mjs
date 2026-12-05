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
const LIVE = '<div class="nlive"><i></i><span>Qwen3.6 27B</span><em>84 tok/s</em><em>+3</em></div>';
const nav = (on, live = LIVE) => `<div class="nav"><div class="mark chip">${DOVE}<span class="who">workstation</span></div><div class="nlinks">${['Home', 'Models', 'Create', 'Agents', 'Machines', 'Usage', 'Settings'].map((n) => `<span${n === on ? ' class="on"' : ''}>${n}</span>`).join('')}</div><div class="nr">${live}<span class="fsb">${ic('shrink')}</span></div></div>`;
const label = (t, style = '') => `<div class="label"${style && ` style="${style}"`}>${t}</div>`;
const seg = (list, on, no = []) => `<div class="seg">${list.map((v) => `<span class="${v === on ? 'on' : no.includes(v) ? 'no' : ''}">${v}</span>`).join('')}</div>`;
const useg = (list, on, style = '') => `<div class="useg"${style && ` style="${style}"`}>${list.map((v) => `<span${v === on ? ' class="on"' : ''}>${v}</span>`).join('')}</div>`;
const kv = (rows, small = true) => `<div class="kv${small ? ' small' : ''}">${rows.map(([k, v]) => `<span class="label">${k}</span><b>${v}</b>`).join('')}</div>`;
const range = (pct) => `<div class="range"><i style="width:${pct}%"></i><u style="left:${pct}%"></u></div>`;
const btn = (t, kind = '', style = '') => `<div class="btn ${kind}"${style && ` style="${style}"`}>${t}</div>`;
const KINDS = ['Images', 'Video', 'Speech', 'Transcribe'];
const mrun = (name, where, act = 'Change') => `<div class="mrun"><span><b><i></i>${name}</b>${where}</span><span class="vact">${act}</span></div>`;
const opt = (name, sub, on, no) => `<div class="opt${no ? ' no' : ''}"><span><b>${name}</b><small>${sub}</small></span><span class="switch${on ? ' on' : ''}"></span></div>`;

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
const level = (n, seed) => `<div class="level">${Array.from({ length: n }, (_, i) => `<i style="height:${4 + Math.round(Math.abs(Math.sin(i * 1.7 + seed)) * 18)}px;opacity:${i > n - 6 ? 0.3 : 1}"></i>`).join('')}</div>`;

const boards = {};
const add = (file, title, w, h, html, paged = true) => { boards[file] = { title, w, h, html: `${FONT}\n<style>\n${CSS}</style>\n<div class="ab${paged ? ' paged' : ''}">\n${html}\n</div>\n` }; };
const page = (inner) => `<div class="page">${inner}</div>`;
const W = 1280, H = 760;

// ================= Text diffusion =================
const toks = (words, cls = () => '') => `<div class="toks">${words.map((w, i) => `<u class="${cls(i)}">${w}</u>`).join('')}</div>`;
const SENT = 'The disk filled up because nothing ever deletes the old blocks , so the cache only grows .'.split(' ');
const NOISE = 'of blue the , when seven is cache and run so . to disk it up was a'.split(' ');
const PASS9 = [1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 0];
const fr = (name, inner) => `<div class="frame"><span>${name}</span>${inner}</div>`;
add('Explain-diffusion.html', 'Two ways to write', W, H, `${nav('Models')}${page(`<div class="pwrap wide" style="padding-top:26px">
<div class="ptitle">Two ways to write</div><div class="psub">What a diffusion text model does differently, and what that changes for you</div>
<div class="two" style="margin-top:18px">
<div><div class="rowh"><b>One word after another</b><span class="label">Qwen, Gemma 4, DeepSeek: nearly every model</span></div>
${fr('Step 3', toks(SENT, (i) => (i < 3 ? '' : 'e')))}${fr('Step 9', toks(SENT, (i) => (i < 9 ? '' : 'e')))}${fr('Step 17', toks(SENT))}
<p class="label" style="margin-top:8px">Each word waits for the one before it. The first word arrives at once; speed is one word per step.</p></div>
<div><div class="rowh"><b>A whole block at once</b><span class="label">DiffusionGemma, LLaDA, Nemotron Labs Diffusion</span></div>
${fr('Pass 1', toks(NOISE, () => 'n'))}${fr('Pass 9', toks(SENT.map((w, i) => (PASS9[i] ? w : NOISE[i])), (i) => (PASS9[i] ? '' : 'n')))}${fr('Pass 22', toks(SENT))}
<p class="label" style="margin-top:8px">256 slots start as noise and are all corrected together, pass after pass, for at most 48 passes. When a block settles it is kept and the next one starts.</p></div>
</div>
<div class="cmp" style="margin-top:20px">
<span class="label"></span><span class="label">Gemma 4 26B, one after another</span><span class="label">DiffusionGemma 26B, in blocks</span>
<span class="label">Speed for one person</span><span>1×</span><b>About 5×</b>
<span class="label">First words</span><b>At once</b><span>After the first block: about 10× later</span>
<span class="label">Quality</span><b>Higher: 77.1 on LiveCodeBench</b><span>Lower: 69.1</span>
<span class="label">People at once</span><b>Many</b><span>4 at most</span>
<span class="label">Good for</span><span>Hard problems, long agent runs, many users</span><span>Fast drafts, rewriting, filling in text in place</span>
</div>
<p class="label" style="margin-top:14px">In the app it is still a text model: the same address, the same agents. Three things change, on the next three screens.</p>
</div>`)}`);

const cap = (icon, name) => `<span>${ic(icon, 14)}${name}</span>`;
const mitem = (name, sub, { sel, tag, caps = [], cant } = {}) => `<div class="mitem${sel ? ' sel' : ''}${cant ? ' cant' : ''}"><span class="at"><b>${name}${tag ? `<em>${tag}</em>` : ''}</b><small>${sub}</small></span><span class="ics">${caps.map((c) => ic(c, 14)).join('')}</span></div>`;
const kindbar = (on) => useg(['All', 'Text', ...KINDS], on, 'margin-top:14px');
const modelsLeft = (count, on, rows) => `<div class="mleft"><div class="ptitle">Models</div><div class="psub">${count} this machine can start, newest first</div>${kindbar(on)}<div class="mlist">${rows}</div></div>`;
add('Models-diffusion.html', 'Models: a diffusion model', W, H, `${nav('Models')}${page(`<div class="msplit">
${modelsLeft(9, 'Text', `${label('2× RTX 3090 24 GB')}
${mitem('Qwen3.6 27B', 'llama.cpp · 128K', { tag: 'Running', caps: ['vision', 'think', 'tools'] })}
${mitem('DiffusionGemma 26B-A4B', 'Jun 2026 · vLLM · 256K · writes in blocks', { sel: true, caps: ['blocks', 'vision', 'think', 'tools'] })}
${mitem('Gemma 4 26B-A4B', 'vLLM · 256K', { caps: ['vision', 'think', 'tools'] })}
${mitem('Nemotron Labs Diffusion 8B', 'vLLM · writes in blocks or one word at a time', { caps: ['blocks'] })}
${label('1× RTX 3090 24 GB')}
${mitem('Qwen3.6 27B', 'llama.cpp · 64K', { caps: ['vision', 'think', 'tools'] })}
${mitem('Gemma 4 12B', 'llama.cpp · 128K', { caps: ['vision', 'tools'] })}`)}
<div class="mright"><div><div class="nname">DiffusionGemma 26B-A4B</div><div class="nsub">Jun 2026 · vLLM · 256K</div></div>
<div class="mcaps">${cap('blocks', 'Writes in blocks')}${cap('vision', 'Vision')}${cap('think', 'Thinking')}${cap('tools', 'Tool calls')}</div>
<div class="box note" style="max-width:460px">Writes 256 tokens at a time and corrects them together, instead of one word after another. Much faster for one person. It scores below Gemma 4 of the same size, and its first words take longer to arrive.</div>
${kv([['Intelligence', '52'], ['C1 speed', '742 tok/s'], ['First words', 'after 1.4 s'], ['Context', '256K'], ['Requests at once', '4 at most'], ['GPUs', '2'], ['Download', '28 GB']])}
<div class="macts">${btn('Switch to this model', 'go')}${btn('Edit')}</div>
</div></div>`)}`);

add('Edit-diffusion.html', 'Edit: a diffusion model', W, H, `${nav('Models')}${page(`<div class="msplit">
${modelsLeft(9, 'Text', `${label('2× RTX 3090 24 GB')}
${mitem('Qwen3.6 27B', 'llama.cpp · 128K', { tag: 'Running', caps: ['vision', 'think', 'tools'] })}
${mitem('DiffusionGemma 26B-A4B', 'Jun 2026 · vLLM · 256K · writes in blocks', { sel: true, caps: ['blocks', 'vision', 'think', 'tools'] })}
${mitem('Gemma 4 26B-A4B', 'vLLM · 256K', { caps: ['vision', 'think', 'tools'] })}
${mitem('Nemotron Labs Diffusion 8B', 'vLLM · writes in blocks or one word at a time', { caps: ['blocks'] })}`)}
<div class="mright" style="gap:8px"><div style="margin-bottom:6px"><div class="nname">DiffusionGemma 26B-A4B</div><div class="nsub">vLLM</div></div>
${label('Context 256K')}${range(78)}
${label('GPUs', 'margin-top:6px')}${seg([1, 2], 2)}
${label('Requests at once · this model takes 4 at most', 'margin-top:6px')}${seg([1, 2, 4, 8], 4, [8])}
${label('Block · tokens written together', 'margin-top:6px')}${seg([128, 256], 256)}
${label('Passes over a block, at most 48', 'margin-top:6px')}${range(100)}
${opt('Stop early', 'Keep a block as soon as it settles', true)}
${label('Arguments', 'margin-top:6px')}<div class="box mono" style="min-height:64px">--max-num-seqs 4 --generation-config vllm --gpu-memory-utilization 0.85<br>--diffusion-config '{"canvas_length":256}' --reasoning-parser gemma4<br>--enable-auto-tool-choice --tool-call-parser gemma4</div>
<div class="macts" style="margin-top:8px">${btn('Save', 'go')}</div>
</div></div>`)}`);

const stat = (v, l, live) => `<div class="stat${live ? ' live' : ''}"><b>${v}</b><span class="label">${l}</span></div>`;
const home = (art, name, line, stats, buttons, widgets = '', live = LIVE) => `<div class="art" style="background-image:url(img/${art[0]}.jpg);background-position:${art[1]};filter:${art[2]}"></div><div class="navshade"></div><div class="cfade"></div>${nav('Home', live)}
<div class="cbot">${widgets && `<div class="cwid">${widgets}</div>`}<div class="cin"><div class="ctitle"><div class="nname">${name}</div><div class="nsub">${line}</div></div><div class="stats">${stats}</div><div class="cright">${buttons}</div></div></div>`;
const OPEN = `${btn('Open Pi', 'go', 'min-width:150px')}${btn(ic('down'), '', 'width:44px;padding:0')}${btn('Stop', 'neg')}`;
add('Home-diffusion.html', 'Home: a diffusion model runs', W, H, home(['fresco', '50% 30%', 'grayscale(1) brightness(.8) contrast(1.08)'], 'DiffusionGemma 26B-A4B', 'Running · vLLM · 256K · writes in blocks',
  `${stat('742', 'Decode tok/s', true)}${stat('1.4 s', 'First words')}${stat('18.2K', 'Session tokens')}${stat('4.1M', 'Lifetime tokens')}`, OPEN, '', '<div class="nlive"><i></i><span>DiffusionGemma 26B-A4B</span><em>742 tok/s</em></div>'), false);

// ================= Images =================
const create = (kind, left, right, flip, live) => `${nav('Create', live)}${page(`<div class="csplit${flip ? ' flip' : ''}"><div class="cleft">${left}</div><div class="cmade">${right}</div></div>`)}`;
const PROMPT = 'Storm clouds over the sea at dusk, the last light under them, oil painting';
add('Create-images.html', 'Create: images, while they are made', W, H, create('Images', `${useg(KINDS, 'Images')}
${mrun('Z-Image Turbo', 'Running · GPU 1 · 16 GB')}
${label('Describe the image')}<div class="box ask">${PROMPT}</div>
${label('Shape · 1024 × 1024')}${seg(['Square', 'Wide', 'Tall'], 'Square')}
${label('How many')}${seg([1, 2, 4], 4)}
${kv([['Steps', '8'], ['Seed', 'A new one each time'], ['Guidance', 'Not used by this model']])}
<div class="sp"></div>${btn('Cancel', 'neg full')}<div class="after">2 of 4 made · about 5 s left</div>`,
`<div class="rowh"><b>Now</b><span class="label">Image 3 of 4 · step 5 of 8</span></div>
<div class="tiles" style="grid-template-columns:repeat(4,minmax(0,1fr))">${tile(pic(...BATCH[0]))}${tile(pic(...BATCH[1]))}${tile(`${pic(...BATCH[2], 'pic soft')}<span class="cap">5 of 8</span><div class="tbar"><i style="width:62%"></i></div>`)}${tile('<div class="mid">Waiting</div>')}</div>
<div class="rowh" style="margin-top:10px"><b>Earlier</b><span class="label">214 images · 1.9 GB on this machine</span></div>
<div class="tiles" style="grid-template-columns:repeat(6,minmax(0,1fr))">${EARLIER.map((e) => tile(pic(...e))).join('')}</div>`));

add('Create-image-open.html', 'Create: one image, opened', W, H, create('Images',
  `<div style="align-self:flex-start;display:flex;align-items:center;gap:4px;color:var(--muted);font-size:13px">${ic('left', 14)}Images</div><div class="tile" style="width:560px;flex:none">${pic(...BATCH[0])}</div><div class="sp"></div>`,
  `<div class="rowh"><b>Today, 14:02</b><span class="label">1 of 4</span></div>
${label('Asked for')}<div class="box">${PROMPT}</div>
${kv([['Model', 'Z-Image Turbo'], ['Size', '1024 × 1024'], ['Steps', '8'], ['Seed', '418 207 733'], ['Took', '3.1 s']])}
${btn('Save', 'go full', 'margin-top:6px')}
<div style="display:flex;gap:8px">${btn('More like this', '', 'flex:1;padding:0')}${btn('Change it', '', 'flex:1;padding:0')}</div>
${btn('Make a clip from it', 'full')}
<div class="after">Change it uses Qwen-Image 2.1 · a clip uses Wan2.2, about 8 min</div>
<div class="sp"></div><div class="after" style="text-decoration:underline;text-underline-offset:3px">Delete</div>`, true));

// ================= Video =================
const job = (p, name, sub, bar, act) => `<div class="job">${tile(p, 'wide')}<span><b>${name}</b><small>${sub}</small>${bar}</span><span class="vact${act === 'Remove' ? ' muted' : ''}">${act}</span></div>`;
const clip = (p, len, name) => `<div>${tile(`${p}<div class="mid"><span class="playb">${ic('play', 18)}</span></div><span class="cap r">${len}</span>`, 'wide')}<div class="label" style="margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${name}</div></div>`;
add('Create-video.html', 'Create: video, with a queue', W, H, create('Video', `${useg(KINDS, 'Video')}
${mrun('Wan2.2 TI2V 5B', 'Running · GPU 1 · 24 GB')}
${label('Describe the clip')}<div class="box ask" style="min-height:76px">The clouds roll in over the water, slow camera push, lightning far off</div>
${label('Start from an image · optional')}<div class="field"><span style="display:flex;align-items:center;gap:10px"><span class="tile" style="width:28px;border-radius:3px">${pic(...BATCH[0])}</span>Storm clouds over the sea…</span><span class="vact muted">Remove</span></div>
${label('Length · this model makes up to 5 s')}${seg(['3 s', '5 s', '8 s'], '5 s', ['8 s'])}
${label('Size')}${seg(['480p', '720p'], '720p')}
${opt('Sound', 'This model makes silent clips', false, true)}
<div class="sp"></div>${btn('Add to the queue', 'go full')}<div class="after">About 8 min on this machine · the image model is stopped while it renders</div>`,
`<div class="rowh"><b>Queue</b><span class="label">Clips keep rendering with the window closed</span></div>
<div>${job(pic(...BATCH[1], 'pic soft'), 'Waves against a lighthouse, wide shot, grey morning', '720p · 5 s · step 22 of 50 · about 4 min left', '<div class="bar"><i style="width:44%"></i></div>', 'Cancel')}
${job('<div class="mid">Waiting</div>', 'The clouds roll in over the water, slow camera push', '720p · 5 s · starts in about 4 min', '', 'Remove')}</div>
<div class="rowh" style="margin-top:10px"><b>Finished</b><span class="label">9 clips · 310 MB on this machine</span></div>
<div class="tiles" style="grid-template-columns:repeat(3,minmax(0,1fr))">${clip(pic('clouds', 80, 60, 200, 'day'), '5 s', 'A slow drift through tall clouds, late afternoon')}${clip(pic('fresco', 60, 45, 260, 'gold'), '3 s', 'The painted hands, dust in the light, camera still')}${clip(pic('clouds', 20, 85, 230, 'night'), '5 s', 'Night sky clearing after rain')}</div>`, false, LIVE.replace('+3', '+1')));

// ================= Speech =================
const SAY = ['The model has finished loading and is ready. ', 'Three requests are waiting, and the first one will start now. You can close this window; I will keep working and tell you when everything is done.'];
const heard = (text, sub, playing) => `<div class="item"><span class="playb sm${playing ? ' on' : ''}">${ic(playing ? 'pause' : 'play', 13)}</span><span class="grow"><b>${text}</b><small>${sub}</small></span><span class="vact">Save</span></div>`;
add('Create-speech.html', 'Create: speech from text', W, H, create('Speech', `${useg(KINDS, 'Speech')}
${mrun('Kokoro 82M', 'Running · GPU 1 · 2 GB')}
${label('What to say')}<div class="box ask" style="min-height:132px">${SAY.join('')}</div>
${label('Voice')}<div class="field"><span style="display:flex;align-items:center;gap:10px"><span class="playb sm">${ic('play', 13)}</span>Bella · American English</span><span class="vact">Voices</span></div>
${label('Speed 1.0×')}${range(38)}
${label('Save as', 'margin-top:6px')}${seg(['WAV', 'MP3', 'Opus'], 'MP3')}
<div class="sp"></div>${btn('Speak', 'go full')}<div class="after">Starts playing after about 0.2 s, while the rest is made</div>`,
`<div class="rowh"><b>Now</b><span class="label">Bella · 1.0×</span></div>
<div class="player"><span class="playb on">${ic('pause', 18)}</span>${wave(110, 0.37, 7)}<span class="time">0:05 / 0:13</span></div>
<p class="said"><b>${SAY[0]}Three requests are waiting,</b> and the first one will start now. You can close this window; I will keep working and tell you when everything is done.</p>
<div class="acts"><span class="vact">Save</span><span class="vact">Copy the address for agents</span></div>
<div class="rowh" style="margin-top:14px"><b>Earlier</b><span class="label">31 recordings · 12 MB on this machine</span></div>
<div>${heard('Good morning. Here is what changed overnight.', 'Bella · 0:41 · today, 09:12')}${heard('Chapter one. It was the best of times, it was the worst of times', 'Emma · British English · 6:03 · yesterday')}${heard('Your build has finished with two warnings.', 'My voice · 0:04 · yesterday')}${heard('Bonjour, et bienvenue.', 'Siwis · French · 0:02 · Dec 2')}</div>`));

const voice = (name, sub, on) => `<div class="item"><span class="playb sm">${ic('play', 13)}</span><span class="grow"><b>${name}</b><small>${sub}</small></span>${on ? '<span class="vact muted">In use</span>' : '<span class="vact">Use</span>'}</div>`;
add('Create-voices.html', 'Create: voices, and adding your own', W, H, create('Speech', `<div style="display:flex;align-items:center;gap:4px;color:var(--muted);font-size:13px">${ic('left', 14)}Speech</div>
<div class="ptitle" style="margin-top:4px">Voices</div><div class="psub">54 that come with Kokoro, and 1 of yours</div>
<div class="field ph" style="margin-top:8px;height:40px">Find a voice or a language</div>
${label('Yours', 'margin-top:10px')}<div>${voice('My voice', 'From a 14 s clip · works with Chatterbox')}</div>
${label('American English', 'margin-top:10px')}<div>${voice('Bella', 'Warm, even', true)}${voice('Sky', 'Light, quick')}${voice('Adam', 'Low, calm')}</div>
${label('British English', 'margin-top:10px')}<div>${voice('Emma', 'Clear, measured')}${voice('George', 'Deep, slow')}</div>`,
`<div><div class="nname">Add a voice</div><div class="nsub">From a short clip of someone speaking. It stays on this machine.</div></div>
${mrun('Chatterbox', 'Not running · needs 6 GB · GPU 1 has 8 GB free', 'Start')}
${label('The clip · 10 to 30 seconds, one speaker, no music')}
<div class="player"><span class="playb">${ic('play', 18)}</span>${wave(96, 0, 3)}<span class="time">0:14</span></div>
<div class="acts"><span class="vact">${'Record again'}</span><span class="vact">Choose a file</span></div>
${label('What is said in the clip · helps the voice match', 'margin-top:6px')}<div class="box" style="max-width:520px">I am reading this so that my computer can learn how I sound.</div>
${label('Name', 'margin-top:6px')}<div class="field" style="max-width:520px">My second voice</div>
<div class="agree" style="margin-top:8px;max-width:520px"><span class="check">${ic('check', 13, 2.4)}</span><span>This is my own voice, or I have the speaker’s permission to copy it.</span></div>
<p class="label" style="max-width:520px">Chatterbox puts a mark you cannot hear in everything it says, so that a copied voice can be told from a real one.</p>
<div class="macts" style="margin-top:6px">${btn('Add voice', 'go')}</div>`));

// ================= Transcribe =================
const tl = (t, who, text, now) => `<div class="tl${now ? ' now' : ''}"><span class="tt">${t}</span><span class="ts">${who}</span><p>${text}</p></div>`;
add('Create-transcribe.html', 'Create: transcribe a file', W, H, create('Transcribe', `${useg(KINDS, 'Transcribe')}
${mrun('Whisper large-v3 turbo', 'Running · GPU 1 · 4 GB')}
${seg(['A file', 'Live'], 'A file')}
<div class="drop" style="margin-top:6px"><b>standup-dec-4.m4a</b><span>42 min · 38 MB · drop another file to replace it</span></div>
${label('Language')}<div class="field"><span>Find it from the sound</span>${ic('down', 14)}</div>
${opt('A time for each word', 'For subtitles that follow the voice', true)}
${opt('Who is speaking', 'Numbers each voice it hears', true)}
<div class="sp"></div><div class="bar"><i style="width:43%"></i></div><div class="after" style="margin:4px 0">18 of 42 min · 31× faster than speech · about 45 s left</div>${btn('Cancel', 'neg full')}`,
`<div class="rowh"><b>standup-dec-4.m4a</b><span class="acts"><span class="vact">Copy</span><span class="vact">Text</span><span class="vact">SRT</span><span class="vact">VTT</span></span></div>
<div class="player" style="padding:10px 14px"><span class="playb sm on">${ic('pause', 13)}</span>${wave(120, 0.3, 11, 28)}<span class="time">12:41 / 42:07</span></div>
<div>${tl('12:04', 'Speaker 1', 'Let’s start with the release. Where are we on the Windows build?')}
${tl('12:11', 'Speaker 2', 'It passed last night. The installer is signed, and I checked it on a clean machine this morning.')}
${tl('12:24', 'Speaker 1', 'Good. And the update from the last version, does that keep the settings?')}
${tl('12:41', 'Speaker 2', 'It does now. There was one case where the background picture was lost, and that is fixed.', true)}
${tl('12:58', 'Speaker 3', 'I can take the notes for the release page if someone sends me the list of changes.')}
${tl('13:07', 'Speaker 1', 'I will send it after this call. Anything else on the release before we move on?')}
${tl('13:15', 'Speaker 2', 'Only that the download is larger than last time, by about forty megabytes.')}
${tl('13:26', 'Speaker 1', 'That is fine. Next, the registry.')}</div>
<p class="label">Speakers are numbered as they are first heard. Press a name to give it one.</p>`));

add('Create-live.html', 'Create: transcribe live', W, H, create('Transcribe', `${useg(KINDS, 'Transcribe')}
${mrun('Voxtral Mini 4B Realtime', 'Running · GPU 1 · 16 GB')}
${seg(['A file', 'Live'], 'Live')}
${label('Microphone', 'margin-top:6px')}<div class="field"><span>Built-in microphone</span>${ic('down', 14)}</div>
${label('Language')}<div class="field"><span>English</span>${ic('down', 14)}</div>
${label('Wait before writing · shorter is sooner, longer is more exact')}${seg(['0.24 s', '0.48 s', '2.4 s'], '0.48 s')}
${opt('Type into the window I am using', 'Instead of keeping the words here', false)}
<div class="sp"></div><div style="display:flex;align-items:center;justify-content:center;gap:10px;color:var(--muted);font-size:12px">${level(28, 2)}Listening · 02:14</div>${btn('Stop', 'neg full')}`,
`<div class="rowh"><b>Now</b><span class="acts"><span class="vact">Copy</span><span class="vact">Save</span><span class="vact muted">Clear</span></span></div>
<p class="said" style="font-size:22px;line-height:1.5;color:var(--text)">So the plan for tomorrow is simple. We ship the fix in the morning, watch the numbers until noon, and if nothing moves we tell everyone it is done. I would rather be a day late than explain twice <span style="color:var(--muted)">why it broke again</span></p>
<div class="sp"></div>
<p class="label">Nothing leaves this machine. The last words are grey until the model is sure of them. The sound is not kept unless you press Save.</p>`, false, LIVE.replace('+3', '+1')));

// ================= Across the app =================
const wrow = (name, kind, mem) => `<div class="wrow"><b>${name}</b><span>${kind} · ${mem}</span></div>`;
add('Home-several.html', 'Home: several models run', W, H, home(['clouds', '50% 40%', 'brightness(.9) contrast(1.04)'], 'Qwen3.6 27B', 'Running · llama.cpp · 128K',
  `${stat('84', 'Decode tok/s', true)}${stat('2.1K', 'Prefill tok/s')}${stat('18.2K', 'Session tokens')}${stat('4.1M', 'Lifetime tokens')}`, OPEN,
  `<div class="widget"><div class="wtitle">Also running<span>3</span></div>${wrow('Z-Image Turbo', 'Images', '16 GB')}${wrow('Kokoro 82M', 'Speech', '2 GB')}${wrow('Whisper large-v3 turbo', 'Transcribe', '4 GB')}</div>
<div class="widget"><div class="wtitle">GPUs</div><div class="gpu"><span>GPU 0</span><i><u style="width:79%"></u></i><span>19 of 24 GB</span></div><div class="gpu"><span>GPU 1</span><i><u style="width:66%"></u><u style="width:8%"></u><u style="width:17%"></u></i><span>22 of 24 GB</span></div></div>`), false);

const hk = (kind, name, line, stats, button) => `<div class="hk"><span class="label">${kind}</span><span><b style="font:600 16px var(--ui);letter-spacing:-.01em">${name}</b><small class="label" style="display:block;margin-top:2px">${line}</small></span><div class="stats">${stats.map(([v, l], i) => stat(v, l, !i)).join('')}</div>${btn(button, 'go')}</div>`;
add('Home-by-kind.html', 'Home: what it shows for each kind', W, H, `${nav('Home')}${page(`<div class="pwrap wide" style="max-width:1160px;padding-top:26px">
<div class="ptitle">Home, for each kind of model</div><div class="psub">The same place on Home shows the name, four numbers and one main button. Only what they say changes.</div>
<div style="margin-top:10px">
${hk('Text', 'Qwen3.6 27B', 'Running · llama.cpp · 128K', [['84', 'Decode tok/s'], ['2.1K', 'Prefill tok/s'], ['18.2K', 'Session tokens'], ['4.1M', 'Lifetime tokens']], 'Open Pi')}
${hk('Text, in blocks', 'DiffusionGemma 26B-A4B', 'Running · vLLM · 256K · writes in blocks', [['742', 'Decode tok/s'], ['1.4 s', 'First words'], ['18.2K', 'Session tokens'], ['4.1M', 'Lifetime tokens']], 'Open Pi')}
${hk('Images', 'Z-Image Turbo', 'Running · vLLM-Omni · 8 steps', [['3.1 s', 'Per image'], ['1024²', 'Last size'], ['24', 'Images this run'], ['1,284', 'Lifetime images']], 'Make images')}
${hk('Video', 'Wan2.2 TI2V 5B', 'Rendering · 1 more waiting', [['44%', 'Of this clip'], ['4 min', 'Left'], ['3', 'Clips this run'], ['2 min 10 s', 'Lifetime video']], 'Make a clip')}
${hk('Speech', 'Kokoro 82M', 'Running · 54 voices', [['48×', 'Faster than speech'], ['0.2 s', 'First sound'], ['6 min', 'Spoken this run'], ['3 h 12 min', 'Lifetime speech']], 'Speak')}
${hk('Transcribe', 'Whisper large-v3 turbo', 'Running · 99 languages', [['31×', 'Faster than speech'], ['0', 'Waiting'], ['42 min', 'Heard this run'], ['61 h', 'Lifetime heard']], 'Transcribe')}
</div></div>`)}`);

add('Models-kinds.html', 'Models: by kind', W, H, `${nav('Models')}${page(`<div class="msplit">
${modelsLeft(5, 'Images', `${label('1× RTX 3090 24 GB')}
${mitem('Z-Image Turbo', 'vLLM-Omni · 8 steps · 16 GB', { sel: true, tag: 'Running' })}
${mitem('FLUX.2 klein 4B', 'vLLM-Omni · 4 steps · 13 GB')}
${mitem('Qwen-Image 2.1', 'vLLM-Omni · 40 steps · also changes images')}
${label('Can’t be started here')}
${mitem('FLUX 3 Image Klein', 'Needs more than 24 GB on one GPU', { cant: true })}
${mitem('MiniMax H3 Image', 'Needs 133 GB', { cant: true })}`)}
<div class="mright"><div><div class="nname">Z-Image Turbo</div><div class="nsub">vLLM-Omni · Apache 2.0</div></div>
<div class="mcaps">${cap('image', 'Makes images from text')}</div>
${kv([['Per image', '3.1 s at 1024², measured here'], ['Steps', '8'], ['Largest image', '2048 × 2048'], ['Changes images', 'No'], ['GPUs', '1'], ['Memory', '16 GB'], ['Download', '21 GB']])}
<div class="macts">${btn('Make images', 'go')}${btn('Stop', 'neg')}${btn('Edit')}</div>
${label('Model card', 'margin-top:6px')}<p style="font-size:13px;line-height:1.6;color:#d6d3cd;max-width:520px"><span style="color:var(--text);text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--line)">Tongyi-MAI/Z-Image-Turbo</span> · apache-2.0<br>A 6B image model made to run in few steps. It writes English and Chinese text inside images…</p>
</div></div>`)}`);

const heat = [0, 0, 1, 0, 2, 0, 0, 0, 1, 3, 0, 0, 2, 1, 0, 0, 0, 4, 2, 0, 1, 0, 3, 1, 0, 0, 2, 0, 1, 1, 0, 4, 3, 0, 0, 2, 2, 1, 0, 0, 3, 0, 0, 1, 4, 2, 0, 0, 1, 0, 2, 3, 0, 1, 0, 0, 4, 2, 1, 0, 0, 3, 1, 0, 2, 0, 0, 4, 1, 2, 0, 3, 0, 0, 1, 2, 4, 0, 1, 0, 3, 2, 0, 0];
const SHADE = ['var(--surface)', 'rgba(242,239,233,.2)', 'rgba(242,239,233,.42)', 'rgba(242,239,233,.68)', 'var(--accent)'];
const umodel = (name, n, pct) => `<div class="umodel"><span>${name}</span><b>${n}</b><span>${pct}%</span><i><u style="width:${pct}%"></u></i></div>`;
add('Usage-kinds.html', 'Usage: by kind', W, H, `${nav('Usage')}${page(`<div class="pwrap wide"><div class="ptitle">Usage</div>
<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:56px;margin-top:16px">
<div style="display:flex;flex-direction:column;gap:10px">
${useg(['This run', 'Today', 'Month', 'All time'], 'All time', 'max-width:420px')}
<div class="tabs" style="margin-top:4px">${['Text', 'Images', 'Video', 'Speech', 'Transcribe'].map((k) => `<span${k === 'Images' ? ' class="on"' : ''}>${k}</span>`).join('')}</div>
<div class="hero" style="margin-top:10px"><b>1,284</b><span>images made on this machine · 312 this month</span></div>
<div style="display:flex;gap:16px;font-size:12px;color:var(--muted)"><span><b style="color:var(--text);font-weight:500">1 h 6 min</b> of GPU time</span><span><b style="color:var(--text);font-weight:500">402</b> requests</span></div>
${label('Growth', 'margin-top:8px')}
<svg viewBox="0 0 400 110" width="100%" height="110" preserveAspectRatio="none"><path d="M0 104 L40 100 L80 96 L120 88 L160 84 L200 66 L240 60 L280 44 L320 36 L360 18 L400 8 L400 110 L0 110Z" fill="rgba(242,239,233,.08)"/><path d="M0 104 L40 100 L80 96 L120 88 L160 84 L200 66 L240 60 L280 44 L320 36 L360 18 L400 8" fill="none" stroke="#f2efe9" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
${label('By model', 'margin-top:8px')}
<div style="display:flex;flex-direction:column;gap:10px">${umodel('Z-Image Turbo', '1,012', 79)}${umodel('Qwen-Image 2.1', '201', 16)}${umodel('FLUX.2 klein 4B', '71', 5)}</div>
</div>
<div style="display:flex;flex-direction:column;gap:10px">${label('Activity')}
<div class="tabs" style="width:300px"><span class="on">Days</span><span>Weeks</span><span>Months</span></div>
<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:6px"><span>Sep</span><span>Oct</span><span>Nov</span><span>Dec</span></div>
<div class="cal" style="grid-template-columns:repeat(12,1fr)">${heat.map((v) => `<i style="background:${SHADE[v]}"></i>`).join('')}</div>
<div style="font-size:12px;color:var(--muted)"><b style="display:block;color:var(--text);font-weight:500">Dec 5</b>24 images · 9 requests</div>
</div></div></div>`)}`);

const src = (kind, routes, model) => `<div class="src"><span><b>${kind}</b><small>${routes}</small></span><span>${model}</span></div>`;
add('Settings-endpoints.html', 'Settings: one address for every kind', W, H, `${nav('Settings')}${page(`<div class="ssplit">
<div class="smenu"><span>Home screen</span><span>Background</span><span class="on">API endpoints</span><span>Registry</span><span>Hugging Face token</span><span>Storage</span></div>
<div style="display:flex;flex-direction:column;gap:8px;max-width:620px"><div class="ptitle">API endpoints</div><div class="psub" style="margin-bottom:8px">One address for every kind of model, on this computer. Each request goes to the running model of its kind.</div>
<div class="addr" style="max-width:520px"><span>http://127.0.0.1:27412/v1</span><small>Copy</small></div>
<div style="margin-top:6px">
${src('Text', '/chat/completions', '<b>Qwen3.6 27B</b>')}
${src('Images', '/images/generations · /images/edits', '<b>Z-Image Turbo</b><small>Edits need Qwen-Image 2.1</small>')}
${src('Video', '/videos · /videos/{id} · /videos/{id}/content', '<span style="color:var(--muted)">Nothing running</span>')}
${src('Speech', '/audio/speech · /audio/voices', '<b>Kokoro 82M</b>')}
${src('Transcribe', '/audio/transcriptions · /realtime', '<b>Whisper large-v3 turbo</b><small>Live needs Voxtral Realtime</small>')}
</div>
${label('Key, to add this machine from another', 'margin-top:10px')}<div class="addr" style="max-width:520px"><span>••••••ca7e</span><small>Copy</small></div>
</div></div>`)}`);

// ================= The bar panel =================
const PW = 360, PH = 640;
const ptop = (title) => (title ? `<div class="top"><span class="title">${title}</span><span class="x">${ic('close', 16)}</span></div>` : `<div class="top"><div class="mark chip">${DOVE}<span class="who">workstation</span></div><div class="topr chip"><span>${ic('grow')}</span><span>${ic('menu')}</span></div></div>`);
add('Panel-home.html', 'Panel: Home, an image model runs', PW, PH, `<div class="pn">${ptop()}<div class="part" style="background-image:url(img/clouds.jpg);background-position:50% 35%"></div>
<div class="word">Z-Image Turbo</div><div class="line">Running · vLLM-Omni · 8 steps</div>
<div class="stats" style="margin-top:6px">${stat('3.1 s', 'Per image', true)}${stat('1024²', 'Last size')}${stat('24', 'Images this run')}${stat('1,284', 'Lifetime images')}</div>
<div class="widget" style="width:auto;background:none;box-shadow:none;padding:0;margin-top:8px"><div class="wtitle">Also running<span>2</span></div>${wrow('Kokoro 82M', 'Speech', '2 GB')}${wrow('Whisper large-v3 turbo', 'Transcribe', '4 GB')}</div>
<div class="sp"></div>${btn('Make images', 'go full')}${btn('Stop', 'neg full')}</div>`, false);
add('Panel-images.html', 'Panel: images', PW, PH, `<div class="pn">${ptop('Images')}
<div class="box" style="min-height:74px">${PROMPT}</div>
${seg(['Square', 'Wide', 'Tall'], 'Square')}
${btn('Generate', 'go full')}<div class="after">4 images · about 12 s</div>
<div class="tiles" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-top:4px">${tile(pic(...BATCH[0]))}${tile(pic(...BATCH[1]))}${tile(pic(...BATCH[2]))}${tile(pic('clouds', 40, 60, 320, 'dusk'))}</div></div>`, false);
add('Panel-speech.html', 'Panel: speech', PW, PH, `<div class="pn">${ptop('Speech')}
<div class="box" style="min-height:150px">${SAY.join('')}</div>
<div class="field"><span>Bella · American English</span>${ic('down', 14)}</div>
${btn('Speak', 'go full')}
<div class="player" style="margin-top:4px;padding:12px"><span class="playb sm on">${ic('pause', 13)}</span>${wave(40, 0.37, 7, 30)}<span class="time">0:05 / 0:13</span></div>
${label('Earlier', 'margin-top:6px')}<div>${heard('Good morning. Here is what changed overnight.', 'Bella · 0:41 · today, 09:12')}${heard('Your build has finished with two warnings.', 'My voice · 0:04 · yesterday')}</div></div>`, false);
add('Panel-live.html', 'Panel: transcribe live', PW, PH, `<div class="pn">${ptop('Transcribe')}
${seg(['A file', 'Live'], 'Live')}
<p class="said" style="font-size:17px;color:var(--text);margin-top:6px">So the plan for tomorrow is simple. We ship the fix in the morning, watch the numbers until noon, and if nothing moves we tell everyone it is done. I would rather be a day late than explain twice <span style="color:var(--muted)">why it broke again</span></p>
<div class="sp"></div>
<div style="display:flex;align-items:center;justify-content:center;gap:10px;color:var(--muted);font-size:12px">${level(24, 2)}Listening · 02:14</div>
<div style="display:flex;gap:8px">${btn('Copy', '', 'flex:1;padding:0')}${btn('Stop', 'neg', 'flex:1;padding:0')}</div></div>`, false);

// ================= The canvas =================
const ROWS = [
  ['Text that is written in blocks: diffusion models', ['Explain-diffusion', 'Models-diffusion', 'Edit-diffusion', 'Home-diffusion'], 'A diffusion text model is served like any other text model: the same address, the same agents. It gets a mark in the list, two settings of its own (block and passes) and one different number on Home (first words).'],
  ['Images', ['Create-images', 'Create-image-open'], 'A new page, Create, with a tab for each kind. What you ask for is on the left, what was made is on the right and stays on this machine. An image can be sent on to the model that changes images, or to the video model.'],
  ['Video', ['Create-video'], 'A clip takes minutes, so it is a queue, not a wait. Clips keep rendering with the window closed. The video model needs the whole GPU: the app says what it will stop.'],
  ['Speech', ['Create-speech', 'Create-voices'], 'Sound starts playing while the rest is still being made. A voice of your own needs a model that can copy one, a short clip, and a tick that you may use it.'],
  ['Transcribe', ['Create-transcribe', 'Create-live'], 'Two ways in: a file, or the microphone. A file gives a text with times and speakers, saved as text or subtitles. Live writes as you speak and can type into the window you are using.'],
  ['Across the app', ['Home-several', 'Home-by-kind', 'Models-kinds', 'Usage-kinds', 'Settings-endpoints'], 'One text model as today, plus at most one model of each other kind, as long as they fit in memory together. Models, Usage and the API address each learn about kinds; nothing else moves.'],
  ['In the bar panel', ['Panel-home', 'Panel-images', 'Panel-speech', 'Panel-live'], 'The same screens at panel width. Speech and live transcription suit the panel best: they are one box and one button.'],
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
  const font = `@font-face { font-family: "Hanken Grotesk"; src: url(../../../../../web/fonts/hanken.woff2) format("woff2"); font-weight: 400 700; }`;
  for (const [file, b] of Object.entries(boards)) writeFileSync(`${here}preview/${file}`, `<!doctype html><meta charset="utf-8"><base href="../canvas/project/"><style>${font} html,body{margin:0;background:#161616} #b{width:${b.w}px;height:${b.h}px}</style><div id="b">${b.html.replace(FONT, '')}</div>`);
  writeFileSync(`${here}preview/sizes.json`, JSON.stringify(Object.fromEntries(Object.entries(boards).map(([f, b]) => [f, [b.w, b.h]]))));
}
console.log(`${Object.keys(boards).length} artboards`);
