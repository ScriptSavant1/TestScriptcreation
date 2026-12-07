'use strict';

/**
 * A script gets only the lre_ helpers it calls, in a file of its own (lre_helpers.h, included once from globals.h), and only the random-value
 * helpers (gen_uuid ...) it calls in globals.h. These tests check the cutting: which helpers a text calls, what each one needs, that every
 * combination compiles alone (gcc -Wall -Wextra -Werror) and works, and what globals.h holds.
 */

const V = require('../../src/web/public/shared/vugen-codegen.js');
const WebHttpScriptGenerator = require('../../src/generators/vugen/scriptGenerator.js');
const { hasGcc, buildHarness, Vuser, runLreLines } = require('./helpers/lreCHarness.js');
const crypto = require('crypto');

jest.setTimeout(240000);

const has = (text, fn) => new RegExp('static [a-z ]+\\*? ?' + fn + '\\(').test(text);
const ALL = ['lre_dpop', 'lre_jwt', 'lre_jwt_every_call', 'lre_jwt_claims', 'lre_jwt_claims_every_call', 'lre_claim_text', 'lre_claim_literal', 'lre_claim_param', 'lre_claim_number', 'lre_pkce', 'lre_ensure', 'lre_jwt_expiry'];
const CALLS = {
  lre_dpop: 'lre_dpop("_p", "{u}", "GET", "");', lre_jwt: 'lre_jwt("_t", "{c}", "{a}", "{s}", "{k}", "{key}");', lre_jwt_every_call: 'lre_jwt_every_call("_t", "{c}", "{a}", "{s}", "{k}", "{key}");',
  lre_jwt_claims: 'lre_jwt_claims("_t", "{k}", "{key}");', lre_jwt_claims_every_call: 'lre_jwt_claims_every_call("_t", "{k}", "{key}");',
  lre_claim_text: 'lre_claim_text("a", "b");', lre_claim_literal: 'lre_claim_literal("a", "b");', lre_claim_param: 'lre_claim_param("a", "b");', lre_claim_number: 'lre_claim_number("a", 1);',
  lre_pkce: 'lre_pkce();', lre_ensure: 'lre_ensure(1);', lre_jwt_expiry: 'lre_jwt_expiry();',
};

describe('which helpers a text calls', () => {
  test('each one is found by its call, once, in the order of the text', () => {
    for (const n of ALL) expect(V.lreUsed(CALLS[n])).toEqual([n]);
    expect(V.lreUsed('lre_claim_text("a","b"); lre_jwt_claims("o","k","key"); lre_claim_text("c","d");')).toEqual(['lre_claim_text', 'lre_jwt_claims']);
  });
  test('a text with no call, other names that start the same, and the empty or missing text give none', () => {
    for (const s of ['', undefined, null, 'lr_start_transaction("x");', 'my_lre_jwt(1)', 'lre_unknown("a");', 'lre_jwt', '/* lre */', 'web_js_run("Code=refreshJWT(1);");']) expect(V.lreUsed(s)).toEqual([]);
    expect(V.lreHelpersFor('lr_start_transaction("x");')).toBe('');
    expect(V.lreHelpersFor('')).toBe('');
  });
  test('the call may be followed by a space before the bracket and may sit anywhere in a line', () => {
    expect(V.lreUsed('    rc = lre_jwt ("a");')).toEqual(['lre_jwt']);
    expect(V.lreUsed('if (lre_dpop("a", "b", "c", "") != 0) rc = -1;')).toEqual(['lre_dpop']);
  });
});

