// Coding agents: which are installed, installing and updating them, and opening one on a running model.
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { openDsh, openT3, wireDsh } from './apps.js';
import { NOT_SET_UP } from './dsh.js';
import { countAsLocal } from './omarchy.js';
import { piArgs, WINDOW } from './pi.js';
import { inShell, launched, q, shell, terminalPath, WIN } from './shell.js';
import { terminalFor } from './terminals.js';
import { at, event, fail, HOME, once, own, run } from './util.js';

export { syncPi } from './pi.js';
export { setTerminal, terminalChoice } from './terminals.js';

const openai = (url, model) => ({ env: { OPENAI_BASE_URL: `${url}/v1`, OPENAI_API_BASE: `${url}/v1`, OPENAI_API_KEY: 'local', OPENAI_MODEL: model }, args: [] });

// Hermes's own installer, told to ask nothing.
const HERMES = WIN ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm https://hermes-agent.nousresearch.com/install.ps1))) -NonInteractive"'
  : 'curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash -s -- --non-interactive';
// Where its installer puts the `hermes` command, which a terminal opened before the install has not got on its PATH.
const HERMES_AT = WIN ? ['hermes.exe', 'hermes.cmd'].map((f) => join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'hermes', 'bin', f)) : [join(homedir(), '.local', 'bin', 'hermes')];
const HARNESSES = {
  pi: { name: 'Pi', needs: 'chat', npm: '@earendil-works/pi-coding-agent', build: piArgs },
  omp: { name: 'Oh My Pi', needs: 'chat', npm: '@oh-my-pi/pi-coding-agent', build: piArgs },
  claude: { name: 'Claude Code', needs: 'messages', npm: '@anthropic-ai/claude-code', self: 'update', build: (t) => ({
    env: { ANTHROPIC_BASE_URL: t.url, ANTHROPIC_AUTH_TOKEN: 'local', ANTHROPIC_MODEL: t.model, ANTHROPIC_DEFAULT_SONNET_MODEL: t.model, ANTHROPIC_DEFAULT_OPUS_MODEL: t.model, ANTHROPIC_DEFAULT_HAIKU_MODEL: t.model },
    args: ['--model', t.model, '--dangerously-skip-permissions'],
  }) },
  codex: { name: 'Codex', needs: 'responses', npm: '@openai/codex', build: (t) => ({
    env: { LOCAL_AI_KEY: 'local' },
    args: ['-c', 'model_providers.local.name=Local AI', '-c', `model_providers.local.base_url=${t.url}/v1`, '-c', 'model_providers.local.wire_api=responses',
      '-c', 'model_providers.local.env_key=LOCAL_AI_KEY', '-c', 'model_provider=local', '-c', `model=${t.model}`, '-c', `model_context_window=${t.ctx || WINDOW}`,
      '--dangerously-bypass-approvals-and-sandbox'],
  }) },
  opencode: { name: 'OpenCode', needs: 'chat', npm: 'opencode-ai', self: 'upgrade', build: (t) => ({
    env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ model: `local-ai/${t.model}`, small_model: `local-ai/${t.model}`,
      provider: { 'local-ai': { npm: '@ai-sdk/openai-compatible', name: 'Local AI', options: { baseURL: `${t.url}/v1`, apiKey: 'local' },
        models: { [t.model]: { name: t.model, limit: { context: t.ctx || WINDOW, output: t.ctx || WINDOW } } } } } }) },
    args: ['--model', `local-ai/${t.model}`],
  }) },
  // Hermes is not on npm: its own installer sets it up (without the questions it asks in a terminal), and it updates itself.
  hermes: { name: 'Hermes', needs: 'chat', self: 'update', script: HERMES, releases: 'NousResearch/hermes-agent', paths: HERMES_AT, build: (t) => openai(t.url, t.model) },
  copilot: { name: 'GitHub Copilot', needs: 'chat', npm: '@github/copilot', build: (t) => ({ env: { COPILOT_PROVIDER_BASE_URL: `${t.url}/v1`, COPILOT_PROVIDER_API_KEY: 'local' }, args: ['--model', t.model] }) },
  // Crush and Grok read their models from a settings folder. Each is given one of this app's own (agents/crush,
  // agents/grok) holding the one model, so the copy you set up yourself, with its keys and history, is never touched.
  crush: { name: 'Crush', needs: 'chat', npm: '@charmland/crush', build: (t) => {
    const home = settingsFor('crush', 'crush.json', JSON.stringify({ providers: { 'local-ai': { type: 'openai-compat', name: 'Local AI', base_url: `${t.url}/v1`, api_key: 'local',
      models: [{ id: t.model, name: t.name || t.model, context_window: t.ctx || WINDOW, default_max_tokens: Math.min(8192, t.ctx || WINDOW), supports_attachments: !!t.vision }] } },
    models: { large: { provider: 'local-ai', model: t.model }, small: { provider: 'local-ai', model: t.model } } }, null, 2));
    return { env: { CRUSH_GLOBAL_CONFIG: home, CRUSH_GLOBAL_DATA: home }, args: [] };
  } },
  // Grok is told the key's name (env_key), never the key; `--model` is the name its settings give the model.
  grok: { name: 'Grok', needs: 'chat', npm: '@xai-official/grok', build: (t) => {
    const home = settingsFor('grok', 'config.toml', ['[models]', 'default = "local-ai"', '[features]', 'remote_fetch = false', 'telemetry = false', '[model.local-ai]',
      `model = ${JSON.stringify(t.model)}`, `base_url = ${JSON.stringify(`${t.url}/v1`)}`, `context_window = ${t.ctx || WINDOW}`, 'env_key = "XAI_API_KEY"', ''].join('\n'));
    return { env: { GROK_HOME: home, XAI_API_KEY: 'local' }, args: ['--model', 'local-ai'] };
  } },
  // Desktop apps, not terminal programs. Each is opened its own way (`open`, further down) and updates itself.
  // T3 Code is installed from its download page, and puts its `t3` command where it is looked for.
  t3: { name: 'T3 Code', needs: 'chat', site: 'https://github.com/pingdotgg/t3code/releases/latest', paths: [join(homedir(), '.t3', 'bin', 't3')], open: (...args) => openT3(binOf('t3'), ...args) },
  // DeepSeek Harness is an app where one was installed (`bundles`), else the `dsh` command npm installs, which serves
  // its web UI (`dsh web`) and opens it in the browser.
  dsh: { name: 'DeepSeek Harness', needs: 'chat', npm: '@deepseek-ai/dsh', bundles: ['/Applications/DeepSeek Harness.app', join(homedir(), 'Applications', 'DeepSeek Harness.app')],
    open: (...args) => (bundled('dsh') ? openDsh(bundled('dsh'), ...args) : null), build: (t, all) => {
      const why = wireDsh(t, all);
      return { env: {}, args: ['web'], note: why === NOT_SET_UP ? `DeepSeek Harness is starting for the first time. Open it from Local AI again to put it on ${t.name}`
        : why ? `DeepSeek Harness is starting, but ${t.name} could not be added to it: ${why}. Add ${t.url}/v1 there by hand` : null };
    } },
};
const bundled = (id) => HARNESSES[id].bundles?.find((p) => existsSync(p)) || null;
// An agent's settings folder inside this app's own, with one file written into it. Only this user can read it.
function settingsFor(agent, file, text) {
  const home = at('agents', agent);
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, file), text, { mode: 0o600 });
  return home;
}

