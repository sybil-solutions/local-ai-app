// The picture behind everything. One choice serves both layouts: dark when off, lit while a model runs, and part way
// while one starts. The whole picture is lit at once; nothing grows or shrinks.
import { isFull, PANEL as SIZE, s, send, store } from './state.js';

const root = document.documentElement, frame = document.querySelector('#art'), picker = document.querySelector('#picker');
// The point of each picture that is kept in view (the gap between the fingers; the heart of the cloud), where that
// point sits in the panel, and where it sits on the desktop. The fresco is shown in the panel at a scale chosen for the hands.
const PICS = { clouds: { url: '/clouds.webp', x: 1100, y: 760, w: 2000, h: 1611 }, fresco: { url: '/fresco.webp', x: 982, y: 566, w: 2000, h: 1015, k: 0.56 } };
const FIRST = 'clouds', PANEL = { y: 116, top: 368 }, DESK = [0.5, 0.36]; // the point kept in view sits in the middle of the panel, 116 down
// A picture of your own was framed by you (Crop), so it is shown as framed: in the panel it covers the band the picture
// is seen in (BAND tall, where the panel's fade ends) from its middle, and on the desktop it covers the window.
const BAND = 281;
let own = null, lost = null, redraw = () => {}, openCropScreen = () => {};
const thumbs = new Map(), loading = new Map(); // id -> { at, url, w, h }, and the fetches under way
export const onChange = (fn) => { redraw = fn; };
export const onCrop = (fn) => { openCropScreen = fn; };
export const thumbOf = (id) => thumbs.get(id)?.url || '';
const picture = () => (root.dataset.bg === 'own' ? own : PICS[root.dataset.bg] || null);

// The picture is only ever seen whole: it stays out of sight until it has been read and a screen has been drawn with
// it, and then it comes in already as lit as that screen calls for. So a window that opens never shows bare ground
// turning into a picture halfway, a picture that is not the one you chose, or a dark picture that then lights up.
let showing = null, read = false, drawn = false;
function reveal() {
  if (!read || !drawn || root.dataset.pic) return;
  frame.getBoundingClientRect(); // how lit it is has been set by now: take that in first, so it does not fade in after the picture
  root.dataset.pic = 'on';
}
function show(url) {
  if (url === showing) return;
  showing = url;
  read = false;
  delete root.dataset.pic;
  if (!url) return;
  const imgs = [...frame.querySelectorAll('img')];
  for (const img of imgs) img.src = url;
  Promise.all(imgs.map((img) => img.decode())).catch(() => {}).then(() => { if (showing === url) { read = true; reveal(); } });
}
// view.js says so each time it has drawn a screen from what the app said (not the screen that waits for its first answer).
export function artDrawn() { drawn = true; reveal(); }

// The picture (clouds, fresco, own or none) and its tone (gray or color) are two settings. The sky and your own
// picture start in colour, the fresco in grey. Older versions saved one value,
// 'gray' or 'color', meaning the fresco in that tone; an own picture was always in colour.
const LEGACY = { gray: ['fresco', 'gray'], color: ['fresco', 'color'] };
let applied = null; // what the picture was last set from: a snapshot that changes none of it sets nothing again
export function applyBg() {
  const from = `${s.snap?.background} ${s.snap?.tone} ${s.snap?.pictureId} ${s.snap?.picture} ${own?.url} ${lost} ${s.needKey} ${s.online} ${SIZE.w}`;
  if (from === applied) return;
  applied = from;
  // Before the app has answered, the choice is the one this browser remembers. A browser that remembers none waits
  // for the answer, and shows the sky only when there is not going to be one.
  const saved = s.snap?.background || store('la-bg') || ((s.needKey || !s.online) && FIRST);
  if (!saved) return;
  const [choice, tone] = LEGACY[saved] || [saved, saved === 'fresco' ? 'gray' : 'color'];
  // Your own picture is waited for; the sky stands in only when there is none to wait for (none saved, or no answer
  // from the app to fetch it with), or it could not be read.
  const active = s.snap && (s.snap.pictureId || (s.snap.picture ? 'legacy' : null)), none = choice === 'own' && !own && (s.snap ? !active || lost === `${active}:${s.snap.picture}` : s.needKey || !s.online);
  root.dataset.bg = none || (choice !== 'own' && choice !== 'none' && !PICS[choice]) ? FIRST : choice;
  root.dataset.tone = s.snap ? (s.snap.tone || tone) : (store('la-tone') || tone);
  store('la-bg', choice);
  store('la-tone', root.dataset.tone);
  const pic = picture();
  show(pic?.url || null);
  root.style.setProperty('--pimg', pic ? `url("${pic.url}")` : 'none');
  if (pic) {
    // Large enough to cover the panel's width on both sides of the point kept in view, however wide the panel is.
    const [top, y] = pic === own ? [BAND, BAND / 2] : [PANEL.top, PANEL.y];
    const k = Math.max(pic.k || Math.max(SIZE.w / pic.w, top / pic.h), SIZE.w / 2 / pic.x, SIZE.w / 2 / (pic.w - pic.x));
    root.style.setProperty('--psz', `${pic.w * k}px ${pic.h * k}px`);
    root.style.setProperty('--ppos', `${SIZE.w / 2 - pic.x * k}px ${y - pic.y * k}px`);
  }
  drawArt();
}

