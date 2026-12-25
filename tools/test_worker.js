// Tests for cloudflare/worker.js (Google token exchange, 30-day sliding
// session, /progress auth, logout revocation) with an in-memory D1 mock and
// a locally generated RS256 key standing in for Google JWKS.
// Run: node tools/test_worker.js
const fs = require('fs');
const path = require('path');
const PROJ = path.resolve(__dirname, '..');

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; console.log('  pass:', msg); }
  else { failed++; console.log('  FAIL:', msg); }
}
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const b64urlJson = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

(async () => {
  const src = fs.readFileSync(path.join(PROJ, 'cloudflare', 'worker.js'), 'utf8');
  const mod = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
  const worker = mod.default;

  const kp = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify']
  );
  const jwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
  jwk.kid = 'test-kid'; jwk.use = 'sig'; jwk.alg = 'RS256';
  const realFetch = global.fetch;
  global.fetch = async (url) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
      return { ok: true, headers: { get: () => 'max-age=3600' }, json: async () => ({ keys: [jwk] }) };
    }
    throw new Error('unexpected fetch ' + url);
  };
  const makeGoogleToken = async (payload, kid) => {
    const header = b64urlJson({ alg: 'RS256', kid: kid || 'test-kid', typ: 'JWT' });
    const body = b64urlJson(payload);
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(header + '.' + body));
    return header + '.' + body + '.' + b64url(sig);
  };
  const nowSec = () => Math.floor(Date.now() / 1000);
  const hashOf = async (str) => {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  };

  function makeEnv() {
    const sessions = new Map();
    const progress = new Map();
    const db = {
      prepare(sql) {
        let args = [];
        const stmt = {
          bind(...a) { args = a; return stmt; },
          async first() {
            if (/SELECT user_id, email, expires_at FROM sessions/i.test(sql)) {
              const row = sessions.get(args[0]);
              return row ? { ...row } : null;
            }
            if (/SELECT data FROM progress/i.test(sql)) {
              const row = progress.get(args[0]);
              return row ? { ...row } : null;
            }
            throw new Error('unsupported first: ' + sql);
          },
          async run() {
            if (/DELETE FROM sessions WHERE expires_at <=/i.test(sql)) {
              for (const [k, v] of sessions) if (v.expires_at <= args[0]) sessions.delete(k);
              return { success: true };
            }
            if (/INSERT INTO sessions/i.test(sql)) {
              const [token_hash, user_id, email, created_at, expires_at] = args;
              sessions.set(token_hash, { token_hash, user_id, email, created_at, last_used_at: created_at, expires_at });
              return { success: true };
            }
            if (/UPDATE sessions SET last_used_at/i.test(sql)) {
              const [last_used_at, expires_at, token_hash] = args;
              const row = sessions.get(token_hash);
              if (row) { row.last_used_at = last_used_at; row.expires_at = expires_at; }
              return { success: true };
            }
            if (/DELETE FROM sessions WHERE token_hash/i.test(sql)) {
              sessions.delete(args[0]);
              return { success: true };
            }
            if (/INSERT INTO progress/i.test(sql)) {
              const [user_id, email, data, updated_at] = args;
              progress.set(user_id, { user_id, email, data, updated_at });
              return { success: true };
            }
            throw new Error('unsupported run: ' + sql);
          }
        };
        return stmt;
      }
    };
    return { env: { DB: db, GOOGLE_CLIENT_ID: 'client.apps.googleusercontent.com' }, sessions, progress };
  }
  const req = (method, pathname, token, body) => new Request('https://worker.test' + pathname, {
    method,
    headers: token ? { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' } : {},
    body: body
  });
  const clientId = 'client.apps.googleusercontent.com';

  console.log('== Worker : échange de session Google → 30 jours glissants');
  {
    const ctx = makeEnv();
    const { env, sessions } = ctx;

    let r = await worker.fetch(req('GET', '/progress'), env);
    ok(r.status === 401, 'GET /progress sans jeton → 401');
    r = await worker.fetch(req('POST', '/session', 'pas-un-jeton'), env);
    ok(r.status === 401, 'POST /session avec jeton invalide → 401');
    r = await worker.fetch(req('GET', '/session', 'inconnu'), env);
    ok(r.status === 401, 'GET /session avec jeton de session inconnu → 401');
    r = await worker.fetch(req('DELETE', '/session'), env);
    ok(r.status === 401, 'DELETE /session sans jeton → 401');

    r = await worker.fetch(req('OPTIONS', '/session'), env);
    ok(r.status === 204 && /DELETE/.test(r.headers.get('Access-Control-Allow-Methods') || '') &&
      /POST/.test(r.headers.get('Access-Control-Allow-Methods') || '') &&
      (r.headers.get('Access-Control-Expose-Headers') || '').indexOf('X-Session-Expires') >= 0,
      'OPTIONS : CORS autorise POST/DELETE et expose X-Session-Expires');

    const googleToken = await makeGoogleToken({
      sub: 'g-123', email: 'moi@example.com', aud: clientId, iss: 'https://accounts.google.com',
      exp: nowSec() + 3600, iat: nowSec(), email_verified: true
    });
    r = await worker.fetch(req('POST', '/session', googleToken), env);
    const sessionJson = await r.json();
    ok(r.status === 200 && /^[A-Za-z0-9_-]{40,}$/.test(sessionJson.token || '') &&
      sessionJson.sub === 'g-123' && sessionJson.email === 'moi@example.com' &&
      sessionJson.exp >= nowSec() + 30 * 86400 - 5 && sessionJson.exp <= nowSec() + 30 * 86400 + 5,
      'POST /session : jeton Google vérifié → jeton de session aléatoire, expiration ~30 jours (' + sessionJson.exp + ')');
    const token = sessionJson.token;
    const hash = await hashOf(token);
    ok(sessions.size === 1 && sessions.has(hash) && !sessions.has(token) &&
      sessions.get(hash).user_id === 'g-123' && sessions.get(hash).email === 'moi@example.com',
      'D1 : seul le hash SHA-256 du jeton de session est stocké (pas le jeton en clair)');

    // session bientôt expirée → GET /session la repousse à ~30 jours
    const row = sessions.get(hash);
    row.expires_at = nowSec() + 5;
    r = await worker.fetch(req('GET', '/session', token), env);
    const renewJson = await r.json();
    ok(r.status === 200 && renewJson.exp > nowSec() + 30 * 86400 - 5 &&
      row.expires_at === renewJson.exp && !('token' in renewJson),
      'GET /session : session glissante repoussée à 30 jours, jeton non réémis');

    // GET /progress avec session → expiration prolongée + en-tête exposé
    row.expires_at = nowSec() + 5;
    r = await worker.fetch(req('GET', '/progress', token), env);
    const expHeader = r.headers.get('X-Session-Expires');
    ok(r.status === 200 && (await r.text()) === '{}' && !!expHeader &&
      Number(expHeader) === row.expires_at && Number(expHeader) > nowSec() + 30 * 86400 - 5 &&
      (r.headers.get('Access-Control-Expose-Headers') || '').indexOf('X-Session-Expires') >= 0,
      'GET /progress (session) : 30 jours renouvelés + X-Session-Expires renvoyé et exposé');

    // PUT /progress avec session → écrit les progrès, renouvelle encore
    row.expires_at = nowSec() + 5;
    const payload = JSON.stringify({ v: 1, items: { 'x|y': { st: 2, meta: { term: 'y' } } }, activity: [] });
    r = await worker.fetch(req('PUT', '/progress', token, payload), env);
    ok(r.status === 200 && !!ctx.progress.get('g-123') && ctx.progress.get('g-123').data === payload &&
      ctx.progress.get('g-123').email === 'moi@example.com' && Number(r.headers.get('X-Session-Expires')) === row.expires_at &&
      row.expires_at > nowSec() + 30 * 86400 - 5,
      'PUT /progress (session) : progrès enregistrés sous le compte Google, session renouvelée');

    // jeton Google encore accepté (compatibilité ascendante)
    r = await worker.fetch(req('GET', '/progress', googleToken), env);
    ok(r.status === 200 && (await r.text()) === payload && !r.headers.get('X-Session-Expires'),
      'GET /progress (jeton Google legacy) : toujours accepté, sans en-tête de session');

    // jeton Google altéré / mauvaise audience
    const badAud = await makeGoogleToken({ sub: 'x', aud: 'autre', iss: 'accounts.google.com', exp: nowSec() + 3600 });
    r = await worker.fetch(req('POST', '/session', badAud), env);
    ok(r.status === 401, 'POST /session : audience Google incorrecte → 401');
    const tampered = googleToken.slice(0, -3) + 'aaa';
    r = await worker.fetch(req('POST', '/session', tampered), env);
    ok(r.status === 401, 'POST /session : signature Google altérée → 401');

    // session expirée → refusée ; DELETE la supprime quand même
    const oldExp = nowSec() - 10;
    row.expires_at = oldExp;
    r = await worker.fetch(req('GET', '/progress', token), env);
    ok(r.status === 401, 'GET /progress : session expirée → 401');
    r = await worker.fetch(req('GET', '/session', token), env);
    ok(r.status === 401, 'GET /session : session expirée → 401');
    r = await worker.fetch(req('DELETE', '/session', token), env);
    ok(r.status === 200 && !sessions.has(hash), 'DELETE /session : révoque la session en D1');
    r = await worker.fetch(req('GET', '/progress', token), env);
    ok(r.status === 401, 'GET /progress après déconnexion → 401');

    // nouvelle connexion : l'ancien jeton Google crée une autre session, les expirées sont nettoyées
    const ctx2 = makeEnv();
    const expiredHash = await hashOf('vieux-jeton');
    ctx2.sessions.set(expiredHash, { token_hash: expiredHash, user_id: 'old', email: '', created_at: 1, last_used_at: 1, expires_at: nowSec() - 1 });
    const r2 = await worker.fetch(req('POST', '/session', googleToken), ctx2.env);
    ok(r2.status === 200 && !ctx2.sessions.has(expiredHash) && ctx2.sessions.size === 1,
      'POST /session : purge les sessions expirées et crée la nouvelle');
    r = await worker.fetch(req('GET', '/inconnu'), env);
    ok(r.status === 404, 'route inconnue → 404');
    const brokenEnv = { DB: { prepare() { throw new Error('db down'); } }, GOOGLE_CLIENT_ID: clientId };
    r = await worker.fetch(req('GET', '/progress', 'sess-xyz'), brokenEnv);
    ok(r.status === 500, 'GET /progress : panne D1 → 500 (pas 401, la session locale n’est pas effacée)');
  }

  global.fetch = realFetch;
  console.log(passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