let cached = { at: 0, found: new Set() };

const installed = once(async () => {
  if (Date.now() - cached.at < 120000) return cached.found; // agents come and go rarely, and looking starts a shell
  const names = Object.keys(HARNESSES);
  const r = WIN ? await run('where', names) : await inShell(names.map((n) => `command -v ${n}`).join(';'), 8000);
  // A command whose file is gone (a link left by an install that was removed) is not installed: it is installed again.
  const listed = (n) => r.stdout.split(/\r?\n/).some((line) => new RegExp(`(^|[/\\\\])${n}(\\.\\w+)?\\s*$`).test(line) && (!/^[/\\]|^\w:/.test(line.trim()) || existsSync(line.trim())));
  const found = new Set(names.filter((n) => listed(n) || HARNESSES[n].paths?.some((p) => existsSync(p)) || bundled(n)));
  cached = { at: Date.now(), found };
  return found;
});
// The command that starts an agent: its name when the shell finds it, else the fixed place it was found at.
const binOf = (id) => HARNESSES[id].paths?.find((p) => existsSync(p)) || id;
// What updates an installed agent: its own updater, else npm, which installed it. An app updates itself.
const updater = (id) => { const h = HARNESSES[id]; return bundled(id) ? null : h.self ? `${q(binOf(id))} ${h.self}` : h.npm ? `npm install -g ${h.npm}@latest` : null; };
// Agents Omarchy installs with mise. A mise-managed copy is not moved by its own updater or a global npm install:
// `claude update` leaves it alone and npm installs a second copy the mise shim still shadows. Updating it means
// mise, whose tool name is not always the command's (omp is oh-my-pi; dsh is an npm-backed tool).
const MISE = { pi: 'pi', omp: 'oh-my-pi', claude: 'claude', codex: 'codex', opencode: 'opencode', copilot: 'copilot', crush: 'crush', grok: 'npm:@xai-official/grok', dsh: 'npm:@deepseek-ai/dsh' };
async function miseTool(id) {
  const where = (await inShell(`command -v ${q(id)}`, 8000)).stdout.trim();
  return MISE[id] && /(^|\/)mise\//.test(where) ? MISE[id] : null;
}

