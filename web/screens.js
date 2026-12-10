// Every screen, as a function that returns its markup. The panel shows one at a time; the desktop layout shows the
// same ones as pages. A screen only arranges components (web/components/): it reads the state and decides what goes where.
import { CROP_MAX, cropImgStyle, cropMin, cropRatio, thumbOf } from './art.js';
import { AgentList, AgentsFoot, RunOnSelect } from './components/agents.js';
import { Button, CopyField, Field, LinkButton, ScreenTabs, TextLink, Toggle } from './components/controls.js';
import { HomeBlocks, OpenButtons, StartButton, Status, StopButton } from './components/home.js';
import { Grip } from './components/icons.js';
import { BareBar, Box, CloseBar, Head, HomeBar, KeyValue, Label, Line, NavRow, Note, ProgressBar, Row, Scroll, Spacer, SwitchRow, VersionFoot } from './components/layout.js';
import { EditButton, EditForm, ListRow, meta, ModelCard, ModelDetail, UseButton } from './components/models.js';
import { MadeBody, UsageBody } from './components/usage.js';
import { ago, count, mins } from './format.js';
import { attrs, data, html } from './html.js';
import { all, D, here, homeCfg, model, newer, picks, run, s, sections } from './state.js';

// Another machine that can run models, offered when this one can't.
export function Elsewhere() {
  const other = s.dev !== -1 && s.snap.groups.some((g) => g.recipes.length) ? { i: -1, name: s.snap.name } : s.snap.devices.find((x) => x.i !== s.dev && x.online && x.state?.groups.some((g) => g.recipes.length));
  return other ? html`${Button({ label: `Use ${other.name}`, act: 'use', kind: 'go', data: { dev: other.i } })}${Button({ label: 'Add machine', go: 'addmachine' })}` : Button({ label: 'Add machine', go: 'addmachine', kind: 'go' });
}

