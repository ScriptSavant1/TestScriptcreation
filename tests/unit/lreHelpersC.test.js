'use strict';

/**
 * The lre_ helpers (C, in shared/vugen-codegen.js as LRE_HELPERS_C) for JWT, DPoP and PKCE. Nothing in the generators
 * uses them yet (design: Docs/technical/LRE-HELPERS-DESIGN.md, step C1). These tests do three things:
 *
 *   1. read the C text and the lines the writers make (always run)
 *   2. compile the C text with gcc, and run the helpers against a stand-in for VuGen's C functions; the calls the
 *      helpers make to web_js_run are carried out by Node on the REAL lre-utils.js, in one JavaScript engine that is
 *      emptied at every new iteration, exactly as VuGen does, with the parameters kept between iterations. What comes
 *      out (tokens, proofs) is verified with Node's own crypto. (Needs gcc; skipped when there is none.)
 *   3. compare the claim builder with JSON.stringify for many odd values
 *
 * The real VuGen engine runs the same helpers in step C2 (regression-tests/tools/engines/lrebaseline.js).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

jest.setTimeout(120000);

const V = require('../../src/web/public/shared/vugen-codegen.js');
const LIB = fs.readFileSync(path.resolve(__dirname, '../../lre-utils.js'), 'utf8');
const { hasGcc, hex, unhex, buildHarness, Vuser } = require('./helpers/lreCHarness.js');

/* ------------------------------------------------------------------------------------------------------------ */
describe('the C text and the lines the writers make', () => {
  const C = V.LRE_HELPERS_C;

  test('has every helper', () => {
    for (const name of ['lre_dpop', 'lre_jwt', 'lre_jwt_every_call', 'lre_jwt_claims', 'lre_jwt_claims_every_call', 'lre_claim_text', 'lre_claim_literal', 'lre_claim_param', 'lre_claim_number', 'lre_pkce']) {
      expect(C).toMatch(new RegExp('static (int|void) ' + name + '\\('));
    }
  });

  test('every Code= string is one expression ending in ; with no // and no {param} in it', () => {
    const codes = [...C.matchAll(/"Code=((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(8);
    for (const c of codes) {
      expect(c).not.toContain('//');
      expect(c).toMatch(/;$/);
      expect(c).not.toMatch(/\{[A-Za-z_]/);
    }
  });

  test('the library is loaded with the file name the scripts have always used', () => {
    expect(C).toContain('"File=lre-utils.js", ENDITEM');
    expect(C).not.toContain('lre-utils.dat"');
  });

  test('no setting and no parameter for the owner to learn: only _lre_ scratch parameters, and the ones lre-utils.js already uses', () => {
    const used = new Set([...C.matchAll(/LR\.getParam\('([^']+)'\)/g)].map((m) => m[1]));
    for (const p of used) expect(['_lre_a1', '_lre_a2', '_lre_a3', '_lre_a4', '_lre_key', '_lre_outname', '_lre_claims', '_jwt_expires_in', '_jwt_expires_at', 'dpop_jwk']).toContain(p);
    expect(C).not.toMatch(/jwt_reuse|per_iteration|lr_get_attrib/);
  });

  test('the primary JWT keeps the existing renewal parameter and rule: it calls refreshJWT / refreshJWTFromMap, which use _jwt_expires_at', () => {
    expect(C).toContain('refreshJWT(');
    expect(C).toContain('refreshJWTFromMap(');
    // the signing helpers never write it: lre-utils.js does; only the lifetime helper sets it, from the response, at most nine minutes ahead
    const lifetime = C.indexOf('/* ---- JWT lifetime from the response');
    expect(lifetime).toBeGreaterThan(0);
    expect(C.slice(0, lifetime)).not.toContain('_jwt_expires_at"');
    expect(C.slice(lifetime)).toContain('"ResultParam=_jwt_expires_at"');
    expect(C.slice(lifetime)).toContain("Math.min(parseInt(LR.getParam('_jwt_expires_in'), 10), 540) * 1000");
  });

  test('the call writers', () => {
    expect(V.lreDpopCall('_dpop_proof', 'https://{Api_Server}/oauth/token', 'POST', '')).toBe('    lre_dpop("_dpop_proof", "https://{Api_Server}/oauth/token", "POST", "");\n');
    expect(V.lreDpopCall('_p', '{u}', 'GET', '{access_token}', '\t')).toBe('\tlre_dpop("_p", "{u}", "GET", "{access_token}");\n');
    expect(V.lreJwtCall('_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}')).toBe('    lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");\n');
    expect(V.lrePkceCall()).toBe('    lre_pkce();\n');
    expect(V.lreJwtCall('_r', '{client_id}', '{aud}', '{scope}', '{kid}', '{key}', '\t', true)).toBe('\tlre_jwt_every_call("_r", "{client_id}", "{aud}", "{scope}", "{kid}", "{key}");\n');
    expect(V.lreClaimsCalls([{ name: 'note', literal: 'a {b} c' }], '_t', 'k', 'key', false)).toBe('    lre_claim_literal("note", "a {b} c");\n    lre_jwt_claims("_t", "k", "key");\n');
    expect(V.lreClaimsCalls([{ name: 'iss', param: 'client_id' }, { name: 'aud', text: 'https://{iam-host}/as/token.oauth2' }, { name: '_expOffset', number: 600 }], '_jwt_token', '{signing_kid}', '{private_key}', false)).toBe(
      '    lre_claim_param("iss", "client_id");\n    lre_claim_text("aud", "https://{iam-host}/as/token.oauth2");\n    lre_claim_number("_expOffset", 600);\n    lre_jwt_claims("_jwt_token", "{signing_kid}", "{private_key}");\n');
    expect(V.lreClaimsCalls([], '_t', 'k', 'key', true)).toBe('    lre_jwt_claims_every_call("_t", "k", "key");\n');
  });

  test('a quote in an argument is escaped for C; a backslash cannot be passed, so the writer says so with null', () => {
    expect(V.lreDpopCall('o', 'https://a/"x"', 'GET', '')).toContain('"https://a/\\"x\\""');
    expect(V.lreDpopCall('o', 'a\\b', 'GET', '')).toBeNull();
    expect(V.lreJwtCall('o', 'a', 'b', 'c\\d', 'k', 'key')).toBeNull();
    expect(V.lreClaimsCalls([{ name: 'a', text: 'x\\y' }], 'o', 'k', 'key')).toBeNull();
    // a literal is never read as {params}, so a backslash in it is fine (it is written as C escapes)
    expect(V.lreClaimsCalls([{ name: 'a', literal: 'x\\y' }], 'o', 'k', 'key')).toContain('lre_claim_literal("a", "x\\\\y");');
    expect(V.lreClaimsCalls([{ name: 'a\\b', param: 'p' }], 'o', 'k', 'key')).toBeNull();
  });

  test('a number claim must be a whole number', () => {
    for (const n of [1.5, NaN, Infinity, '600']) expect(V.lreClaimsCalls([{ name: 'n', number: n }], 'o', 'k', 'key')).toBeNull();
    expect(V.lreClaimsCalls([{ name: 'n', number: -5 }], 'o', 'k', 'key')).toContain('lre_claim_number("n", -5);');
  });
});

/* ------------------------------------------------------------------------------------------------------------ */


(hasGcc ? describe : describe.skip)('the helpers compiled with gcc, the JavaScript run by Node on the real lre-utils.js', () => {
  let harness;
  const everyVuser = [];
  beforeAll(() => { harness = buildHarness(); });
  afterAll(() => { if (harness) harness.dispose(); });
  const makeVuser = (opts) => { const v = new Vuser(harness.exe, opts); everyVuser.push(v); return v; };

  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const seg = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  const verifyEs = (proof) => {
    const [h, p, s] = proof.split('.');
    return crypto.verify('sha256', Buffer.from(h + '.' + p), { key: crypto.createPublicKey({ key: seg(h).jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  };
  const verifyPs = (token) => {
    const [h, p, s] = token.split('.');
    const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end();
    return v.verify({ key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(s, 'base64url'));
  };
  let vu;
  const fresh = async (opts) => { vu = makeVuser(opts); await vu.set('private_key', rsa.privateKey); await vu.set('client_id', 'my-client'); await vu.set('token_url', 'https://auth.example.com/token'); await vu.set('scope', 'accounts'); await vu.set('signing_kid', 'kid-1'); return vu; };
  afterEach(async () => { for (const v of everyVuser.splice(0)) { v.close(); await v.exited; } });

  describe('DPoP', () => {
    test('a proof for a URL with {params}, a query and a fragment: the query and fragment are cut, the method is upper-case, ath is the token hash, the signature verifies', async () => {
      await fresh();
      await vu.set('Api_Server', 'api.example.com');
      await vu.set('access_token', 'tok.en/with+chars=');
      const r = await vu.cmd('DPOP', '_dpop_proof', 'https://{Api_Server}/orders?id=1&x=2#top', 'get', '{access_token}');
      expect(r.ret).toBe(0);
      const proof = await vu.get('_dpop_proof');
      expect(verifyEs(proof)).toBe(true);
      const p = seg(proof.split('.')[1]);
      expect(p.htu).toBe('https://api.example.com/orders');
      expect(p.htm).toBe('GET');
      expect(p.ath).toBe(crypto.createHash('sha256').update('tok.en/with+chars=').digest('base64url'));
    });

    test('no token: no ath (the token request itself)', async () => {
      await fresh();
      expect((await vu.cmd('DPOP', '_p', 'https://a.example/token', 'POST', '')).ret).toBe(0);
      expect(seg((await vu.get('_p')).split('.')[1]).ath).toBeUndefined();
    });

    test('the library is loaded once per iteration, on first use, and the key started once', async () => {
      await fresh();
      const first = await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      expect(first.calls.map((c) => (c.src ? 'load' : /initDpopKey/.test(c.code) ? 'key' : /generateDpopProof/.test(c.code) ? 'proof' : 'check'))).toEqual(['check', 'load', 'key', 'proof']);
      const second = await vu.cmd('DPOP', '_b', 'https://a.example/2', 'GET', '');
      expect(second.calls.map((c) => (c.src ? 'load' : /generateDpopProof/.test(c.code) ? 'proof' : 'check'))).toEqual(['check', 'proof']);
      expect(seg((await vu.get('_a')).split('.')[0]).jwk).toEqual(seg((await vu.get('_b')).split('.')[0]).jwk);
    });

    test('as the generated scripts always did: one key in an iteration (initDpopKey once, a proof for every request); a new iteration starts again and makes a new key', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const jwk1 = seg((await vu.get('_a')).split('.')[0]).jwk;
      for (let i = 0; i < 2; i++) {
        vu.newIteration();
        const r = await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
        expect(r.ret).toBe(0);
        expect(r.calls.filter((c) => c.src).length).toBe(1);                     // the library is loaded again, the key started again
        expect(seg((await vu.get('_a')).split('.')[0]).jwk).not.toEqual(jwk1);   // a new key, as before
        expect(verifyEs(await vu.get('_a'))).toBe(true);
      }
    });

    test('a key the script supplies in dpop_jwk is used in every iteration, as before', async () => {
      await fresh();
      const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
      await vu.set('dpop_jwk', JSON.stringify(kp.privateKey.export({ format: 'jwk' })));
      const xs = new Set();
      for (let i = 0; i < 3; i++) {
        vu.newIteration();
        expect((await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '')).ret).toBe(0);
        xs.add(seg((await vu.get('_a')).split('.')[0]).jwk.x);
      }
      expect(xs.size).toBe(1);
      expect([...xs][0]).toBe(kp.publicKey.export({ format: 'jwk' }).x);
    });

    test('two Vusers have two keys', async () => {
      const a = await fresh();
      await a.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const keyA = seg((await a.get('_a')).split('.')[0]).jwk.x;
      a.close();
      const b = await fresh();
      await b.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      expect(seg((await b.get('_a')).split('.')[0]).jwk.x).not.toBe(keyA);
    });

    test('DPoP and JWT in one iteration load the library once', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(0);
      expect(r.calls.filter((c) => c.src).length).toBe(0);
      const r2 = await vu.cmd('DPOP', '_b', 'https://a.example/2', 'GET', '');
      expect(r2.calls.filter((c) => c.src).length).toBe(0);
    });
  });

  describe('JWT, standard claims', () => {
    test('a token with the claims from the parameters; verified; the key is named as {private_key} or as private_key', async () => {
      await fresh();
      for (const keyRef of ['{private_key}', 'private_key']) {
        await vu.set('_jwt_expires_at', '0');
        const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', keyRef);
        expect(r.ret).toBe(0);
        const t = await vu.get('_jwt_token');
        expect(verifyPs(t)).toBe(true);
        expect(seg(t.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWT', kid: 'kid-1' });
        expect(seg(t.split('.')[1])).toMatchObject({ iss: 'my-client', sub: 'my-client', aud: 'https://auth.example.com/token', scope: 'accounts' });
      }
    });

    test('the existing rule: renewed when _jwt_expires_at has passed (before the JWT\'s own exp), the library sets it; the same token until then, also in the next iteration', async () => {
      await fresh();
      const args = ['JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}'];
      await vu.cmd(...args);
      const t1 = await vu.get('_jwt_token');
      const exp = Number(await vu.get('_jwt_expires_at'));
      expect(exp - Date.now()).toBeGreaterThan(260 * 1000);
      expect(exp - Date.now()).toBeLessThanOrEqual(270 * 1000);
      await vu.cmd(...args);
      expect(await vu.get('_jwt_token')).toBe(t1);
      vu.newIteration();
      await vu.cmd(...args);
      expect(await vu.get('_jwt_token')).toBe(t1);
      await vu.set('_jwt_expires_at', '0');
      await vu.cmd(...args);
      const t2 = await vu.get('_jwt_token');
      expect(t2).not.toBe(t1);
      expect(verifyPs(t2)).toBe(true);
    });

    test('to sign on every call (a JWT speed test) the script saves 0 in _jwt_expires_at before the call: nothing else is needed', async () => {
      await fresh();
      const seen = new Set();
      for (let i = 0; i < 4; i++) {
        await vu.set('_jwt_expires_at', '0');
        expect((await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}')).ret).toBe(0);
        seen.add(await vu.get('_jwt_token'));
      }
      expect(seen.size).toBe(4);
    });

    test('a different output parameter keeps its own token', async () => {
      await fresh();
      await vu.cmd('JWT', '_jwt_a', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_a')).toMatch(/^eyJ/);
      expect(await vu.get('_jwt_token')).toBe('');
    });
  });

  describe('JWT, any claims', () => {
    const buildClaims = async (pairs) => {
      await vu.cmd('CR');
      for (const [kind, name, value] of pairs) await vu.cmd(kind, name, String(value));
    };

    test('text, parameter and number claims, a concatenated aud, a hyphenated name, _typ and _expOffset: what createJWTFromMap makes', async () => {
      await fresh();
      await vu.set('iam-host', 'auth.example.com');
      await buildClaims([['CP', 'iss', 'client_id'], ['CP', 'sub', 'client_id'], ['CT', 'aud', 'https://{iam-host}/as/token.oauth2'], ['CT', 'custom-intent-id', 'consentid'], ['CT', '_typ', 'JWS'], ['CN', '_expOffset', 600]]);
      const r = await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(0);
      const t = await vu.get('_jwt_token');
      expect(verifyPs(t)).toBe(true);
      expect(seg(t.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWS', kid: 'kid-1' });
      const p = seg(t.split('.')[1]);
      expect(p).toMatchObject({ iss: 'my-client', sub: 'my-client', aud: 'https://auth.example.com/as/token.oauth2', 'custom-intent-id': 'consentid' });
      expect(p.exp - p.iat).toBe(600);
      expect(Object.keys(p)).not.toContain('_typ');
    });

    test('the primary one is renewed by the same _jwt_expires_at rule; the every-call one is not, and leaves _jwt_expires_at alone', async () => {
      await fresh();
      await buildClaims([['CP', 'iss', 'client_id']]);
      await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      const t1 = await vu.get('_jwt_token');
      const exp1 = await vu.get('_jwt_expires_at');
      await buildClaims([['CP', 'iss', 'client_id']]);
      await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_token')).toBe(t1);
      const tokens = new Set();
      for (let i = 0; i < 3; i++) {
        await buildClaims([['CP', 'iss', 'client_id']]);
        expect((await vu.cmd('CJE', '_jwt_req', '{signing_kid}', '{private_key}')).ret).toBe(0);
        tokens.add(await vu.get('_jwt_req'));
      }
      expect(tokens.size).toBe(3);
      expect(await vu.get('_jwt_expires_at')).toBe(exp1);
      expect(await vu.get('_jwt_token')).toBe(t1);
    });

    test('values with quotes, backslashes, new lines, tabs and non-ASCII letters arrive in the token exactly', async () => {
      await fresh();
      const odd = 'say "hi" \\ back\nline\ttab ü 中 end';
      await vu.set('odd', odd);
      await buildClaims([['CP', 'note', 'odd'], ['CT', 'a"b\\c', 'x"y']]);
      expect((await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}')).ret).toBe(0);
      const p = seg((await vu.get('_jwt_token')).split('.')[1]);
      expect(p.note).toBe(odd);
      expect(p['a"b\\c']).toBe('x"y');
    });

    test('the builder starts empty after each use, so claims never leak into the next token', async () => {
      await fresh();
      await buildClaims([['CT', 'first', '1']]);
      await vu.cmd('CJE', '_t1', '{signing_kid}', '{private_key}');
      await buildClaims([['CT', 'second', '2']]);
      await vu.cmd('CJE', '_t2', '{signing_kid}', '{private_key}');
      const p = seg((await vu.get('_t2')).split('.')[1]);
      expect(p.second).toBe('2');
      expect(p.first).toBeUndefined();
    });
  });

  describe('the claim builder against JSON.stringify', () => {
    const expectedJson = (pairs) => '{' + pairs.map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',') + '}';

    test('200 random names and values (control characters, quotes, backslashes, braces, non-ASCII), as text and as parameter', async () => {
      vu = makeVuser();
      const alphabet = ['a', 'Z', '0', ' ', '"', '\\', '/', '\n', '\r', '\t', '\b', '\f', '\u0001', '\u001f', '\u007f', '{', '}', '[', ']', ',', ':', 'é', 'ü', '中', '€', '😀'];
      const rnd = (n) => Array.from({ length: n }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
      for (let i = 0; i < 200; i++) {
        const k = 1 + Math.floor(Math.random() * 4);
        const pairs = [];
        await vu.cmd('CR');
        for (let j = 0; j < k; j++) {
          const name = rnd(1 + Math.floor(Math.random() * 6)), value = rnd(Math.floor(Math.random() * 40));
          pairs.push([name, value]);
          await vu.set('p' + j, value);
          // a text goes through lr_eval_string, which drops a backslash and replaces {known}: so the text claims use values without those
          if (j % 2 === 0) await vu.cmd('CP', name, 'p' + j);
          else { await vu.cmd('CT', name, value.replace(/\\/g, '').replace(/\{[^{}]*\}/g, '')); pairs[j][1] = value.replace(/\\/g, '').replace(/\{[^{}]*\}/g, ''); }
        }
        const out = await vu.cmd('CTAKE');
        expect(out.json).toBe(expectedJson(pairs));
        expect(JSON.parse(out.json)).toBeTruthy();
      }
    });

    test('numbers: zero, negative, large', async () => {
      vu = makeVuser();
      await vu.cmd('CR');
      await vu.cmd('CN', 'a', '0'); await vu.cmd('CN', 'b', '-7'); await vu.cmd('CN', 'c', '2147483647');
      expect((await vu.cmd('CTAKE')).json).toBe('{"a":0,"b":-7,"c":2147483647}');
    });

    test('no claims at all is {}', async () => {
      vu = makeVuser();
      expect((await vu.cmd('CTAKE')).json).toBe('{}');
    });

    test('the buffer: a value that just fits works, one more character is refused, and the builder is usable again afterwards', async () => {
      vu = makeVuser();
      const room = 8192 - 2 /* braces */ - 2 /* quotes of the value */ - 6 /* "n": */ - 2 /* spare */;
      let fit = null;
      for (let n = room + 10; n > 0; n--) {
        await vu.cmd('CR');
        await vu.cmd('CT', 'n', 'x'.repeat(n));
        const j = (await vu.cmd('CTAKE')).json;
        if (j !== null) { fit = n; break; }
      }
      expect(fit).toBeGreaterThan(8000);
      await vu.cmd('CR'); await vu.cmd('CT', 'n', 'x'.repeat(fit + 1));
      expect((await vu.cmd('CTAKE')).json).toBeNull();
      await vu.cmd('CT', 'ok', '1');
      expect((await vu.cmd('CTAKE')).json).toBe('{"ok":"1"}');
    });

    test('a claims text that does not fit makes lre_jwt_claims return -1 with a message, and never calls the engine', async () => {
      await fresh();
      await vu.cmd('CR');
      await vu.cmd('CT', 'n', 'y'.repeat(9000));
      const r = await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(-1);
      expect(r.err.join(' ')).toMatch(/do not fit/);
      expect(r.calls.length).toBe(0);
    });

    test('a parameter name too long for the builder is refused instead of overflowing', async () => {
      vu = makeVuser();
      await vu.cmd('CR');
      await vu.cmd('CP', 'n', 'p'.repeat(200));
      expect((await vu.cmd('CTAKE')).json).toBeNull();
    });
  });

  describe('the additions the converter needs', () => {
    test('lre_jwt_every_call: the standard claims in the order createJWT writes them, a new token each call, _jwt_expires_at untouched', async () => {
      await fresh();
      const seen = new Set();
      for (let i = 0; i < 3; i++) {
        expect((await vu.cmd('JWTE', '_jwt_req', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}')).ret).toBe(0);
        seen.add(await vu.get('_jwt_req'));
      }
      expect(seen.size).toBe(3);
      const t = [...seen][0];
      expect(verifyPs(t)).toBe(true);
      expect(Object.keys(seg(t.split('.')[1]))).toEqual(['iss', 'sub', 'aud', 'scope', 'iat', 'exp', 'jti']);
      expect(seg(t.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWT', kid: 'kid-1' });
      expect(await vu.get('_jwt_expires_at')).toBe('');
    });

    test('lre_jwt_every_call does not disturb the primary JWT and its nine-minute rule', async () => {
      await fresh();
      await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      const primary = await vu.get('_jwt_token'), exp = await vu.get('_jwt_expires_at');
      await vu.cmd('JWTE', '_jwt_req', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_token')).toBe(primary);
      expect(await vu.get('_jwt_expires_at')).toBe(exp);
      await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_token')).toBe(primary);
    });

    test('lre_claim_literal writes the text as it is: {client_id}, a backslash and a quote stay as they are', async () => {
      await fresh();
      await vu.cmd('CR');
      await vu.cmd('CL', 'note', 'keep {client_id} and \\ and "q"');
      expect((await vu.cmd('CTAKE')).json).toBe(JSON.stringify({ note: 'keep {client_id} and \\ and "q"' }).replace(/^\{"note":/, '{"note":'));
    });

    test('lre_claim_param leaves the claim out when the parameter is not set, as the old object literal did (an undefined value is dropped)', async () => {
      await fresh();
      await vu.cmd('CR');
      await vu.cmd('CP', 'iss', 'client_id');
      await vu.cmd('CP', 'missing', 'no_such_param');
      await vu.cmd('CT', 'aud', 'x');
      await vu.cmd('CP', 'sub', 'client_id');
      expect((await vu.cmd('CTAKE')).json).toBe('{"iss":"my-client","aud":"x","sub":"my-client"}');
    });

    test('a parameter whose value is empty is a claim with an empty text, not a missing one', async () => {
      await fresh();
      await vu.set('empty', '');
      await vu.cmd('CR');
      await vu.cmd('CP', 'e', 'empty');
      expect((await vu.cmd('CTAKE')).json).toBe('{"e":""}');
    });
  });

  describe('PKCE', () => {
    test('makes pkce_verifier and pkce_challenge; the challenge is the SHA-256 of the verifier', async () => {
      await fresh();
      expect((await vu.cmd('PKCE')).ret).toBe(0);
      const v = await vu.get('pkce_verifier'), c = await vu.get('pkce_challenge');
      expect(v).toMatch(/^[A-Za-z0-9\-._~]+$/);
      expect(c).toBe(crypto.createHash('sha256').update(v).digest('base64url'));
    });
  });

  describe('when something is wrong', () => {
    test('the library cannot be loaded: -1, one message that names lre-utils.js, no JavaScript beyond the check', async () => {
      await fresh({ libraryMissing: true });
      for (const c of [['DPOP', '_p', 'https://a.example/x', 'GET', ''], ['JWT', '_t', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}'], ['PKCE']]) {
        const r = await vu.cmd(...c);
        expect(r.ret).toBe(-1);
        expect(r.err.join(' ')).toMatch(/lre-utils\.js could not be loaded/);
      }
    });

    test('a key that is not a key: -1, a message, nothing stored, and the message does not hold the key', async () => {
      await fresh();
      await vu.set('private_key', 'not a key at all, just words');
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(-1);
      expect(r.err.join(' ')).toMatch(/could not be made for _jwt_token/);
      expect(r.err.join(' ')).not.toContain('just words');
      expect(await vu.get('_jwt_token')).toBe('');
    });

    test('a missing key parameter gives -1, not a crash', async () => {
      await fresh();
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{no_such_param}');
      expect(r.ret).toBe(-1);
    });

    test('no message ever holds a token, a proof or a key', async () => {
      await fresh();
      await vu.cmd('DPOP', '_p', 'https://a.example/x', 'GET', 'tok-secret-123');
      const msgs = [];
      msgs.push(...(await vu.cmd('JWT', '_x', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{nothing}')).err);
      for (const m of msgs) {
        expect(m).not.toContain('tok-secret-123');
        expect(m).not.toContain('BEGIN PRIVATE KEY');
        expect(m).not.toMatch(/eyJ/);
      }
    });
  });

  describe('every JavaScript the helpers ran', () => {
    test('is one expression ending in ; with no //, and did not throw while the scripts above ran', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', 't');
      await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      await vu.cmd('CR'); await vu.cmd('CT', 'a', 'b'); await vu.cmd('CJ', '_j2', '{signing_kid}', '{private_key}');
      await vu.cmd('CT', 'a', 'b'); await vu.cmd('CJE', '_j3', '{signing_kid}', '{private_key}');
      await vu.cmd('PKCE');
      expect(vu.calls.length).toBeGreaterThan(8);
      for (const c of vu.calls) {
        expect(c.code).not.toContain('//');
        expect(c.code).toMatch(/;$/);
        expect(c.error).toBeUndefined();
      }
    });
  });
});