// The version each agent reports, and the newest one npm (or its repository's releases) has. Both are slow to ask for,
// so they are kept a while.
const versions = { at: 0, of: {}, broken: new Set() }, latest = { at: 0, of: {} }, jobs = {};
let notify = () => {};
export const onChange = (fn) => { notify = fn; };
const refreshVersions = once(async (found) => {
  const before = JSON.stringify([versions.of, latest.of]);
  if (Date.now() - versions.at > 900e3 || [...found].some((n) => !(n in versions.of))) {
    versions.at = Date.now();
    // An app bundle has no --version to ask; on a Mac its Info.plist says.
    // A command that cannot be run at all (126, 127: what it runs with is gone) is broken, and is installed again.
    const broken = new Set();
    versions.of = Object.fromEntries(await Promise.all([...found].map(async (n) => {
      if (bundled(n)) return [n, await appVersion(bundled(n))];
      const out = await inShell(`${q(binOf(n))} --version`, 15000);
      if (!WIN && (out.code === 126 || out.code === 127)) broken.add(n);
      return [n, /\d+\.\d+\.\d+(?:[\w.-]*\w)?/.exec(out.stdout)?.[0] || null];
    })));
    versions.broken = broken;
  }
  if (Date.now() - latest.at > 6 * 3600e3) {
    latest.at = Date.now();
    await Promise.all(Object.entries(HARNESSES).filter(([, h]) => h.npm).map(async ([id, h]) => {
      try { latest.of[id] = (await (await fetch(`https://registry.npmjs.org/${h.npm}/latest`, { signal: AbortSignal.timeout(8000) })).json()).version || null; } catch { /* offline: keep what we knew */ }
    }), ...Object.entries(HARNESSES).filter(([, h]) => h.releases).map(async ([id, h]) => {
      try { latest.of[id] = /\d+\.\d+\.\d+\S*/.exec((await (await fetch(`https://api.github.com/repos/${h.releases}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'local-ai' }, signal: AbortSignal.timeout(8000) })).json()).tag_name)?.[0] || latest.of[id] || null; } catch { /* offline: keep what we knew */ }
    }));
  }
  return before !== JSON.stringify([versions.of, latest.of]);
});

export const list = async () => {
  const found = await installed();
  refreshVersions(found).then((changed) => changed && notify(), () => {});
  // `site` is where one that cannot be installed from here is downloaded. One that updates itself has no latest to show.
  return Object.entries(HARNESSES).map(([id, h]) => { const up = !found.has(id) || !!updater(id);
    return { id, name: h.name, needs: h.needs, installed: found.has(id), version: versions.of[id] || null, latest: (up && latest.of[id]) || null, canInstall: !!(h.npm || h.script), canUpdate: up, broken: found.has(id) && versions.broken.has(id), site: h.site || null, app: !!h.open, job: jobs[id] || null }; });
};

// Installs a missing agent, or updates one with its own updater when it has one.
export async function change(id) {
  const h = own(HARNESSES, id) || fail(400, 'Unknown agent');
  const has = (await installed()).has(id) && !versions.broken.has(id); // a broken one is installed again
  const tool = await miseTool(id);
  const command = tool ? `mise ${has ? 'upgrade' : 'install'} ${q(tool)}${has ? '' : '@latest'}`
    : has ? updater(id) || fail(409, `${h.name} updates itself`) : h.script || (h.npm ? `npm install -g ${h.npm}@latest` : fail(409, `${h.name} is installed from ${h.site || 'its own installer'}`));
  if (jobs[id]?.phase === 'running') return { ok: true };
  jobs[id] = { kind: has ? 'update' : 'install', phase: 'running' };
  event('info', 'agent.change', { id, command });
  inShell(command, 900e3).then((r) => {
    jobs[id] = r.code ? { kind: jobs[id].kind, phase: 'failed', error: (r.stderr.trim().split('\n').pop() || 'It did not finish').slice(0, 160) } : null;
    if (r.code) event('warn', 'agent.failed', { id, error: jobs[id].error });
    else event('info', 'agent.updated', { id, command });
    cached.at = 0; versions.at = 0;
    notify();
  });
  return { ok: true };
}

// Always returns the command, so a machine without a terminal or display still gets something to paste.
export async function open(agent, target, folder, targets = [target]) {
  const harness = own(HARNESSES, agent) || fail(400, 'Unknown agent');
  if (!(await installed()).has(agent)) fail(409, `${harness.name} is not installed`);
  if (target.apis && !target.apis.includes(harness.needs)) fail(409, `This engine has no ${harness.needs} API, which ${harness.name} needs`);
  if (!existsSync(folder)) fail(400, `Folder ${folder} does not exist`);
  // Pi, Oh My Pi and T3 Code (which runs Pi) know each running model as a provider of its own; OpenCode knows one, local-ai.
  if (['pi', 'omp', 't3'].includes(agent)) countAsLocal(targets.map((t) => t.key));
  if (agent === 'opencode') countAsLocal(['local-ai']);
  const app = harness.open && await harness.open(target, folder, targets);
  if (app) return app;
  const { env, args, note } = harness.build(target, targets), bin = binOf(agent);
  mkdirSync(at('agents'), { recursive: true, mode: 0o700 });
  const script = at('agents', `open-${agent}${WIN ? '.cmd' : '.command'}`);
  const vars = Object.entries(env);
  let command;
  if (WIN) {
    // A model's name comes from wherever the model does (a connected machine, a port that answered). Characters cmd
    // acts on would run as commands from inside `set`, so a name that has one is not passed.
    if ([folder, ...vars.map(([, v]) => v), ...args].some((v) => /[%&|<>^!\r\n]/.test(String(v)))) fail(400, 'That model or folder has a character in its name that can’t be passed to an agent on Windows');
    command = [`cd /d "${folder}"`, ...vars.map(([k, v]) => `set "${k}=${v}"`), [bin, ...args].map((a) => `"${String(a).replace(/"/g, '""')}"`).join(' ')].join(' & ');
    writeFileSync(script, `@echo off\r\n${command}\r\n`);
  } else {
    command = `cd ${q(folder)} && ${vars.length ? `env ${vars.map(([k, v]) => `${k}=${q(v)}`).join(' ')} ` : ''}${[bin, ...args].map(q).join(' ')}`;
    // Started with the PATH a terminal of yours has, where the shell said it; else by a login shell.
    const path = await terminalPath();
    writeFileSync(script, path ? `#!/bin/sh\nexport PATH=${q(path)}\n${command}\n` : `#!${shell} -l\n${command}\n`);
    chmodSync(script, 0o700);
  }
  const term = await terminalFor(script);
  const opened = term ? await launched(...term) : false;
  event(opened ? 'info' : 'warn', 'harness.open', { agent, model: target.model, opened, home: HOME });
  return { opened, command, ...(note ? { note } : {}) };
}

// An app's version, as its Info.plist says (on a Mac; elsewhere a bundle is not looked for).
async function appVersion(bundle) {
  const out = await run('/usr/bin/defaults', ['read', join(bundle, 'Contents', 'Info'), 'CFBundleShortVersionString'], { timeout: 5000 });
  return /\d+\.\d+\S*/.exec(out.stdout)?.[0] || null;
}
