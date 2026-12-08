'use strict';

/**
 * The lre_ helpers (JWT, DPoP, PKCE) can sign with the OpenSSL library the product already installs, with the built-in JavaScript
 * path as the fallback (option engine 'auto', shared/vugen-codegen.js LRE_NATIVE_PARTS). These tests check the TEXT and the plumbing:
 *
 *   - the default is the built-in text, exactly as before (nothing native in it), for every helper
 *   - 'auto' writes every helper once under its public name, with the built-in code under lrejs_ and the native code under lren_;
 *     every function a part calls is defined by a part that is written with it (checked for each helper alone and for all together)
 *   - the C stays inside what VuGen's interpreter accepted in the mockup: no // comments, no 64-bit types, no FILE, prototypes for
 *     the library functions VuGen's headers do not declare, a 32-bit guard, no token or key printed
 *   - the setting reaches both generators: the converter (settingsOptions -> options.lreEngine) and Script Studio (S.lreEngine)
 *
 * What the native code DOES is proved on the real VuGen engine, with every token and proof verified:
 * regression-tests/tools/engines/lrenative.js (needs VuGen; not run here).
 */

const fs = require('fs');
const path = require('path');
const V = require('../../src/web/public/shared/vugen-codegen.js');
const { settingsOptions } = require('../../src/core/scriptSettings.js');
const WebHttpScriptGenerator = require('../../src/generators/vugen/scriptGenerator.js');
const HostParams = require('../../src/web/public/shared/host-params.js');
const PageResources = require('../../src/web/public/shared/page-resources.js');
global.RequestFilter = require('../../src/web/public/shared/request-filter.js');

const HELPERS = {
  lre_dpop: 'lre_dpop("d", "https://api.example.com/x", "GET", "");',
  lre_jwt: 'lre_jwt("_jwt", "{client_id}", "{aud}", "{scope}", "{kid}", "{private_key}");',
  lre_jwt_every_call: 'lre_jwt_every_call("_jwt", "{client_id}", "{aud}", "{scope}", "{kid}", "{private_key}");',
  lre_jwt_claims: 'lre_claim_param("iss", "client_id");\nlre_jwt_claims("_jwt", "{kid}", "{private_key}");',
  lre_jwt_claims_every_call: 'lre_claim_param("iss", "client_id");\nlre_jwt_claims_every_call("_jwt", "{kid}", "{private_key}");',
  lre_pkce: 'lre_pkce();',
  lre_jwt_expiry: 'lre_jwt_expiry();',
};
const ALL = Object.values(HELPERS).join('\n');
const auto = (code) => V.lreHelpersFor(code, { engine: 'auto' });

// the C text without its string literals and comments, to look at the code itself
const bare = (c) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"(?:[^"\\\n]|\\.)*"/g, '""');

describe('the default is the built-in text, exactly as before', () => {
  test.each(Object.entries(HELPERS))('%s: no option, engine builtin, or anything but auto give the same text with nothing native in it', (name, code) => {
    const base = V.lreHelpersFor(code);
    expect(base).toContain('static int ' + name + '(');
    for (const engine of ['builtin', '', undefined, null, 'AUTO', 'Native', 1, true, {}]) expect(V.lreHelpersFor(code, { engine })).toBe(base);
    expect(V.lreHelpersFor(code, null)).toBe(base);
    expect(V.lreHelpersFor(code, {})).toBe(base);
    expect(base).not.toMatch(/\blren_|\blrejs_|libcrypto/);
  });

  test('a script that calls no helper gets no file, with either engine', () => {
    for (const code of ['', 'web_url("x", LAST);', undefined, null]) {
      expect(V.lreHelpersFor(code)).toBe('');
      expect(auto(code)).toBe('');
    }
  });
});

