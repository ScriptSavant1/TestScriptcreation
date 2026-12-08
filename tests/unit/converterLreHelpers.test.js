'use strict';

/**
 * The converter (Postman / Bruno / JMeter into VuGen Web HTTP/HTML) writes the lre_ helper calls for JWT and DPoP (step C4 of
 * Docs/technical/LRE-HELPERS-DESIGN.md). Four synthetic collections go through the real command-line converter; then the calls it wrote
 * into vuser_init.c and Action.c are CARRIED OUT, two iterations, with the helpers compiled with gcc and the JavaScript run on the real
 * lre-utils.js in an engine that is emptied at every iteration. What comes out is verified with Node's crypto:
 *
 *   - a JWT with the standard claims, and with any claims (a JWS with literal claims and a concatenated aud): valid, the claims as
 *     the script had them, the same token in every iteration (the nine-minute rule, _jwt_expires_at)
 *   - DPoP: a proof for every request, right method and URL, a token hash only when the request presents a token, one key inside an
 *     iteration and a new one in the next, as the scripts always did
 *   - a JWT for one request is signed again on every call
 *   - nothing in the generated files loads lre-utils.js or runs JavaScript any more: the helpers in globals.h do
 *
 * The same four scripts were also run on the real VuGen engine before and after the change (requests, tokens, proofs identical).
 * Collections hold no real data; the key is made for each run. Needs gcc (skipped without).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { hasGcc, buildHarness, Vuser, runLreLines } = require('./helpers/lreCHarness.js');

jest.setTimeout(240000);

const ROOT = path.resolve(__dirname, '../..');
const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

const CLAIMS_SCRIPT = `
var uuid = require('uuid');
eval(postman.getGlobalVariable("jsrsasign-js"));
var header = { "kid": postman.getEnvironmentVariable("signing_kid"),"typ": "JWS","alg": "PS256"};
var date = Math.round(Date.now()/1000);
var data = {
  "iss": postman.getEnvironmentVariable("client_id"),
  "sub": postman.getEnvironmentVariable("client_id"),
  "aud": "https://"
            + postman.getEnvironmentVariable("iam-host")
            + "/as/token.oauth2",
  "jti": uuid.v4(),
  "exp": date + 600,
  "iat": date,
  "custom-intent-id": "consentid",
  "login_hint_token": "loginhinttoken",
  "scope": postman.getEnvironmentVariable("scope")
};
var prvKey = postman.getEnvironmentVariable("secret");
var sJWT = KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(data), prvKey);
postman.setEnvironmentVariable("jwt_token", sJWT);
`;
const REQ_SCRIPT = `
eval(postman.getGlobalVariable("jsrsasign-js"));
var header = { "alg": "PS256", "typ": "JWT", "kid": pm.environment.get("signing_kid") };
var now = Math.round(Date.now()/1000);
var payload = { "iss": pm.environment.get("client_id"), "sub": pm.environment.get("client_id"), "aud": pm.environment.get("registration_url"), "scope": pm.environment.get("scope"), "iat": now, "exp": now + 300 };
var prvKey = pm.environment.get("secret");
var sJWT = KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(payload), prvKey);
pm.environment.set("software_statement", sJWT);
`;
const STD_SCRIPT = REQ_SCRIPT.replace('registration_url', 'token_url').replace('software_statement', 'client_assertion');
const DPOP_SCRIPT = `
var header = { typ: 'dpop+jwt', alg: 'ES256' };
pm.environment.set("dpop_proof", "placeholder");
`;
const pre = (s) => [{ listen: 'prerequest', script: { type: 'text/javascript', exec: s.trim().split('\n') } }];
const TOKEN_TEST = [{ listen: 'test', script: { type: 'text/javascript', exec: ['var j = pm.response.json();', 'pm.environment.set("access_token", j.access_token);'] } }];
const hdr = (k, v) => ({ key: k, value: v });
const url = (raw) => ({ raw, host: [raw.replace(/^https?:\/\//, '').split('/')[0]], path: raw.replace(/^https?:\/\/[^/]+\/?/, '').split('/') });
const tokenReq = (headers, script, bodyVar) => ({ name: 'Get token', event: [].concat(script ? pre(script) : [], TOKEN_TEST), request: { method: 'POST', header: [hdr('Content-Type', 'application/x-www-form-urlencoded')].concat(headers), body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion', value: '{{' + bodyVar + '}}' }] }, url: url('{{token_url}}') } });
const apiReq = (n, p, headers) => ({ name: n, request: { method: 'GET', header: [hdr('Authorization', 'Bearer {{access_token}}')].concat(headers), url: url('{{base_url}}/' + p) } });
const dpopH = [hdr('DPoP', '{{dpop_proof}}')];
const coll = (name, item) => ({ info: { name, schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item });
const COLLECTIONS = {
  'claims-jwt': coll('Claims JWT', [tokenReq([], CLAIMS_SCRIPT, 'jwt_token'), apiReq('Orders', 'orders', [])]),
  'dpop': coll('DPoP', [tokenReq(dpopH, DPOP_SCRIPT, 'client_assertion'), apiReq('Orders', 'orders', dpopH), apiReq('Items', 'items', dpopH)]),
  'dpop-claims': coll('DPoP and claims JWT', [tokenReq(dpopH, CLAIMS_SCRIPT + '\n' + DPOP_SCRIPT, 'jwt_token'), apiReq('Orders', 'orders', dpopH)]),
  'per-request': coll('Per-request JWT', [tokenReq([], STD_SCRIPT, 'client_assertion'), { name: 'Register', event: pre(REQ_SCRIPT), request: { method: 'POST', header: [hdr('Content-Type', 'application/jose')], body: { mode: 'raw', raw: '{{software_statement}}' }, url: url('{{registration_url}}') } }, apiReq('Orders', 'orders', [])]),
};
const ENV = { name: 'env', values: Object.entries({ base_url: 'https://api.example.com', token_url: 'https://auth.example.com/token', registration_url: 'https://auth.example.com/register', 'iam-host': 'auth.example.com', client_id: 'my-client', scope: 'accounts', signing_kid: 'kid-1', secret: rsa.privateKey, access_token: '', dpop_proof: '', client_assertion: '', jwt_token: '' }).map(([key, value]) => ({ key, value, enabled: true })) };

const seg = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
const verifyPs = (t) => { const [h, p, s] = t.split('.'); const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end(); return v.verify({ key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url')); };
const verifyEs = (proof) => { const [h, p, s] = proof.split('.'); return crypto.verify('sha256', Buffer.from(h + '.' + p), { key: crypto.createPublicKey({ key: seg(h).jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')); };
const readCommandArgs = (cfg) => { const out = {}; for (const line of (cfg.split('[CommandArguments]')[1] || '').split('\n')) { const i = line.indexOf('='); if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).replace(/\r$/, ''); } return out; };

(hasGcc ? describe : describe.skip)('converter VuGen scripts with JWT and DPoP: the helper calls it writes, carried out', () => {
  let tmp;
  const harnesses = {};
  const files = {};
  const users = [];

  beforeAll(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lre-conv-'));
    fs.writeFileSync(path.join(tmp, 'env.json'), JSON.stringify(ENV));
    for (const [name, c] of Object.entries(COLLECTIONS)) {
      fs.writeFileSync(path.join(tmp, name + '.json'), JSON.stringify(c));
      const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(tmp, name + '.json'), '-e', path.join(tmp, 'env.json'), '-o', path.join(tmp, 'out-' + name), '--protocol', 'web-http', '--log-level', 'error'], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error('convert failed for ' + name + ': ' + r.stderr);
      files[name] = {};
      for (const f of fs.readdirSync(path.join(tmp, 'out-' + name))) if (fs.statSync(path.join(tmp, 'out-' + name, f)).isFile()) files[name][f] = fs.readFileSync(path.join(tmp, 'out-' + name, f), 'utf8');
    }
    // every script is run with the lre_helpers.h the converter wrote for IT: only the helpers that script calls
    for (const name of Object.keys(COLLECTIONS)) harnesses[name] = buildHarness(files[name]['lre_helpers.h']);
  });
  afterAll(() => { for (const h of Object.values(harnesses)) h.dispose(); if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  afterEach(async () => { for (const u of users.splice(0)) { u.close(); await u.exited; } });

  /** vuser_init once, then the Action calls in each iteration (a new iteration empties the JavaScript engine, the parameters stay). */
  async function run(name, iterations) {
    const f = files[name];
    const vu = new Vuser(harnesses[name].exe);
    users.push(vu);
    for (const [k, v] of Object.entries(readCommandArgs(f['default.cfg']))) await vu.set(k, v);
    await vu.set('access_token', 'AT-123.abc');
    const init = await runLreLines(vu, f['vuser_init.c']);
    const iters = [];
    for (let i = 0; i < iterations; i++) { vu.newIteration(); iters.push(await runLreLines(vu, f['Action.c'])); }
    return { vu, init, iters };
  }

  test('no generated file loads lre-utils.js or runs JavaScript: the helpers (lre_helpers.h, included once from globals.h) do; the setup note and the extra-file entry stay', () => {
    for (const name of Object.keys(COLLECTIONS)) {
      const f = files[name];
      expect([name, /web_js_run|SOURCES|File=lre-utils|generateDpopProof|initDpopKey|refreshJWT|createJWT|DPoP Initialization/.test(f['Action.c'] + f['vuser_init.c'])]).toEqual([name, false]);
      expect(f['globals.h']).toContain('#include "lre_helpers.h"');
      expect(f['globals.h'].length).toBeLessThan(400);                       // globals.h stays small: the helpers are in their own file
      expect(f['globals.h']).not.toMatch(/lre_state|static int lre_/);
      expect(f['globals.h'].trimEnd().endsWith('#endif')).toBe(true);
      expect(f['lre_helpers.h']).toContain('#ifndef _LRE_HELPERS_H');
      expect(f['lre_helpers.h'].trimEnd().endsWith('#endif')).toBe(true);
      expect(f[Object.keys(f).find((k) => k.endsWith('.usr'))]).toContain('[ExtraFiles]\nglobals.h=\nlre_helpers.h=');
      expect(f['ScriptUploadMetadata.xml']).toContain('<FileEntry Name="lre_helpers.h" Filter="2" />');
      expect(f['globals.h']).not.toMatch(/gen_uuid|gen_csrf_token|gen_hex64|perfx_r16/);   // the random-value helpers are written only when a script uses them
      expect(f['vuser_init.c']).toContain('SETUP REQUIRED');
      expect(Object.keys(f)).toContain('lre-utils.dat');
    }
  });

  test('JWT with any claims (a JWS, literal claims, a concatenated aud): valid, the claims as the script had them, the same token in every iteration', async () => {
    const { init, iters } = await run('claims-jwt', 2);
    expect(init.find((d) => d.name === 'lre_jwt_claims')).toBeUndefined();   // vuser_init makes no token (no setup request); the first call is in the first iteration
    const first = iters[0].find((d) => d.name === 'lre_jwt_claims');
    expect(first.ret).toBe(0);
    expect(verifyPs(first.out)).toBe(true);
    expect(seg(first.out.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWS', kid: 'kid-1' });
    const p = seg(first.out.split('.')[1]);
    expect(p).toMatchObject({ aud: 'https://auth.example.com/as/token.oauth2', iss: 'my-client', sub: 'my-client', scope: 'accounts', 'custom-intent-id': 'consentid', login_hint_token: 'loginhinttoken' });
    expect(p.exp - p.iat).toBe(600);
    for (const it of iters) {
      const call = it.find((d) => d.name === 'lre_jwt_claims');
      expect(call.ret).toBe(0);
      expect(call.out).toBe(first.out);   // not expired: the token is kept, as the nine-minute rule says
    }
  });

  test('DPoP: a proof for every request with its own method and URL, a token hash only when the request presents a token, one key in an iteration and a new one in the next', async () => {
    const { iters } = await run('dpop', 2);
    const keys = [];
    for (const it of iters) {
      const proofs = it.filter((d) => d.name === 'lre_dpop');
      expect(proofs.length).toBe(3);
      expect(proofs.every((d) => d.ret === 0 && verifyEs(d.out))).toBe(true);
      const payloads = proofs.map((d) => seg(d.out.split('.')[1]));
      expect(payloads.map((x) => [x.htm, x.htu])).toEqual([['POST', 'https://auth.example.com/token'], ['GET', 'https://api.example.com/orders'], ['GET', 'https://api.example.com/items']]);
      expect(payloads[0].ath).toBeUndefined();
      expect(payloads[1].ath).toBe(crypto.createHash('sha256').update('AT-123.abc').digest('base64url'));
      expect(payloads[2].ath).toBe(payloads[1].ath);
      expect(new Set(proofs.map((d) => seg(d.out.split('.')[0]).jwk.x)).size).toBe(1);
      keys.push(seg(proofs[0].out.split('.')[0]).jwk.x);
    }
    expect(keys[0]).not.toBe(keys[1]);
  });

  test('DPoP together with a claims JWT: both work in the same iterations, and the library is loaded once for both', async () => {
    const { vu, iters } = await run('dpop-claims', 2);
    for (const it of iters) {
      expect(it.filter((d) => d.name === 'lre_dpop').every((d) => d.ret === 0 && verifyEs(d.out))).toBe(true);
      const j = it.find((d) => d.name === 'lre_jwt_claims');
      expect(j.ret).toBe(0);
      expect(verifyPs(j.out)).toBe(true);
    }
    // a load of the library for each iteration, not one for each helper call
    expect(vu.calls.filter((c) => c.src).length).toBeLessThanOrEqual(1 + 2);
  });

  test('a script gets only the helpers it calls', () => {
    const has = (name, fn) => new RegExp('static [a-z ]+\\*? ?' + fn + '\\(').test(files[name]['lre_helpers.h']);
    // the JWT-only script: its own call and what that needs, nothing about DPoP, PKCE or the claims builder
    expect(has('per-request', 'lre_jwt')).toBe(true);
    expect(has('per-request', 'lre_jwt_every_call')).toBe(true);
    expect(has('per-request', 'lre_dpop')).toBe(false);
    expect(has('per-request', 'lre_pkce')).toBe(false);
    expect(has('per-request', 'lre_claim_text')).toBe(false);
    expect(has('dpop', 'lre_dpop')).toBe(true);
    expect(has('dpop', 'lre_claim_text')).toBe(false);
    expect(has('claims-jwt', 'lre_jwt_claims')).toBe(true);
    expect(has('claims-jwt', 'lre_dpop')).toBe(false);
    // the sizes: all the helpers together are about 10 KB; a JWT-only script needs about 4 KB, DPoP about 3 KB, claims with DPoP about 7.5 KB
    expect(files['per-request']['lre_helpers.h'].length).toBeLessThan(5500);   // with lre_jwt_expiry, about 1 KB
    expect(files['dpop']['lre_helpers.h'].length).toBeLessThan(3500);
    for (const name of Object.keys(COLLECTIONS)) expect(files[name]['lre_helpers.h'].length).toBeLessThan(9000);
  });

  test('a JWT for one request is signed again on every call, the primary JWT keeps its nine-minute rule', async () => {
    const { init, iters } = await run('per-request', 2);
    expect(init.find((d) => d.name === 'lre_jwt')).toBeUndefined();
    const primary = iters.map((l) => l.find((d) => d.name === 'lre_jwt'));
    expect(primary.every((d) => d.ret === 0 && verifyPs(d.out))).toBe(true);
    expect(new Set(primary.map((d) => d.out)).size).toBe(1);
    const each = iters.map((l) => l.find((d) => d.name === 'lre_jwt_every_call'));
    expect(each.every((d) => d.ret === 0 && verifyPs(d.out))).toBe(true);
    expect(new Set(each.map((d) => d.out)).size).toBe(2);
    expect(seg(each[0].out.split('.')[1])).toMatchObject({ iss: 'my-client', sub: 'my-client', aud: 'https://auth.example.com/register', scope: 'accounts' });
    expect(Object.keys(seg(each[0].out.split('.')[1]))).toEqual(['iss', 'sub', 'aud', 'scope', 'iat', 'exp', 'jti']);   // what createJWT wrote
  });
});
