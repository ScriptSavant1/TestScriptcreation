// The lre_ helpers with the native OpenSSL engine, on the REAL VuGen engine, against a strict local identity provider (lreidp.js).
//   node lrenative.js [--minutes=15] [--builtin=3] [--auto=50] [--keep]   (modes: builtin, auto = native with the built-in fallback, native = native only, nolib, nolibnative)
// The script is written by the real converter (a Postman collection: a token request with a client assertion and a DPoP proof, then an API
// call with a DPoP proof bound to the token). It is run twice: as the converter writes it (built-in helpers) and with its lre_helpers.h replaced
// by the text of engine 'auto' for the same code (what the converter writes with options.lreEngine = 'auto'). The provider verifies every client
// assertion and DPoP proof, so a pass means the tokens are right, not only that the script ran.
// Also run: the provider's own self-test with bad tokens (it must refuse each), and a run with the library made unloadable (the helpers must
// fall back to the built-in path by themselves). Synthetic data only; the key is made for each run. Needs VuGen (Windows).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn, spawnSync } = require('child_process');
const { create, sha } = require('./lreidp.js');
const V = require('../../../src/web/public/shared/vugen-codegen.js');

const arg = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v === undefined ? true : v]; }));
const ITERS = { builtin: +(arg.builtin || 3), auto: +(arg.auto || 50) };
const ROOT = path.resolve(__dirname, '../../..');
const MDRV = 'C:\\Program Files (x86)\\OpenText\\Virtual User Generator\\bin\\mdrv.exe';
const TOKEN_URL = 'http://idp.test.local/as/token.oauth2', API_URL = 'http://idp.test.local/api/items';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lrenative-'));

const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const clients = { 'my-client': { 'kid-1': crypto.createPublicKey(rsa.publicKey) } };