function loadImg(url) {
  return new Promise((done, fail) => { const img = new Image(); img.onload = () => done(img); img.onerror = () => fail(new Error('Could not read that picture')); img.src = url; });
}
function fetchPic(id, at) {
  const key = `${id}:${at}`;
  if (thumbs.get(id)?.at === at) return Promise.resolve(thumbs.get(id));
  if (!loading.has(key)) loading.set(key, readPic(id, at).finally(() => loading.delete(key))); // asked for twice, it is fetched once
  return loading.get(key);
}
async function readPic(id, at) {
  try {
    const res = await fetch(id ? `/api/background?id=${encodeURIComponent(id)}` : '/api/background', { headers: { authorization: `Bearer ${s.key}` } });
    if (!res.ok) return null;
    const url = URL.createObjectURL(await res.blob());
    let img;
    try { img = await loadImg(url); } catch { URL.revokeObjectURL(url); return null; }
    const old = thumbs.get(id);
    if (old) URL.revokeObjectURL(old.url);
    const entry = { id, at, url, x: img.width / 2, y: img.height / 2, w: img.width, h: img.height };
    thumbs.set(id, entry);
    return entry;
  } catch { return null; }
}

// Your own pictures live on the server; the active one's centre is the point kept in view.
export async function loadOwn() {
  const pics = s.snap?.pictures || [], activeId = s.snap?.pictureId || (s.snap?.picture ? 'legacy' : null);
  const keep = new Set(pics.map((p) => p.id));
  for (const [id, entry] of thumbs) if (!keep.has(id) && id !== activeId) { URL.revokeObjectURL(entry.url); thumbs.delete(id); }
  if (!activeId) { if (own) { own = null; root.style.removeProperty('--own'); applyBg(); } return; }
  const activeAt = s.snap.picture, hit = thumbs.get(activeId);
  if (hit?.at === activeAt) {
    if (own?.url !== hit.url) { own = hit; root.style.setProperty('--own', `url("${hit.url}")`); applyBg(); redraw(); }
  } else {
    const got = await fetchPic(activeId, activeAt);
    if ((s.snap?.pictureId || 'legacy') !== activeId || s.snap.picture !== activeAt) { /* another picture was chosen meanwhile */ }
    else if (got) { own = got; lost = null; root.style.setProperty('--own', `url("${got.url}")`); applyBg(); redraw(); }
    else if (!own) { lost = `${activeId}:${activeAt}`; applyBg(); redraw(); } // it could not be read: the sky stands in until it can
  }
  if (s.nav === 'background') {
    const loaded = await Promise.all(pics.filter((p) => thumbs.get(p.id)?.at !== p.at).map((p) => fetchPic(p.id, p.at)));
    if (loaded.some(Boolean)) redraw();
  }
}

export function pickBg(k) {
  if (k === 'own') { picker.click(); return null; }
  s.snap.background = k;
  applyBg();
  return send('settings', 'POST', { background: k });
}
export function usePic(id) {
  s.snap.background = 'own';
  s.snap.pictureId = id;
  const p = (s.snap.pictures || []).find((x) => x.id === id);
  if (p) s.snap.picture = p.at;
  loadOwn();
  return send('settings', 'POST', { pictureId: id });
}
export const delPic = (id) => send('settings', 'POST', { removePicture: id });
export function setTone(tone) {
  s.snap.tone = tone;
  applyBg();
  return send('settings', 'POST', { tone });
}

