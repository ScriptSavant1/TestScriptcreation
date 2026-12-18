// The lre_ helpers with the native OpenSSL engine, on the REAL VuGen engine, against a strict local identity provider (lreidp.js).
//   node lrenative.js [--token]     get_token() with lre_token_needed / lre_token_save: reuse, renewal, a refused request
//   node lrenative.js [--studio]    Script Studio's "Sign a JWT": a script written by Studio's own generators signs a client assertion the page built
//   node lrenative.js [--devweb]    Case 1 as a DevWeb script (secret in the environment) on the real DevWeb engine; a key that is not the registered one must be refused
//   node lrenative.js [--pkce]      Case 3, PKCE: Script Studio's scripts for VuGen Web HTTP/HTML and for DevWeb, a new verifier / challenge pair in every iteration, strict provider
//   node lrenative.js [--keyfile]   a script written by hand with the whole lre_helpers.h and lre_key_file (password-protected key files)
//   node lrenative.js [--minutes=15] [--builtin=3] [--auto=50] [--keep]   (modes: builtin, auto = native with the built-in fallback, native = native only, nolib, nolibnative)
// The script is written by the real converter (a Postman collection: a token request with a client assertion and a DPoP proof, then an API
// call with a DPoP proof bound to the token). It is run twice: as the converter writes it (built-in helpers) and with its lre_helpers.h replaced
// by the text of engine 'auto' for the same code (what the converter writes with options.lreEngine = 'auto'). The provider verifies every client
// assertion and DPoP proof, so a pass means the tokens are right, not only that the script ran.
// Also run: the provider's own self-test with bad tokens (it must refuse each), and a run with the library made unloadable (the helpers must
// fall back to the built-in path by themselves). Synthetic data only; the key is made for each run. Needs VuGen (Windows).
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), http = require('http'), { spawn, spawnSync } = require('child_process');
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
function runEngine(dir, out, port, iters, continueOnError = 1) {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'engine'), { recursive: true });      // the engine shows a dialog when its output folder is missing
  const w = path.join(out, 'script'); fs.mkdirSync(w, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) fs.copyFileSync(path.join(dir, f), path.join(w, f));
  let cfg = fs.readFileSync(path.join(w, 'default.cfg'), 'utf8');
  const set = (k, v) => { const re = new RegExp('^' + k + '=.*$', 'm'); cfg = re.test(cfg) ? cfg.replace(re, k + '=' + v) : cfg; };
  set('ProxyUseProxy', '1'); set('ProxyUseProxyServer', '1'); set('ProxyUseSame', '1'); set('ProxyUseBrowser', '0'); set('ProxyUseAutoConfigScript', '0'); set('ProxyBypass', '');
  set('ProxyHTTPHost', '127.0.0.1'); set('ProxyHTTPPort', String(port)); set('ProxyHTTPSHost', '127.0.0.1'); set('ProxyHTTPSPort', String(port));
  set('NumOfIterations', String(iters)); set('ContinueOnError', String(continueOnError)); set('ProxyNoLocal', '0');
  fs.writeFileSync(path.join(w, 'default.cfg'), cfg);
  const usp = path.join(w, 'default.usp');
  // the iterations of the Action only: vuser_init and vuser_end run once, as in VuGen
  if (fs.existsSync(usp)) fs.writeFileSync(usp, fs.readFileSync(usp, 'utf8').split('[').map((part) => (part.startsWith('RunLogicRunRoot]') ? part.replace(/RunLogicNumOfIterations="[0-9]+"/, 'RunLogicNumOfIterations="' + iters + '"') : part)).join('['));
  const usr = fs.readdirSync(w).find((f) => f.endsWith('.usr'));
  return new Promise((res) => {
    const p = spawn(MDRV, ['-usr', path.join(w, usr), '-out', path.join(out, 'engine')], { stdio: 'ignore', cwd: w });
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

// What the converter writes when a transport certificate and a password-protected signing key are uploaded: it must run as it is,
// with only the password added as a Runtime Settings attribute.
async function uploadedFiles(check) {
  const openssl = ['C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'].find((f) => fs.existsSync(f));
  if (!openssl) return 'skipped: no openssl to make a test certificate';
  const up = path.join(tmp, 'up'); fs.mkdirSync(up, { recursive: true });
  spawnSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', path.join(up, 't.key'), '-out', path.join(up, 't.crt'), '-days', '2', '-nodes', '-subj', '/CN=test'], { stdio: 'ignore' });
  fs.writeFileSync(path.join(up, 'transport.pem'), fs.readFileSync(path.join(up, 't.crt'), 'utf8') + fs.readFileSync(path.join(up, 't.key'), 'utf8'));
  const k = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'pw-123' } });
  fs.writeFileSync(path.join(up, 'signing.key'), k.privateKey);
  fs.writeFileSync(path.join(up, 'env.json'), JSON.stringify({ name: 'e', values: ENV.values.map((v) => (v.key === 'secret' ? { key: 'secret', value: '', enabled: true } : v)) }));
  const out = path.join(tmp, 'uploaded');
  const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    await new Converter({ inputFile: path.join(tmp, 'coll.json'), environmentFile: path.join(up, 'env.json'), outputDir: out, protocol: 'web-http', logLevel: 'error', lreEngine: 'native',
      csvFilePaths: { 'transport.pem': path.join(up, 'transport.pem'), 'signing.key': path.join(up, 'signing.key') } }).convert();
  } finally { console.log = log; console.warn = warn; }
  const cfg = path.join(out, 'default.cfg');
  fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/\[CommandArguments\]\r?\n/, (m) => m + 'signing_key_password=pw-123\n'));
  const idp = create({ clients: { 'my-client': { 'kid-1': crypto.createPublicKey(k.publicKey) } }, allowAssertionReuse: true });
  const port = await idp.listen(), run = path.join(tmp, 'uploaded-out');
  await runEngine(out, run, port, 2);
  await idp.close();
  const text = fs.existsSync(path.join(run, 'engine', 'output.txt')) ? fs.readFileSync(path.join(run, 'engine', 'output.txt'), 'utf8') : '';
  check('uploaded files: every token and API request accepted', idp.stats.token.ok === 1 && idp.stats.api.ok === 2 && idp.stats.token.bad === 0, { token: idp.stats.token, api: idp.stats.api, why: idp.stats.reasons });
  check('uploaded files: the transport certificate was set', /web_set_certificate_ex was successful/.test(text));
  const devweb = await uploadedFilesDevWeb(check, up, k.publicKey, Converter);
  return { tokenRequests: idp.stats.token, apiRequests: idp.stats.api, devweb };
}

