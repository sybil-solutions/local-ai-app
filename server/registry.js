// A release binds the catalog's exact response bytes. Direct catalog URLs
// remain available for independent servers that predate the release format.
import { createHash } from 'node:crypto';
import { at, bytesUpTo, event, once, own, readJson, stable, writeJson } from './util.js';

const DEFAULT = 'https://raw.githubusercontent.com/sybil-solutions/local-ai-registry/main/dist/release.json';
const source = process.env.LOCAL_AI_REGISTRY || DEFAULT;
const file = at('catalog.json');
const digest = (data) => createHash('sha256').update(data).digest('hex');
const object = (v) => v && typeof v === 'object' && !Array.isArray(v);
const sha = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const schema = 'local-ai-registry/catalog/4';
const feed = { at: null, error: null, release: null, custom: source !== DEFAULT };

function validate(cat, strict) {
  if (!object(cat) || !object(cat.cards) || !object(cat.recipes)) throw new Error('registry returned an unknown format');
  for (const card of Object.values(cat.cards)) {
    if (!object(card) || typeof card.name !== 'string' ||
        (card.match?.names != null && (!Array.isArray(card.match.names) || card.match.names.some((n) => typeof n !== 'string')))) {
      throw new Error('invalid registry card');
    }
  }
  // Existing custom catalogs can omit setup metadata and model descriptions.
  if (!strict) {
    for (const key of ['models', 'builds']) if (!object(cat[key])) cat[key] = {};
    return;
  }
  if (cat.schema !== schema || !sha(cat.sha256) || !object(cat.models) || !object(cat.builds)) throw new Error('unsupported registry catalog');
  const seen = new Set();
  for (const [id, card] of Object.entries(cat.cards)) {
    if (!Array.isArray(card.setups) || !card.setups.length) throw new Error('missing registry setup');
    const one = card.setups.find((s) => s?.cards === 1 && s?.machines === 1);
    for (const key of ['picks', 'more']) {
      if (JSON.stringify(card[key]) !== JSON.stringify(one?.[key] ?? [])) throw new Error('inconsistent single-card picks');
    }
    for (const setup of card.setups) {
      if (!Array.isArray(setup?.picks) || !Array.isArray(setup.more)) throw new Error('invalid registry picks');
      for (const key of [...setup.picks, ...setup.more]) {
        const r = own(cat.recipes, key);
        if (seen.has(key) || r?.card !== id || !object(r.launch) || typeof r.model !== 'string' ||
            (r.launch.cards ?? 1) !== setup.cards || (r.launch.machines ?? 1) !== setup.machines) {
          throw new Error('registry recipe does not match its setup');
        }
        seen.add(key);
      }
    }
  }
  if (!seen.size || seen.size !== Object.keys(cat.recipes).length) throw new Error('incomplete registry catalog');
}

// Keep the top-level catalog readable by older app versions. Local metadata
// and a checksum of the saved representation travel in the same atomic write.
function restore() {
  const saved = readJson(file, null);
  if (!saved) return null;
  try {
    const { _registry: meta, ...cat } = saved;
    if (meta) {
      if (meta.source !== digest(source)) return null;
      if (meta.checksum !== digest(JSON.stringify([meta.release, cat]))) throw new Error('saved registry checksum mismatch');
    }
    validate(cat, !!meta?.release);
    Object.assign(feed, { at: meta?.at ?? null, release: meta?.release ?? null });
    return cat;
  } catch (e) {
    event('warn', 'registry.cache.invalid', { error: e.message });
    return null;
  }
}

export let catalog = restore() ?? { cards: {}, recipes: {}, models: {}, builds: {} };

async function download() {
  const signal = AbortSignal.timeout(60000);
  const get = async (url, limit) => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`registry answered ${res.status}`);
    return bytesUpTo(res, limit);
  };
  if (!new URL(source).pathname.endsWith('/release.json')) {
    return { next: JSON.parse(await get(source, 64e6)), release: null };
  }
  const { id, ...body } = JSON.parse(await get(source, 64e3));
  const info = body.files?.['catalog.json'];
  if (body.schema !== 'local-ai-registry/release/1' || !sha(id) || id !== digest(stable(body)) ||
      info?.schema !== schema || !sha(info.sha256) || !Number.isSafeInteger(info.bytes) || info.bytes < 1 || info.bytes > 64e6) {
    throw new Error('invalid registry release');
  }
  if (id === feed.release) return null;
  const url = new URL('catalog.json', source);
  url.searchParams.set('release', id);
  const data = await get(url.href, info.bytes);
  if (data.length !== info.bytes || digest(data) !== info.sha256) throw new Error('registry catalog hash mismatch');
  const next = JSON.parse(data);
  if (Object.keys(next.cards).length !== info.cards || Object.keys(next.recipes).length !== info.recipes) {
    throw new Error('registry catalog counts differ from the release');
  }
  return { next, release: id };
}

export const refresh = once(async () => {
  try {
    const incoming = await download();
    const at = new Date().toISOString();
    if (incoming) {
      const { next, release } = incoming;
      validate(next, !!release);
      delete next._registry;
      const meta = { source: digest(source), release, at, checksum: digest(JSON.stringify([release, next])) };
      writeJson(file, { ...next, _registry: meta });
      catalog = next;
      feed.release = release;
      event('info', 'registry.updated', { release, recipes: Object.keys(next.recipes).length });
    }
    Object.assign(feed, { at, error: null });
  } catch (e) {
    feed.error = e.message;
    event('warn', 'registry.update.failed', { error: e.message, cached: Object.keys(catalog.recipes).length });
  }
});

export const registry = () => ({
  ...feed, count: Object.keys(catalog.recipes).length,
  id: feed.release?.slice(0, 12) || (typeof catalog.sha256 === 'string' ? catalog.sha256.slice(0, 7) : ''),
});
