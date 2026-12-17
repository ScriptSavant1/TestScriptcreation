/**
 * A VuGen Web HTTP/HTML script with Native signing writes a plain client_credentials token request once, as get_token() in
 * globals.h (called in vuser_init and at the top of Action when it is the first request, else where it was). Anything else keeps the script as it was.
 * On the real engine: regression-tests/tools/engines/lrenative.js --token.
 */
const fs = require('fs'), os = require('os'), path = require('path');
const Converter = require('../../src/tools/collection-converter/index.js');
const ConverterApp = require('../../src/web/public/portal/converter-app.js');

const SIGN = [
  'eval(postman.getGlobalVariable("jsrsasign-js"));',
  'var header = { "alg": "PS256", "typ": "JWT", "kid": pm.environment.get("signing_kid") };',
  'var now = Math.round(Date.now()/1000);',
  'var payload = { "iss": pm.environment.get("client_id"), "sub": pm.environment.get("client_id"), "aud": pm.environment.get("token_url"), "scope": pm.environment.get("scope"), "iat": now, "exp": now + 300 };',
  'pm.environment.set("client_assertion", KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(payload), pm.environment.get("secret")));',
];
const token = (o = {}) => ({
  name: o.name || 'Get token',
  event: [{ listen: 'prerequest', script: { exec: SIGN } },
    { listen: 'test', script: { exec: ['pm.environment.set("' + (o.saveAs || 'access_token') + '", pm.response.json().access_token);'] } }],
  request: { method: 'POST', header: o.header || [{ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }], url: { raw: '{{token_url}}' },
    body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: o.grant || 'client_credentials' }, { key: 'client_assertion', value: '{{client_assertion}}' }] } },
});
const api = (v = 'access_token') => ({ name: 'Accounts', request: { method: 'GET', header: [{ key: 'Authorization', value: 'Bearer {{' + v + '}}' }], url: { raw: '{{base_url}}/accounts' } } });
const ENV = { name: 'e', values: Object.entries({ base_url: 'https://api.example.com', token_url: 'https://iam.example.com/token', client_id: 'c', scope: 'read', signing_kid: 'k', secret: '' }).map(([key, value]) => ({ key, value, enabled: true })) };

let tmp, n = 0, log, warn;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'token-reuse-')); log = console.log; warn = console.warn; console.log = () => {}; console.warn = () => {}; });
afterAll(() => { console.log = log; console.warn = warn; fs.rmSync(tmp, { recursive: true, force: true }); });

async function convert(items, o = {}) {
  const dir = path.join(tmp, 'r' + (++n)); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ info: { name: 'T', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: items }));
  fs.writeFileSync(path.join(dir, 'e.json'), JSON.stringify(ENV));
  const out = path.join(dir, 'out');
  await new Converter({ inputFile: path.join(dir, 'c.json'), environmentFile: path.join(dir, 'e.json'), outputDir: out, protocol: 'web-http', logLevel: 'error', lreEngine: o.engine === undefined ? 'native' : o.engine, ...(o.mode ? { jwtMode: o.mode } : {}) }).convert();
  const f = {};
  for (const name of fs.readdirSync(out)) if (fs.statSync(path.join(out, name)).isFile()) f[name] = fs.readFileSync(path.join(out, name), 'utf8');
  return f;
}