// Screens that are one picture, one word, one line and a few buttons: { pose, p, bar, word, line, extra, btns }.
// Both layouts draw them from this.
const Cancel = () => Button({ label: 'Cancel', act: 'stop', kind: 'neg' });
const Back = () => Button({ label: 'Back', go: 'machines' });
export const STATE = {
  boot: () => ({ pose: 'apart', word: 'Local AI', line: 'Looking for your GPU' }),
  cantconnect: () => ({ pose: 'broken', word: 'Can’t connect', line: 'Trying again' }),
  unreachable: () => ({ pose: 'broken', word: 'Can’t reach it', line: `${here()} · ${s.snap.devices[s.dev].error || 'Offline'}`, btns: Button({ label: 'This computer', act: 'use', kind: 'go', data: { dev: -1 } }) }),
  'app-updating': () => ({ pose: 'reach', p: 0.5, bar: true, word: 'Updating', line: `Local AI ${/^\d/.test(s.snap.app.latest || '') ? s.snap.app.latest : ''}`, extra: Line('Models keep running') }),
  waking: () => ({ pose: 'reach', p: run().view.p, bar: true, word: run().name, line: `Starting · ${run().view.line}`, btns: Cancel() }),
  slow: () => ({ pose: 'reach', p: run().view.p, bar: true, word: 'Taking longer', line: `Usually ${mins(run().expected)} min, now ${mins((Date.now() - run().since) / 1000)}`, btns: Cancel() }),
  dl: () => ({ pose: 'reach', p: run().progress || 0, bar: true, word: 'Downloading', line: run().detail || 'Getting the model', btns: Cancel() }),
  sleeping: () => ({ pose: 'reach', p: 0.2, word: 'Stopping', line: 'Freeing the GPU' }),
  failed: () => {
    const r = run(), f = r.view, fast = picks()[0];
    const first = f.word === 'Ran out of room' && fast && fast.id !== r.recipe ? Button({ label: 'Try Fast', act: 'tryfast', kind: 'go' })
      : f.word === 'Locked model' ? Button({ label: 'Add token', go: 'hf-token', kind: 'go' }) : Button({ label: 'Try again', act: 'retry', kind: 'go' });
    return { pose: 'broken', word: f.word, line: f.line, extra: TextLink({ label: 'Engine output', go: 'logs' }), btns: html`${first}${Button({ label: 'Back', act: 'stop' })}` };
  },
  // A model started outside Local AI can't be restarted or stopped from here, so it gets no buttons.
  noreply: () => ({ pose: 'broken', word: 'No reply', line: run().view.line, btns: run().external ? StopButton() : html`${Button({ label: 'Restart', act: 'retry', kind: 'go' })}${Button({ label: 'Stop', act: 'stop', kind: 'neg' })}` }),
  // On Windows Docker is Docker Desktop, which hands the GPUs to engines through WSL 2.
  needsdocker: () => ({ pose: 'apart', word: 'Needs Docker', line: 'One free install', btns: LinkButton({ label: 'Install Docker', href: `https://docs.docker.com/${D().os === 'win32' ? 'desktop/setup/install/windows-install/' : 'engine/install/'}`, kind: 'go' }) }),
  // Docker is running, but not for this user: on Linux, one who is not in the docker group. The fix needs sudo, which
  // the app does not have, and takes effect once the user's programs have all been started again.
  // One command is all it takes; the server switches to the group itself on its next check (see server/dockercmd.js),
  // so a service started before the group was added does not need a re-login or a restart.
  dockerdenied: () => ({ pose: 'apart', word: 'No access to Docker', line: 'Run sudo usermod -aG docker $USER — Local AI picks it up on its next check (log out and back in if it cannot)',
    btns: Button({ label: 'Copy the command', act: 'copy', kind: 'go', data: { copy: 'sudo usermod -aG docker $USER' } }) }),
  dockeroff: () => ({ pose: 'apart', word: 'Docker is off', line: 'Turn it on to start models', btns: Button({ label: 'Turn on', act: 'docker', kind: 'go' }) }),
  nogpu: () => ({ pose: 'apart', word: 'No GPU here', line: 'This computer can’t run models', btns: Elsewhere() }),
  nothing: () => ({ pose: 'apart', word: 'Nothing fits', line: `No tested models for ${D().groups[0]?.name || 'this GPU'}`, btns: Elsewhere() }),
  nocatalog: () => ({ pose: 'apart', word: 'No models yet', line: D().catalog.error ? 'Can’t reach the model list' : 'Getting the model list', btns: Button({ label: 'Try again', act: 'refresh', kind: 'go' }) }),
  'm-connect': () => ({ pose: 'reach', p: 0.5, word: 'Connecting', line: s.link.name, btns: Button({ label: 'Cancel', go: 'machines', kind: 'neg' }) }),
  'm-linked': () => ({ pose: 'touch', p: 1, word: 'Connected', line: s.link.name, btns: html`${Button({ label: 'Use this machine', act: 'uselinked', kind: 'go' })}${Back()}` }),
  'm-fail': () => ({ pose: 'broken', word: 'Can’t reach it', line: s.link.error, btns: html`${Button({ label: 'Try again', go: 'addmachine', kind: 'go' })}${Back()}` }),
  'm-setup': () => ({ pose: 'reach', p: 0.5, word: 'Setting up', line: `Installing Local AI on ${s.link.name}`, extra: Line('This can take a minute'), btns: Back() }),
  // Reached only when this computer could not install or update it there itself: why, and the command that does it by hand.
  'm-install': () => {
    const byHand = s.link.manual !== false, up = s.link.update === true;
    return { pose: 'apart', word: up ? 'Update by hand' : 'Not set up', line: s.link.error || `Run this on ${s.link.name}, then come back`,
      extra: byHand && Box(s.install || 'Install Local AI there first', { mono: true, style: 'margin-top:8px' }),
      btns: html`${byHand && s.install && Button({ label: 'Copy', act: 'copy', kind: 'go', data: { copy: s.install } })}${Back()}` };
  },
};
const Plain = (id) => { const st = STATE[id](); return html`${HomeBar()}${Status(st)}${st.bar && ProgressBar(st.p)}${st.extra}${Spacer}${st.btns}`; };
// How lit the picture is: fully while a model works, part way while one starts, dark otherwise.
export const look = (id) => (id === 'awake' || id === 'opened' ? { pose: 'work', p: 1 } : STATE[id] ? STATE[id]() : { pose: 'apart', p: 0 });
export const lit = ({ pose, p }) => (pose === 'work' || pose === 'touch' ? 1 : pose === 'reach' ? +p || 0 : 0);