// The same two uploaded files as a DevWeb script, on the real DevWeb engine; then with a wrong password, which must stop it.
async function uploadedFilesDevWeb(check, up, publicKey, Converter) {
  const DEVWEB = 'C:\\Program Files (x86)\\OpenText\\Virtual User Generator\\bin\\DevWeb\\DevWeb.exe';
  if (!fs.existsSync(DEVWEB)) return 'skipped: DevWeb is not installed';
  const out = path.join(tmp, 'uploaded-devweb');
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    await new Converter({ inputFile: path.join(tmp, 'coll.json'), environmentFile: path.join(up, 'env.json'), outputDir: out, protocol: 'devweb', logLevel: 'error',
      csvFilePaths: { 'transport.pem': path.join(up, 'transport.pem'), 'signing.key': path.join(up, 'signing.key') } }).convert();
  } finally { console.log = log; console.warn = warn; }
  const report = {};
  for (const [label, password] of [['right password', 'pw-123'], ['wrong password', 'nope']]) {
    const idp = create({ clients: { 'my-client': { 'kid-1': crypto.createPublicKey(publicKey) } }, allowAssertionReuse: true });
    const port = await idp.listen();
    const rtsFile = path.join(out, 'rts.yml'), rtsWas = fs.readFileSync(rtsFile, 'utf8');
    const rts = rtsWas.replace(/useProxy: false/, 'useProxy: true').replace(/proxyServer: (""|'')/, 'proxyServer: "127.0.0.1:' + port + '"');
    check('devweb: rts.yml points at the test provider', /useProxy: true/.test(rts) && rts.includes('127.0.0.1:' + port));
    fs.writeFileSync(rtsFile, rts);
    const text = await new Promise((res) => {
      let t = '';
      const p = spawn(DEVWEB, ['-mode=single', '-iterations=2', '-userArgs={"signing_key_password":"' + password + '"}', out]);
      p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; });
      const kill = setTimeout(() => p.kill(), 90000);
      p.on('exit', () => { clearTimeout(kill); res(t); });
      p.on('error', (e) => { clearTimeout(kill); res(String(e)); });
    });
    fs.writeFileSync(rtsFile, rtsWas);
    await idp.close();
    report[label] = { tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
    if (label === 'right password') {
      check('devweb: every token and API request accepted', idp.stats.token.ok === 2 && idp.stats.api.ok === 2 && idp.stats.token.bad === 0,
        { token: idp.stats.token, api: idp.stats.api, why: idp.stats.reasons, log: (text.match(/^.*rror.*$/gm) || []).slice(0, 4) });
    } else {
      check('devweb: a wrong password stops with the helper\'s own message', /the signing key file signing\.key could not be read/.test(text) && idp.stats.token.ok === 0,
        { token: idp.stats.token, log: (text.match(/^.*rror.*$/gm) || []).slice(0, 4) });
      check('devweb: the message shows no password and no key', !/nope|PRIVATE KEY-----/.test((text.match(/^.*jwt-helper.*$/gm) || []).join('\n')));
    }
  }
  return report;
}