// Cropping works as it does on a social app: a frame the shape of what Home shows (the window on the desktop, the
// picture's band in the panel) stays still, the picture is dragged
// and zoomed behind it, and what is inside the frame is what Home shows. x and y are the point of the picture at the
// frame's centre (0 to 1). Zoom 1 fills the frame; less shows more of the picture, down to all of it (cropMin), with
// the app's dark ground where the picture ends.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// A number that is not one (a division by nothing, somewhere) is never kept: it would draw, and save, nothing.
const finite = (v, or) => (Number.isFinite(v) ? v : or);
export const CROP_MAX = 4;
export const cropRatio = () => (isFull() ? clamp((globalThis.innerWidth || 1080) / (globalThis.innerHeight || 720), 0.6, 2.2) : SIZE.w / BAND);
export function cropMin(c = s.crop) {
  const a = c.w / c.h / cropRatio();
  return Math.min(a, 1 / a);
}
// The part of the picture the frame holds, in the picture's own pixels. It may be larger than the picture.
export function cropBox(c = s.crop) {
  const R = cropRatio();
  c.zoom = clamp(finite(c.zoom, 1), cropMin(c), CROP_MAX);
  const cropH = (c.w / c.h > R ? c.h : c.w / R) / c.zoom, cropW = cropH * R;
  // A side of the picture that is shorter than the frame sits in the middle; a longer one slides until its edge meets the frame's.
  const within = (v, part) => (part >= 1 ? 0.5 : clamp(finite(v, 0.5), part / 2, 1 - part / 2));
  c.x = within(c.x, cropW / c.w);
  c.y = within(c.y, cropH / c.h);
  return { R, cropW, cropH };
}
export function cropImgStyle(c = s.crop) {
  const { cropW, cropH } = cropBox(c), rw = c.w / cropW, rh = c.h / cropH;
  return `width:${(rw * 100).toFixed(3)}%;height:${(rh * 100).toFixed(3)}%;left:${((0.5 - c.x * rw) * 100).toFixed(3)}%;top:${((0.5 - c.y * rh) * 100).toFixed(3)}%`;
}
// A JPEG of w by h of the picture's pixels (2400 at most on its longer side), on the ground the app shows behind a picture.
function jpeg(w, h, draw) {
  const k = Math.min(1, 2400 / Math.max(w, h)), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }), g = c.getContext('2d');
  g.fillStyle = getComputedStyle(root).getPropertyValue('--ground').trim() || '#101010';
  g.fillRect(0, 0, c.width, c.height);
  g.scale(c.width / w, c.height / h);
  draw(g);
  return c.toDataURL('image/jpeg', 0.88);
}
const whole = (img) => jpeg(img.width, img.height, (g) => g.drawImage(img, 0, 0));
function framed(c) {
  const { cropW, cropH } = cropBox(c);
  return jpeg(cropW, cropH, (g) => g.drawImage(c.img, cropW / 2 - c.x * c.w, cropH / 2 - c.y * c.h));
}
function clearItem(item) { if (item?.revoke && item.url) { URL.revokeObjectURL(item.url); item.url = ''; } }
function clearQueue(queue) { for (const item of queue || []) clearItem(item); }
export function closeCrop() { clearQueue(s.crop?.queue); s.crop = null; }
async function loadQueueItem(queue, start) {
  let skipped = 0;
  for (let i = start; i < queue.length; i++) {
    const item = queue[i];
    try {
      const img = await loadImg(item.url);
      s.crop = { queue, index: i, img, url: item.url, name: item.name, replaceId: item.replaceId || null, w: img.width, h: img.height, zoom: 1, x: 0.5, y: 0.5 };
      if (skipped) s.note = `Skipped ${skipped} unreadable ${skipped === 1 ? 'picture' : 'pictures'}`;
      openCropScreen();
      return 'next';
    } catch { clearItem(item); skipped++; }
  }
  clearQueue(queue);
  s.crop = null;
  if (skipped) s.note = `Could not read ${skipped === 1 ? 'that picture' : `${skipped} pictures`}`;
  return 'done';
}
export async function editPic(id) {
  const p = (s.snap?.pictures || []).find((x) => x.id === id);
  const entry = (thumbs.get(id)?.at === p?.at && thumbs.get(id)) || await fetchPic(id, p?.at || s.snap?.picture);
  if (!entry) throw new Error('Could not load that picture');
  closeCrop();
  if (await loadQueueItem([{ url: entry.url, name: p?.name || 'Picture', revoke: false, replaceId: id }], 0) !== 'next') throw new Error('Could not read that picture');
}
export async function saveCrop(all = false) {
  const c = s.crop;
  if (!c) return 'done';
  if (c.img) {
    const data = framed(c);
    await send('settings', 'POST', c.replaceId ? { picture: data, replaceId: c.replaceId } : { picture: data, name: c.name });
    clearItem(c.queue[c.index]);
    c.img = null;
    c.index++;
  }
  if (all) {
    let skipped = 0;
    while (c.index < c.queue.length) {
      const item = c.queue[c.index];
      let img;
      try { img = await loadImg(item.url); } catch { clearItem(item); c.index++; skipped++; continue; }
      await send('settings', 'POST', { picture: whole(img), name: item.name });
      clearItem(item);
      c.index++;
    }
    closeCrop();
    if (skipped) s.note = `Skipped ${skipped} unreadable ${skipped === 1 ? 'picture' : 'pictures'}`;
    return 'done';
  }
  return loadQueueItem(c.queue, c.index);
}
picker.onchange = () => {
  const files = [...picker.files];
  picker.value = '';
  if (!files.length) return;
  closeCrop();
  const queue = files.map((f) => ({ url: URL.createObjectURL(f), name: f.name.replace(/\.[^.]+$/, ''), revoke: true }));
  loadQueueItem(queue, 0).then((r) => { if (r === 'done') redraw(); }, (e) => { clearQueue(queue); s.crop = null; s.note = e.message; redraw(); });
};

