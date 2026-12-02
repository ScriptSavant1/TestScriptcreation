'use strict';

/**
 * Script Studio — layout of the generated scripts and the DPoP / PKCE fixes found by replaying them with the real
 * LoadRunner engines (VuGen mdrv.exe and DevWeb.exe through a local test proxy):
 *
 *  - vuser_init: the servers (set_server, overridable in Runtime Settings), the SSL setting and the headers EVERY step
 *    sent with the same value; the user agent goes to default.cfg (Runtime Settings > Browser Emulation)
 *  - DPoP: one fresh proof right before each request (BUG-094: batched proofs were never written without transaction
 *    markers, and their "ath" carried the parameter's name); the proof URL is the URL the script sends (correlated
 *    parts included); "ath" only when the request presents a token — the token it sends
 *  - "Simulate a new user on each iteration" empties the JavaScript engine: Action loads lre-utils.js again (BUG-092)
 *  - long bodies are split between escape sequences only (BUG-091)
 *  - DevWeb: Basic sign-in credentials read inside the action (load.params does not exist at module level);
 *    the recorded Negotiate / NTLM handshake is never sent as a fixed header
 */

global.RequestFilter = require('../../src/web/public/shared/request-filter.js');   // as the pages load it, before the engines
const fs = require('fs');
const path = require('path');
const PageResources = require('../../src/web/public/shared/page-resources.js');
const HostParams = require('../../src/web/public/shared/host-params.js');
const VugenCodegen = require('../../src/web/public/shared/vugen-codegen.js');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8');

function loadStudio() {
  // eslint-disable-next-line no-new-func
  const factory = new Function('PageResources', 'HostParams', 'VugenCodegen', 'VUGEN_TEMPLATES',
    read('VuGen-Script-Studio-constants.js') + '\n' + read('VuGen-Script-Studio-correlation.js') + '\n' + read('studio-codegen.js') +
    '\nreturn { S, genActionC, genVuserInit, genGlobalsH, genLreHelpersH, genMainJS, genDefaultCfg, _cChunks, _cUrlToJs, escBodyBinary: typeof escBodyBinary === "function" ? escBodyBinary : null };');
  return factory(PageResources, HostParams, VugenCodegen, {});
}

let nextId = 1;
function ent(url, o = {}) {
  const reqHdrs = o.reqHdrs || [];
  const hdrsMap = {};
  reqHdrs.forEach((h) => { hdrsMap[h.name.toLowerCase()] = h.value; });
  return Object.assign({
    id: nextId++, url, method: 'GET', status: 200, ct: 'application/json', size: 10, dur: 5, startMs: 0,
    reqHdrs, hdrsMap, respHdrsMap: {}, body: null, _resourceType: '', respBody: '', isMarker: false, filtered: false, txn: null,
  }, o, { reqHdrs, hdrsMap });
}
const H = (pairs) => pairs.map(([name, value]) => ({ name, value }));
const proof = (htu, htm) => 'eyJ0eXAiOiJkcG9wK2p3dCJ9.' + Buffer.from(JSON.stringify({ htu, htm })).toString('base64url') + '.sig';

function generate(r, entries, correlations = []) {
  r.S.entries1 = entries;
  r.S.correlations = correlations;
  r.S.params = r.S.params || [];
  const ac = r.genActionC(entries, correlations);
  const vi = r.genVuserInit();
  const mj = r.genMainJS(entries, correlations);
  // as studio-app.js does: the helper file the code calls, then globals.h (which includes it)
  const lreh = r.genLreHelpersH(ac + vi);
  r.S.scripts = Object.assign(r.S.scripts || {}, { lreh });
  const gh = r.genGlobalsH();
  return { ac, vi, mj, gh, lreh };
}

