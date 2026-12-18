// A small local identity provider and API, strict in the way real ones are, for proving the lre_ helpers (JWT, DPoP) on the real engine.
//   token endpoint  POST /as/token.oauth2   client_credentials, a signed client assertion (PS256), a DPoP proof
//   resource        ANY  /api/...           Authorization: DPoP <token> and a DPoP proof bound to the token (ath, key)
//   PKCE            GET  /pkce/authorize    a one-time code bound to a code_challenge (S256 only; a challenge is never accepted twice)
//                   POST /pkce/token        authorization_code + code_verifier whose SHA-256 is that challenge
// It also answers as an HTTP proxy (request lines with the full address), which is how the script engine reaches it. Everything it
// refuses is counted by reason in .stats. Used by lrenative.js; the same checks are made by Node on every token before it is accepted.
'use strict';
const http = require('http'), crypto = require('crypto');

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const b64j = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));

/**
 * opts.clients { clientId: { kid: publicKeyObject } }
 * opts.secrets { clientId: secret }: the token endpoint takes client_id + client_secret instead of a client assertion
 * opts.skew (seconds, 60), opts.maxLife (seconds an assertion may live, 900)
 * opts.expiresIn (600): the lifetime the token endpoint answers with
 * opts.delayMs (0): every answer waits this long, so a run lasts as long as a real one (the renewal test)
 * stats.timeline: [seconds since the first request, path, status] for every answer
 * opts.noDpop (false): the token request needs no DPoP proof (a client assertion alone, as in the Script Studio proof)
 * opts.bearer (false): the resource accepts "Authorization: Bearer <token>" (a token from the token endpoint) instead of DPoP
 *   POST /register  a client registration: the body is a JWT signed by a known client (counted in stats.register)
 * opts.allowAssertionReuse (false): accept the same client assertion again. The primary JWT of a script is renewed every nine minutes and is
 *   sent by every iteration in between, so a script run with it needs this; a strict provider that refuses a replay would not.
 */
