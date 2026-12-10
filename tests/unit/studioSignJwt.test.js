'use strict';

/**
 * Script Studio — "Sign a JWT" (VuGen Web HTTP/HTML): a JWT the browser made (a client assertion) is signed by the script.
 *  - only a browser-made value that is a JWT can be signed; the recorded claims and key id are the starting point
 *    (iat / exp / nbf / jti are the helper's, a claim that is not a text or a whole number is listed as not copied)
 *  - _gen {kind: "jwt"} becomes a "jwt" correlation with no source; the usages carry the {name} substitution
 *  - Action.c: the lre_claim_* lines and lre_jwt_claims once, before the first request that sends the token;
 *    vuser_init: lre_key_file only when a key file is named
 *  - the helper file is written (lre_helpers.h holds lre_jwt_claims) and no recorded token is left in the script
 *  - the editor's claim text round-trips
 */

const fs = require('fs');
const path = require('path');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8').replace(/^﻿/, '');
global.RequestFilter = require('../../src/web/public/shared/request-filter.js');
global.VugenCodegen = require('../../src/web/public/shared/vugen-codegen.js');
global.PageResources = require('../../src/web/public/shared/page-resources.js');
global.HostParams = require('../../src/web/public/shared/host-params.js');
const StudioEdit = require('../../src/web/public/portal/studio-editor.js');

function engine() {
  const doc = { documentElement: { setAttribute() {}, classList: { add() {} } }, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null };
  const src = ['VuGen-Script-Studio-constants.js', 'VuGen-Script-Studio-correlation.js', 'studio-advisor.js', 'studio-codegen.js', 'studio-ui.js'].map(read).join('\n') +
    '\nfunction regenerateFromAdvisor() {}\nfunction showToast() {}';
  // eslint-disable-next-line no-new-func
  return new Function('document', 'window', 'localStorage', src +
    '\nreturn { S, genActionC, genVuserInit, genLreHelpersH, genGlobalsH, advisorScan, advisorToCorrelation, advisorSetSign, advisorCanSign, advisorSignDefaults, advisorJwtParts };')(
    doc, { location: { pathname: '/converter/studio' }, addEventListener() {} }, { getItem: () => null, setItem() {} });
}

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = b64({ alg: 'PS256', typ: 'JWT', kid: 'key-1' }) + '.' + b64({ iss: 'client-1', sub: 'client-1', aud: 'https://auth.example.com/token', scope: 'a b', iat: 1700000000, exp: 1700000300, jti: 'x1', nbr: 5, obj: { a: 1 } }) + '.c2lnbmF0dXJl';

let nextId = 1;
function ent(url, o = {}) {
  return Object.assign({
    id: nextId++, url, method: 'GET', status: 200, ct: 'application/json', dur: 50, startMs: 0,
    reqHdrs: [], hdrsMap: {}, respHdrsMap: {}, body: null, referer: '', _resourceType: 'xhr', respBody: '{"ok":true}',
    isMarker: false, filtered: false,
  }, o);
}
const form = (text) => ({ mimeType: 'application/x-www-form-urlencoded', text });
const recording = () => [
  ent('https://app.example.com/', { ct: 'text/html', _resourceType: 'document', respBody: '<html>app</html>' }),
  ent('https://auth.example.com/token', { method: 'POST', startMs: 1000, reqHdrs: [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }],
    hdrsMap: { 'content-type': 'application/x-www-form-urlencoded' }, body: form('grant_type=client_credentials&client_assertion=' + JWT) }),
  ent('https://app.example.com/api/data', { startMs: 2000 }),
];

function scanned(format) {
  const E = engine(), S = E.S;
  Object.assign(S, { format: format || 'webhttp', entries1: recording(), txns: [], params: [], correlations: [], hostNames: {} });
  E.advisorScan(S.entries1, []);
  const c = S.advisorCandidates.find((x) => x.value === JWT);
  return { E, S, c };
}
const cfgOf = (E, c, over) => E.advisorSetSign(c.id, Object.assign({ claims: E.advisorSignDefaults(c).claims, kid: 'key-1', key: 'signing_key' }, over || {}));