describe('Studio scripts — vuser_init layout', () => {
  test('servers, SSL setting and every-request headers in vuser_init; user agent in default.cfg; Action points there', () => {
    const r = loadStudio();
    const hdrs = H([['User-Agent', 'UA/1'], ['Accept-Language', 'en'], ['X-Env', 'perf']]);
    const { ac, vi } = generate(r, [
      ent('https://shop.example.com/', { _resourceType: 'document', ct: 'text/html', reqHdrs: hdrs }),
      ent('https://api.example.com/v1/items', { _resourceType: 'fetch', reqHdrs: hdrs.concat(H([['Origin', 'https://shop.example.com']])) }),
    ]);
    expect(vi).toContain('void set_server(char *name, char *recorded)');
    expect(vi).toContain('\tset_server("App_Server", "shop.example.com");\t// main application\n\tset_server("Api_Server", "api.example.com");\n');
    expect(vi).toContain('\tweb_set_sockets_option("SSL_VERSION", "AUTO");\n');
    expect(vi).toContain('\tweb_add_auto_header("Accept-Language", "en");\n\tweb_add_auto_header("X-Env", "perf");\n');
    expect(vi).not.toMatch(/User-Agent|Origin/);
    expect(ac).toContain('// Set in vuser_init: the servers ({App_Server}, {Api_Server}), the SSL setting and the headers every request sends');
    expect(ac).not.toMatch(/web_set_sockets_option|web_add_auto_header|lr_save_string\("|"User-Agent"/);
    expect(ac).toContain('"URL=https://{Api_Server}/v1/items"');
    expect(ac).toContain('web_add_header("Origin", "https://{App_Server}");');
    expect(ac).toMatch(/web_url\("items",[\s\S]*?"Mode=HTTP",/);       // a call made by JavaScript
    expect(ac).toMatch(/web_url\("shop",[\s\S]*?"Mode=HTML",/);        // a page the browser opened
    expect(r.genDefaultCfg(null)).toMatch(/^CustomUserAgent=UA\/1$/m);
  });
});

describe('Studio scripts — DPoP proofs (checked against a DPoP verifier with VuGen and DevWeb)', () => {
  const tokenUrl = 'https://api.example.com/oauth/token';
  const accUrl = 'https://api.example.com/v1/accounts/AC-1/balance';
  function dpopRecording() {
    return [
      ent(tokenUrl, { method: 'POST', reqHdrs: H([['DPoP', proof(tokenUrl, 'POST')], ['Content-Type', 'application/x-www-form-urlencoded']]),
        body: { mimeType: 'application/x-www-form-urlencoded', text: 'grant_type=client_credentials' } }),
      ent(accUrl, { reqHdrs: H([['DPoP', proof(accUrl, 'GET')], ['Authorization', 'Bearer rec.tok.en']]) }),
    ];
  }

  test('no transaction markers: every request still gets its own proof, written right before it', () => {
    const r = loadStudio();
    r.S.hasDpop = true; r.S.dpopTokenVar = 'AccessToken';
    const { ac } = generate(r, dpopRecording());
    expect(ac).not.toMatch(/_dpop_proof_\d|generateDpopProofs/);       // no batch parameters left
    expect((ac.match(/lre_dpop\(/g) || []).length).toBe(2);              // one helper call for each proof (lre_dpop is in globals.h)
    expect(ac).not.toMatch(/web_js_run|generateDpopProof/);              // no JavaScript block left in Action
    // the token request presents no token: no ath
    expect(ac).toContain('\tlre_dpop("_dpop_proof", "https://{Api_Server}/oauth/token", "POST", "");\n');
    // a recorded (not correlated) token: ath of exactly that token
    expect(ac).toContain('\tlre_dpop("_dpop_proof", "https://{Api_Server}/v1/accounts/AC-1/balance", "GET", "rec.tok.en");\n');
    // proof right before the header and the request it belongs to
    expect(ac).toMatch(/lre_dpop\("_dpop_proof", [^\n]*balance[^\n]*\);\n[\s\S]*?web_add_header\("Dpop", "\{_dpop_proof\}"\);\n[\s\S]*?web_url\("balance"/);
  });

  test('the proof URL is the URL the script sends: a correlated path part is read from its parameter', () => {
    const r = loadStudio();
    r.S.hasDpop = true; r.S.dpopTokenVar = 'AccessToken';
    const rec = dpopRecording();
    const corrs = [
      { name: 'AccessToken', sourceIdx: 0, extractorType: 'jsonpath', extractorConfig: { path: '$.access_token' },
        usages: [{ reqIdx: 1, location: 'header', key: 'Authorization', prefix: 'Bearer ', originalValue: 'rec.tok.en' }] },
      { name: 'AccountId', sourceIdx: 0, extractorType: 'jsonpath', extractorConfig: { path: '$.account' },
        usages: [{ reqIdx: 1, location: 'url_path_seg', originalValue: 'AC-1' }] },
    ];
    const { ac } = generate(r, rec, corrs);
    expect(ac).toContain('\tlre_dpop("_dpop_proof", "https://{Api_Server}/v1/accounts/{AccountId}/balance", "GET", "{AccessToken}");\n');
  });

  test('"Simulate a new user" empties the JavaScript engine: lre_dpop (globals.h) loads lre-utils.js again and starts the key when it is missing; no block does it in Action or vuser_init', () => {
    const r = loadStudio();
    r.S.hasDpop = true; r.S.dpopTokenVar = 'AccessToken';
    const { ac, vi, gh, lreh } = generate(r, dpopRecording());
    expect(ac).not.toMatch(/SOURCES|initDpopKey|lre-utils/);
    expect(vi).not.toMatch(/web_js_run|SOURCES|initDpopKey|DPoP Initialization/);
    expect(vi).toContain('SETUP REQUIRED');                                  // the file still has to be renamed and added as an extra file
    // globals.h only includes lre_helpers.h, which holds the helper the script calls (lre_dpop) and what it needs, nothing else
    expect(gh).toContain('#include "lre_helpers.h"');
    expect(gh).not.toContain('static int lre_');
    expect(lreh).toContain('static int lre_dpop(const char *out_param, const char *url, const char *method, const char *access_token)');
    expect(lreh).not.toMatch(/lre_pkce|lre_jwt|lre_claim/);
    expect(lreh).toMatch(/"Code=initDpopKey\(LR\.getParam\('dpop_jwk'\)\); '2';",\n\s*"ResultParam=_lre_state",/);   // the key: a new one each iteration, or dpop_jwk
    expect(lreh).toMatch(/SOURCES,\n\s*"File=lre-utils\.js", ENDITEM,/);
    expect(gh.indexOf('#include "lrw_custom_body.h"')).toBeLessThan(gh.indexOf('#include "lre_helpers.h"'));
    expect(gh.trimEnd().endsWith('#endif // _GLOBALS_H')).toBe(true);
    expect(lreh.trimEnd().endsWith('#endif')).toBe(true);
  });

  test('a script without DPoP or PKCE has no helpers in globals.h (REGRESSION: the file is as it was)', () => {
    const r = loadStudio();
    const { gh } = generate(r, [ent('https://api.example.com/v1/items')]);
    expect(gh).not.toMatch(/lre_|web_js_run/);
    expect(gh).toBe('#ifndef _GLOBALS_H\n#define _GLOBALS_H\n\n//--------------------------------------------------------------------\n// Include Files\n#include "lrun.h"\n#include "web_api.h"\n#include "lrw_custom_body.h"\n\n//--------------------------------------------------------------------\n// Global Variables\n\n#endif // _GLOBALS_H\n');
  });

  test('a proof argument with a backslash cannot go through a helper: that request keeps the call as it was written before, after lre_ensure(1)', () => {
    const r = loadStudio();
    r.S.hasDpop = true; r.S.dpopTokenVar = 'AccessToken';
    const odd = 'https://api.example.com/v1/x';
    const { ac } = generate(r, [ent(odd, { reqHdrs: H([['DPoP', proof(odd, 'GET')], ['Authorization', 'Bearer rec\\tok']]) })]);
    expect(ac).toContain('\tlre_ensure(1);\n\tweb_js_run(\n\t\t"Code=generateDpopProof(');
    expect(ac).not.toContain('lre_dpop(');
  });

  test('DevWeb: proof URL as sent, ath only with a token, the header is the proof variable', () => {
    const r = loadStudio();
    r.S.hasDpop = true; r.S.dpopTokenVar = 'AccessToken';
    const { mj } = generate(r, dpopRecording());
    expect(mj).toContain("load.global.dpop_proof = getDpopProof(`https://${Api_Server}/oauth/token`, 'POST', load.global.dpop_jwk);");
    expect(mj).toContain("load.global.dpop_proof = getDpopProof(`https://${Api_Server}/v1/accounts/AC-1/balance`, 'GET', load.global.dpop_jwk, 'rec.tok.en');");
  });
});

describe('Studio scripts — PKCE, bodies, DevWeb sign-in', () => {
  test('PKCE: lre_pkce() makes the verifier and the challenge at the start of every iteration and loads lre-utils.js itself', () => {
    const r = loadStudio();
    r.S.hasPkce = true;
    const { ac, vi, gh, lreh } = generate(r, [ent('https://login.example.com/authorize?code_challenge=x')]);
    expect(ac).toContain('\t// PKCE — generate fresh code_verifier and code_challenge for this iteration\n\tlre_pkce();\n');
    expect(ac).not.toMatch(/web_js_run|generatePkce|SOURCES/);
    expect(vi).not.toMatch(/web_js_run|SOURCES/);
    expect(gh).toContain('#include "lre_helpers.h"');
    expect(lreh).toContain('static int lre_pkce(void)');
    expect(lreh).not.toMatch(/lre_dpop|lre_jwt|lre_claim/);
  });

  test('BUG-192, DevWeb: the PKCE block makes a 43-character verifier (RFC 7636: 43 to 128) and its SHA-256 challenge — the block is run', async () => {
    const r = loadStudio();
    r.S.hasPkce = true;
    const { mj } = generate(r, [ent('https://login.example.com/authorize?code_challenge=x')]);
    const a = mj.indexOf('// PKCE — generate fresh code_verifier + code_challenge for this iteration');
    const b = mj.indexOf('\n    }\n', a) + '\n    }\n'.length;
    expect(a).toBeGreaterThan(-1);
    const block = mj.slice(a, b);
    expect(block).toContain('new Uint8Array(43)');
    const load = { global: {} };
    // eslint-disable-next-line no-new-func
    await new Function('load', 'crypto', 'btoa', 'TextEncoder', 'return (async () => {' + block + '})();')(load, require('crypto').webcrypto, btoa, TextEncoder);
    expect(load.global.pkce_verifier).toMatch(/^[A-Za-z0-9\-._~]{43}$/);
    expect(load.global.pkce_challenge).toBe(require('crypto').createHash('sha256').update(load.global.pkce_verifier).digest('base64url'));
  });

  test('long bodies are split between escape sequences only (BUG-091)', () => {
    const r = loadStudio();
    const esc = 'x'.repeat(198) + '\\\\\\"' + 'y'.repeat(50) + '\\xC3\\xA9';     // "\\" and "\"" straddling the 200 mark
    const chunks = r._cChunks(esc, 200);
    expect(chunks.join('')).toBe(esc);
    chunks.forEach((c) => expect(c).toMatch(/^(?:[^\\]|\\[\\"ntr]|\\x[0-9A-F]{2})*$/));
    expect(chunks[0]).toBe('x'.repeat(198) + '\\\\');
  });

  test('a {Param} URL as a JavaScript expression for web_js_run', () => {
    const r = loadStudio();
    expect(r._cUrlToJs("https://{Host_a}/x/{Id}/y'z")).toBe("'https://' + LR.getParam('Host_a') + '/x/' + LR.getParam('Id') + '/y\\'z'");
    expect(r._cUrlToJs('{Only}')).toBe("LR.getParam('Only')");
  });

  test('DevWeb Basic sign-in: credentials set inside the action — load.params does not exist at module level', () => {
    const r = loadStudio();
    r.S.auth = { type: 'basic', host: 'shop.example.com' };
    const b64 = Buffer.from('user:pass').toString('base64');
    r.S.params = [{ name: 'username', csvKey: 'username', value: 'user', usages: [] }, { name: 'password', csvKey: 'password', value: 'pass', usages: [] }];
    const { mj } = generate(r, [ent('https://shop.example.com/secure', { reqHdrs: H([['Authorization', 'Basic ' + b64]]) })]);
    const action = mj.indexOf('load.action("Action"');
    if (mj.includes('encodedCredentials')) {
      expect(mj).toMatch(/^let encodedCredentials = '';/m);
      expect(mj.indexOf('encodedCredentials = btoa(')).toBeGreaterThan(action);
    }
    expect(mj.slice(0, action)).not.toMatch(/load\.params\./);
  });

  test('DevWeb: a recorded Negotiate / NTLM handshake is never sent as a fixed header', () => {
    const r = loadStudio();
    r.S.auth = { type: 'ntlm', host: 'intranet.example.com' };
    const { mj } = generate(r, [ent('https://intranet.example.com/', { reqHdrs: H([['Authorization', 'NTLM TlRMTVNTUAABAAAA']]) })]);
    expect(mj).not.toContain('TlRMTVNTUAABAAAA');
  });
});