// ---------- the collection the converter turns into a script ----------
const SIGN = `
eval(postman.getGlobalVariable("jsrsasign-js"));
var header = { "alg": "PS256", "typ": "JWT", "kid": pm.environment.get("signing_kid") };
var now = Math.round(Date.now()/1000);
var payload = { "iss": pm.environment.get("client_id"), "sub": pm.environment.get("client_id"), "aud": pm.environment.get("token_url"), "scope": pm.environment.get("scope"), "iat": now, "exp": now + 300 };
var prvKey = pm.environment.get("secret");
var sJWT = KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(payload), prvKey);
pm.environment.set("client_assertion", sJWT);
pm.environment.set("dpop_proof", "placeholder");
`;
const pre = (s) => [{ listen: 'prerequest', script: { type: 'text/javascript', exec: s.trim().split('\n') } }];
const hdr = (k, v) => ({ key: k, value: v });
const url = (raw) => ({ raw, host: [raw.replace(/^https?:\/\//, '').split('/')[0]], path: raw.replace(/^https?:\/\/[^/]+\/?/, '').split('/') });
const COLLECTION = {
  info: { name: 'Native engine proof', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  item: [
    { name: 'Get token', event: pre(SIGN).concat([{ listen: 'test', script: { type: 'text/javascript', exec: ['var j = pm.response.json();', 'pm.environment.set("access_token", j.access_token);'] } }]),
      request: { method: 'POST', header: [hdr('Content-Type', 'application/x-www-form-urlencoded'), hdr('DPoP', '{{dpop_proof}}')],
        body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion_type', value: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' }, { key: 'client_assertion', value: '{{client_assertion}}' }] }, url: url('{{token_url}}') } },
    { name: 'Items', request: { method: 'GET', header: [hdr('Authorization', 'DPoP {{access_token}}'), hdr('DPoP', '{{dpop_proof}}')], url: url('{{base_url}}/api/items') } },
  ],
};
const ENV = { name: 'env', values: Object.entries({ base_url: 'http://idp.test.local', token_url: TOKEN_URL, client_id: 'my-client', scope: 'read write', signing_kid: 'kid-1', secret: rsa.privateKey, access_token: '', dpop_proof: '', client_assertion: '' }).map(([key, value]) => ({ key, value, enabled: true })) };

// ---------- the provider must refuse bad tokens (so that a pass means something) ----------
const bj = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const assertion = (over, key) => {
  const now = Math.floor(Date.now() / 1000);
  const c = Object.assign({ iss: 'my-client', sub: 'my-client', aud: TOKEN_URL, iat: now, exp: now + 300, jti: crypto.randomUUID() }, over || {});
  const si = bj({ alg: 'PS256', typ: 'JWT', kid: 'kid-1' }) + '.' + bj(c);
  return si + '.' + crypto.sign('sha256', Buffer.from(si), { key: key || rsa.privateKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64url');
};
function newEc() { const k = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }); const j = k.publicKey.export({ format: 'jwk' }); return { k, jwk: { kty: 'EC', crv: 'P-256', x: j.x, y: j.y } }; }
const proof = (ec, method, u, token, over) => {
  const c = Object.assign({ jti: crypto.randomUUID(), iat: Math.floor(Date.now() / 1000), htu: u, htm: method }, over || {});
  if (token !== undefined) c.ath = sha(token);
  const si = bj({ typ: 'dpop+jwt', alg: 'ES256', jwk: ec.jwk }) + '.' + bj(c);
  return si + '.' + crypto.sign('sha256', Buffer.from(si), { key: ec.k.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
};
function selfTest() {
  const idp = create({ clients }), ec = newEc(), other = newEc(), out = [];
  const t = (name, got, want) => out.push({ name, ok: want === null ? got === null || (got && !got.error) : (got && got.error) === want, got: got && (got.error || 'accepted') });
  const tok = (a, dp) => { const e = idp.checkAssertion(a, TOKEN_URL); if (e) return { error: e }; return idp.checkProof(dp, 'POST', TOKEN_URL); };
  t('good request accepted', tok(assertion(), proof(ec, 'POST', TOKEN_URL)), null);
  const re = assertion(); tok(re, proof(ec, 'POST', TOKEN_URL));
  t('replayed assertion refused', tok(re, proof(ec, 'POST', TOKEN_URL)), 'assertion_replay');
  t('wrong audience refused', tok(assertion({ aud: 'http://other/token' }), proof(ec, 'POST', TOKEN_URL)), 'assertion_aud');
  t('assertion signed with another key refused', tok(assertion({}, crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey), proof(ec, 'POST', TOKEN_URL)), 'assertion_signature');
  t('expired assertion refused', tok(assertion({ iat: Math.floor(Date.now() / 1000) - 900, exp: Math.floor(Date.now() / 1000) - 600 }), proof(ec, 'POST', TOKEN_URL)), 'assertion_expired');
  t('DPoP proof for another address refused', tok(assertion(), proof(ec, 'POST', 'http://idp.test.local/other')), 'dpop_htu');
  t('DPoP proof for another method refused', tok(assertion(), proof(ec, 'GET', TOKEN_URL)), 'dpop_htm');
  const rp = proof(ec, 'POST', TOKEN_URL); tok(assertion(), rp);
  t('replayed DPoP proof refused', tok(assertion(), rp), 'dpop_replay');
  t('proof without the token hash refused', idp.checkProof(proof(ec, 'GET', API_URL, 'wrong'), 'GET', API_URL, 'right'), 'dpop_ath');
  t('proof with a query in htu refused', idp.checkProof(proof(ec, 'GET', API_URL + '?x=1', 'a'), 'GET', API_URL, 'a'), 'dpop_htu');
  t('proof with a private part in the key refused', idp.checkProof((() => { const si = bj({ typ: 'dpop+jwt', alg: 'ES256', jwk: Object.assign({ d: 'x' }, other.jwk) }) + '.' + bj({ jti: crypto.randomUUID(), iat: Math.floor(Date.now() / 1000), htu: API_URL, htm: 'GET' }); return si + '.' + crypto.sign('sha256', Buffer.from(si), { key: other.k.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'); })(), 'GET', API_URL), 'dpop_jwk_has_private_part');
  return out;
}

// ---------- the engine ----------
function convert() {
  fs.writeFileSync(path.join(tmp, 'coll.json'), JSON.stringify(COLLECTION));
  fs.writeFileSync(path.join(tmp, 'env.json'), JSON.stringify(ENV));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(tmp, 'coll.json'), '-e', path.join(tmp, 'env.json'), '-o', path.join(tmp, 'converted'), '--protocol', 'web-http', '--log-level', 'error'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('the converter failed: ' + r.stderr);
  return path.join(tmp, 'converted');
}
function scriptDir(src, mode, libraryName) {
  const dir = path.join(tmp, 'script-' + mode);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(src)) if (fs.statSync(path.join(src, f)).isFile()) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  if (fs.existsSync(path.join(dir, 'lre-utils.dat'))) fs.copyFileSync(path.join(dir, 'lre-utils.dat'), path.join(dir, 'lre-utils.js'));
  if (mode !== 'builtin') {
    const code = fs.readdirSync(dir).filter((f) => f.endsWith('.c')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    const only = mode === 'native' || mode === 'nolibnative';           // Native: no lre-utils file, no built-in code
    let h = V.lreHelpersFor(code, { engine: only ? 'native' : 'auto' });
    if (only) for (const f of ['lre-utils.dat', 'lre-utils.js']) fs.rmSync(path.join(dir, f), { force: true });
    if (mode === 'nolib' || mode === 'nolibnative') h = h.split('libcrypto-3.dll').join('no_such_library_1.dll').split('libcrypto.so.3').join('no_such_library_2.so');
    fs.writeFileSync(path.join(dir, 'lre_helpers.h'), h);
  }
  return dir;
}
function runEngine(dir, out, port, iters) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'engine'), { recursive: true });      // the engine shows a dialog when its output folder is missing
  const w = path.join(out, 'script'); fs.mkdirSync(w, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) fs.copyFileSync(path.join(dir, f), path.join(w, f));
  let cfg = fs.readFileSync(path.join(w, 'default.cfg'), 'utf8');
  const set = (k, v) => { const re = new RegExp('^' + k + '=.*$', 'm'); cfg = re.test(cfg) ? cfg.replace(re, k + '=' + v) : cfg; };
  set('ProxyUseProxy', '1'); set('ProxyUseProxyServer', '1'); set('ProxyUseSame', '1'); set('ProxyUseBrowser', '0'); set('ProxyUseAutoConfigScript', '0'); set('ProxyBypass', '');
  set('ProxyHTTPHost', '127.0.0.1'); set('ProxyHTTPPort', String(port)); set('ProxyHTTPSHost', '127.0.0.1'); set('ProxyHTTPSPort', String(port));
  set('NumOfIterations', String(iters)); set('ContinueOnError', '1'); set('ProxyNoLocal', '0');
  fs.writeFileSync(path.join(w, 'default.cfg'), cfg);
  const usp = path.join(w, 'default.usp');
  if (fs.existsSync(usp)) fs.writeFileSync(usp, fs.readFileSync(usp, 'utf8').replace(/^RunLogicNumOfIterations="\d+"/gm, 'RunLogicNumOfIterations="' + iters + '"'));
  const usr = fs.readdirSync(w).find((f) => f.endsWith('.usr'));
  return new Promise((res) => {
    const p = spawn(MDRV, ['-usr', path.join(w, usr), '-out', path.join(out, 'engine')], { stdio: 'ignore' });
    const kill = setTimeout(() => { try { p.kill(); } catch (e) { /* gone */ } }, 20 * 60 * 1000);
    p.on('exit', (code) => { clearTimeout(kill); res(code); });
  });
}

// --minutes=15: a run as long as a real one (the provider answers slowly), native and built-in side by side, to prove the renewal:
// the primary JWT is signed once, reused, and signed again before its own exp (every 270 s for a 300 s JWT); every request is accepted.
async function renewal(minutes) {
  const src = convert(), delayMs = 6000, iters = Math.ceil(minutes * 60 / (2 * delayMs / 1000)) + 2, failures = [], report = {};
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  await Promise.all(['native', 'builtin'].map(async (mode) => {
    const idp = create({ clients, allowAssertionReuse: true, delayMs }), port = await idp.listen();
    const dir = scriptDir(src, mode), out = path.join(tmp, mode + '-renew');
    const t0 = Date.now(); await runEngine(dir, out, port, iters); const mins = (Date.now() - t0) / 60000;
    await idp.close();
    const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
    const first = {}; let last = 0;
    idp.stats.timeline.forEach(([t, p, c]) => { last = t; });
    report[mode] = { minutes: +mins.toFixed(1), iterationsAsked: iters, iterationsDone: (log.match(/Ending iteration \d+/g) || []).length, tokenRequests: idp.stats.token, apiRequests: idp.stats.api,
      distinctAssertions: idp.stats.assertions.size, distinctDpopKeys: idp.stats.jkts.size, refused: idp.stats.reasons,
      firstRefusalAtSeconds: (idp.stats.timeline.find(([t, p, c]) => c >= 400) || [null])[0], lastRequestAtSeconds: last };
    check(mode + ': the run lasted past nine minutes', mins > 9.5, mins);
    // the JWT lives 300 s, so it is signed again every 270 s: no request is ever refused
    check(mode + ': the primary JWT was signed again before each expiry', idp.stats.assertions.size >= Math.floor(minutes * 60 / 300) + 1, idp.stats.assertions.size);
    check(mode + ': nothing refused in the whole run', Object.keys(idp.stats.reasons).length === 0, idp.stats.reasons);
  }));
  report.failures = failures;
  console.log(JSON.stringify(report, null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(failures.length ? 1 : 0);
}

(async () => {
  if (arg.minutes) return renewal(+arg.minutes);
  const failures = [];
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); return ok; };
  const report = {};
  const st = selfTest();
  report.providerSelfTest = st.filter((x) => x.ok).length + '/' + st.length;
  st.filter((x) => !x.ok).forEach((x) => check('provider self-test: ' + x.name, false, x.got));

  const src = convert();
  const helpersBuiltin = fs.readFileSync(path.join(src, 'lre_helpers.h'), 'utf8');
  check('the converter wrote the built-in helpers (nothing native in them)', !/lren_|lrejs_/.test(helpersBuiltin));

  for (const [mode, iters] of [['builtin', ITERS.builtin], ['auto', ITERS.auto], ['native', ITERS.auto], ['nolib', ITERS.builtin], ['nolibnative', 1]]) {
    const idp = create({ clients, allowAssertionReuse: true });       // the primary JWT is sent by every iteration until it is renewed
    const port = await idp.listen();
    const dir = scriptDir(src, mode), out = path.join(tmp, mode + '-out');
    if (mode !== 'builtin') check(mode + ': the helper file has the native engine', /lren_ready/.test(fs.readFileSync(path.join(dir, 'lre_helpers.h'), 'utf8')));
    if (mode === 'native' || mode === 'nolibnative') {
      check(mode + ': no built-in code in the helpers', !/lrejs_|web_js_run|lre-utils/.test(fs.readFileSync(path.join(dir, 'lre_helpers.h'), 'utf8')));
      check(mode + ': no lre-utils file in the script folder', !fs.existsSync(path.join(dir, 'lre-utils.dat')) && !fs.existsSync(path.join(dir, 'lre-utils.js')));
    }
    const t0 = Date.now();
    const code = await runEngine(dir, out, port, iters);
    const secs = (Date.now() - t0) / 1000;
    await idp.close();
    const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
    const done = (log.match(/Ending iteration \d+/g) || []).length;
    const r = { iterations: done, asked: iters, engineExit: code, seconds: +secs.toFixed(1), secondsPerIteration: done ? +(secs / done).toFixed(3) : null,
      tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons,
      distinctAssertions: idp.stats.assertions.size, distinctDpopKeys: idp.stats.jkts.size,
      logLines: (log.match(/lre: [^\n]*/g) || []).slice(0, 3).map((x) => x.slice(0, 120)) };
    report[mode] = r;
    if (mode === 'nolibnative') {          // no library, no fallback: one clear error line, and no token is invented
      check('nolibnative: the error line says the library could not be loaded', /lre: the OpenSSL library \(libcrypto-3\) could not be loaded/.test(log));
      check('nolibnative: no token request was accepted', idp.stats.token.ok === 0);
      continue;
    }
    check(mode + ': every iteration ran', done === iters, { done, iters });
    check(mode + ': every token request was accepted', idp.stats.token.ok === iters && idp.stats.token.bad === 0, idp.stats);
    check(mode + ': every API call was accepted', idp.stats.api.ok === iters && idp.stats.api.bad === 0, idp.stats);
    check(mode + ': nothing refused', Object.keys(idp.stats.reasons).length === 0, idp.stats.reasons);
    check(mode + ': one client assertion for the whole run (the nine-minute rule)', idp.stats.assertions.size === 1, idp.stats.assertions.size);
    if (mode === 'auto' || mode === 'native') check(mode + ': one DPoP key for the whole run (kept for the Vuser)', idp.stats.jkts.size === 1, idp.stats.jkts.size);
    if (mode === 'nolib') check('nolib: the library cannot be loaded and the built-in path still gave valid tokens', idp.stats.token.ok === iters);
  }
  if (report.builtin.secondsPerIteration && report.auto.secondsPerIteration) report.speedup = +(report.builtin.secondsPerIteration / report.auto.secondsPerIteration).toFixed(1) + 'x per iteration (whole iteration, network to the local provider included)';
  report.failures = failures;
  console.log(JSON.stringify(report, null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
})();
