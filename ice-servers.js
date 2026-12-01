// ICE servers handed to browsers. STUN is always included, so calls still work
// when no relay is configured. TURN credentials are read from the environment
// or fetched from Cloudflare / Metered and cached until shortly before they expire.
import { STUN_SERVERS, sanitizeIceServers } from './public/call-health.js';

const URL_SPLIT = /[\s,]+/;

export function staticTurnServers(env = process.env) {
  const urls = String(env.TURN_URLS || '').split(URL_SPLIT).map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return [];
  const server = { urls };
  const username = String(env.TURN_USERNAME || '').trim();
  const credential = String(env.TURN_CREDENTIAL || '').trim();
  if (username) server.username = username;
  if (credential) server.credential = credential;
  return sanitizeIceServers([server]);
}

function ttlMs(env, fallbackSec) {
  const requested = Number(env.CLOUDFLARE_TURN_TTL || env.TURN_TTL || fallbackSec);
  const sec = Number.isFinite(requested) ? Math.min(86400, Math.max(60, requested)) : fallbackSec;
  return sec * 1000;
}

export async function fetchCloudflareIce({ keyId, token, ttlSec = 3600, fetchImpl }) {
  if (!fetchImpl) throw new Error('no fetch');
  const id = String(keyId || '').trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('CLOUDFLARE_TURN_KEY_ID is not a key id');
  const res = await fetchImpl(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ ttl: ttlSec }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Cloudflare TURN returned ${res.status}`);
  return sanitizeIceServers(data.iceServers || data);
}

export async function fetchMeteredIce({ domain, apiKey, fetchImpl }) {
  if (!fetchImpl) throw new Error('no fetch');
  const host = String(domain || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw new Error('METERED_TURN_DOMAIN is not a host name');
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('METERED_TURN_API_KEY is empty');
  const res = await fetchImpl(`https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Metered TURN returned ${res.status}`);
  const list = Array.isArray(data) ? data : data.iceServers;
  return sanitizeIceServers(list);
}

export function createIceProvider({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console } = {}) {
  let cache = null;
  let pending = null;

  const cloudflare = !!(env.CLOUDFLARE_TURN_KEY_ID && env.CLOUDFLARE_TURN_API_TOKEN);
  const metered = !!(env.METERED_TURN_DOMAIN && env.METERED_TURN_API_KEY);
  const staticOn = staticTurnServers(env).length > 0;

  function mode() {
    const parts = [];
    if (staticOn) parts.push('static');
    if (cloudflare) parts.push('cloudflare');
    if (metered) parts.push('metered');
    return parts.length ? parts.join('+') : 'stun-only';
  }

  async function dynamic(t) {
    if (!cloudflare && !metered) return [];
    if (cache && cache.expires > t + 30_000) return cache.servers;
    if (!pending) {
      pending = load(t).finally(() => { pending = null; });
    }
    return pending;
  }

  async function load(t) {
    const collected = [];
    const life = ttlMs(env, 3600);
    if (cloudflare) {
      try {
        collected.push(...await fetchCloudflareIce({
          keyId: env.CLOUDFLARE_TURN_KEY_ID,
          token: env.CLOUDFLARE_TURN_API_TOKEN,
          ttlSec: Math.round(life / 1000),
          fetchImpl,
        }));
      } catch (err) {
        log.warn?.(`Cloudflare TURN fetch failed: ${err?.message || err}`);
      }
    }
    if (metered) {
      try {
        collected.push(...await fetchMeteredIce({
          domain: env.METERED_TURN_DOMAIN,
          apiKey: env.METERED_TURN_API_KEY,
          fetchImpl,
        }));
      } catch (err) {
        log.warn?.(`Metered TURN fetch failed: ${err?.message || err}`);
      }
    }
    const servers = sanitizeIceServers(collected);
    cache = { servers, expires: t + (servers.length ? Math.max(60_000, life - 120_000) : 15_000) };
    return servers;
  }

  async function getIceServers() {
    const t = now();
    const extra = await dynamic(t);
    return sanitizeIceServers([...STUN_SERVERS, ...staticTurnServers(env), ...extra]);
  }

  return { getIceServers, mode, warm: () => getIceServers() };
}