describe('Sign a JWT — what can be signed', () => {
  test('the recorded token is found as made in the browser; its claims and key id are the starting point', () => {
    const { E, c } = scanned();
    expect(c && c._browser).toBe(true);
    expect(E.advisorCanSign(c)).toBe(true);
    const d = E.advisorSignDefaults(c);
    expect(d.kid).toBe('key-1');
    expect(d.claims).toEqual([
      { name: 'iss', text: 'client-1' }, { name: 'sub', text: 'client-1' }, { name: 'aud', text: 'https://auth.example.com/token' },
      { name: 'scope', text: 'a b' }, { name: 'nbr', number: 5 },
    ]);
    expect(d.skipped).toEqual(['obj']);
  });

  test('a value that is not a JWT, or not browser-made, cannot be signed', () => {
    const { E, c } = scanned();
    expect(E.advisorCanSign({ _browser: true, value: 'abc' })).toBe(false);
    expect(E.advisorCanSign(Object.assign({}, c, { _browser: false }))).toBe(false);
    expect(E.advisorCanSign(Object.assign({}, c, { _applied: true }))).toBe(false);
    expect(E.advisorJwtParts('a.b.c')).toBeNull();
  });
});

describe('Sign a JWT — the script', () => {
  test('a "jwt" correlation with no source; the token is signed once, right before the request that sends it', () => {
    const { E, S, c } = scanned();
    cfgOf(E, c);
    expect(c.status).toBe('accepted');
    const corr = E.advisorToCorrelation(c);
    expect(corr.extractorType).toBe('jwt');
    expect(corr.sourceIdx).toBe(-1);
    expect(corr.extractorConfig.kid).toBe('key-1');
    S.correlations = [corr];
    const ac = E.genActionC(S.entries1, S.correlations);
    expect(ac).toContain('lre_claim_text("iss", "client-1");');
    expect(ac).toContain('lre_claim_number("nbr", 5);');
    expect(ac).toContain('lre_jwt_claims("' + corr.name + '", "key-1", "signing_key");');
    expect((ac.match(/lre_jwt_claims\(/g) || []).length).toBe(1);
    expect(ac.indexOf('lre_jwt_claims(')).toBeLessThan(ac.indexOf('web_submit_data("token"'));
    expect(ac).toContain('{' + corr.name + '}');
    expect(ac).not.toContain(JWT);
    expect(ac).not.toMatch(/web_reg_save_param[^;]*client_assertion/);
  });

  test('every call: lre_jwt_claims_every_call; a key file adds lre_key_file to vuser_init (and its password parameter)', () => {
    const { E, S, c } = scanned();
    cfgOf(E, c, { everyCall: true, keyFile: 'client_signing.pem', keyPassword: true });
    S.correlations = [E.advisorToCorrelation(c)];
    expect(E.genActionC(S.entries1, S.correlations)).toContain('lre_jwt_claims_every_call(');
    const vi = E.genVuserInit();
    expect(vi).toContain('lre_key_file("signing_key", "client_signing.pem", lr_get_attrib_string("signing_key_password"))');
  });

  test('no key file: no lre_key_file line (the key is a parameter)', () => {
    const { E, S, c } = scanned();
    cfgOf(E, c);
    S.correlations = [E.advisorToCorrelation(c)];
    expect(E.genVuserInit()).not.toContain('lre_key_file');
  });

  test('the helper file holds what the script calls', () => {
    const { E, S, c } = scanned();
    cfgOf(E, c);
    S.correlations = [E.advisorToCorrelation(c)];
    const code = E.genActionC(S.entries1, S.correlations);
    const h = E.genLreHelpersH(code);
    expect(h).toContain('lre_jwt_claims');
    expect(h).toContain('lre_claim_text');
  });

  test('back as it was: no longer signed', () => {
    const { E, c } = scanned();
    cfgOf(E, c);
    E.advisorSetSign(c.id, null);
    expect(c._gen).toBeUndefined();
    expect(c.status).toBe('pending');
  });
});

describe('Sign a JWT — the claim lines of the editor', () => {
  test('round trip; numbers and quotes; names the script sets are refused', () => {
    const claims = [{ name: 'iss', text: 'a' }, { name: 'n', number: 7 }, { name: 'aud', text: 'https://x/{host}' }];
    expect(StudioEdit.claimsFrom(StudioEdit.claimsText(claims)).claims).toEqual(claims);
    const r = StudioEdit.claimsFrom('sub = "q w"\nexp = 5\nbad name = 1\n\nid = 12');
    expect(r.claims).toEqual([{ name: 'sub', text: 'q w' }, { name: 'id', number: 12 }]);
    expect(r.bad).toEqual(['exp', 'bad name']);
  });
});