// --keyfile: what a user writes by hand with the downloaded lre_helpers.h. Two key files with passwords (PKCS#8 and traditional PEM),
// one key held in a parameter, all in the same script; a wrong password and a missing file must say so and break nothing.
async function keyFiles() {
  const src = convert(), failures = [], iters = 3;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const pair = (type, passphrase) => crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: Object.assign({ type, format: 'pem' }, passphrase ? { cipher: 'aes-256-cbc', passphrase } : {}) });
  const one = pair('pkcs8', 'first-pass'), two = pair('pkcs1', 'se\\cond {pass}'), text = pair('pkcs8');
  const idp = create({ clients: { 'my-client': { 'kid-1': crypto.createPublicKey(one.publicKey), 'kid-2': crypto.createPublicKey(two.publicKey), 'kid-3': crypto.createPublicKey(text.publicKey) } }, allowAssertionReuse: true });
  const port = await idp.listen();
  const dir = scriptDir(src, 'builtin');
  for (const f of ['lre-utils.dat', 'lre-utils.js']) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.lreFullHelpers());
  fs.writeFileSync(path.join(dir, 'first.pem'), one.privateKey);
  fs.writeFileSync(path.join(dir, 'second.pem'), two.privateKey);
  const c = (t) => '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n') + '"';
  fs.writeFileSync(path.join(dir, 'vuser_init.c'), 'vuser_init()\n{\n' +
    '    lr_save_string("first-pass", "key_password");\n' +
    '    lr_save_string(' + c('se\\cond {pass}') + ', "other_password");\n' +
    '    if (lre_key_file("never_read", "first.pem", "wrong") != -1) lr_error_message("check: a wrong password was accepted");\n' +
    '    if (lre_key_file("private_key", "missing.pem", "x") != -1) lr_error_message("check: a missing file was accepted");\n' +
    '    if (lre_key_file("private_key", "first.pem", "{key_password}") != 0) lr_error_message("check: first key not read");\n' +
    '    if (lre_key_file("{second_key}", "second.pem", "{other_password}") != 0) lr_error_message("check: second key not read");\n' +
    '    lr_save_string(' + c(text.privateKey) + ', "text_key");\n    return 0;\n}\n');
  const send = (jwt) => '    lre_dpop("_proof", "' + TOKEN_URL + '", "POST", "");\n    web_add_header("DPoP", "{_proof}");\n' +
    '    web_submit_data("token", "Action=' + TOKEN_URL + '", "Method=POST", "Mode=HTTP", ITEMDATA,\n' +
    '        "Name=grant_type", "Value=client_credentials", ENDITEM,\n' +
    '        "Name=client_assertion_type", "Value=urn:ietf:params:oauth:client-assertion-type:jwt-bearer", ENDITEM,\n' +
    '        "Name=client_assertion", "Value={' + jwt + '}", ENDITEM, LAST);\n';
  const args = '"my-client", "' + TOKEN_URL + '", "read write", ';
  fs.writeFileSync(path.join(dir, 'Action.c'), 'Action()\n{\n' +
    '    lre_pkce();\n' +
    '    lre_jwt("jwt_a", ' + args + '"kid-1", "private_key");\n    lre_jwt_expiry();\n' + send('jwt_a') +
    '    lre_jwt_every_call("jwt_b", ' + args + '"kid-2", "second_key");\n' + send('jwt_b') +
    '    lre_jwt_every_call("jwt_c", ' + args + '"kid-3", "{text_key}");\n' + send('jwt_c') +
    '    lre_claim_text("iss", "my-client");\n    lre_claim_text("sub", "my-client");\n    lre_claim_text("aud", "' + TOKEN_URL + '");\n    lre_claim_number("_expOffset", 600);\n' +
    '    lre_jwt_claims_every_call("jwt_d", "kid-1", "private_key");\n' + send('jwt_d') +
    '    return 0;\n}\n');
  const out = path.join(tmp, 'keyfile-out');
  await runEngine(dir, out, port, iters);
  await idp.close();
  const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
  const done = (log.match(/Ending iteration \d+/g) || []).length;
  check('every iteration ran', done === iters, done);
  check('every token request was accepted', idp.stats.token.ok === 4 * iters && idp.stats.token.bad === 0, idp.stats.token);
  check('nothing refused', Object.keys(idp.stats.reasons).length === 0, idp.stats.reasons);
  check('the wrong password was reported', /lre: the key file first\.pem could not be read/.test(log));
  check('the missing file was reported', /lre: the key file missing\.pem could not be opened/.test(log));
  check('no check line', !/check: /.test(log.replace(/lr_error_message\([^\n]*/g, '')));
  check('no password and no key in the log', !/first-pass|se\\cond|PRIVATE KEY-----\s*\n?[A-Za-z0-9+/]{40}/.test(log));
  const uploaded = await uploadedFiles(check);
  console.log(JSON.stringify({ uploaded, iterations: done, tokenRequests: idp.stats.token, refused: idp.stats.reasons, logLines: log.match(/(lre: |check: |rror)[^\n]*/g), failures }, null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --studio: a recording whose token request sends a client assertion the page's script built; Script Studio's "Sign a JWT" makes
// the script sign it (shared/vugen-codegen.js helpers + the editor's choices). The files written by Studio's own generators
// (Action.c, vuser_init.c, lre_helpers.h) run on the real engine; the provider verifies every client assertion.
function studioEngine() {
  const PUB = path.join(ROOT, 'src/web/public'), rd = (f) => fs.readFileSync(path.join(PUB, f), 'utf8').replace(/^﻿/, '');
  global.RequestFilter = require(path.join(PUB, 'shared/request-filter.js'));
  global.VugenCodegen = V;
  global.PageResources = require(path.join(PUB, 'shared/page-resources.js'));
  global.HostParams = require(path.join(PUB, 'shared/host-params.js'));
  const doc = { documentElement: { setAttribute() {}, classList: { add() {} } }, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
  const code = ['VuGen-Script-Studio-constants.js', 'VuGen-Script-Studio-correlation.js', 'studio-advisor.js', 'studio-codegen.js', 'studio-ui.js'].map(rd).join('\n') +
    '\nfunction regenerateFromAdvisor() {}\nfunction showToast() {}';
  // eslint-disable-next-line no-new-func
  return new Function('document', 'window', 'localStorage', code +
    '\nreturn { S, genActionC, genVuserInit, genLreHelpersH, genMainJS, genRtsYml, genCorrelationsJS, advisorScan, advisorToCorrelation, advisorSetSign, advisorSignDefaults };')(
    doc, { location: { pathname: '/converter/studio' }, addEventListener() {} }, { getItem: () => null, setItem() {} });
}
async function studioSign() {
  const src = convert(), failures = [], iters = 4;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const idp = create({ clients, noDpop: true, allowAssertionReuse: true });
  const port = await idp.listen();
  // the recorded assertion: any token the page made (the script signs a new one; only its claims are kept)
  const recorded = assertion({ jti: 'recorded-jti' });
  const E = studioEngine(), S = E.S;
  const form = (t) => ({ mimeType: 'application/x-www-form-urlencoded', text: t });
  const ent = (id, url, o) => Object.assign({ id, url, method: 'GET', status: 200, ct: 'application/json', dur: 50, startMs: id * 1000, reqHdrs: [], hdrsMap: {}, respHdrsMap: {}, body: null, referer: '', _resourceType: 'xhr', respBody: '{"ok":true}', isMarker: false, filtered: false }, o);
  Object.assign(S, { format: 'webhttp', lreEngine: 'native', txns: [], params: [], correlations: [], hostNames: {}, entries1: [
    ent(1, TOKEN_URL, { method: 'POST', reqHdrs: [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }], hdrsMap: { 'content-type': 'application/x-www-form-urlencoded' },
      respBody: JSON.stringify({ access_token: 'x', token_type: 'Bearer', expires_in: 3600 }),
      body: form('grant_type=client_credentials&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=' + recorded) }),
  ] });
  const log0 = console.log; console.log = () => {}; E.advisorScan(S.entries1, []); console.log = log0;
  const cand = S.advisorCandidates.find((x) => x.value === recorded);
  check('the recorded assertion is a card made in the browser', !!(cand && cand._browser));
  E.advisorSetSign(cand.id, { claims: E.advisorSignDefaults(cand).claims, kid: 'kid-1', key: 'signing_key', keyFile: 'signing.pem' });
  S.correlations = [E.advisorToCorrelation(cand)];
  const action = E.genActionC(S.entries1, S.correlations), init = E.genVuserInit(), helpers = E.genLreHelpersH(action + init);
  check('Action.c signs it with lre_jwt_claims', /lre_jwt_claims\("/.test(action) && !action.includes(recorded));
  const dir = scriptDir(src, 'builtin');
  for (const f of ['lre-utils.dat', 'lre-utils.js']) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, 'lre_helpers.h'), helpers);
  fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
  fs.writeFileSync(path.join(dir, 'Action.c'), action);
  fs.writeFileSync(path.join(dir, 'vuser_init.c'), init);
  const out = path.join(tmp, 'studio-out');
  await runEngine(dir, out, port, iters);
  await idp.close();
  const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
  const done = (log.match(/Ending iteration \d+/g) || []).length;
  check('every iteration ran', done === iters, done);
  check('every token request was accepted (the provider verified the signature)', idp.stats.token.ok === iters && idp.stats.token.bad === 0, idp.stats.token);
  check('nothing refused', Object.keys(idp.stats.reasons).length === 0, idp.stats.reasons);
  check('one assertion for the whole run (kept, not signed again)', idp.stats.assertions.size === 1, idp.stats.assertions.size);
  check('no key in the log', !/PRIVATE KEY-----\s*\n?[A-Za-z0-9+/]{40}/.test(log));
  console.log(JSON.stringify({ iterations: done, tokenRequests: idp.stats.token, refused: idp.stats.reasons, assertions: idp.stats.assertions.size, logLines: log.match(/(lre: |rror)[^\n]*/g), failures }, null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --token: the token request written once in globals.h, as a user writes it with the downloaded lre_helpers.h. The token is fetched in
// vuser_init, reused, and fetched again when due (a 4 s token is renewed after 2 s); a refused request is reported and never reused.
async function tokenReuse() {
  const src = convert(), failures = [], report = {}, iters = 8;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).publicKey;
  const globals = '#ifndef _GLOBALS_H\n#define _GLOBALS_H\n\n#include "lrun.h"\n#include "web_api.h"\n#include "lrw_custom_body.h"\n\n#include "lre_helpers.h"\n\n' +
    'int get_token()\n{\n    if (!lre_token_needed()) return 0;\n' +
    '    if (lre_jwt_every_call("jwt", "my-client", "' + TOKEN_URL + '", "read", "kid-1", "private_key") != 0) return -1;\n' +
    '    lre_dpop("_proof", "' + TOKEN_URL + '", "POST", "");\n    web_add_header("DPoP", "{_proof}");\n' +
    '    web_submit_data("token", "Action=' + TOKEN_URL + '", "Method=POST", "Mode=HTTP", ITEMDATA,\n' +
    '        "Name=grant_type", "Value=client_credentials", ENDITEM,\n' +
    '        "Name=client_assertion_type", "Value=urn:ietf:params:oauth:client-assertion-type:jwt-bearer", ENDITEM,\n' +
    '        "Name=client_assertion", "Value={jwt}", ENDITEM, LAST);\n    return lre_token_save();\n}\n\n#endif\n';
  const action = 'Action()\n{\n    if (get_token() != 0) lr_exit(LR_EXIT_ITERATION_AND_CONTINUE, LR_FAIL);\n' +
    '    lre_dpop("_proof", "' + API_URL + '", "GET", "{access_token}");\n    web_add_header("Authorization", "DPoP {access_token}");\n    web_add_header("DPoP", "{_proof}");\n' +
    '    web_url("items", "URL=' + API_URL + '", "Mode=HTTP", LAST);\n    return 0;\n}\n';
  // [name, the server's key is the right one, continue on error, a new user each iteration]
  for (const [name, good, coe, newUser] of [['good', true, 1, true], ['sameUser', true, 1, false], ['refusedStops', false, 0, true], ['refusedGoesOn', false, 1, true]]) {
    const idp = create({ clients: { 'my-client': { 'kid-1': good ? crypto.createPublicKey(rsa.publicKey) : other } }, expiresIn: 4, delayMs: 700 });
    const port = await idp.listen(), dir = scriptDir(src, 'native');
    fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.lreFullHelpers());
    fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
    fs.writeFileSync(path.join(dir, 'globals.h'), globals);
    fs.writeFileSync(path.join(dir, 'vuser_init.c'), 'vuser_init()\n{\n    lre_key_file("private_key", "signing.pem", "");\n    get_token();\n    return 0;\n}\n');
    fs.writeFileSync(path.join(dir, 'Action.c'), action);
    const cfg = path.join(dir, 'default.cfg');
    let text = fs.readFileSync(cfg, 'utf8');
    if (!newUser) text = text.replace(/^ResetContext=1/m, 'ResetContext=0');
    check(name + ': the new-user setting is as asked', new RegExp('^ResetContext=' + (newUser ? 1 : 0), 'm').test(text));
    fs.writeFileSync(cfg, text);
    const out = path.join(tmp, 'token-' + name);
    await runEngine(dir, out, port, iters, coe);
    await idp.close();
    const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
    const done = (log.match(/Ending iteration \d+/g) || []).length;
    const inits = (log.match(/Starting action vuser_init/g) || []).length;
    check(name + ': vuser_init ran once', inits === 1, inits);
    report[name] = { iterations: done, tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
    if (good) {
      check(name + ': every iteration ran, every request accepted', done === iters && idp.stats.api.ok === iters && idp.stats.token.bad === 0 && idp.stats.api.bad === 0, report[name]);
      check(name + ': the token was reused and also renewed', idp.stats.token.ok > 1 && idp.stats.token.ok < iters, idp.stats.token);
    } else {
      check(name + ': no business request was sent without a token', idp.stats.api.ok === 0 && idp.stats.api.bad === 0 && idp.stats.token.ok === 0, report[name]);
      if (coe) check(name + ': the error line, and the next iteration asks again', /lre: the token request gave no access token/.test(log) && idp.stats.token.bad === iters + 1, report[name]);
    }
  }
  const out = path.join(tmp, 'token-converted');
  const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
  const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    await new Converter({ inputFile: path.join(tmp, 'coll.json'), environmentFile: path.join(tmp, 'env.json'), outputDir: out, protocol: 'web-http', logLevel: 'error', lreEngine: 'native' }).convert();
  } finally { console.log = log0; console.warn = warn0; }
  check('converted: get_token() is in globals.h', /int get_token\(\)/.test(fs.readFileSync(path.join(out, 'globals.h'), 'utf8')));
  for (const [name, newUser] of [['converted', true], ['convertedSameUser', false]]) {
    const idp = create({ clients, expiresIn: 4, delayMs: 700 }), port = await idp.listen(), dir = path.join(tmp, name);
    fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(out, dir, { recursive: true });
    const cfg = path.join(dir, 'default.cfg');
    if (!newUser) fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/^ResetContext=1/m, 'ResetContext=0'));
    const run = path.join(tmp, name + '-out');
    await runEngine(dir, run, port, iters);
    await idp.close();
    report[name] = { tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
    check(name + ': every API call accepted, nothing refused', idp.stats.api.ok === iters && idp.stats.api.bad === 0 && idp.stats.token.bad === 0, report[name]);
    check(name + ': the token was reused and also renewed', idp.stats.token.ok > 1 && idp.stats.token.ok < iters, idp.stats.token);
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --registration: a collection with a registration first (its JWT is the raw body), then the token request with a JWT of its own, then a call.
// The provider is strict: a client assertion is accepted once, a token is short (4 s). Reuse (the default): the token request is sent only when the
// token is about to run out, so fewer token requests than iterations, every call accepted. Every iteration (admin testing): one token request and
// one new JWT per iteration. Each with a new user per iteration (ResetContext=1) and with the same user (0).
async function registrationFirst() {
  const failures = [], report = {}, iters = 8;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const sign = (out) => SIGN.replace('"client_assertion"', '"' + out + '"').replace('pm.environment.set("dpop_proof", "placeholder");', '');
  const coll = { info: { name: 'Registration first', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [
    { name: 'Registration', event: pre(sign('registration_body')), request: { method: 'POST', header: [hdr('Content-Type', 'application/jwt')], body: { mode: 'raw', raw: '{{registration_body}}' }, url: url('{{base_url}}/register') } },
    { name: 'Access token', event: pre(sign('token_assertion')).concat([{ listen: 'test', script: { type: 'text/javascript', exec: ['pm.environment.set("access_token", pm.response.json().access_token);'] } }]),
      request: { method: 'POST', header: [hdr('Content-Type', 'application/x-www-form-urlencoded')],
        body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion_type', value: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' }, { key: 'client_assertion', value: '{{token_assertion}}' }] }, url: url('{{token_url}}') } },
    { name: 'Items', request: { method: 'GET', header: [hdr('Authorization', 'Bearer {{access_token}}')], url: url('{{base_url}}/api/items') } },
  ] };
  fs.writeFileSync(path.join(tmp, 'rcoll.json'), JSON.stringify(coll));
  fs.writeFileSync(path.join(tmp, 'renv.json'), JSON.stringify(ENV));
  const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
  for (const mode of ['reuse', 'every']) {
    const out = path.join(tmp, 'reg-' + mode);
    const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
    try {
      await new Converter({ inputFile: path.join(tmp, 'rcoll.json'), environmentFile: path.join(tmp, 'renv.json'), outputDir: out, protocol: 'web-http', logLevel: 'error', lreEngine: 'native', jwtMode: mode === 'every' ? 'every' : undefined }).convert();
    } finally { console.log = log0; console.warn = warn0; }
    const a = fs.readFileSync(path.join(out, 'Action.c'), 'utf8'), g = fs.readFileSync(path.join(out, 'globals.h'), 'utf8');
    check(mode + ': get_token() ' + (mode === 'reuse' ? 'is written, at the token request, after the registration' : 'is not written'),
      mode === 'reuse' ? /int get_token\(\)/.test(g) && a.indexOf('Registration') < a.indexOf('get_token()') : !/get_token/.test(g + a));
    for (const newUser of [true, false]) {
      const name = mode + (newUser ? '' : 'SameUser');
      const idp = create({ clients, expiresIn: 4, delayMs: 700, noDpop: true, bearer: true }), port = await idp.listen();
      const dir = path.join(tmp, name); fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(out, dir, { recursive: true });
      const cfg = path.join(dir, 'default.cfg');
      if (!newUser) fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/^ResetContext=1/m, 'ResetContext=0'));
      const run = path.join(tmp, name + '-out');
      await runEngine(dir, run, port, iters);
      await idp.close();
      const log = fs.existsSync(path.join(run, 'engine', 'output.txt')) ? fs.readFileSync(path.join(run, 'engine', 'output.txt'), 'utf8') : '';
      report[name] = { iterations: (log.match(/Ending iteration \d+/g) || []).length, tokenRequests: idp.stats.token, apiRequests: idp.stats.api, registrations: idp.stats.register, refused: idp.stats.reasons };
      check(name + ': every iteration ran, registered and called the API, nothing refused', report[name].iterations === iters && idp.stats.api.ok === iters && idp.stats.api.bad === 0 && idp.stats.token.bad === 0 && idp.stats.register.ok === iters && idp.stats.register.bad === 0, report[name]);
      if (mode === 'reuse') check(name + ': the token was reused and also renewed', idp.stats.token.ok > 1 && idp.stats.token.ok < iters, idp.stats.token);
      else check(name + ': one token request and a new JWT on every iteration', idp.stats.token.ok === iters && idp.stats.assertions.size === iters, { token: idp.stats.token, assertions: idp.stats.assertions.size });
    }
  }
  // the same collection as a DevWeb script, on the real DevWeb engine
  if (fs.existsSync(DEVWEB)) for (const mode of ['reuse', 'every']) {
    const out = path.join(tmp, 'regdw-' + mode);
    const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
    try {
      await new Converter({ inputFile: path.join(tmp, 'rcoll.json'), environmentFile: path.join(tmp, 'renv.json'), outputDir: out, protocol: 'devweb', logLevel: 'error', jwtMode: mode === 'every' ? 'every' : undefined }).convert();
    } finally { console.log = log0; console.warn = warn0; }
    const name = 'devweb-' + mode;
    // a longer token than in the VuGen run: a DevWeb iteration takes more than half of 4 s
    const idp = create({ clients, expiresIn: 12, delayMs: 700, noDpop: true, bearer: true }), port = await idp.listen();
    await runDevWeb(out, 'regdw-run-' + mode, port, iters);
    await idp.close();
    report[name] = { tokenRequests: idp.stats.token, apiRequests: idp.stats.api, registrations: idp.stats.register, refused: idp.stats.reasons, distinctAssertions: idp.stats.assertions.size };
    check(name + ': every iteration registered and called the API, nothing refused', idp.stats.api.ok === iters && idp.stats.api.bad === 0 && idp.stats.token.bad === 0 && idp.stats.register.ok === iters && idp.stats.register.bad === 0, report[name]);
    if (mode === 'reuse') check(name + ': the token was reused and also renewed', idp.stats.token.ok > 1 && idp.stats.token.ok < iters, idp.stats.token);
    else check(name + ': one token request and a new JWT on every iteration', idp.stats.token.ok === iters && idp.stats.assertions.size === iters, report[name]);
  } else console.log('DevWeb is not installed: its half is skipped');
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --multi: one script for each folder (BUG-205). The token request is in the first folder only; the scripts of the other folders get their
// own copy of it. Each folder's script runs on the real engines against the strict provider: its API calls must all be accepted, with a
// token that is reused.
async function multiFolders() {
  const failures = [], report = {}, iters = 8;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const api = (n) => ({ name: n, request: { method: 'GET', header: [hdr('Authorization', 'Bearer {{access_token}}')], url: url('{{base_url}}/api/' + n) } });
  const sign = SIGN.replace('"client_assertion"', '"token_assertion"').replace('pm.environment.set("dpop_proof", "placeholder");', '');
  const token = { name: 'Access token', event: pre(sign).concat([{ listen: 'test', script: { type: 'text/javascript', exec: ['pm.environment.set("access_token", pm.response.json().access_token);'] } }]),
    request: { method: 'POST', header: [hdr('Content-Type', 'application/x-www-form-urlencoded')],
      body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion_type', value: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer' }, { key: 'client_assertion', value: '{{token_assertion}}' }] }, url: url('{{token_url}}') } };
  fs.writeFileSync(path.join(tmp, 'mcoll.json'), JSON.stringify({ info: { name: 'Folders', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [{ name: 'SignIn', item: [token] }, { name: 'Accounts', item: [api('accounts')] }, { name: 'Cards', item: [api('cards')] }] }));
  fs.writeFileSync(path.join(tmp, 'menv.json'), JSON.stringify(ENV));
  const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
  for (const protocol of ['web-http', 'devweb']) {
    if (protocol === 'devweb' && !fs.existsSync(DEVWEB)) { console.log('DevWeb is not installed: its half is skipped'); continue; }
    const out = path.join(tmp, 'multi-' + protocol);
    const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
    try {
      await new Converter({ inputFile: path.join(tmp, 'mcoll.json'), environmentFile: path.join(tmp, 'menv.json'), outputDir: out, protocol, mode: 'multi', logLevel: 'error', lreEngine: 'native' }).convert();
    } finally { console.log = log0; console.warn = warn0; }
    for (const folder of ['Accounts', 'Cards']) {
      const name = protocol + ' ' + folder, idp = create({ clients, expiresIn: 4, delayMs: 700, noDpop: true, bearer: true }), port = await idp.listen();
      let done = iters, text = '';
      if (protocol === 'devweb') text = await runDevWeb(path.join(out, folder), 'multi-dw-' + folder, port, iters);
      else {
        const run = path.join(tmp, 'multi-run-' + folder);
        await runEngine(path.join(out, folder), run, port, iters);
        const file = path.join(run, 'engine', 'output.txt');
        text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        done = (text.match(/Ending iteration \d+/g) || []).length;
        check(name + ': no lre: error line', !/lre: /.test(text), text.match(/lre: [^\n]*/g));
      }
      await idp.close();
      report[name] = { iterations: done, tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
      check(name + ': every API call accepted, nothing refused', done === iters && idp.stats.api.ok === iters && idp.stats.api.bad === 0 && idp.stats.token.bad === 0, [report[name], text.slice(-400)]);
      check(name + ': the token was reused', idp.stats.token.ok >= 1 && idp.stats.token.ok < iters, idp.stats.token);
    }
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --jmxmulti: a JMeter plan converted with one script for each thread group (BUG-207). The token is fetched by the first group (a normal one, or a
// setUp group); the scripts of the other groups get their own copy of the token request. Each of them runs on the real engines against the strict
// provider (a client secret, a bearer API): every API call must be accepted, with a token request on every iteration (no JWT, so no reuse).
async function jmxMultiGroups() {
  const failures = [], report = {}, iters = 6, secret = 's3cret-for-the-test';
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const sampler = (name, p, method, extra, inner) => '<HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="' + name + '" enabled="true"><stringProp name="HTTPSampler.domain">idp.test.local</stringProp><stringProp name="HTTPSampler.protocol">http</stringProp><stringProp name="HTTPSampler.path">' + p + '</stringProp><stringProp name="HTTPSampler.method">' + method + '</stringProp>' + (extra || '') + '</HTTPSamplerProxy><hashTree>' + (inner || '') + '</hashTree>';
  const body = '<boolProp name="HTTPSampler.postBodyRaw">true</boolProp><elementProp name="HTTPsampler.Arguments" elementType="Arguments"><collectionProp name="Arguments.arguments"><elementProp name="" elementType="HTTPArgument"><stringProp name="Argument.value">grant_type=client_credentials&amp;client_id=my-client&amp;client_secret=' + secret + '</stringProp></elementProp></collectionProp></elementProp>';
  const json = '<JSONPostProcessor guiclass="JSONPostProcessorGui" testclass="JSONPostProcessor" testname="at" enabled="true"><stringProp name="JSONPostProcessor.referenceNames">access_token</stringProp><stringProp name="JSONPostProcessor.jsonPathExprs">$.access_token</stringProp></JSONPostProcessor><hashTree/>';
  const hdr = '<HeaderManager guiclass="HeaderPanel" testclass="HeaderManager" testname="h" enabled="true"><collectionProp name="HeaderManager.headers"><elementProp name="" elementType="Header"><stringProp name="Header.name">Authorization</stringProp><stringProp name="Header.value">Bearer ${access_token}</stringProp></elementProp></collectionProp></HeaderManager><hashTree/>';
  const group = (name, klass, inner) => '<' + klass + ' guiclass="' + klass + 'Gui" testclass="' + klass + '" testname="' + name + '" enabled="true"><stringProp name="ThreadGroup.num_threads">1</stringProp><stringProp name="ThreadGroup.ramp_time">1</stringProp></' + klass + '><hashTree>' + inner + '</hashTree>';
  const plan = (g) => '<?xml version="1.0" encoding="UTF-8"?><jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3"><hashTree><TestPlan guiclass="TestPlanGui" testclass="TestPlan" testname="P" enabled="true"/><hashTree>' + g + '</hashTree></hashTree></jmeterTestPlan>';
  const token = sampler('Access token', '/as/token.oauth2', 'POST', body, json), items = (n) => sampler(n, '/api/' + n, 'GET', '', hdr);
  const shapes = { normal: plan(group('SignIn', 'ThreadGroup', token) + group('Accounts', 'ThreadGroup', items('accounts')) + group('Cards', 'ThreadGroup', items('cards'))),
    setup: plan(group('Auth', 'SetupThreadGroup', token) + group('Accounts', 'ThreadGroup', items('accounts')) + group('Cards', 'ThreadGroup', items('cards'))) };
  const Converter = require(path.join(ROOT, 'src/tools/jmx-converter/index.js'));
  for (const [shape, xml] of Object.entries(shapes)) for (const protocol of ['web-http', 'devweb']) {
    if (protocol === 'devweb' && !fs.existsSync(DEVWEB)) { console.log('DevWeb is not installed: its half is skipped'); continue; }
    const file = path.join(tmp, shape + '.jmx'), out = path.join(tmp, 'jm-' + shape + '-' + protocol);
    fs.writeFileSync(file, xml);
    const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
    try { await new Converter({ inputFile: file, outputDir: out, protocol, mode: 'multi', logLevel: 'error', lreEngine: 'native' }).convert(); } finally { console.log = log0; console.warn = warn0; }
    for (const folder of ['Accounts', 'Cards']) {
      const name = shape + ' ' + protocol + ' ' + folder, idp = create({ clients, secrets: { 'my-client': secret }, noDpop: true, bearer: true, delayMs: 300 }), port = await idp.listen();
      let done = iters, text = '';
      if (protocol === 'devweb') text = await runDevWeb(path.join(out, folder), 'jm-dw-' + shape + folder, port, iters);
      else {
        const run = path.join(tmp, 'jm-run-' + shape + folder);
        await runEngine(path.join(out, folder), run, port, iters);
        const file2 = path.join(run, 'engine', 'output.txt');
        text = fs.existsSync(file2) ? fs.readFileSync(file2, 'utf8') : '';
        done = (text.match(/Ending iteration \d+/g) || []).length;
      }
      await idp.close();
      report[name] = { iterations: done, tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
      check(name + ': every API call accepted, nothing refused', done === iters && idp.stats.api.ok === iters && idp.stats.api.bad === 0 && idp.stats.token.bad === 0, [report[name], text.slice(-400)]);
    }
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --guide: the scripts printed in the signing guide (JWT only, DPoP only, both; VuGen Web HTTP/HTML and DevWeb) are taken out of the page,
// their example values are replaced by the local provider's, and they run on the real engines against the strict provider: as printed (the
// token is reused and renewed) and with the changes the guide gives for the lines marked REUSE (a new token on every iteration).
async function guideScripts() {
  const failures = [], report = {}, iters = 8, secret = 's3cret-for-the-test';
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const html = fs.readFileSync(path.join(ROOT, 'src/web/public/downloads/lre-signing-guide.html'), 'utf8').replace(/\r\n/g, '\n');
  const un = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const panel = (id) => {
    const from = html.indexOf('<section class="panel" id="' + id + '"'), part = from < 0 ? '' : html.slice(from, html.indexOf('</section>', from));
    const re = /<p class="fname">([^<]+)<\/p>\s*<div class="code"><pre><code>([\s\S]*?)<\/code><\/pre>/g, out = {};
    let m; while ((m = re.exec(part))) out[m[1]] = un(m[2]) + '\n';
    return out;
  };
  const fix = (t) => t.split('https://auth.example.com/token').join(TOKEN_URL).split('https://api.example.com/accounts').join(API_URL).split('https://api.example.com/orders').join('http://idp.test.local/api/orders')
    .split('my-client-id').join('my-client').split('my-key-id').join('kid-1').split('client_signing.pem').join('signing.pem').split('my-client-secret').join(secret);
  const provider = (sc, o) => create(Object.assign({ clients, delayMs: 700 }, sc === 'jwt' ? { noDpop: true, bearer: true } : {}, sc === 'dpop' ? { secrets: { 'my-client': secret } } : {}, o));
  const life = (sc) => (sc === 'jwt' ? 4 : 12);   // seconds: a token lasts a few iterations (the DPoP scripts send three requests in one)
  const src = convert();
  // a DevWeb script folder to put the guide's main.js into
  const dwBase = path.join(tmp, 'dw-base');
  fs.writeFileSync(path.join(tmp, 'coll.json'), JSON.stringify(COLLECTION));
  const log0 = console.log, warn0 = console.warn; console.log = () => {}; console.warn = () => {};
  try {
    const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
    await new Converter({ inputFile: path.join(tmp, 'coll.json'), environmentFile: path.join(tmp, 'env.json'), outputDir: dwBase, protocol: 'devweb', logLevel: 'error' }).convert();
  } finally { console.log = log0; console.warn = warn0; }

  for (const sc of ['jwt', 'dpop', 'both']) for (const mode of ['reuse', 'every']) {
    // the changes the guide asks for: VuGen keeps the lre_token_needed() call (it registers the capture) without its test; the other
    // lines marked REUSE are deleted
    const edit = (t) => fix(mode === 'every' ? t.replace(/if \(!lre_token_needed\(\)\) return 0;[^\n]*/, 'lre_token_needed();').split('\n').filter((l) => !l.includes('REUSE:')).join('\n') : t);
    // VuGen: with a new user each iteration and with the same user
    const vu = panel(sc + '-vugen');
    check(sc + ': the guide has the three VuGen files', ['globals.h', 'vuser_init.c', 'Action.c'].every((n) => vu[n]), Object.keys(vu));
    for (const newUser of [true, false]) {
      const name = sc + '-vugen-' + mode + (newUser ? '' : '-sameUser');
      const idp = provider(sc, { expiresIn: life(sc) }), port = await idp.listen(), dir = scriptDir(src, 'native');
      fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.lreFullHelpers());
      fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
      for (const [n, t] of Object.entries(vu)) fs.writeFileSync(path.join(dir, n), edit(t));
      const cfg = path.join(dir, 'default.cfg');
      if (!newUser) fs.writeFileSync(cfg, fs.readFileSync(cfg, 'utf8').replace(/^ResetContext=1/m, 'ResetContext=0'));
      const out = path.join(tmp, name);
      await runEngine(dir, out, port, iters);
      await idp.close();
      const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
      const done = (log.match(/Ending iteration \d+/g) || []).length;
      verdict(name, idp, mode, done);
      check(name + ': no lre: error line', !/lre: /.test(log), log.match(/lre: [^\n]*/g));
    }
    // DevWeb
    if (!fs.existsSync(DEVWEB)) { console.log('DevWeb is not installed: skipped'); continue; }
    const dw = panel(sc + '-devweb'), name = sc + '-devweb-' + mode;
    check(sc + ': the guide has main.js', !!dw['main.js'], Object.keys(dw));
    const dir = path.join(tmp, name); fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(dwBase, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'main.js'), edit(dw['main.js'] || ''));
    for (const h of ['jwt-helper.js', 'dpop-helper.js']) fs.copyFileSync(path.join(ROOT, h), path.join(dir, h));
    fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
    const idp = provider(sc, { expiresIn: life(sc) }), port = await idp.listen();
    const text = await runDevWeb(dir, name + '-run', port, iters);
    await idp.close();
    verdict(name, idp, mode, iters, text);
  }
  function verdict(name, idp, mode, done, text) {
    report[name] = { iterations: done, tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons };
    const calls = /^(jwt|fields)/.test(name) ? 1 : 3;   // the JWT scripts send one API request, the DPoP ones three (accounts, create order, one order)
    check(name + ': every iteration ran, every API call accepted, nothing refused', done === iters && idp.stats.api.ok === iters * calls && idp.stats.api.bad === 0 && idp.stats.token.bad === 0, text ? [report[name], text.slice(-600)] : report[name]);
    if (calls === 3) for (const c of ['GET /api/items', 'POST /api/orders', 'GET /api/orders/1001']) check(name + ': ' + c + ' sent once on every iteration', idp.stats.apiCalls.filter((x) => x === c).length === iters, idp.stats.apiCalls);
    if (mode === 'reuse') check(name + ': the token was reused and also renewed', idp.stats.token.ok > 1 && idp.stats.token.ok < iters, idp.stats.token);
    else check(name + ': one token request on every iteration', idp.stats.token.ok === iters, idp.stats.token);
  }
  { const h = V.lreFullHelpers(), a = h.indexOf('/* ---- access token'), b = h.indexOf('\n}\n', h.indexOf('static int lre_token_save')) + 3;
    check('the guide shows the code of lre_token_needed / lre_token_save as it is in lre_helpers.h', un(html).includes(h.slice(a, b).trimEnd())); }
  // the changes of "If your token request is different": the guide's own words are applied to a script
  const snip = (id) => { const from = html.indexOf('<div id="' + id + '"'), part = html.slice(from, html.indexOf('<!-- snippet-end -->', from)), out = []; const re = /<div class="code"><pre><code>([\s\S]*?)<\/code><\/pre>/g; let m; while ((m = re.exec(part))) out.push(un(m[1])); return out; };
  const variants = [
    { name: 'fields-vugen', sc: 'jwt', proto: 'vugen', opts: { wrap: true }, edit: (t) => { const s = snip('fields-vugen'); if (s.length !== 2) throw new Error('guide: two blocks expected for the field names'); return t.replace('    lr_start_transaction("Get_token");', s[0] + '\n    lr_start_transaction("Get_token");').replace('    return lre_token_save();', s[1].split('\n').map((l) => '    ' + l).join('\n')); } },
    { name: 'fields-devweb', sc: 'jwt', proto: 'devweb', opts: { wrap: true }, edit: (t) => t.split('jsonBody.access_token').join('jsonBody.data.token').split('jsonBody.expires_in').join('jsonBody.data.ttl') },
    // the token address is a setting: a user argument wins over the value in main.js (the VuGen scripts take it from vuser_init in every run above)
    { name: 'urlparam-devweb', sc: 'both', proto: 'devweb', args: JSON.stringify({ token_url: TOKEN_URL }), edit: (t) => { const a = "|| '" + TOKEN_URL + "';"; if (!t.includes(a)) throw new Error('guide: TOKEN_URL line'); return t.replace(a, "|| 'http://wrong.invalid/token';"); } },
  ];
  for (const v of variants) {
    if (v.proto === 'devweb' && !fs.existsSync(DEVWEB)) continue;
    const files = panel(v.sc + '-' + v.proto), idp = provider(v.sc, Object.assign({ expiresIn: life(v.sc) }, v.opts)), port = await idp.listen();
    let done = iters, text = '';
    if (v.proto === 'vugen') {
      const dir = scriptDir(src, 'native');
      fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.lreFullHelpers()); fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
      for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), v.edit(fix(c), n));
      const out = path.join(tmp, v.name);
      await runEngine(dir, out, port, iters);
      const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
      done = (log.match(/Ending iteration \d+/g) || []).length; text = log;
      check(v.name + ': no lre: error line', !/lre: /.test(log), log.match(/lre: [^\n]*/g));
    } else {
      const dir = path.join(tmp, v.name); fs.rmSync(dir, { recursive: true, force: true }); fs.cpSync(dwBase, dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'main.js'), v.edit(fix(files['main.js'])));
      for (const h of ['jwt-helper.js', 'dpop-helper.js']) fs.copyFileSync(path.join(ROOT, h), path.join(dir, h));
      fs.writeFileSync(path.join(dir, 'signing.pem'), rsa.privateKey);
      text = await runDevWeb(dir, v.name + '-run', port, iters, v.args);
    }
    await idp.close();
    verdict(v.name, idp, 'reuse', done, text);
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// ---------- DevWeb, on the real DevWeb engine ----------
const DEVWEB = 'C:\\Program Files (x86)\\OpenText\\Virtual User Generator\\bin\\DevWeb\\DevWeb.exe';
// copy a DevWeb script, point its rts.yml at the local provider (which answers as an HTTP proxy), run it, give back the text it printed
function runDevWeb(dir, name, port, iters, userArgs) {
  const w = path.join(tmp, name); fs.rmSync(w, { recursive: true, force: true }); fs.mkdirSync(w, { recursive: true });
  for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) fs.copyFileSync(path.join(dir, f), path.join(w, f));
  const rtsFile = path.join(w, 'rts.yml');
  const rts = fs.readFileSync(rtsFile, 'utf8').replace(/useProxy: false/, 'useProxy: true').replace(/proxyServer: (""|'')/, 'proxyServer: "127.0.0.1:' + port + '"')
    .replace(/thinkTime:\s*\n\s*type: ["']asRecorded["']/, 'thinkTime:\n  type: "ignore"');
  if (!/useProxy: true/.test(rts) || !rts.includes('127.0.0.1:' + port)) throw new Error('rts.yml was not pointed at the test provider');
  fs.writeFileSync(rtsFile, rts);
  return new Promise((res) => {
    let t = '';
    const p = spawn(DEVWEB, ['-mode=single', '-iterations=' + iters].concat(userArgs ? ['-userArgs=' + userArgs] : []).concat([w]));
    p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; });
    const kill = setTimeout(() => p.kill(), 120000);
    p.on('exit', () => { clearTimeout(kill); res(t); });
    p.on('error', (e) => { clearTimeout(kill); res(String(e)); });
  });
}

// --devweb: Case 1 as a DevWeb script. The converter reads the Postman collection (JWT signed by a page script, secret in the environment),
// writes DevWeb; the provider verifies the PS256 client assertion and every DPoP proof. Then the same with a secret that is not the
// registered key: the provider must refuse the assertion (the signature error the guide describes).
async function devwebCase1() {
  if (!fs.existsSync(DEVWEB)) { console.log('skipped: DevWeb is not installed'); return; }
  const failures = [], report = {}, iters = 3;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  fs.writeFileSync(path.join(tmp, 'coll.json'), JSON.stringify(COLLECTION));
  const convertWith = (secret, out) => {
    fs.writeFileSync(path.join(tmp, 'env-' + path.basename(out) + '.json'), JSON.stringify({ name: 'env', values: ENV.values.map((v) => (v.key === 'secret' ? { key: 'secret', value: secret, enabled: true } : v)) }));
    const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(tmp, 'coll.json'), '-e', path.join(tmp, 'env-' + path.basename(out) + '.json'), '-o', out, '--protocol', 'devweb', '--log-level', 'error'], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('the converter failed: ' + r.stderr);
  };
  const good = path.join(tmp, 'dw-good'); convertWith(rsa.privateKey, good);
  check('the DevWeb script has the signing helper', fs.existsSync(path.join(good, 'jwt-helper.js')) && /jwt-helper/.test(fs.readFileSync(path.join(good, 'main.js'), 'utf8')));
  check('no private key text in main.js', !/PRIVATE KEY-----/.test(fs.readFileSync(path.join(good, 'main.js'), 'utf8')));
  for (const [label, dir, expectOk] of [['registered key', good, true], ['another key', (() => { const o = path.join(tmp, 'dw-bad'); convertWith(crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey, o); return o; })(), false]]) {
    const idp = create({ clients, allowAssertionReuse: true }), port = await idp.listen();
    const text = await runDevWeb(dir, 'dw-run-' + (expectOk ? 'good' : 'bad'), port, iters);
    await idp.close();
    report[label] = { tokenRequests: idp.stats.token, apiRequests: idp.stats.api, refused: idp.stats.reasons, distinctAssertions: idp.stats.assertions.size, distinctDpopKeys: idp.stats.jkts.size };
    if (expectOk) {
      check(label + ': every token request accepted (assertion and DPoP proof verified)', idp.stats.token.ok >= 1 && idp.stats.token.bad === 0, report[label]);
      check(label + ': every API call accepted', idp.stats.api.ok === iters && idp.stats.api.bad === 0, report[label]);
      check(label + ': nothing refused', Object.keys(idp.stats.reasons).length === 0, idp.stats.reasons);
      check(label + ': no key in the output', !/PRIVATE KEY-----\s*\n?[A-Za-z0-9+/]{40}/.test(text));
    } else {
      check(label + ': the provider refuses the assertion with a signature error', idp.stats.token.ok === 0 && idp.stats.reasons.assertion_signature >= 1, report[label]);
    }
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

// --pkce: Case 3, PKCE. Script Studio's own generators write the script for a recording of an authorization-code flow with PKCE
// (/pkce/authorize?code_challenge=..., then /pkce/token with code, code_verifier), for VuGen Web HTTP/HTML and for DevWeb; both run on the
// real engines. The provider binds each code to its challenge and checks verifier = SHA-256 preimage, so a pass means a fresh, valid pair in every
// iteration. Then a replay of the recorded values is run through the provider to show it refuses them (so the script's fresh pair is the point).
async function pkceRun() {
  const failures = [], report = {}, iters = 3;
  const check = (name, ok, detail) => { if (!ok) failures.push(name + (detail !== undefined ? ' ' + JSON.stringify(detail) : '')); };
  const recVerifier = crypto.randomBytes(32).toString('base64url');                      // 43 characters
  const recChallenge = sha(recVerifier), recCode = crypto.randomBytes(16).toString('hex');
  const BASE = 'http://idp.test.local';
  const AUTH = BASE + '/pkce/authorize?response_type=code&client_id=my-client&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb&code_challenge=' + recChallenge + '&code_challenge_method=S256';
  const form = (t) => ({ mimeType: 'application/x-www-form-urlencoded', text: t, params: t.split('&').map((kv) => { const i = kv.indexOf('='); return { name: kv.slice(0, i), value: decodeURIComponent(kv.slice(i + 1)) }; }) });
  const ent = (id, url, o) => Object.assign({ id, url, method: 'GET', status: 200, ct: 'application/json', dur: 50, startMs: id * 1000, reqHdrs: [], hdrsMap: {}, respHdrsMap: {}, body: null, referer: '', _resourceType: 'xhr', respBody: '{"ok":true}', isMarker: false, filtered: false }, o);
  const entries = () => [
    ent(1, AUTH, { respBody: JSON.stringify({ code: recCode }) }),
    ent(2, BASE + '/pkce/token', { method: 'POST', reqHdrs: [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }], hdrsMap: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form('grant_type=authorization_code&client_id=my-client&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb&code=' + recCode + '&code_verifier=' + recVerifier),
      respBody: JSON.stringify({ access_token: 'x', token_type: 'Bearer', expires_in: 600 }) }),
  ];
  const prepare = (format) => {
    const E = studioEngine(), S = E.S;
    Object.assign(S, { format, lreEngine: 'native', txns: [], params: [], correlations: [], hostNames: {}, entries1: entries(), hasPkce: true });
    const log0 = console.log; console.log = () => {}; E.advisorScan(S.entries1, []); console.log = log0;
    if (arg.dbg) console.error('CANDS', JSON.stringify((S.advisorCandidates || []).map((x) => [x.value && x.value.slice(0, 12), x.source, x.status, x._browser])));
    const codeCand = (S.advisorCandidates || []).find((x) => x.value === recCode);
    const pk = (name, role, loc, key, value, idx) => ({ name, sourceIdx: -1, extractorType: 'pkce', extractorConfig: { role }, usages: [{ reqIdx: idx, location: loc, key, tokenValue: value, originalValue: value }] });
    S.correlations = [pk('pkce_challenge', 'challenge', 'query', 'code_challenge', recChallenge, 0), pk('pkce_verifier', 'verifier', 'body_form', 'code_verifier', recVerifier, 1)];
    if (codeCand) S.correlations.push(E.advisorToCorrelation(codeCand));
    return { E, S, found: !!codeCand };
  };
  const src = convert();

  // ----- VuGen Web HTTP/HTML -----
  {
    const { E, S, found } = prepare('webhttp');
    check('vugen: the authorization code is found as a correlation', found);
    const action = E.genActionC(S.entries1, S.correlations), init = E.genVuserInit(), helpers = E.genLreHelpersH(action + init);
    check('vugen: Action.c makes the pair with lre_pkce and does not send the recorded values', /lre_pkce\(\)/.test(action) && !action.includes(recVerifier) && !action.includes(recChallenge), action.split('\n').filter((l) => /pkce|code_/.test(l)).slice(0, 8));
    const idp = create({ clients }), port = await idp.listen();
    const dir = scriptDir(src, 'builtin');
    for (const f of ['lre-utils.dat', 'lre-utils.js']) fs.rmSync(path.join(dir, f), { force: true });
    fs.writeFileSync(path.join(dir, 'lre_helpers.h'), helpers); fs.writeFileSync(path.join(dir, 'Action.c'), action); fs.writeFileSync(path.join(dir, 'vuser_init.c'), init);
    const out = path.join(tmp, 'pkce-vugen-out');
    await runEngine(dir, out, port, iters);
    await idp.close();
    const log = fs.existsSync(path.join(out, 'engine', 'output.txt')) ? fs.readFileSync(path.join(out, 'engine', 'output.txt'), 'utf8') : '';
    const done = (log.match(/Ending iteration \d+/g) || []).length;
    report.vugen = { iterations: done, pkce: idp.stats.pkce, refused: idp.stats.reasons, distinctChallenges: idp.stats.challenges.size, distinctVerifiers: idp.stats.verifiers.size, logLines: (log.match(/lre: [^\n]*/g) || []).slice(0, 3) };
    check('vugen: every iteration ran', done === iters, done);
    check('vugen: every code exchange accepted (verifier matches the challenge)', idp.stats.pkce.ok === iters && idp.stats.pkce.bad === 0, report.vugen);
    check('vugen: a new pair in every iteration', idp.stats.challenges.size === iters && idp.stats.verifiers.size === iters, report.vugen);
    check('vugen: no lre: line in the log', !/lre: /.test(log));
  }

  // ----- DevWeb -----
  if (fs.existsSync(DEVWEB)) {
    const { E, S, found } = prepare('devweb');
    check('devweb: the authorization code is found as a correlation', found);
    const main = E.genMainJS(S.entries1, S.correlations);
    check('devweb: main.js makes the pair and does not send the recorded values', /pkce_verifier/.test(main) && !main.includes(recVerifier) && !main.includes(recChallenge));
    const dir = path.join(tmp, 'pkce-devweb-script'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'main.js'), main); fs.writeFileSync(path.join(dir, 'rts.yml'), E.genRtsYml(S.auth)); fs.writeFileSync(path.join(dir, 'correlations.js'), E.genCorrelationsJS(S.correlations));
    const idp = create({ clients }), port = await idp.listen();
    const text = await runDevWeb(dir, 'pkce-devweb-run', port, iters);
    await idp.close();
    report.devweb = { pkce: idp.stats.pkce, refused: idp.stats.reasons, distinctChallenges: idp.stats.challenges.size, distinctVerifiers: idp.stats.verifiers.size, errors: (text.match(/^.*(rror|xception).*$/gm) || []).slice(0, 4) };
    check('devweb: every code exchange accepted (verifier matches the challenge)', idp.stats.pkce.ok === iters && idp.stats.pkce.bad === 0, report.devweb);
    check('devweb: a new pair in every iteration', idp.stats.challenges.size === iters && idp.stats.verifiers.size === iters, report.devweb);
  } else report.devweb = 'skipped: DevWeb is not installed';

  // ----- the provider is strict: the recorded values, replayed, are refused -----
  {
    const idp = create({ clients }), port = await idp.listen();
    const get = (p) => new Promise((res) => http.get({ host: '127.0.0.1', port, path: p, headers: { host: 'idp.test.local' } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => res({ status: r.statusCode, body: b })); }));
    const post = (p, body) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { host: 'idp.test.local', 'content-type': 'application/x-www-form-urlencoded' } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => res({ status: r.statusCode, body: b })); }); q.end(body); });
    const a = JSON.parse((await get('/pkce/authorize?code_challenge=' + recChallenge + '&code_challenge_method=S256')).body);
    const again = await get('/pkce/authorize?code_challenge=' + recChallenge + '&code_challenge_method=S256');
    const wrong = await post('/pkce/token', 'grant_type=authorization_code&code=' + a.code + '&code_verifier=' + crypto.randomBytes(32).toString('base64url'));
    const reuse = await post('/pkce/token', 'grant_type=authorization_code&code=' + a.code + '&code_verifier=' + recVerifier);
    const plain = await get('/pkce/authorize?code_challenge=' + recChallenge + '&code_challenge_method=plain');
    await idp.close();
    check('provider: a challenge used twice is refused', again.status === 400 && /challenge_reused/.test(again.body));
    check('provider: a wrong verifier is refused', wrong.status === 400 && /verifier_mismatch/.test(wrong.body));
    check('provider: a code is single use', reuse.status === 400 && /unknown_or_used_code/.test(reuse.body));
    check('provider: method plain is refused', plain.status === 400 && /not_s256/.test(plain.body));
  }
  console.log(JSON.stringify(Object.assign(report, { failures }), null, 1));
  if (!arg.keep) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); else console.log('kept: ' + tmp);
  process.exit(failures.length ? 1 : 0);
}

(async () => {
  if (arg.devweb) return devwebCase1();
  if (arg.pkce) return pkceRun();
  if (arg.token) return tokenReuse();
  if (arg.registration) return registrationFirst();
  if (arg.guide) return guideScripts();
  if (arg.multi) return multiFolders();
  if (arg.jmxmulti) return jmxMultiGroups();
  if (arg.keyfile) return keyFiles();
  if (arg.studio) return studioSign();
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
