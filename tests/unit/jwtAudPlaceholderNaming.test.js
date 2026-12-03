'use strict';

/**
 * Regression test — reported by the user running a real DevWeb-generated
 * script: the JWT token endpoint returned "invalid_client — Invalid JWT
 * token" because the `aud` claim came out as "https:///as/token.oauth2"
 * (empty host). Root cause: `_audTemplate` placeholders are built from
 * whatever literal string the ORIGINAL script passed to its getter call
 * (e.g. postman.getEnvironmentVariable("iam-host")) — unrestricted, can
 * contain hyphens, dots, anything. The DevWeb generator's placeholder
 * resolution used `/\{(\w+)\}/g`, and `\w` does NOT match a hyphen, so
 * "{iam-host}" was never replaced at all and silently resolved to ''
 * via the `|| ''` fallback.
 *
 * VuGen had the analogous risk via a different mechanism: it built
 * `lr_save_string(lr_eval_string("https://{iam-host}/as/token.oauth2"),
 * "_jwt_aud")`, relying on LoadRunner's OWN native `{name}` parameter
 * substitution rather than JS. Rather than depend on lr_eval_string's
 * exact character-set behavior for parameter names (unverifiable without
 * a real VuGen install), the fix routes this through the SAME JS-based
 * mechanism every other claim already uses: LR.getParam() inside a
 * web_js_run Code= expression, which takes a plain string with no
 * character restriction at all.
 *
 * Covers three name shapes per the reported scenario's exact failure
 * mode: a hyphen (iam-host — the actual reported case), a dot
 * (api.host), and a plain name (token_url, the case that already worked)
 * to guard against a regression in the common case while fixing the rare one.
 */

const AdvancedScriptGenerator = require('../../src/generators/devweb/scriptGenerator.js');
const WebHttpScriptGenerator = require('../../src/generators/vugen/scriptGenerator.js');

describe('DevWeb — aud placeholder resolution handles any variable-name shape', () => {
  function makeGenerator(jwtClaimMap) {
    const g = new AdvancedScriptGenerator([], { info: { name: 'AudNamingTest' } }, {});
    g.hasJwt = true;
    g.jwtClaimMap = jwtClaimMap;
    return g;
  }

  test.each([
    ['hyphenated name (the actual reported bug)', 'iam-host', 'https://{iam-host}/as/token.oauth2'],
    ['dotted name', 'api.host', 'https://{api.host}/as/token.oauth2'],
    ['plain underscore name (already worked — must not regress)', 'token_url', 'https://{token_url}/as/token.oauth2'],
  ])('%s: generated code actually substitutes the param value, not left as a literal placeholder', (_label, paramName, template) => {
    const cm = { iss: 'client_id', output: 'jwt_token', _audTemplate: template, aud: '_jwt_aud' };
    const g = makeGenerator(cm);
    const code = g.generateInitialize();

    // Execute the generated code for real against a fake `load` global —
    // the strongest proof the placeholder actually resolves at runtime,
    // not just a string-match on the source.
    const fakeParams = { [paramName]: 'auth.example.com' };
    const fakeLoad = {
      params: fakeParams,
      config: { user: { args: {} } },
      global: {},
      initialize: (_name, fn) => fn(),
    };
    let capturedClaimMapJson = null;
    let capturedParams = null;
    const fakeGetJwtTokenFromMap = (claimMapJson, params) => {
      capturedClaimMapJson = claimMapJson;
      capturedParams = params;
      return 'fake.jwt.token';
    };
    const fakeGetJwtToken = (params, claimMapJson) => {
      capturedParams = params;
      capturedClaimMapJson = claimMapJson;
      return 'fake.jwt.token';
    };

    const fn = new Function(
      'load',
      'getJwtTokenFromMap',
      'getJwtToken',
      `return (async () => { ${code} })();`,
    );
    return fn(fakeLoad, fakeGetJwtTokenFromMap, fakeGetJwtToken).then(() => {
      expect(capturedParams['_jwt_aud']).toBe('https://auth.example.com/as/token.oauth2');
      expect(capturedParams['_jwt_aud']).not.toContain('{');
      expect(capturedParams['_jwt_aud']).not.toBe('https:///as/token.oauth2');
    });
  });
});

// VuGen: the aud text goes to the lre_jwt helper, which reads {name} with lr_eval_string. That works for hyphens, dots and every other
// character tried in the real VuGen engine (hyphen, dot, space, colon, slash, non-ASCII, digit first, dollar sign). Here the call the
// generator wrote is carried out: the helpers compiled with gcc, the JavaScript run on the real library, the token's aud read back.
const { hasGcc, buildHarness, Vuser, runLreLines } = require('./helpers/lreCHarness.js');
const nodeCrypto = require('crypto');

(hasGcc ? describe : describe.skip)('VuGen — aud placeholder resolution handles any variable-name shape', () => {
  let harness;
  const users = [];
  beforeAll(() => { harness = buildHarness(); });
  afterAll(() => { if (harness) harness.dispose(); });
  afterEach(async () => { for (const u of users.splice(0)) { u.close(); await u.exited; } });

  function makeGenerator(jwtClaimMap) {
    const g = new WebHttpScriptGenerator([], { info: { name: 'AudNamingTest' } }, {});
    g.hasJwt = true;
    g.jwtClaimMap = jwtClaimMap;
    g.mtlsCertFiles = [];
    g.hasDpop = false;
    g.parameters = new Map();
    g.jsr223ModuleVars = new Set();
    // a script with a setup request: it runs in vuser_init and may send the token, so the first token is made there (otherwise the first call is in Action)
    g.options = { setupRequests: [{}] };
    g.generateWebFunction = () => '';
    return g;
  }
  const rsa = nodeCrypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });

  test.each([
    ['hyphenated name (the actual reported bug)', 'iam-host', 'https://{iam-host}/as/token.oauth2'],
    ['dotted name', 'api.host', 'https://{api.host}/as/token.oauth2'],
    ['plain underscore name (already worked — must not regress)', 'token_url', 'https://{token_url}/as/token.oauth2'],
    ['name with a space', 'iam host', 'https://{iam host}/as/token.oauth2'],
  ])('%s: the aud text is written with its {param} and the token carries the parameter value', async (_label, paramName, template) => {
    const cm = { iss: 'client_id', output: 'jwt_token', _audTemplate: template, aud: '_jwt_aud', kid: 'signing_kid', secret: 'private_key' };
    const g = makeGenerator(cm);
    const code = g.generateVuserInitC();
    expect(code).toContain('lre_jwt("_jwt_token", "{client_id}", "' + template + '", "{scope}", "{signing_kid}", "{private_key}");');
    expect(code).not.toMatch(/web_js_run|LR\.setParam|lr_eval_string\("https/);

    const vu = new Vuser(harness.exe);
    users.push(vu);
    await vu.set('private_key', rsa.privateKey);
    await vu.set('client_id', 'client-1'); await vu.set('scope', 'accounts'); await vu.set('signing_kid', 'kid-1');
    await vu.set(paramName, 'auth.example.com');
    const done = await runLreLines(vu, code);
    expect(done.map((d) => d.ret)).toEqual([0]);
    const token = await vu.get('_jwt_token');
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
    expect(payload.aud).toBe('https://auth.example.com/as/token.oauth2');
    expect(payload.aud).not.toContain('{');
    expect(payload.aud).not.toBe('https:///as/token.oauth2');
  });
});