function create(opts) {
  const skew = opts.skew === undefined ? 60 : opts.skew, maxLife = opts.maxLife || 900;
  const stats = { token: { ok: 0, bad: 0 }, api: { ok: 0, bad: 0 }, pkce: { ok: 0, bad: 0 }, register: { ok: 0, bad: 0 }, reasons: {}, assertions: new Set(), jkts: new Set(), challenges: new Set(), verifiers: new Set(), timeline: [], apiCalls: [] };
  let t0 = 0;
  const seenAssertion = new Set(), seenProof = new Set(), bound = new Map(), codes = new Map();
  const fail = (where, reason) => { stats[where].bad++; stats.reasons[reason] = (stats.reasons[reason] || 0) + 1; return { ok: false, error: reason }; };

  function checkAssertion(t, tokenUrl) {
    const p = String(t || '').split('.');
    if (p.length !== 3) return 'assertion_not_a_jwt';
    let h, c;
    try { h = b64j(p[0]); c = b64j(p[1]); } catch (e) { return 'assertion_unreadable'; }
    if (h.alg !== 'PS256') return 'assertion_alg';
    if (h.typ !== 'JWT') return 'assertion_typ';
    const keys = opts.clients[c.iss]; if (!keys) return 'assertion_unknown_client';
    const key = keys[h.kid]; if (!key) return 'assertion_unknown_kid';
    if (c.iss !== c.sub) return 'assertion_iss_sub';
    const now = Math.floor(Date.now() / 1000);
    if (typeof c.iat !== 'number' || typeof c.exp !== 'number') return 'assertion_times_missing';
    if (c.iat > now + skew) return 'assertion_iat_future';
    if (c.exp < now - skew) return 'assertion_expired';
    if (c.exp - c.iat > maxLife) return 'assertion_too_long_lived';
    const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
    if (!aud.includes(tokenUrl)) return 'assertion_aud';
    if (!c.jti) return 'assertion_jti_missing';
    const ok = crypto.verify('sha256', Buffer.from(p[0] + '.' + p[1]), { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(p[2], 'base64url'));
    if (!ok) return 'assertion_signature';
    if (!opts.allowAssertionReuse) {
      if (seenAssertion.has(c.iss + ':' + c.jti)) return 'assertion_replay';
      seenAssertion.add(c.iss + ':' + c.jti);
    }
    stats.assertions.add(t);
    return null;
  }

  /** a DPoP proof (RFC 9449): {error} or {jkt} */
  function checkProof(proof, method, url, token) {
    const p = String(proof || '').split('.');
    if (p.length !== 3) return { error: 'dpop_missing_or_malformed' };
    let h, c;
    try { h = b64j(p[0]); c = b64j(p[1]); } catch (e) { return { error: 'dpop_unreadable' }; }
    if (h.typ !== 'dpop+jwt') return { error: 'dpop_typ' };
    if (h.alg !== 'ES256') return { error: 'dpop_alg' };
    const jwk = h.jwk;
    if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) return { error: 'dpop_jwk' };
    if (jwk.d) return { error: 'dpop_jwk_has_private_part' };
    let key;
    try { key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' }); } catch (e) { return { error: 'dpop_jwk_not_on_curve' }; }
    if (!crypto.verify('sha256', Buffer.from(p[0] + '.' + p[1]), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(p[2], 'base64url'))) return { error: 'dpop_signature' };
    const now = Math.floor(Date.now() / 1000);
    if (typeof c.iat !== 'number' || Math.abs(now - c.iat) > skew) return { error: 'dpop_iat' };
    if (String(c.htm).toUpperCase() !== method) return { error: 'dpop_htm' };
    if (c.htu !== url) return { error: 'dpop_htu' };
    if (!c.jti) return { error: 'dpop_jti_missing' };
    if (seenProof.has(c.jti)) return { error: 'dpop_replay' };
    seenProof.add(c.jti);
    if (token !== undefined && c.ath !== sha(token)) return { error: 'dpop_ath' };
    const jkt = sha(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }));
    stats.jkts.add(jkt);
    return { jkt };
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
      const base = u.protocol + '//' + u.host + u.pathname;      // what a client puts in htu: no query, no fragment
      if (!t0) t0 = Date.now();
      const send = (code, obj) => {
        stats.timeline.push([Math.round((Date.now() - t0) / 1000), u.pathname, code]);
        const go = () => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
        if (opts.delayMs) setTimeout(go, opts.delayMs); else go();
      };
      const body = Buffer.concat(chunks).toString('utf8');
      if (u.pathname === '/as/token.oauth2' && req.method === 'POST') {
        const f = new URLSearchParams(body);
        if (f.get('grant_type') !== 'client_credentials') return send(400, fail('token', 'unsupported_grant_type'));
        let err = null;
        if (opts.secrets) {
          if (!f.get('client_id') || opts.secrets[f.get('client_id')] !== f.get('client_secret')) err = 'client_secret';
        } else {
          if (f.get('client_assertion_type') !== 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer') return send(401, fail('token', 'assertion_type'));
          err = checkAssertion(f.get('client_assertion'), base);
        }
        if (err) return send(401, fail('token', err));
        const r = opts.noDpop ? { jkt: 'none' } : checkProof(req.headers['dpop'], 'POST', base);
        if (r.error) return send(400, fail('token', r.error));
        const tok = crypto.randomBytes(24).toString('hex');
        bound.set(tok, r.jkt);
        stats.token.ok++;
        if (opts.wrap) return send(200, { data: { token: tok, ttl: opts.expiresIn || 600 } });   // an answer with other field names
        return send(200, { access_token: tok, token_type: 'DPoP', expires_in: opts.expiresIn || 600 });
      }
      // PKCE (RFC 7636), strict: /pkce/authorize binds a one-time code to the challenge (S256 only, 43 characters of base64url);
      // /pkce/token needs the code and a verifier (43 to 128 characters of the unreserved set) whose SHA-256 is that challenge.
      if (u.pathname === '/pkce/authorize' && req.method === 'GET') {
        const ch = u.searchParams.get('code_challenge'), m = u.searchParams.get('code_challenge_method');
        if (m !== 'S256') return send(400, fail('pkce', 'pkce_method_not_s256'));
        if (!/^[A-Za-z0-9_-]{43}$/.test(ch || '')) return send(400, fail('pkce', 'pkce_challenge_format'));
        if (stats.challenges.has(ch)) return send(400, fail('pkce', 'pkce_challenge_reused'));
        stats.challenges.add(ch);
        const code = crypto.randomBytes(16).toString('hex');
        codes.set(code, ch);
        return send(200, { code });
      }
      if (u.pathname === '/pkce/token' && req.method === 'POST') {
        const f = new URLSearchParams(body);
        if (f.get('grant_type') !== 'authorization_code') return send(400, fail('pkce', 'unsupported_grant_type'));
        const want = codes.get(f.get('code'));
        if (!want) return send(400, fail('pkce', 'pkce_unknown_or_used_code'));
        codes.delete(f.get('code'));
        const v = f.get('code_verifier') || '';
        if (!/^[A-Za-z0-9._~-]{43,128}$/.test(v)) return send(400, fail('pkce', 'pkce_verifier_format'));
        if (sha(v) !== want) return send(400, fail('pkce', 'pkce_verifier_mismatch'));
        stats.verifiers.add(v);
        stats.pkce.ok++;
        return send(200, { access_token: crypto.randomBytes(24).toString('hex'), token_type: 'Bearer', expires_in: 600 });
      }
      if (u.pathname === '/register' && req.method === 'POST') {
        const p = body.trim().split('.');
        let h, c;
        try { h = b64j(p[0]); c = b64j(p[1]); } catch (e) { return send(400, fail('register', 'register_not_a_jwt')); }
        const key = opts.clients[c.iss] && opts.clients[c.iss][h.kid];
        if (!key) return send(401, fail('register', 'register_unknown_client'));
        if (!crypto.verify('sha256', Buffer.from(p[0] + '.' + p[1]), { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(p[2] || '', 'base64url'))) return send(401, fail('register', 'register_signature'));
        const now = Math.floor(Date.now() / 1000);
        if (typeof c.exp !== 'number' || c.exp < now - skew) return send(401, fail('register', 'register_expired'));
        stats.register.ok++;
        return send(200, { registered: true });
      }
      if (opts.bearer && u.pathname.startsWith('/api/')) {
        const a = String(req.headers['authorization'] || '').split(' ');
        if (a[0] !== 'Bearer' || !a[1]) return send(401, fail('api', 'api_not_bearer_scheme'));
        if (!bound.has(a[1])) return send(401, fail('api', 'api_unknown_token'));
        stats.api.ok++; stats.apiCalls.push(req.method + ' ' + u.pathname);
        return send(200, { ok: true });
      }
      if (u.pathname.startsWith('/api/')) {
        const a = String(req.headers['authorization'] || '').split(' ');
        if (a[0] !== 'DPoP' || !a[1]) return send(401, fail('api', 'api_not_dpop_scheme'));
        const want = bound.get(a[1]);
        if (!want) return send(401, fail('api', 'api_unknown_token'));
        const r = checkProof(req.headers['dpop'], req.method, base, a[1]);
        if (r.error) return send(401, fail('api', r.error));
        if (r.jkt !== want) return send(401, fail('api', 'api_key_not_bound_to_token'));
        stats.api.ok++; stats.apiCalls.push(req.method + ' ' + u.pathname);
        return send(200, { ok: true });
      }
      send(404, { error: 'not_found' });
    });
  });
  return {
    server, stats, checkAssertion, checkProof,
    listen: () => new Promise((r) => server.listen(0, '127.0.0.1', () => r(server.address().port))),
    close: () => new Promise((r) => server.close(r)),
  };
}
module.exports = { create, sha };
