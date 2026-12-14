'use strict';

/**
 * The token response may say how long it lives (expires_in). The converter's VuGen script saves it in the request that sends the primary JWT
 * and lets lre_jwt_expiry() set _jwt_expires_at from it (never over nine minutes); a response without it leaves the default (nine minutes).
 * Only that request does this. The helper itself is tested in lreHelperParts.test.js.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
let tmp;
let files;
let dw;        // the default: the access token is reused until its expires_in
let dwEvery;   // a new JWT and a new token request on every iteration (admin testing)

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jwt-expiry-'));
  const out = path.join(tmp, 'out');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(ROOT, 'collection-examples/jwt_ps256_20api_collection.json'),
    '-e', path.join(ROOT, 'collection-examples/jwt_ps256_environment.json'), '-o', out, '--protocol', 'web-http', '--log-level', 'error'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('convert failed: ' + r.stderr);
  files = {};
  for (const f of fs.readdirSync(out)) if (fs.statSync(path.join(out, f)).isFile()) files[f] = fs.readFileSync(path.join(out, f), 'utf8');
  const out2 = path.join(tmp, 'out-devweb');
  const r2 = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(ROOT, 'collection-examples/jwt_ps256_20api_collection.json'),
    '-e', path.join(ROOT, 'collection-examples/jwt_ps256_environment.json'), '-o', out2, '--protocol', 'devweb', '--log-level', 'error'], { encoding: 'utf8' });
  if (r2.status !== 0) throw new Error('convert failed: ' + r2.stderr);
  dw = fs.readFileSync(path.join(out2, 'main.js'), 'utf8');
  const out3 = path.join(tmp, 'out-devweb-every');
  const Converter = require(path.join(ROOT, 'src/tools/collection-converter/index.js'));
  const log = console.log, warn = console.warn; console.log = () => {}; console.warn = () => {};
  return new Converter({ inputFile: path.join(ROOT, 'collection-examples/jwt_ps256_20api_collection.json'), environmentFile: path.join(ROOT, 'collection-examples/jwt_ps256_environment.json'),
    outputDir: out3, protocol: 'devweb', logLevel: 'error', jwtMode: 'every' }).convert().then(() => {
    console.log = log; console.warn = warn;
    dwEvery = fs.readFileSync(path.join(out3, 'main.js'), 'utf8');
  });
});
afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

describe('converter VuGen script: the JWT lifetime from the token response', () => {
  test('the request that sends the JWT saves expires_in (a missing one is only a warning) and sets the lifetime after it', () => {
    const a = files['Action.c'];
    const reg = 'lr_save_string("", "_jwt_expires_in");\n    web_reg_save_param_json("ParamName=_jwt_expires_in",\n        "QueryString=$.expires_in",\n        "NotFound=Warning",\n        LAST);\n';
    expect(a).toContain(reg);
    const at = a.indexOf(reg);
    expect(a.indexOf('web_custom_request("_Generate_JWT_and_Get_Access_Token"', at)).toBeGreaterThan(at);
    expect(a.indexOf('lre_jwt_expiry();')).toBeGreaterThan(a.indexOf('client_assertion={_jwt_token}'));
    expect(a.indexOf('lre_jwt_expiry();')).toBeLessThan(a.indexOf('lr_end_transaction("SC01_01_'));
  });

  test('no other request does: one registration and one call in the script', () => {
    const a = files['Action.c'];
    expect(a.match(/_jwt_expires_in"\)?,?\n?/g).length).toBeGreaterThan(0);
    expect((a.match(/lre_jwt_expiry\(\);/g) || []).length).toBe(1);
    expect((a.match(/ParamName=_jwt_expires_in/g) || []).length).toBe(1);
    expect(files['vuser_init.c']).not.toMatch(/lre_jwt|expires/);
  });

  test('the helper file holds lre_jwt_expiry (and is included once from globals.h)', () => {
    expect(files['lre_helpers.h']).toContain('static int lre_jwt_expiry(void)');
    expect(files['globals.h']).toContain('#include "lre_helpers.h"');
    expect(files['globals.h']).not.toContain('lre_jwt_expiry');
  });
});

describe('converter DevWeb script: the access token is reused until its expires_in', () => {
  test('the token request runs only when there is no access token or it is about to run out, and reads expires_in from its own answer', () => {
    const guard = dw.indexOf('if (!load.global.access_token || Date.now() >= (load.global._access_token_expires_at || 0)) {');
    expect(guard).toBeGreaterThan(0);
    const send = dw.indexOf('}).sendSync();', guard);
    expect(dw.slice(guard, send)).toContain('"returnBody": true');
    const after = dw.slice(send, dw.indexOf('TS01.stop', send));
    expect(after).toContain('_tokenExpiresIn_01 > 120 ? _tokenExpiresIn_01 - 60 : Math.floor(_tokenExpiresIn_01 / 2)) : 600) * 1000 : 0;');
    expect(dw).not.toContain('jwt_expires_at = 0');
  });
});

describe('converter DevWeb script: a new JWT every iteration (admin testing)', () => {
  test('the primary JWT is signed again at the start of every iteration and the token request is not guarded', () => {
    expect(dwEvery).toContain('load.global.jwt_expires_at = 0;');
    expect(dwEvery).not.toContain('_access_token_expires_at');
  });
  test('the request that sends the JWT keeps its body and sets jwt_expires_at from expires_in, at most nine minutes, after the response', () => {
    const at = dwEvery.indexOf('"client_assertion": load.global.jwt_token');
    expect(at).toBeGreaterThan(0);
    const send = dwEvery.indexOf('}).sendSync();', at);
    expect(dwEvery.slice(at, send)).toContain('"returnBody": true');
    const after = dwEvery.slice(send, dwEvery.indexOf('TS01.stop', send));
    expect(after).toContain('let _jwtExpiresIn_01 = NaN;');
    expect(after).toContain('try { _jwtExpiresIn_01 = parseInt(JSON.parse(String(webResponse_01.body)).expires_in, 10); } catch (e)');
    expect(after).toContain('if (_jwtExpiresIn_01 > 0) load.global.jwt_expires_at = Math.min(load.global.jwt_expires_at || Infinity, Date.now() + Math.min(_jwtExpiresIn_01, 540) * 1000);');
  });

  test('no other request does, and no extractor is added for it (a response without expires_in is no error)', () => {
    expect((dwEvery.match(/_jwtExpiresIn_/g) || []).length).toBe(4);   // let, try, if, Math.min
    expect((dwEvery.match(/"returnBody": true/g) || []).length).toBe(1);
    expect(dwEvery).not.toMatch(/JsonPathExtractor\("[^"]*expires/);
    expect(dwEvery).toContain('load.global.jwt_expires_at = Date.now() + (9 * 60 * 1000);');   // the default is still there
  });
});

describe('a JMeter plan with a JWT pre-processor: the same, in both protocols', () => {
  const jmx = (protocol) => {
    const out = path.join(tmp, 'jmx-' + protocol);
    const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert-jmx', '-i', path.join(ROOT, 'tests/fixtures/jwt-plan.jmx'), '-o', out, '--protocol', protocol, '--no-excel'], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('convert-jmx failed: ' + r.stderr);
    return fs.readFileSync(path.join(out, protocol === 'devweb' ? 'main.js' : 'Action.c'), 'utf8');
  };

  test('VuGen: only the token request (the JWT is in its body) saves expires_in and sets the lifetime', () => {
    const a = jmx('web-http');
    expect((a.match(/lre_jwt_expiry\(\);/g) || []).length).toBe(1);
    expect((a.match(/ParamName=_jwt_expires_in/g) || []).length).toBe(1);
    expect(a.indexOf('lre_jwt_expiry();')).toBeLessThan(a.indexOf('T02_Api'));
  });

  test('the JWT is stored under the name the script sets (jwt_token) and the request sends that same one, in both protocols', () => {
    const a = jmx('web-http');
    expect(a).toContain('lre_jwt_claims("_jwt_token", ');
    expect(a).toContain('client_assertion={_jwt_token}');
    const d = jmx('devweb');
    expect(d).toContain('load.global.jwt_token = getJwtTokenFromMap(');
    expect(d).toContain('client_assertion=${load.global.jwt_token}');
    expect(d).not.toContain('args["jwt_token"]');   // it was read as a user argument that nobody sets
    expect(d).not.toContain('CONFIGURATION REQUIRED');
  });

  test('the claims are read from the Groovy script: each claim from the parameter or text the script gave it, in both protocols', () => {
    const a = jmx('web-http');
    for (const line of ['lre_claim_text("aud", "https://{HOST}/oauth/token");', 'lre_claim_param("iss", "CLIENT_ID");', 'lre_claim_param("sub", "CLIENT_ID");',
      'lre_claim_param("scope", "SCOPE");', 'lre_claim_literal("tenant", "acme");', 'lre_claim_number("_expOffset", 600);', 'lre_jwt_claims("_jwt_token", "{KID}", "{PRIVATE_KEY}");']) expect(a).toContain(line);
    expect(a).not.toMatch(/"\{client_id\}"|"\{token_url\}"|"\{signing_kid\}"/);   // the placeholders the old reading made up
    const d = jmx('devweb');
    const map = JSON.parse(/getJwtTokenFromMap\((\{.*?\}), _jwtParams\)/.exec(d)[1]);
    expect(map).toEqual({ output: 'jwt_token', iss: 'CLIENT_ID', sub: 'CLIENT_ID', _audTemplate: 'https://{HOST}/oauth/token', aud: '_jwt_aud', scope: 'SCOPE', literalClaims: { tenant: 'acme' }, kid: 'KID', expOffset: 600, secret: 'PRIVATE_KEY', exactClaims: true });
  });

  test('DevWeb: only the token request keeps its body and sets jwt_expires_at from it', () => {
    const d = jmx('devweb');
    expect((d.match(/let _jwtExpiresIn_/g) || []).length).toBe(1);
    expect((d.match(/"returnBody": true/g) || []).length).toBe(1);
    expect(d.indexOf('_jwtExpiresIn_01')).toBeLessThan(d.indexOf('webResponse_02'));
  });
});
