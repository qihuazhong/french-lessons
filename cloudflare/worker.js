// Cloudflare Worker — progress sync API for the French lessons site.
//
// Auth: the browser signs in with Google (short-lived ~1 h ID token), then
// exchanges it at POST /session for a 30-day sliding session token (random
// 256-bit token, stored hashed in D1 `sessions`). /progress accepts that
// session token — each authenticated request extends the expiry by 30 days
// and returns the new expiry in X-Session-Expires — or a Google ID token for
// backward compatibility. Progress rows are keyed by the Google account id
// (sub). Only public config (GOOGLE_CLIENT_ID) is needed; no secret is stored.
//
// Deploy: see cloudflare/README.md

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const SESSION_TTL = 30 * 24 * 60 * 60; // 30 days, renewed on every use (sliding)
let certs = { keys: null, exp: 0 };

function b64urlBytes(str) {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = s + '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function b64urlEncode(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newSessionToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return b64urlEncode(bytes);
}

function bearer(request) {
  const auth = request.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

async function googleKeys() {
  if (certs.keys && Date.now() < certs.exp) return certs.keys;
  const r = await fetch(CERTS_URL);
  if (!r.ok) throw new Error('jwks');
  const cc = r.headers.get('Cache-Control') || '';
  const m = cc.match(/max-age=(\d+)/);
  const ttl = m ? parseInt(m[1], 10) * 1000 : 3600000;
  const j = await r.json();
  certs = { keys: j.keys, exp: Date.now() + Math.min(Math.max(ttl, 60000), 86400000) };
  return certs.keys;
}

async function verifyIdToken(jwt, clientId) {
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3) throw new Error('malformed');
  const header = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
  if (header.alg !== 'RS256' || !header.kid) throw new Error('alg');
  const now = nowSec();
  if (!(payload.exp > now)) throw new Error('expired');
  if (payload.iss !== 'accounts.google.com' && payload.iss !== 'https://accounts.google.com') throw new Error('iss');
  if (payload.aud !== clientId) throw new Error('aud');
  if (!payload.sub) throw new Error('sub');
  const keys = await googleKeys();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey(
    'jwk', jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false, ['verify']
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5', key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1])
  );
  if (!ok) throw new Error('signature');
  return payload;
}

async function lookupSession(env, token, now) {
  const hash = await sha256Hex(token);
  const row = await env.DB
    .prepare('SELECT user_id, email, expires_at FROM sessions WHERE token_hash = ?1')
    .bind(hash)
    .first();
  if (!row || !(row.expires_at > now)) return null;
  return { hash: hash, userId: row.user_id, email: row.email || '' };
}

async function touchSession(env, hash, now) {
  const exp = now + SESSION_TTL;
  await env.DB
    .prepare('UPDATE sessions SET last_used_at = ?1, expires_at = ?2 WHERE token_hash = ?3')
    .bind(now, exp, hash)
    .run();
  return exp;
}

// /progress accepts a session token (3-part check distinguishes Google JWTs).
async function authenticateProgress(request, env) {
  const token = bearer(request);
  if (!token) return null;
  const now = nowSec();
  if (token.split('.').length === 3) {
    try {
      const claims = await verifyIdToken(token, env.GOOGLE_CLIENT_ID);
      return { userId: claims.sub, email: claims.email || '', kind: 'google' };
    } catch (e) {
      return null;
    }
  }
  const s = await lookupSession(env, token, now);
  if (!s) return null;
  const exp = await touchSession(env, s.hash, now);
  return { userId: s.userId, email: s.email, kind: 'session', exp: exp };
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Expose-Headers': 'X-Session-Expires',
      'Access-Control-Max-Age': '86400'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);

    if (url.pathname === '/session') {
      if (request.method === 'POST') {
        const token = bearer(request);
        if (!token) return new Response('unauthorized', { status: 401, headers: cors });
        let claims;
        try {
          claims = await verifyIdToken(token, env.GOOGLE_CLIENT_ID);
        } catch (e) {
          return new Response('unauthorized', { status: 401, headers: cors });
        }
        const now = nowSec();
        const raw = newSessionToken();
        const hash = await sha256Hex(raw);
        const exp = now + SESSION_TTL;
        try {
          await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?1').bind(now).run();
          await env.DB
            .prepare('INSERT INTO sessions (token_hash, user_id, email, created_at, last_used_at, expires_at) ' +
                     'VALUES (?1, ?2, ?3, ?4, ?4, ?5)')
            .bind(hash, claims.sub, claims.email || '', now, exp)
            .run();
        } catch (e) {
          return new Response('session store unavailable', { status: 503, headers: cors });
        }
        return jsonResponse({ token: raw, exp: exp, sub: claims.sub, email: claims.email || '' }, 200, cors);
      }
      if (request.method === 'GET') {
        const token = bearer(request);
        if (!token || token.split('.').length === 3) {
          return new Response('unauthorized', { status: 401, headers: cors });
        }
        const now = nowSec();
        try {
          const s = await lookupSession(env, token, now);
          if (!s) return new Response('unauthorized', { status: 401, headers: cors });
          const exp = await touchSession(env, s.hash, now);
          return jsonResponse({ exp: exp, sub: s.userId, email: s.email }, 200, cors);
        } catch (e) {
          return new Response('error', { status: 500, headers: cors });
        }
      }
      if (request.method === 'DELETE') {
        const token = bearer(request);
        if (!token) return new Response('unauthorized', { status: 401, headers: cors });
        if (token.split('.').length !== 3) {
          try {
            const hash = await sha256Hex(token);
            await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(hash).run();
          } catch (e) {}
        }
        return jsonResponse({ ok: true }, 200, cors);
      }
      return new Response('method not allowed', { status: 405, headers: cors });
    }

    if (url.pathname !== '/progress') return new Response('not found', { status: 404, headers: cors });

    let auth;
    try {
      auth = await authenticateProgress(request, env);
    } catch (e) {
      return new Response('error', { status: 500, headers: cors });
    }
    if (!auth) return new Response('unauthorized', { status: 401, headers: cors });

    const userId = auth.userId;
    const email = auth.email || '';
    const authHeaders = { ...cors };
    if (auth.kind === 'session' && auth.exp) authHeaders['X-Session-Expires'] = String(auth.exp);

    if (request.method === 'GET') {
      const row = await env.DB
        .prepare('SELECT data FROM progress WHERE user_id = ?1')
        .bind(userId)
        .first();
      return new Response(row ? row.data : '{}', {
        headers: { ...authHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (request.method === 'PUT') {
      const body = await request.text();
      if (body.length > 2000000) return new Response('too large', { status: 413, headers: authHeaders });
      try { JSON.parse(body); } catch (e) { return new Response('bad json', { status: 400, headers: authHeaders }); }
      await env.DB
        .prepare('INSERT INTO progress (user_id, email, data, updated_at) VALUES (?1, ?2, ?3, ?4) ' +
                 'ON CONFLICT(user_id) DO UPDATE SET email = ?2, data = ?3, updated_at = ?4')
        .bind(userId, email, body, Date.now())
        .run();
      return new Response('ok', { headers: authHeaders });
    }

    return new Response('method not allowed', { status: 405, headers: authHeaders });
  }
};
