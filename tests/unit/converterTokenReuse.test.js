/**
 * A VuGen Web HTTP/HTML script with Native signing writes a plain client_credentials token request once, as get_token() in
 * globals.h (called in vuser_init and at the top of Action). Anything else keeps the script as it was.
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
  await new Converter({ inputFile: path.join(dir, 'c.json'), environmentFile: path.join(dir, 'e.json'), outputDir: out, protocol: 'web-http', logLevel: 'error', lreEngine: o.engine === undefined ? 'native' : o.engine }).convert();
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
    ['the token request after another request', [api(), token()], {}],
    ['another grant type', [token({ grant: 'authorization_code' }), api()], {}],
    ['two token requests', [token(), token({ name: 'Second token' }), api()], {}],
    ['the token saved under another name', [token({ saveAs: 'bearer' }), api('bearer')], {}],
    ['a value in the token request that changes on each call', [token({ header: [{ key: 'x-request-id', value: '{{$guid}}' }] }), api()], {}],
  ])('%s', async (label, items, o) => { unchanged(await convert(items, o)); });
});