const BACKGROUNDS = [['clouds', 'Clouds', 'Sky'], ['fresco', 'The Creation of Adam', 'Michelangelo'], ['none', 'None', 'Plain dark']];
const BLOCK_NAMES = { hands: ['Picture', 'Behind the model’s name, lit while it runs'], models: ['Model picks', 'Fast, balanced and smart'], stats: ['Live stats', 'Speed and tokens, live'], usage: ['Usage', 'Tokens served, by day'], gpus: ['GPUs', 'Memory on each GPU'] };
const SettingsTabs = (on) => ScreenTabs([['settings', 'General'], ['advanced', 'Advanced']], on);
const yes = (apis, k) => (apis ? (apis.includes(k) ? 'Yes' : 'No') : '—');
const typed = (name, label, placeholder, type) => Field({ name, label, placeholder, type, value: s.form[name] || '' });

// Where a connected machine's update has got to, or null when nothing is offered.
function deviceUpdate(d) {
  const a = d.online && d.state?.app;
  if (!a) return null;
  if (s.updating[d.i]) return { busy: true, label: 'Updating…' };
  if (a.phase === 'checking') return { busy: true, label: 'Checking…' };
  if (a.phase === 'downloading') return { busy: true, label: `Downloading ${Math.round((a.progress || 0) * 100)}%` };
  if (a.phase === 'installing') return { busy: true, label: 'Updating…' };
  if (a.phase === 'ready') return { label: 'Restart' };
  if (a.phase === 'failed') return { label: 'Try again', error: a.error };
  if (a.can && a.latest) return { label: 'Update' };
  if (a.version && newer(s.snap.app.version, a.version)) return { label: 'Update' };
  return null;
}

// A machine you are connected to. One that can update itself does so over its own API; older ones get files over SSH.
function DeviceRow(m) {
  const use = data({ act: 'use', dev: m.i }), body = html`<span><b>${m.name}</b><small>${m.sub}</small></span>`;
  if (!m.update) return html`<button class="item"${use}>${body}<small>${m.i === s.dev ? 'In use' : ''}</small></button>`;
  if (m.update.busy) return html`<div class="item vrow busy"><button class="vpick"${use}>${body}</button><small>${m.update.label}</small><i class="instbar"></i></div>`;
  return html`<div class="item vrow"><button class="vpick"${use}>${body}</button><button class="inst vact"${data({ act: 'peerupdate', dev: m.i, ip: m.ip, name: m.name })}${attrs({ title: m.update.error || false })}>${m.update.label}</button></div>`;
}