describe("engine 'auto'", () => {
  test.each(Object.entries(HELPERS))('%s alone: the public name once, built-in code under lrejs_, native code under lren_', (name, code) => {
    const c = auto(code);
    const b = bare(c);
    expect((b.match(new RegExp('^static (?:int|void) ' + name + '\\(', 'gm')) || []).length).toBe(1);
    expect(b).toMatch(/^static int lren_ready\(/m);
    expect(c).toContain('#ifndef _LRE_HELPERS_H');
    expect(c.trim().endsWith('#endif')).toBe(true);
    // the public name never calls itself: it calls the native function or the built-in one
    const lrejs = name.replace('lre_', 'lrejs_');
    if (name !== 'lre_pkce' || true) expect(c).toContain(lrejs + '(');
  });

  const subsets = [...Object.keys(HELPERS).map((k) => [k]), ['lre_dpop', 'lre_jwt', 'lre_pkce'], ['lre_jwt_claims', 'lre_jwt_expiry'], Object.keys(HELPERS)];
  test.each(subsets.map((s) => [s.join(' + '), s]))('every function the text calls is defined in it, none twice: %s', (_n, names) => {
    const c = auto(names.map((n) => HELPERS[n]).join('\n'));
    const b = bare(c);
    const defined = [...b.matchAll(/^static [^\n(]*?\b(l\w+)\(/gm)].map((m) => m[1]);
    expect(defined.filter((d, i) => defined.indexOf(d) !== i)).toEqual([]);
    const protos = new Set([...b.matchAll(/^[A-Za-z][^\n;(]*?\b(\w+)\(([^)]*)\);/gm)].map((m) => m[1]));
    const called = new Set([...b.matchAll(/\b(lre_\w+|lren_\w+|lrejs_\w+)\(/g)].map((m) => m[1]));
    const missing = [...called].filter((n) => !defined.includes(n) && !protos.has(n));
    expect(missing).toEqual([]);
  });

  test('the native code is written only for the helpers a script calls', () => {
    const pkce = auto(HELPERS.lre_pkce);
    expect(pkce).toContain('lren_pkce');
    expect(pkce).not.toMatch(/lren_dpop|lren_jwt\(|lren_sign_ps256|lren_pem_fix|lren_ec_make/);
    const dpop = auto(HELPERS.lre_dpop);
    expect(dpop).toContain('lren_ec_make');
    expect(dpop).not.toMatch(/lren_pem_fix|lren_sign_ps256|lren_pkce/);
  });

  test('the library is looked for before it is loaded, and only a 32-bit script engine uses it', () => {
    const c = auto(HELPERS.lre_jwt);
    expect(c).toMatch(/lren_find\(/);
    expect(c).toContain('sizeof(void *) != 4');
    expect(c).toContain('OPENSSL_version_major() != 3');
    expect(c).toContain('libcrypto-3.dll');
    expect(c).toContain('libcrypto.so.3');
  });

  test('a native failure falls back to the built-in path for the rest of the Vuser', () => {
    for (const [name, code] of Object.entries(HELPERS)) {
      if (name === 'lre_jwt_expiry') continue;     // a plain calculation, no signing
      const c = auto(code);
      expect(c).toContain('lre_native_note(');
      expect(c).toContain('lren_state = -1;');
    }
  });

  test('the claims builder is shared: a claims JWT taken from the builder can still go to the built-in path', () => {
    const c = auto(HELPERS.lre_jwt_claims);
    expect(c).toContain('lrejs_jwt_claims_from_text');
    expect(c).toContain('{_lre_claims_again}');
    expect(c).toMatch(/lre_claims_take\(\)/);
  });
});

describe('the C stays inside what the interpreter accepted', () => {
  const c = auto(ALL);
  const b = bare(c);
  const native = Object.values(V.LRE_NATIVE_PARTS).join('\n');
  const nb = bare(native);

  test('no // comments, no backticks', () => {
    expect(b).not.toMatch(/\/\//);
    expect(native).not.toContain('`');
  });

  test('no 64-bit types, no FILE, no size_t (the script engine is 32-bit; a file handle is a long)', () => {
    expect(nb).not.toMatch(/\blong long\b|\bint64_t\b|\bsize_t\b|\bFILE\b|\buint64_t\b/);
  });

  test('prototypes for what VuGen headers do not declare (without one the interpreter reads the result as int)', () => {
    for (const p of ['char *strstr(', 'char *strchr(', 'double atof(', 'char *strpbrk(', 'char *getenv(']) expect(native).toContain(p);
  });

  test('every OpenSSL function it calls has a prototype', () => {
    const calls = [...nb.matchAll(/\b((?:EVP|BIO|PEM|BN|ECDSA|RAND|OPENSSL|d2i)_\w+)\(/g)].map((m) => m[1]);
    expect(calls.length).toBeGreaterThan(10);
    const declared = new Set([...nb.matchAll(/^(?:[A-Za-z][\w *]*?)\b((?:EVP|BIO|PEM|BN|ECDSA|RAND|OPENSSL|d2i)_\w+)\(/gm)].map((m) => m[1]));
    expect([...new Set(calls)].filter((n) => !declared.has(n))).toEqual([]);
  });

  test('keys, tokens and proofs are never printed or logged', () => {
    expect(native).not.toMatch(/lr_output_message|printf\(\s*"[^"]*%s[^"]*"\s*,\s*(?:lren_b|pem|jwk|json|pl\b)/);
    for (const m of native.matchAll(/lr_(?:error|log)_message\(([^;]*)\);/g)) expect(m[1]).not.toMatch(/lren_b[123]|pem|private_key|token|proof|jwk/i);
  });

  test('every native object it makes is freed or kept on purpose', () => {
    // each ctx / bio / signature made inside a function is freed there; keys live for the Vuser and are replaced with EVP_PKEY_free
    expect((nb.match(/EVP_MD_CTX_new\(/g) || []).length).toBe((nb.match(/EVP_MD_CTX_free\(/g) || []).length);
    expect((nb.match(/BIO_new_mem_buf\(/g) || []).length).toBe((nb.match(/BIO_free\(/g) || []).length);
    expect((nb.match(/d2i_ECDSA_SIG\(/g) || []).length).toBe((nb.match(/ECDSA_SIG_free\(/g) || []).length);
    expect((nb.match(/EVP_PKEY_CTX_new_id\(/g) || []).length).toBe((nb.match(/EVP_PKEY_CTX_free\(/g) || []).length);
    expect(nb).toContain('EVP_PKEY_free(lren_rsa)');
  });
});

describe('the setting reaches both generators', () => {
  test('settingsOptions: only the exact values native and auto turn it on', () => {
    expect(settingsOptions({ lreEngine: 'auto' })).toEqual({ lreEngine: 'auto' });
    expect(settingsOptions({ lreEngine: 'native' })).toEqual({ lreEngine: 'native' });
    for (const v of ['builtin', 'AUTO', ' auto', 'Native', '', null, undefined, 1, true, ['auto'], { a: 1 }]) {
      expect(settingsOptions({ lreEngine: v }).lreEngine).toBeUndefined();
    }
    expect(settingsOptions({})).toEqual({});
    expect(settingsOptions(null)).toEqual({});
  });

  test('the converter: options.lreEngine auto writes the native text, anything else the built-in one', () => {
    const coll = { info: { name: 'x' }, item: [] };
    const gen = (o) => new WebHttpScriptGenerator([], coll, o).generateLreHelpersH(HELPERS.lre_dpop);
    expect(gen({ lreEngine: 'auto' })).toContain('lren_ready');
    for (const o of [{}, { lreEngine: 'builtin' }, { lreEngine: 'AUTO' }, undefined]) expect(gen(o || {})).not.toMatch(/lren_|lrejs_/);
    expect(gen({})).toBe(V.lreHelpersFor(HELPERS.lre_dpop));
  });

  test('Script Studio: S.lreEngine auto writes the native text, unset the built-in one', () => {
    const read = (f) => fs.readFileSync(path.resolve(__dirname, '../../src/web/public', f), 'utf-8');
    // the constants file declares the state object S itself; set the engine on it
    const load = (engine) => {
      const m = new Function('PageResources', 'HostParams', 'VugenCodegen', 'VUGEN_TEMPLATES',
        read('VuGen-Script-Studio-constants.js') + '\n' + read('VuGen-Script-Studio-correlation.js') + '\n' + read('studio-codegen.js') + '\nreturn { genLreHelpersH, S };')(PageResources, HostParams, V, {});
      if (engine !== undefined) m.S.lreEngine = engine;
      return m;
    };
    expect(load('auto').genLreHelpersH(HELPERS.lre_pkce)).toContain('lren_pkce');
    expect(load().genLreHelpersH(HELPERS.lre_pkce)).not.toMatch(/lren_|lrejs_/);
    expect(load('builtin').genLreHelpersH(HELPERS.lre_pkce)).toBe(V.lreHelpersFor(HELPERS.lre_pkce));
    expect(load().genLreHelpersH('web_url("x", LAST);')).toBe('');
  });
});

describe('the real converter, end to end: only lre_helpers.h differs', () => {
  const os = require('os');
  const crypto = require('crypto');
  const BrunoDevWebConverter = require('../../src/tools/collection-converter/index.js');
  jest.setTimeout(60000);

  const SIGN = [
    'eval(postman.getGlobalVariable("jsrsasign-js"));',
    'var header = { "alg": "PS256", "typ": "JWT", "kid": pm.environment.get("signing_kid") };',
    'var now = Math.round(Date.now()/1000);',
    'var payload = { "iss": pm.environment.get("client_id"), "sub": pm.environment.get("client_id"), "aud": pm.environment.get("token_url"), "scope": pm.environment.get("scope"), "iat": now, "exp": now + 300 };',
    'var prvKey = pm.environment.get("secret");',
    'var sJWT = KJUR.jws.JWS.sign("PS256", JSON.stringify(header), JSON.stringify(payload), prvKey);',
    'pm.environment.set("client_assertion", sJWT);',
    'pm.environment.set("dpop_proof", "placeholder");',
  ];
  const hdr = (k, v) => ({ key: k, value: v });
  const url = (raw) => ({ raw, host: [raw.replace(/^https?:\/\//, '').split('/')[0]], path: raw.replace(/^https?:\/\/[^/]+\/?/, '').split('/') });
  const collection = {
    info: { name: 'Native engine', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [
      { name: 'Get token', event: [{ listen: 'prerequest', script: { type: 'text/javascript', exec: SIGN } }, { listen: 'test', script: { type: 'text/javascript', exec: ['var j = pm.response.json();', 'pm.environment.set("access_token", j.access_token);'] } }],
        request: { method: 'POST', header: [hdr('Content-Type', 'application/x-www-form-urlencoded'), hdr('DPoP', '{{dpop_proof}}')], body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_assertion', value: '{{client_assertion}}' }] }, url: url('{{token_url}}') } },
      { name: 'Items', request: { method: 'GET', header: [hdr('Authorization', 'DPoP {{access_token}}'), hdr('DPoP', '{{dpop_proof}}')], url: url('{{base_url}}/api/items') } },
    ],
  };
  const env = { name: 'env', values: Object.entries({ base_url: 'https://api.example.com', token_url: 'https://auth.example.com/token', client_id: 'my-client', scope: 'read', signing_kid: 'kid-1', secret: crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey, access_token: '', dpop_proof: '', client_assertion: '' }).map(([key, value]) => ({ key, value, enabled: true })) };

  let tmp;
  const out = {};
  const files = (dir) => Object.fromEntries(fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lre-native-'));
    fs.writeFileSync(path.join(tmp, 'c.json'), JSON.stringify(collection));
    fs.writeFileSync(path.join(tmp, 'e.json'), JSON.stringify(env));
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      for (const [name, extra] of [['default', {}], ['auto', { lreEngine: 'auto' }], ['native', { lreEngine: 'native' }], ['other', { lreEngine: 'Native' }]]) {
        const outputDir = path.join(tmp, name);
        await new BrunoDevWebConverter({ inputFile: path.join(tmp, 'c.json'), environmentFile: path.join(tmp, 'e.json'), outputDir, protocol: 'web-http', logLevel: 'error', ...extra }).convert();
        out[name] = files(outputDir);
      }
    } finally { log.mockRestore(); }
  });
  afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  test('by default the script is as before: built-in helpers, nothing native', () => {
    expect(out.default['lre_helpers.h']).toMatch(/lre_dpop|lre_jwt/);
    expect(out.default['lre_helpers.h']).not.toMatch(/lren_|lrejs_/);
  });
  test('with lreEngine auto the helper file has the native engine', () => {
    expect(out.auto['lre_helpers.h']).toContain('lren_ready');
    expect(out.auto['lre_helpers.h']).toContain('lrejs_dpop');
    expect(out.auto['lre_helpers.h'].length).toBeGreaterThan(out.default['lre_helpers.h'].length);
  });
  test('with lreEngine native: native helpers only, and no lre-utils file anywhere', () => {
    const h = out.native['lre_helpers.h'];
    expect(h).toContain('lren_ready');
    expect(h).not.toMatch(/lrejs_|web_js_run|lre-utils/);
    expect(Object.keys(out.native)).not.toContain('lre-utils.dat');
    expect(Object.keys(out.auto)).toContain('lre-utils.dat');
    const usr = (o) => o[Object.keys(o).find((k) => k.endsWith('.usr'))];
    expect(usr(out.native)).not.toMatch(/lre-utils/);
    expect(usr(out.auto)).toMatch(/lre-utils\.dat/);
    expect(out.native['ScriptUploadMetadata.xml']).not.toMatch(/lre-utils/);
    expect(out.native['vuser_init.c']).not.toMatch(/SETUP REQUIRED|lre-utils/);
    expect(out.auto['vuser_init.c']).toMatch(/SETUP REQUIRED/);
    // this collection has a plain token request: Native writes it once, as get_token(), and Action keeps every other request
    expect(out.native['globals.h']).toContain('int get_token()');
    expect(out.default['globals.h']).not.toContain('get_token');
    const api = (o) => o['Action.c'].slice(o['Action.c'].indexOf('lr_start_transaction("SC01_02'));
    expect(api(out.native)).toBe(api(out.default));
  });
  test('any other value is the default', () => {
    expect(out.other['lre_helpers.h']).toBe(out.default['lre_helpers.h']);
  });
  test('nothing else changes: Action, vuser_init, globals.h, the settings and the project file are identical', () => {
    const names = Object.keys(out.default).filter((f) => f !== 'lre_helpers.h');
    expect(names).toEqual(expect.arrayContaining(['Action.c', 'vuser_init.c', 'globals.h', 'default.cfg']));
    expect(Object.keys(out.auto).sort()).toEqual(Object.keys(out.default).sort());
    for (const f of names) if (!/\.(usr|xml)$/.test(f) && f !== 'default.cfg') expect([f, out.auto[f]]).toEqual([f, out.default[f]]);
    // the settings and the project file hold the key / a stamp that differs per run only when it is random: compare what they list
    expect(out.auto['default.cfg'].split('\n').filter((l) => !/^\s*(secret|private_key)/i.test(l)).length).toBe(out.default['default.cfg'].split('\n').filter((l) => !/^\s*(secret|private_key)/i.test(l)).length);
    const usr = (o) => o[Object.keys(o).find((k) => k.endsWith('.usr'))].replace(/\r/g, '').split('\n').filter((l) => !/Date|Time|Guid|GUID/i.test(l)).join('\n');
    expect(usr(out.auto)).toBe(usr(out.default));
    expect(out.auto['Action.c']).not.toMatch(/lren_/);
  });
});

describe('native only: the helper text', () => {
  test.each(Object.entries(HELPERS))('%s: native code, no built-in code, one clear error when the library is missing', (name, code) => {
    const h = V.lreHelpersFor(code, { engine: 'native' });
    expect(h).toContain('static int ' + name + '(');
    expect(h).toContain('lren_ready');
    expect(h).toContain('lre_need');
    expect(h).not.toMatch(/lrejs_|web_js_run|lre-utils|createJWT|lre_native_note/);
    expect(bare(h)).not.toMatch(/\/\//);                       // VuGen's interpreter has no line comments
    const code2 = bare(h).replace(/'(?:\\.|[^'\\])'/g, '0');          // without comments, strings and character constants
    expect(code2.split('{').length).toBe(code2.split('}').length);   // braces balance
    expect((h.match(/#ifndef _LRE_HELPERS_H/g) || []).length).toBe(1);
    // every function it defines is defined once
    const defs = h.match(/^static [a-z ]+\**\s*\**(lre[a-z_]*)\(/gm) || [];
    expect(new Set(defs).size).toBe(defs.length);
  });
  test('smaller than the text with the fallback, for a script that uses every helper', () => {
    const all = Object.values(HELPERS).join('\n');
    expect(V.lreHelpersFor(all, { engine: 'native' }).length).toBeLessThan(V.lreHelpersFor(all, { engine: 'auto' }).length);
  });
  test('a script with no helper call gets no file', () => { expect(V.lreHelpersFor('x();', { engine: 'native' })).toBe(''); });
});

describe('native: the renewal time is before the JWT\'s own exp', () => {
  test.each(['native', 'auto'])('%s: signing uses the JWT\'s own life, and expires_in only brings it earlier', (engine) => {
    const h = V.lreHelpersFor(Object.values(HELPERS).join('\n'), { engine });
    expect(h).toContain('lren_set_expiry(lren_renew_after(300))');
    expect(h).toContain('lren_set_expiry(lren_renew_after(expoff))');
    expect(h).not.toContain('lren_set_expiry(540)');
    expect(h).toMatch(/if \(at > 0\.0 && at <= lren_now_ms\(\) \+ \(double\)s \* 1000\.0\) return 0;/);
  });
});

describe('for scripts written by hand: the whole file, lre_key_file and the guide', () => {
  const full = V.lreFullHelpers();
  const guide = fs.readFileSync(path.join(__dirname, '../../src/web/public/downloads/lre-signing-guide.html'), 'utf8');
  const PUBLIC = [...Object.keys(HELPERS), 'lre_key_file', 'lre_token_needed', 'lre_token_save', 'lre_claim_text', 'lre_claim_literal', 'lre_claim_param', 'lre_claim_number'];

  test.each(PUBLIC)('%s is in the file once and in the guide', (name) => {
    expect((full.match(new RegExp('^static (?:int|void) ' + name + '\\(', 'gm')) || []).length).toBe(1);
    expect(guide).toContain(name);
  });

  test('the file is native only: no built-in code, no lre-utils', () => {
    expect(full).not.toMatch(/lrejs_|web_js_run|lre-utils/);
  });

  test.each(Object.keys(HELPERS))('a native script that calls only %s gets the whole file', (name) => {
    expect(V.lreHelpersFor(HELPERS[name], { engine: 'native' })).toBe(full);
  });

  test('a native script that calls no helper gets no file; a built-in script still gets only what it calls', () => {
    expect(V.lreHelpersFor('web_url("x", LAST);', { engine: 'native' })).toBe('');
    expect(V.lreHelpersFor(HELPERS.lre_pkce)).not.toContain('static int lre_dpop(');
  });

  test('the token functions keep their state in parameters (one per Vuser) and capture without stopping the next request', () => {
    const block = full.slice(full.indexOf('static int lre_token_needed('));
    expect(block).not.toMatch(/\bstatic (?:long|char) /);
    expect(block.match(/web_reg_save_param_json\([^;]*"NotFound=Warning"/g)).toHaveLength(2);
    expect(block).toContain('web_get_int_property(HTTP_INFO_RETURN_CODE) != 200');
  });

  test.each([['builtin'], ['auto']])('engine %s: the token functions are defined and say to choose Native', (engine) => {
    const c = V.lreHelpersFor('lre_token_needed(); lre_token_save();', { engine });
    expect((c.match(/^static int lre_token_(needed|save)\(/gm) || []).length).toBe(2);
    expect(c).toContain('lre: the token functions need the Native signing choice');
    expect(V.lreHelpersFor(HELPERS.lre_jwt, { engine })).not.toContain('lre_token_');
  });

  test.each([['builtin'], ['auto']])('engine %s: a call to lre_key_file is defined and says to choose Native', (engine) => {
    const c = V.lreHelpersFor('lre_key_file("k", "a.pem", "");', { engine });
    expect((c.match(/^static int lre_key_file\(/gm) || []).length).toBe(1);
    expect(c).toContain('lre: key files need the Native signing choice');
  });

  test('no call lets OpenSSL ask for a password on the console', () => {
    expect(full).not.toMatch(/PEM_read_bio_PrivateKey\(bio, NULL, NULL, NULL\)/);
  });
});