describe('what each helper file holds', () => {
  const file = (n) => V.lreHelpersFor(CALLS[n]);
  test('a JWT script: its helper and what that needs (loading, arguments, the key by name, the token check), nothing about DPoP, PKCE or claims', () => {
    const h = file('lre_jwt');
    for (const fn of ['lre_state', 'lre_ensure', 'lre_arg', 'lre_ref', 'lre_take', 'lre_jwt']) expect(has(h, fn)).toBe(true);
    for (const fn of ['lre_dpop', 'lre_pkce', 'lre_jwt_every_call', 'lre_claim_text', 'lre_jwt_claims', 'lre_claims_take']) expect(has(h, fn)).toBe(false);
    expect(h).not.toContain('lre_claims[8192]');
    expect(h.length).toBeLessThan(4200);
  });
  test('a DPoP script has no key-by-name helper (it needs no key), no JWT, no claims', () => {
    const h = file('lre_dpop');
    expect(has(h, 'lre_dpop') && has(h, 'lre_ensure') && has(h, 'lre_take')).toBe(true);
    expect(has(h, 'lre_ref')).toBe(false);
    expect(has(h, 'lre_jwt')).toBe(false);
    expect(h.length).toBeLessThan(3500);
  });
  test('claims: the builder and its buffer come with any claim helper, the signing helper with its own call; the buffer only there', () => {
    for (const n of ['lre_claim_text', 'lre_claim_literal', 'lre_claim_param', 'lre_claim_number']) {
      const h = file(n);
      expect(has(h, 'lre_claims_take') && has(h, 'lre_claim_text') && has(h, 'lre_claim_number')).toBe(true);
      expect(h).toContain('lre_claims[8192]');
      expect(has(h, 'lre_jwt_claims')).toBe(false);
    }
    for (const n of ['lre_jwt_claims', 'lre_jwt_claims_every_call']) {
      const h = file(n);
      expect(has(h, n) && has(h, 'lre_claims_take') && has(h, 'lre_ref') && has(h, 'lre_ensure')).toBe(true);
    }
    expect(has(file('lre_jwt_claims'), 'lre_jwt_claims_every_call')).toBe(false);
  });
  test('the JWT lifetime helper needs nothing else: no loading, no library', () => {
    const h = file('lre_jwt_expiry');
    expect(has(h, 'lre_jwt_expiry')).toBe(true);
    for (const fn of ['lre_ensure', 'lre_state', 'lre_jwt', 'lre_dpop', 'lre_pkce']) expect(has(h, fn)).toBe(false);
    expect(h.length).toBeLessThan(1800);
  });
  test('PKCE and lre_ensure alone need only the core', () => {
    expect(has(file('lre_pkce'), 'lre_pkce') && !has(file('lre_pkce'), 'lre_ref')).toBe(true);
    expect(has(file('lre_ensure'), 'lre_ensure') && !has(file('lre_ensure'), 'lre_dpop')).toBe(true);
  });
  test('a header with an include guard, the note, and the guard closed', () => {
    for (const n of ALL) {
      const h = file(n);
      expect(h.startsWith('#ifndef _LRE_HELPERS_H\n#define _LRE_HELPERS_H\n')).toBe(true);
      expect(h.trimEnd().endsWith('#endif')).toBe(true);
      expect(h).toContain('/* lre_ helpers: JWT (PS256), DPoP and PKCE through lre-utils.js');
      expect((h.match(/#endif/g) || []).length).toBe(1);
    }
  });
  test('every helper at once is the text V.LRE_HELPERS_C: every function in it, once', () => {
    const everything = V.lreHelpersFor(Object.values(CALLS).join('\n'));
    for (const fn of ['lre_state', 'lre_ensure', 'lre_arg', 'lre_ref', 'lre_take', ...ALL.filter((n) => n !== 'lre_ensure'), 'lre_claims_take', 'lre_claims_reset', 'lre_put_str']) {
      expect([fn, (V.LRE_HELPERS_C.match(new RegExp('static [a-z ]+\\*? ?' + fn + '\\(', 'g')) || []).length]).toEqual([fn, 1]);
      expect([fn, (everything.match(new RegExp('static [a-z ]+\\*? ?' + fn + '\\(', 'g')) || []).length]).toEqual([fn, 1]);
    }
    expect(everything.replace(/^#ifndef[\s\S]*?\n\n/, '').replace(/\n#endif\n$/, '').length).toBeGreaterThan(V.LRE_HELPERS_C.length - 2000);
  });
  test('a part is never written twice when several helpers need it', () => {
    const h = V.lreHelpersFor(CALLS.lre_jwt + CALLS.lre_jwt_every_call + CALLS.lre_jwt_claims + CALLS.lre_dpop);
    for (const fn of ['lre_state', 'lre_ensure', 'lre_ref', 'lre_take', 'lre_arg']) expect((h.match(new RegExp('static [a-z ]+\\*? ?' + fn + '\\(', 'g')) || []).length).toBe(1);
  });
});

(hasGcc ? describe : describe.skip)('every combination compiles alone and works', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const combos = [...ALL.map((n) => [n]), ['lre_jwt', 'lre_dpop'], ['lre_claim_param', 'lre_jwt_claims', 'lre_pkce'], ALL];

  test.each(combos.map((c) => [c.join(' + '), c]))('%s: gcc -Wall -Wextra -Werror accepts the header on its own', (name, names) => {
    const h = buildHarness(V.lreHelpersFor(names.map((n) => CALLS[n]).join('\n')));
    h.dispose();
  });

  test('a JWT-only header (no other helper in it) makes a token that verifies', async () => {
    const h = buildHarness(V.lreHelpersFor(CALLS.lre_jwt));
    const vu = new Vuser(h.exe);
    try {
      await vu.set('private_key', rsa.privateKey); await vu.set('client_id', 'c1'); await vu.set('token_url', 'https://a.example/t'); await vu.set('scope', 's'); await vu.set('signing_kid', 'k1');
      const done = await runLreLines(vu, 'lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");');
      expect(done[0].ret).toBe(0);
      const [hd, p, s] = done[0].out.split('.');
      const v = crypto.createVerify('RSA-SHA256'); v.update(hd + '.' + p); v.end();
      expect(v.verify({ key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url'))).toBe(true);
    } finally { vu.close(); await vu.exited; h.dispose(); }
  });

  test('the lifetime from the response sets _jwt_expires_at (seconds from now, never over nine minutes); none or not a number leaves it alone', async () => {
    const h = buildHarness(V.lreHelpersFor(CALLS.lre_jwt_expiry));
    const run = async (value, current = 'KEEP') => {
      const vu = new Vuser(h.exe);
      try {
        await vu.set('_jwt_expires_at', current);
        if (value !== null) await vu.set('_jwt_expires_in', value);
        const before = Date.now();
        const done = await runLreLines(vu, 'lre_jwt_expiry();');
        const at = await vu.get('_jwt_expires_at');
        return { ret: done[0].ret, at, before, after: Date.now() };
      } finally { vu.close(); await vu.exited; }
    };
    try {
      const a = await run('120');
      expect(a.ret).toBe(0);
      expect(+a.at).toBeGreaterThanOrEqual(a.before + 120000);
      expect(+a.at).toBeLessThanOrEqual(a.after + 120000);
      const b = await run('3600');   // a lifetime longer than the JWT's own: nine minutes
      expect(+b.at).toBeGreaterThanOrEqual(b.before + 540000);
      expect(+b.at).toBeLessThanOrEqual(b.after + 540000);
      const c = await run('600.5');
      expect(+c.at).toBeLessThanOrEqual(c.after + 540000);
      // it only ever brings the renewal earlier: a time already set before it is kept, a later one is replaced
      const soon = Date.now() + 60000, late = Date.now() + 500000;
      expect(+(await run('3600', String(soon))).at).toBe(soon);
      const e = await run('120', String(late));
      expect(+e.at).toBeLessThanOrEqual(e.after + 120000);
      for (const v of [null, '', '0', 'abc', '-5']) { const r = await run(v); expect([v, r.ret, r.at]).toEqual([v, 0, 'KEEP']); }
    } finally { h.dispose(); }
  });

  test('a DPoP-only header makes a proof that verifies', async () => {
    const h = buildHarness(V.lreHelpersFor(CALLS.lre_dpop));
    const vu = new Vuser(h.exe);
    try {
      const done = await runLreLines(vu, 'lre_dpop("_p", "https://a.example/x?q=1", "get", "tok");');
      expect(done[0].ret).toBe(0);
      const [hd, p, s] = done[0].out.split('.');
      const key = crypto.createPublicKey({ key: JSON.parse(Buffer.from(hd, 'base64url').toString()).jwk, format: 'jwk' });
      expect(crypto.verify('sha256', Buffer.from(hd + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
    } finally { vu.close(); await vu.exited; h.dispose(); }
  });
});

describe('globals.h: only the random-value helpers the code calls', () => {
  function gen() {
    const g = new WebHttpScriptGenerator([], { info: { name: 'T' } }, {});
    Object.assign(g, { hasJwt: false, hasDpop: false, parameters: new Map(), jsr223ModuleVars: new Set(), requests: [], perRequestVars: new Map(), mtlsCertFiles: [] });
    return g;
  }
  const fns = (s) => ['perfx_r16', 'perfx_r32', 'gen_uuid', 'gen_csrf_token', 'gen_hex64'].filter((n) => new RegExp('static [a-z ]+ ' + n + '\\(').test(s));
  test('nothing called: none of them, and no include', () => {
    const h = gen().generateGlobalsH('lr_start_transaction("x"); web_url("a", "URL=https://a.example/", LAST);');
    expect(fns(h)).toEqual([]);
    expect(h).not.toContain('lre_helpers.h');
    expect(h).toContain('#include "lrun.h"');
    expect(h.trimEnd().endsWith('#endif')).toBe(true);
  });
  test('gen_uuid called: it and the generator under it, not the others', () => {
    expect(fns(gen().generateGlobalsH('gen_uuid("_id");'))).toEqual(['perfx_r16', 'perfx_r32', 'gen_uuid']);
  });
  test('gen_csrf_token or gen_hex64 called: the generator under them, not gen_uuid', () => {
    expect(fns(gen().generateGlobalsH('gen_csrf_token("_c");'))).toEqual(['perfx_r16', 'perfx_r32', 'gen_csrf_token']);
    expect(fns(gen().generateGlobalsH('gen_hex64("_n");'))).toEqual(['perfx_r16', 'perfx_r32', 'gen_hex64']);
    expect(fns(gen().generateGlobalsH('gen_uuid("a"); gen_csrf_token("b"); gen_hex64("c");'))).toEqual(['perfx_r16', 'perfx_r32', 'gen_uuid', 'gen_csrf_token', 'gen_hex64']);
  });
  test('called without any code (as before the change): every helper, in the old order', () => {
    expect(fns(gen().generateGlobalsH())).toEqual(['perfx_r16', 'perfx_r32', 'gen_uuid', 'gen_csrf_token', 'gen_hex64']);
  });
  test('the include of the helper file is there exactly when the code calls an lre_ helper', () => {
    expect(gen().generateGlobalsH('lre_jwt("_t", "{c}", "{a}", "{s}", "{k}", "{key}");')).toContain('#include "lre_helpers.h"\n');
    expect(gen().generateGlobalsH('gen_uuid("_id");')).not.toContain('lre_helpers.h');
    expect(gen().generateLreHelpersH('gen_uuid("_id");')).toBe('');
  });
  test('a globals.h with a JWT script is small: the random helpers are not written for it', () => {
    expect(gen().generateGlobalsH('lre_jwt("_t", "{c}", "{a}", "{s}", "{k}", "{key}");').length).toBeLessThan(400);
  });
});