describe('a plain client_credentials token request', () => {
  let f;
  beforeAll(async () => { f = await convert([token(), api()]); });

  test('is written once, as get_token() in globals.h, after the helpers', () => {
    const g = f['globals.h'];
    expect(g.indexOf('#include "lre_helpers.h"')).toBeLessThan(g.indexOf('int get_token()'));
    expect(g).toMatch(/if \(!lre_token_needed\(\)\) return 0;[\s\S]*lre_jwt_every_call\([\s\S]*lr_start_transaction\("SC01_01_GET_TOKEN"\)[\s\S]*web_custom_request\([\s\S]*return lre_token_save\(\);/);
    expect(g).not.toMatch(/lre_jwt_expiry|_jwt_expires_in|ParamName=access_token/);
    expect(f['lre_helpers.h']).toContain('static int lre_token_save(void)');
  });

  test('vuser_init asks last, Action asks first, and the other requests keep their names', () => {
    expect(f['vuser_init.c']).toMatch(/web_set_certificate_ex\([\s\S]*get_token\(\);[^\n]*\n\s*return 0;/);
    expect(f['Action.c']).toMatch(/if \(get_token\(\) != 0\) lr_exit\(LR_EXIT_ITERATION_AND_CONTINUE, LR_FAIL\);\n\n {4}lr_start_transaction\("SC01_02_ACCOUNTS"\)/);
    expect(f['Action.c']).not.toMatch(/GET_TOKEN|lre_jwt|lr_think_time/);
  });

  test('what only the token request uses is still set up', () => {
    for (const name of ['token_url', 'client_id', 'signing_kid']) expect(f['vuser_init.c']).toContain('read_setting("' + name + '")');
    expect(f[Object.keys(f).find((k) => k.endsWith('.usr'))]).toContain('lre_helpers.h=');
  });

  test('the page shows globals.h for the token request and Action.c for the others', () => {
    const files = ['Action.c', 'vuser_init.c', 'globals.h'].map((p) => ({ path: p, text: f[p] }));
    expect(ConverterApp.fileOf(files, { tx: 'SC01_01_GET_TOKEN' }).path).toBe('globals.h');
    expect(ConverterApp.fileOf(files, { tx: 'SC01_02_ACCOUNTS' }).path).toBe('Action.c');
  });
});

test('DPoP: the proof of the token request is made inside get_token()', async () => {
  const dpop = [{ key: 'DPoP', value: '{{dpop_proof}}' }];
  const sign = token({ header: dpop });
  sign.event[0].script.exec = SIGN.concat('pm.environment.set("dpop_proof", "x");');
  const call = api();
  call.request.header = [{ key: 'Authorization', value: 'DPoP {{access_token}}' }, ...dpop];
  const f = await convert([sign, call]);
  expect(f['globals.h']).toMatch(/int get_token\(\)[\s\S]*lre_dpop\("_dpop_proof", "\{token_url\}"[\s\S]*return lre_token_save/);
  expect(f['Action.c']).toContain('lre_dpop(');
});

describe('everything else keeps the script as it was', () => {
  const unchanged = (f) => {
    expect(f['globals.h']).not.toContain('get_token');
    expect(f['vuser_init.c']).not.toContain('get_token');
    expect(f['Action.c']).not.toContain('get_token');
    expect(f['Action.c']).toContain('lre_jwt');
  };
  test.each([
    ['Built-in signing', [token(), api()], { engine: '' }],
    ['the token request alone (a test of the token server)', [token()], {}],
    ['another grant type', [token({ grant: 'authorization_code' }), api()], {}],
    ['two token requests', [token(), token({ name: 'Second token' }), api()], {}],
    ['the token saved under another name', [token({ saveAs: 'bearer' }), api('bearer')], {}],
    ['a value in the token request that changes on each call', [token({ header: [{ key: 'x-request-id', value: '{{$guid}}' }] }), api()], {}],
  ])('%s', async (label, items, o) => { unchanged(await convert(items, o)); });
});

// A registration first (its JWT is the raw body), then the token request with a JWT of its own, then the API calls.
const SIGN_TO = (out) => SIGN.slice(0, 4).concat(['pm.environment.set("' + out + '", KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(payload), pm.environment.get("secret")));']);
const registration = () => ({
  name: 'Registration', event: [{ listen: 'prerequest', script: { exec: SIGN_TO('registration_body') } }],
  request: { method: 'POST', header: [{ key: 'Content-Type', value: 'application/jwt' }], url: { raw: '{{base_url}}/register' }, body: { mode: 'raw', raw: '{{registration_body}}' } },
});
const ownToken = () => ({
  name: 'Access token', event: [{ listen: 'prerequest', script: { exec: SIGN_TO('token_assertion') } },
    { listen: 'test', script: { exec: ['pm.environment.set("access_token", pm.response.json().access_token);'] } }],
  request: { method: 'POST', header: [{ key: 'Content-Type', value: 'application/x-www-form-urlencoded' }], url: { raw: '{{token_url}}' },
    body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion', value: '{{token_assertion}}' }] } },
});

describe('a registration first, then a token request with its own JWT', () => {
  let reuse, every;
  beforeAll(async () => {
    reuse = await convert([registration(), ownToken(), api()]);
    every = await convert([registration(), ownToken(), api()], { mode: 'every' });
  });

  test('reuse (the default): get_token() is called at the token request\'s own place, after the registration', () => {
    const a = reuse['Action.c'];
    expect(reuse['globals.h']).toMatch(/int get_token\(\)[\s\S]*lr_start_transaction\("SC01_02_ACCESS_TOKEN"\)[\s\S]*lre_jwt_every_call\("_token_assertion"[\s\S]*return lre_token_save\(\);/);
    expect(a.indexOf('SC01_01_REGISTRATION')).toBeLessThan(a.indexOf('get_token()'));
    expect(a.indexOf('get_token()')).toBeLessThan(a.indexOf('SC01_03_ACCOUNTS'));
    expect(reuse['vuser_init.c']).not.toContain('get_token');
    expect(a).not.toMatch(/ACCESS_TOKEN|_token_assertion/);
  });

  test('the registration keeps its own JWT and no longer reads expires_in', () => {
    const a = reuse['Action.c'];
    expect(a).toContain('lre_jwt("_registration_body"');
    expect(a).toContain('Body={_registration_body}');
    expect(a).not.toMatch(/expires_in|lre_jwt_expiry/);
    expect(reuse['globals.h']).not.toMatch(/_jwt_expires_in|lre_jwt_expiry/);
  });

  test('every iteration: no get_token(), the token request is in Action with a JWT signed on every call', () => {
    for (const k of ['globals.h', 'vuser_init.c']) expect(every[k]).not.toContain('get_token');
    const a = every['Action.c'];
    expect(a).not.toContain('get_token');
    expect(a).toMatch(/lre_jwt_every_call\("_token_assertion"[\s\S]*ParamName=access_token[\s\S]*web_custom_request\("Access_token"/);
  });
});

test('the token request after another request that needs no token is written as get_token() at its place', async () => {
  const f = await convert([registration(), ownToken()]);
  expect(f['Action.c']).toContain('get_token()');
});

describe('every iteration (admin testing) with the token request first and the primary JWT', () => {
  test('signs the JWT on every call and never calls get_token()', async () => {
    const f = await convert([token(), api()], { mode: 'every' });
    for (const k of ['globals.h', 'vuser_init.c', 'Action.c']) expect(f[k]).not.toContain('get_token');
    expect(f['Action.c']).toMatch(/lre_jwt_every_call\([\s\S]*web_custom_request\("Get_token"/);
    expect(f['Action.c']).not.toMatch(/lre_jwt\(|lre_jwt_expiry/);
  });
});

test('a token request with Built-in signing still reads expires_in; a request that is not a token request does not', async () => {
  const f = await convert([token(), api()], { engine: '' });
  expect(f['Action.c']).toMatch(/_jwt_expires_in[\s\S]*lre_jwt_expiry\(\);/);
  const g = await convert([registration(), ownToken(), api()], { engine: '' });
  expect(g['Action.c']).not.toMatch(/_jwt_expires_in/);
});

describe('DevWeb: a registration first, then a token request with its own JWT', () => {
  const dev = async (items, mode) => {
    const dir = path.join(tmp, 'dw' + (++n)); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ info: { name: 'T', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: items }));
    fs.writeFileSync(path.join(dir, 'e.json'), JSON.stringify(ENV));
    const out = path.join(dir, 'out');
    await new Converter({ inputFile: path.join(dir, 'c.json'), environmentFile: path.join(dir, 'e.json'), outputDir: out, protocol: 'devweb', logLevel: 'error', ...(mode ? { jwtMode: mode } : {}) }).convert();
    return fs.readFileSync(path.join(out, 'main.js'), 'utf8');
  };
  test('reuse (the default): only the token request is guarded, and its JWT is a fresh one that is not kept', async () => {
    const m = await dev([registration(), ownToken(), api()]);
    const guard = m.indexOf('if (!load.global.access_token || Date.now() >= (load.global._access_token_expires_at || 0)) {');
    expect(guard).toBeGreaterThan(m.indexOf('TS01.stop'));
    expect(guard).toBeLessThan(m.indexOf('TS03.start'));
    expect(m.indexOf('TS02.start')).toBeGreaterThan(guard);
    expect(m).toMatch(/getJwtToken\(_jwtParams_token_assertion, \{[^}]*\}, true\)/);
    expect(m).not.toMatch(/_jwtExpiresIn_|jwt_expires_at = Math\.min/);
  });
  test('one JWT in the collection: a new one is signed inside the check that fetches a new token (BUG-206)', async () => {
    const m = await dev([token(), api()]);
    const guard = m.slice(m.indexOf('if (!load.global.access_token ||'), m.indexOf('TS01.start()'));
    expect(guard).toMatch(/load\.global\.\w+ = getJwtToken\(_jwtParams, \{[^\n]*\}, true\);/);
  });
  test('every iteration: no guard', async () => {
    const m = await dev([registration(), ownToken(), api()], 'every');
    expect(m).not.toContain('_access_token_expires_at');
  });
  test('a collection without a token request of this kind is written as before', async () => {
    const m = await dev([registration(), api()]);
    expect(m).not.toContain('_access_token_expires_at');
  });
});