export const SCREENS = {
  off: () => html`${HomeBar()}${Scroll(HomeBlocks('off'), { home: true })}${StartButton()}`,
  awake: () => html`${HomeBar()}${Scroll(HomeBlocks('run'), { home: true })}${OpenButtons()}${StopButton()}`,
  opened: () => html`${HomeBar()}${Scroll(HomeBlocks('opened'), { home: true })}${OpenButtons()}${StopButton()}`,
  chooser: () => html`${CloseBar()}${Head('Open with')}${RunOnSelect()}${Scroll(AgentList('open'))}`,
  runthis: () => html`${CloseBar()}${Head(s.runOnName ? `Run this on ${s.runOnName}` : 'Run this')}${Box(s.command, { mono: true })}${Spacer}${Button({ label: 'Copy', act: 'copy', kind: 'go' })}`,
  key: () => html`${BareBar}${Head('Enter the key', 'margin-top:24px')}${Note('It’s under Settings › API endpoints in the Local AI app on that machine, or in its file ~/.local-ai/config.json')}${typed('key', 'Key', 'Key')}${Spacer}${Button({ label: 'Connect', act: 'key', kind: 'go' })}`,
  settings: () => html`${CloseBar('home')}${SettingsTabs('settings')}${NavRow('Home screen', 'home-edit')}${NavRow('Background', 'background')}${NavRow('Agents and folder', 'agent')}${NavRow('Machines', 'machines')}${NavRow('Usage', 'usage')}${NavRow('Usage reporting', 'usage-reporting')}${(s.snap.extensions || []).filter((x) => x.added).flatMap((x) => x.pages.map((p) => NavRow(p.label, p.id)))}${Spacer}${VersionFoot()}`,
  advanced: () => html`${CloseBar('home')}${SettingsTabs('advanced')}${NavRow('Models', 'adv-models')}${NavRow('Extensions', 'extensions')}${NavRow('API endpoints', 'endpoints')}${NavRow('Registry', 'registry')}${NavRow('Hugging Face token', 'hf-token')}${Spacer}${VersionFoot()}`,
  'home-edit': () => {
    const { order, on } = homeCfg();
    const row = (k) => SwitchRow({ key: k, name: BLOCK_NAMES[k][0], sub: BLOCK_NAMES[k][1], hidden: !on.includes(k),
      grip: html`<button class="grip"${data({ key: k })} aria-label="Move ${BLOCK_NAMES[k][0]}. Use the arrow keys" title="Drag to reorder">${Grip}</button>`,
      toggle: Toggle({ on: on.includes(k), act: 'toggle', data: { k }, label: `Show ${BLOCK_NAMES[k][0]}` }) });
    return html`${CloseBar()}${Head('Home screen')}${Note('Switch on what Home shows. Drag to change the order.')}${Scroll(order.map(row))}`;
  },
  background: () => {
    const { bg, tone } = document.documentElement.dataset, pics = s.snap.pictures || [], activeId = s.snap.pictureId || (s.snap.picture ? 'legacy' : null);
    const row = ([k, name, hint]) => Row({ act: 'bg', data: { bg: k }, before: html`<i class="bgthumb bg-${k}"></i>`, name, sub: hint, right: k === bg ? 'In use' : '' });
    const picRow = (p) => {
      const url = thumbOf(p.id), on = bg === 'own' && activeId === p.id;
      return html`<div class="item vrow"><button class="vpick"${data({ act: 'usepic', id: p.id })}><span class="bgrow"><i class="bgthumb bg-pic"${attrs({ style: url ? `background-image:url("${url}")` : false })}></i><span><b>${p.name || 'Picture'}</b><small>${on ? 'In use' : 'Use as background'}</small></span></span></button><span class="bgacts"><button class="vact"${data({ act: 'croppic', id: p.id })}>Crop</button><button class="vact muted"${data({ act: 'delpic', id: p.id })} aria-label="Remove ${p.name || 'picture'}">Remove</button></span></div>`;
    };
    const add = Row({ act: 'bg', data: { bg: 'own' }, before: html`<i class="bgthumb bg-add">+</i>`, name: 'Add pictures', sub: 'Choose one or more files' });
    const mono = bg !== 'none' && SwitchRow({ name: 'Black and white', sub: tone === 'gray' ? 'Shown in black and white' : 'Shown in colour', toggle: Toggle({ on: tone === 'gray', act: 'tone', label: 'Black and white' }) });
    return html`${CloseBar()}${Head('Background')}${Scroll(html`${BACKGROUNDS.map(row)}${Label('Your pictures', { group: true })}${pics.map(picRow)}${add}${mono}`)}`;
  },
  crop: () => {
    const c = s.crop;
    if (!c) return html`${CloseBar()}${Note('No picture selected')}`;
    const more = c.queue.length - c.index - 1, title = c.queue.length > 1 ? `Crop picture (${c.index + 1} of ${c.queue.length})` : 'Crop picture';
    // The frame has the window's shape, and Home's fade lies over it, so what is seen here is what Home shows.
    return html`${CloseBar()}${Head(title)}${Note('Drag the picture and slide to zoom. Home shows what is inside the frame.')}<div class="crop-stage"><div class="crop-box" data-crop style="--ar:${cropRatio().toFixed(4)}"><img src="${c.url}" style="${cropImgStyle(c)}" draggable="false" alt=""><i class="crop-home"></i><i class="crop-frame"></i></div></div><div class="crop-zoom"><span class="label">Zoom</span><input type="range" min="${(Math.floor(cropMin(c) * 100) / 100).toFixed(2)}" max="${CROP_MAX}" step="0.01" value="${c.zoom.toFixed(2)}" data-f="cropzoom" aria-label="Zoom"></div><div class="crop-acts">${Button({ label: more > 0 ? 'Save & next' : 'Save', act: 'cropsave', kind: 'go' })}${more > 0 && Button({ label: `Save all (${more + 1})`, act: 'cropsaveall' })}${Button({ label: 'Cancel', act: 'cropcancel' })}</div>`;
  },
  agent: () => html`${CloseBar()}${Head('Agents')}${Note('Open uses the default. Tap one to make it the default.')}${Scroll(AgentList('agent'))}${AgentsFoot()}`,
  machines: () => {
    const gpus = (d) => (d?.gpus.length ? `${d.gpus.length}× ${(d.groups[0]?.name || 'GPU').replace(/^(NVIDIA|GeForce) /g, '')}` : 'No GPU');
    const mine = [{ i: -1, name: s.snap.name, sub: gpus(s.snap) }, ...s.snap.devices.map((d) => ({ i: d.i, name: d.name, ip: new URL(d.url).hostname, sub: d.online ? gpus(d.state) : d.error || 'Offline',
      update: deviceUpdate(d) }))];
    const os = (p) => p.os.replace(/^[a-z]/, (c) => c.toUpperCase());
    const others = (s.peers || []).filter((p) => !p.linked).map((p) => (p.online
      ? Row({ act: 'peer', data: { ip: p.ip, name: p.name, os: p.os, app: p.app ? 1 : '' }, name: p.name, sub: os(p), right: p.app ? 'Connect' : 'Set up' })
      : Row({ quiet: true, name: p.name, sub: os(p), right: `Seen ${ago(p.seen)}` })));
    return html`${CloseBar()}${Head('Machines')}${Scroll(html`${Label('Connected', { group: true })}${mine.map(DeviceRow)}${Label('On your Tailscale', { group: true })}${s.peers === null ? Note('Looking') : others.length ? others : Note('No other machines')}`)}${Button({ label: 'Add machine', go: 'addmachine' })}`;
  },
  addmachine: () => html`${CloseBar()}${Head('Add machine')}${typed('host', 'Address', 'http://100.64.0.10:18700')}${typed('mkey', 'Key', 'Not needed on your Tailscale')}${Spacer}${Button({ label: 'Add machine', act: 'connect', kind: 'go' })}`,
  usage: () => html`${CloseBar()}${Head('Usage')}${Scroll(html`${UsageBody()}${MadeBody()}`)}`,
  'usage-reporting': () => {
    const r = s.snap.reporting || { configured: false, enabled: false, blocked: false };
    const sub = r.blocked ? 'Forced off by DO_NOT_TRACK=1' : r.enabled ? 'On · one anonymous report about once a day' : 'Off · nothing is sent';
    const example = JSON.stringify({ schema: 1, report: 'fresh one-time random id', version: s.snap.app.version, os: s.snap.os || 'linux', running: 0, launched: false, actions: { started: 0, failed: 0, opened: 0, downloaded: 0 } }, null, 2);
    return html`${CloseBar()}${Head('Usage reporting')}${Scroll(html`
      ${Note('Off by default. When you turn it on, Local AI sends a small anonymous report to usage.sybilsolutions.ai about once a day. Nothing is sent while it is off, and activity from before you turn it on is not backfilled.')}
      ${SwitchRow({ name: 'Share usage statistics', sub, toggle: Toggle({ on: r.configured, act: 'usagereport', label: 'Share usage statistics' }) })}
      ${r.lastAccepted && Note(html`Last accepted ${ago(r.lastAccepted)}.`)}
      ${r.lastError && Note(r.lastError)}
      ${Label('Exactly what a report contains', { group: true })}
      ${Box(example, { mono: true, pre: true })}
      ${Note('Each report has a new, one-time random id used only to stop a network retry being counted twice. There is no installation id, so reports cannot be chained into a history for you or this machine.')}
      ${Note('No prompts, conversations, model or agent names, token counts, hardware details, file paths, projects, machine names, Tailscale details or credentials are included. Cloudflare processes the network address to deliver a report and enforce a short-lived rate limit; the usage service stores no address or user agent. Individual report records are deleted after 35 days. Only aggregate totals are public, and version or operating-system groups with fewer than five reports are folded into Other.')}
      ${TextLink({ label: 'Public aggregate dashboard', href: 'https://usage.sybilsolutions.ai/', style: 'margin:2px 0 0;text-align:left' })}`)}`;
  },
  // What Local AI can do beyond text models. Each is fetched when it is added, and only then does its page appear.
  extensions: () => {
    const row = (x) => html`<div class="item vrow${x.adding ? ' busy' : ''}"><span><b>${x.name}</b><small>${x.line}</small></span>${x.adding ? html`<small>Adding…</small><i class="instbar"></i>`
      : html`<button class="inst vact"${data({ act: x.added ? 'extremove' : 'extadd', id: x.id })}>${x.added ? 'Remove' : 'Add'}</button>`}</div>`;
    const list = s.snap.extensions || [];
    return html`${CloseBar()}${Head('Extensions')}${Note(`More kinds of model, added to ${s.snap.name} when you ask. Removing one keeps what you made with it.`)}${Scroll(list.length ? list.map(row) : Note('None yet'))}`;
  },
  'adv-models': () => html`${CloseBar()}${Head('Models')}${Label(`${all().length} this machine can start, largest setup first`)}${Scroll(sections().map((sec) => html`${Label(sec.label, { group: true })}${sec.rows.map(ListRow)}`))}`,
  'model-page': () => {
    const r = model(s.modelOpen);
    if (!r) return html`${CloseBar()}${Note('This model is no longer in the list')}`;
    // A recipe that can't be edited has one button, at full width; the rest have Edit beside it.
    const main = UseButton(r) || Button({ label: 'Running', disabled: true }), edit = EditButton(r, 'width:auto;flex:1');
    return html`${CloseBar()}${Scroll(html`${Head(r.name)}${Note(meta(r))}${r.why && Note(r.why)}${ModelDetail(r)}${ModelCard(r)}`)}${edit ? html`<div class="two">${main}${edit}</div>` : main}`;
  },
  // Before a model that runs as a program on the machine is started for the first time, or after it changed.
  approve: () => {
    const r = all().find((x) => x.id === s.asking), L = s.look?.id === s.asking && s.look.launch, list = (v) => [].concat(v || []);
    if (!r) return html`${CloseBar()}${Note('This model is no longer in the list')}`;
    const pre = { mono: true, pre: true };
    return html`${CloseBar()}${Head(`Run ${r.name}?`)}${Note(`It runs as a program on ${here()}, not in a container, so it can do what you can. Here is what it runs. You are asked again only if this changes.`)}${Scroll(!L ? Note('Loading') : html`
      ${Label('Command')}${Box(list(L.command).join(' '), pre)}
      ${list(L.pip).length > 0 && html`${Label('Installs from PyPI')}${Box(list(L.pip).join('\n'), pre)}`}
      ${list(L.weights).length > 0 && html`${Label('Downloads from Hugging Face')}${Box(list(L.weights).map((w) => `${w.repo} @ ${String(w.revision).slice(0, 7)}`).join('\n'), pre)}`}
      ${L.config && html`${Label(`Its script, ${L.config.at}`)}${Box(L.config.text, { mono: true, pre: true, clip: true })}`}`)}${Button({ label: 'Allow and run', act: 'approve', kind: 'go', disabled: !L })}${Button({ label: 'Cancel', go: 'back' })}`;
  },
  edit: () => html`${CloseBar()}${EditForm()}`,
  endpoints: () => {
    if (!s.ends) return html`${CloseBar()}${Head('API endpoints')}${Note('Loading')}`;
    const runs = s.ends.runs.map((r) => html`${Label(`${r.name}, on this computer`)}${CopyField(r.local)}${r.tailnet && html`${Label('On your Tailscale')}${CopyField(r.tailnet)}`}${KeyValue([['OpenAI chat', yes(r.apis, 'chat')], ['OpenAI Responses', yes(r.apis, 'responses')], ['Anthropic messages', yes(r.apis, 'messages')]])}`);
    const sources = s.ends.sources.map((x) => html`<div class="src"><span><b>${x.device}</b><small>${x.known ? x.ip : 'Not on your Tailscale'}</small></span><span><b>${count(x.requests)}</b><small>${ago(x.last)}</small></span></div>`);
    return html`${CloseBar()}${Head('API endpoints')}${Scroll(html`${runs.length ? runs : Note('Start a model to get its address. Any API key works.')}${Label('Key, to add this machine from another')}${CopyField(s.ends.key, `••••••${s.ends.key.slice(-4)}`)}${Label('Where requests come from today', { group: true })}${sources.length ? sources : Note('None seen yet')}`)}`;
  },
  logs: () => html`${CloseBar()}${Head('Engine output')}${Note('The last lines before it stopped')}${Box(s.logText, { mono: true, style: 'flex:1;overflow:auto;white-space:pre-wrap' })}${Button({ label: 'Copy', act: 'copy', kind: 'go' })}`,
  registry: () => {
    const c = D().catalog;
    return html`${CloseBar()}${Head('Registry')}${KeyValue([['Source', 'local-ai-registry'], ['Version', c.id || '—'], ['Recipes', c.count], ['Checked', c.at ? ago(c.at) : '—']])}${c.error && Note('Couldn’t reach it. Using the saved list.')}${Spacer}${Button({ label: 'Check for updates', act: 'refresh', kind: 'go' })}`;
  },
  'hf-token': () => html`${CloseBar()}${Head('Hugging Face token')}${Note('Some models are locked until you accept their terms on Hugging Face. A read token lets Local AI download them.')}${typed('token', 'Token', D().hfToken ? `Saved, ends in ${D().hfToken}` : 'hf_…', 'password')}${TextLink({ label: 'Make a token on Hugging Face', href: 'https://huggingface.co/settings/tokens', style: 'margin:2px 0 0;text-align:left' })}${Spacer}${Button({ label: 'Save', act: 'savetoken', kind: 'go' })}${D().hfToken && Button({ label: 'Remove token', act: 'removetoken', kind: 'neg' })}`,
  // A newer version: Download, then Restart to update (as T3 Code does). A copy cloned from its repo pulls and restarts in one.
  'app-update': () => {
    const v = s.snap.app, named = /^\d/.test(v.latest || ''), app = v.kind === 'app';
    const about = v.latest ? `${named ? `Local AI ${v.latest} is out. ` : 'A newer build is out. '}You have ${v.version}` : v.can ? `You have the newest version${v.checked ? ` · checked ${ago(v.checked).toLowerCase()}` : ''}`
      : 'This copy can’t update itself. Download the newest version';
    const auto = SwitchRow({ name: 'Update automatically', sub: app ? 'Downloads by itself. You restart when it suits you' : 'Models keep running while it restarts', toggle: Toggle({ on: v.auto, act: 'appauto', label: 'Update automatically' }) });
    const step = !v.latest ? Button({ label: 'Check for updates', act: 'appcheck' })
      : v.kind === 'git' ? Button({ label: 'Update and restart', act: 'appupdate', kind: 'go' })
      : v.phase === 'downloading' ? html`${ProgressBar(v.progress || 0)}${Line(`Downloading · ${Math.round((v.progress || 0) * 100)}%`)}`
      : v.phase === 'ready' ? Button({ label: 'Restart to update', act: 'appupdate', kind: 'go' })
      : Button({ label: v.phase === 'failed' ? 'Try again' : `Download${named ? ` ${v.latest}` : ''}`, act: 'appdownload', kind: 'go' });
    // A copy that cannot check for itself, and a check that fails, both still have a way forward.
    const page = v.url || (!v.can || v.error ? 'https://local.sybilsolutions.ai/download/' : null);
    return html`${CloseBar()}${Head(`Local AI ${named ? v.latest : v.version}`)}${Note(about)}${v.notes.length > 0 && html`${Label('What’s new', { group: true })}<ul class="notes">${v.notes.map((n) => html`<li>${n}</li>`)}</ul>`}${v.error && Note(v.phase === 'failed' ? `The update didn’t work: ${v.error}` : v.error)}${page && TextLink({ label: v.url ? 'Release page' : 'Download Local AI', href: page, style: 'margin:2px 0 0;text-align:left' })}${Spacer}${v.can && html`${auto}${step}`}`;
  },
};
for (const id of Object.keys(STATE)) SCREENS[id] = () => Plain(id);