// Desktop: cover the window with the picture so the point kept in view lands on DESK (a picture of your own: its
// middle on the window's middle), and light it `glow` of the way (0 dark, 1 lit).
export function fitArt(glow) {
  const W = frame.clientWidth, H = frame.clientHeight, pic = picture(), [tx, ty] = pic === own ? [0.5, 0.5] : DESK;
  frame.style.setProperty('--lit', glow);
  if (!W || !H || !pic) return;
  const k = Math.max((W * tx) / pic.x, (W * (1 - tx)) / (pic.w - pic.x), (H * ty) / pic.y, (H * (1 - ty)) / (pic.h - pic.y));
  for (const img of frame.querySelectorAll('img')) Object.assign(img.style, { width: `${pic.w * k}px`, left: `${W * tx - pic.x * k}px`, top: `${H * ty - pic.y * k}px` });
}

// With no picture chosen, the panel draws the two cut-out hands instead. They are drawn when a screen is drawn, when
// the choice changes and when the hands themselves arrive. Nothing runs in between: a page that is only being looked
// at does no work.
let hands = null;
function drawHands(c) {
  const CW = SIZE.w, CH = 128, { pose } = c.dataset, g = c.getContext('2d'), [adam, god] = hands;
  if (c.width !== Math.round(CW * 2)) { c.width = Math.round(CW * 2); c.height = CH * 2; }
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.clearRect(0, 0, CW, CH);
  const apart = pose === 'apart' ? 1 : pose === 'reach' ? 1 - c.dataset.p : pose === 'broken' ? 1.3 : 0, h = 190, w = (h * 776) / 500, life = Math.max(0, Math.min(1, 1 - apart)), y = (CH - h) / 2 + (pose === 'broken' ? 12 : 0);
  g.filter = `saturate(${life}) brightness(${pose === 'broken' ? 0.3 : 0.5 + 0.5 * life})`;
  if (adam.complete) g.drawImage(adam, CW / 2 - w - apart * 46, y, w, h);
  if (god.complete) g.drawImage(god, CW / 2 + apart * 46, y, w, h);
  g.filter = 'none';
}
export function drawArt() {
  if (root.dataset.bg !== 'none') return;
  hands ||= ['/adam.webp', '/god.webp'].map((src) => Object.assign(new Image(), { onload: drawArt, src })); // fetched only once they are wanted
  document.querySelectorAll('canvas.art').forEach(drawHands);
}
