// Run the lre_ helpers (JWT, DPoP, PKCE; src/web/public/shared/vugen-codegen.js) in the real VuGen engine, and check on the wire what they sent.
//   node lrehelpers.js <baseScriptDir> <outDir> [--lib=<lre-utils.js>] [--iters=3]
// <baseScriptDir> a VuGen script folder that has the settings files and a private key in default.cfg (the JWT script made by withkeys.js);
//                 only its settings files are used: the script text is written here, from the helpers.
// Needs engines/keys/key.pub.pem (the public half of that key). Three runs: the helpers working (3 iterations), the library missing,
// a key that is not a key. Exit code 0 when every check passes.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const V = require('../../../src/web/public/shared/vugen-codegen.js');
const args = process.argv.slice(2);
const [BASE, OUT] = args.filter((a) => !a.startsWith('--')).map((p) => path.resolve(p));
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v === undefined ? true : v]; }));
if (!BASE || !OUT) { console.error('usage: node lrehelpers.js <baseScriptDir> <outDir> [--lib=<file>] [--iters=3]'); process.exit(2); }
const ITERS = String(opt.iters || 3);
const LIB = opt.lib ? path.resolve(opt.lib) : path.resolve(__dirname, '../../../lre-utils.js');
const PUB = fs.readFileSync(path.join(__dirname, 'keys', 'key.pub.pem'), 'utf8');

const ACTION = `Action()
{
    int rc_dpop, rc_token, rc_jwt, rc_jwt0, rc_claims, rc_every, rc_pkce, i;
    char url[256];
    char req[256];

    lr_save_string("https://api.example.com", "base");
    lr_save_string("https://auth.example.com/token", "token_url");
    lr_save_string("tok-ABC", "access_token");
    lr_save_string("my-client", "client_id");
    lr_save_string("accounts", "scope");
    lr_save_string("kid-1", "signing_kid");
    lr_save_string("auth.example.com", "iam-host");

    /* DPoP: the token request (no token), then three requests that present one; one proof for each */
    rc_token = lre_dpop("_dpop_proof", "{token_url}", "POST", "");
    web_add_header("DPoP", "{_dpop_proof}");
    web_custom_request("token", "URL={token_url}", "Method=POST", "Body=grant_type=client_credentials", "Mode=HTTP", LAST);
    rc_dpop = 0;
    for (i = 1; i <= 3; i++) {
        sprintf(url, "{base}/orders/%d?page=%d#top", i, i);
        sprintf(req, "{base}/orders/%d?page=%d", i, i);
        lr_save_string(lr_eval_string(req), "req_url");
        if (lre_dpop("_dpop_proof", url, "get", "{access_token}") != 0) rc_dpop = -1;
        web_add_header("Authorization", "DPoP {access_token}");
        web_add_header("DPoP", "{_dpop_proof}");
        web_url("orders", "URL={req_url}", "Mode=HTTP", LAST);
    }

    /* the primary JWT: renewed by _jwt_expires_at, so the same one in every iteration */
    rc_jwt = lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");
    web_custom_request("assertion", "URL={token_url}", "Method=POST", "Body=client_assertion={_jwt_token}", "Mode=HTTP", LAST);

    /* a speed test: 0 in _jwt_expires_at before the call signs a new one every time */
    lr_save_string("0", "_jwt_expires_at");
    rc_jwt0 = lre_jwt("_jwt_speed", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");
    web_custom_request("assertion-new", "URL={token_url}", "Method=POST", "Body=client_assertion={_jwt_speed}", "Mode=HTTP", LAST);

    /* any claims, a JWT for each request */
${V.lreClaimsCalls([{ name: 'iss', param: 'client_id' }, { name: 'aud', text: 'https://{iam-host}/as/token.oauth2' }, { name: 'custom-intent-id', text: 'consent "1"' }, { name: 'greet', literal: 'café 😀' }, { name: '_typ', text: 'JWS' }, { name: '_expOffset', number: 600 }], '_jwt_req', '{signing_kid}', '{private_key}', true)}    rc_every = (strncmp(lr_eval_string("{_jwt_req}"), "eyJ", 3) == 0) ? 0 : -1;
    web_custom_request("claims", "URL={token_url}", "Method=POST", "Body=client_assertion={_jwt_req}", "Mode=HTTP", LAST);

    /* PKCE */
    rc_pkce = lre_pkce();
    web_url("authorize", "URL={base}/authorize?code_challenge={pkce_challenge}&code_verifier={pkce_verifier}", "Mode=HTTP", LAST);

    lr_output_message("LRE_RC token=%d dpop=%d jwt=%d jwt0=%d every=%d pkce=%d", rc_token, rc_dpop, rc_jwt, rc_jwt0, rc_every, rc_pkce);
    return 0;
}
`;
const ACTION_CLAIMS = `Action()
{
    int rc;
    lr_save_string("https://auth.example.com/token", "token_url");
    lr_save_string("my-client", "client_id");
    lr_save_string("kid-1", "signing_kid");
    lr_save_string("auth.example.com", "iam-host");
${V.lreClaimsCalls([{ name: 'iss', param: 'client_id' }, { name: 'sub', param: 'client_id' }, { name: 'aud', text: 'https://{iam-host}/as/token.oauth2' }, { name: 'custom-intent-id', text: 'consentid' }, { name: '_typ', text: 'JWS' }, { name: '_expOffset', number: 600 }], '_jwt_token', '{signing_kid}', '{private_key}', false)}    rc = lre_jwt_claims("_jwt_token", "{signing_kid}", "{private_key}");
    web_custom_request("claims-primary", "URL={token_url}", "Method=POST", "Body=client_assertion={_jwt_token}", "Mode=HTTP", LAST);
    lr_output_message("LRE_RC claims=%d", rc);
    return 0;
}
`;
const ACTION_FAIL = `Action()
{
    int a, b, c;
    lr_save_string("https://api.example.com", "base");
    lr_save_string("https://auth.example.com/token", "token_url");
    lr_save_string("my-client", "client_id");
    a = lre_dpop("_dpop_proof", "{base}/x", "GET", "");
    b = lre_pkce();
    lr_save_string("this is not a key", "private_key");
    c = lre_jwt("_jwt_token", "{client_id}", "{token_url}", "x", "k", "{private_key}");
    web_url("still-sent", "URL={base}/after", "Mode=HTTP", LAST);
    lr_output_message("LRE_RC dpop=%d pkce=%d jwt=%d", a, b, c);
    return 0;
}
`;

function makeScript(dir, action, { withLib = true } = {}) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(BASE)) if (fs.statSync(path.join(BASE, f)).isFile()) fs.copyFileSync(path.join(BASE, f), path.join(dir, f));
  for (const f of ['lre-utils.dat', 'lre-utils.js']) fs.rmSync(path.join(dir, f), { force: true });
  if (withLib) { fs.copyFileSync(LIB, path.join(dir, 'lre-utils.dat')); fs.copyFileSync(LIB, path.join(dir, 'lre-utils.js')); }
  fs.writeFileSync(path.join(dir, 'vuser_init.c'), 'vuser_init()\n{\n    char *k;\n    k = lr_get_attrib_string("private_key");\n    if (k) lr_save_string(k, "private_key");\n    return 0;\n}\n');
  fs.writeFileSync(path.join(dir, 'vuser_end.c'), 'vuser_end()\n{\n    return 0;\n}\n');
  fs.writeFileSync(path.join(dir, 'Action.c'), action);
  // the layout the tools write: the helpers the script calls in lre_helpers.h, included once from globals.h
  const g = fs.readFileSync(path.join(dir, 'globals.h'), 'utf8').replace(/\n*#include "lre_helpers\.h"\n*/, '\n').replace(/#endif\s*$/, '');
  fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.lreHelpersFor(action));
  fs.writeFileSync(path.join(dir, 'globals.h'), g + '\n#include "lre_helpers.h"\n\n#endif\n');
}
function run(dir, out, iters) {
  execFileSync(process.execPath, [path.join(__dirname, 'runvugen.js'), dir, out, '--iters=' + iters], { stdio: 'ignore' });
  const summary = JSON.parse(fs.readFileSync(path.join(out, 'summary.json'), 'utf8'));
  const wire = fs.readFileSync(path.join(out, 'wire.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const log = fs.readFileSync(path.join(out, 'output.txt'), 'utf8');
  const rcs = [...log.matchAll(/LRE_RC ([^\t\r\n]*)/g)].map((m) => Object.fromEntries(m[1].trim().split(' ').map((p) => p.split('='))));
  return { summary, wire, log, rcs };
}
const seg = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
const verifyPs = (t) => { const [h, p, s] = t.split('.'); const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end(); return v.verify({ key: PUB, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url')); };
const bodyParam = (r, name) => { const m = new RegExp(name + '=([^&]+)').exec(r.body || ''); return m ? decodeURIComponent(m[1]) : null; };

const checks = [];
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); };

fs.mkdirSync(OUT, { recursive: true });
const result = { lib: path.basename(LIB), libSha256: crypto.createHash('sha256').update(fs.readFileSync(LIB)).digest('hex') };

// 1. the helpers working, several iterations
{
  const dir = path.join(OUT, 'main-script');
  makeScript(dir, ACTION);
  const r = run(dir, path.join(OUT, 'main'), ITERS);
  const n = Number(ITERS);
  check('no compile error, every iteration ran', !r.summary.compile && r.summary.iterationsDone === n, { compile: r.summary.compile, iterations: r.summary.iterationsDone });
  check('every helper returned 0 in every iteration', r.rcs.length === n && r.rcs.every((x) => Object.values(x).every((v) => v === '0')), r.rcs);
  check('no error in the engine log from the helpers', !/lre:/.test(r.log), (r.log.match(/.*lre:.*/g) || []).slice(0, 3));
  const proofs = r.wire.filter((q) => q.dpop);
  check('DPoP: 4 proofs per iteration, all valid (signature, method, URL, token hash)', proofs.length === 4 * n && proofs.every((q) => q.dpop.sig && q.dpop.htm && q.dpop.htu && q.dpop.athOk), { sent: proofs.length, bad: proofs.filter((q) => !(q.dpop.sig && q.dpop.htm && q.dpop.htu && q.dpop.athOk)).length });
  check('DPoP: the query and the fragment are not in the proof URL (checked by the proxy)', proofs.filter((q) => /\/orders\//.test(q.url)).every((q) => q.dpop.htu && !/[?#]/.test(q.dpop.gotHtu)), proofs.map((q) => q.dpop.gotHtu).slice(0, 4));
  check('DPoP: the token request has no ath, the others have one', proofs.filter((q) => /token/.test(q.url)).every((q) => !q.dpop.ath) && proofs.filter((q) => /orders/.test(q.url)).every((q) => q.dpop.ath), null);
  check('DPoP: a new key in each iteration, one key inside an iteration (as the scripts always did)', new Set(proofs.map((q) => q.dpop.jkt)).size === n, { keys: new Set(proofs.map((q) => q.dpop.jkt)).size });
  const asserts = r.wire.filter((q) => q.url.endsWith('/token') && /client_assertion=/.test(q.body));
  const primary = asserts.filter((_, i) => i % 3 === 0).map((q) => bodyParam(q, 'client_assertion'));
  const fresh = asserts.filter((_, i) => i % 3 === 1).map((q) => bodyParam(q, 'client_assertion'));
  const each = asserts.filter((_, i) => i % 3 === 2).map((q) => bodyParam(q, 'client_assertion'));
  check('JWT: every assertion verifies with the public key', asserts.length === 3 * n && asserts.every((q) => verifyPs(bodyParam(q, 'client_assertion'))), { sent: asserts.length });
  check('JWT: the primary one is the same in every iteration (renewed only by _jwt_expires_at, nine minutes)', primary.length === n && new Set(primary).size === 1, { distinct: new Set(primary).size });
  check('JWT: with 0 in _jwt_expires_at a new one is signed every time', fresh.length === n && new Set(fresh).size === n, { distinct: new Set(fresh).size });
  check('JWT: the standard claims', primary[0] && seg(primary[0].split('.')[1]).iss === 'my-client' && seg(primary[0].split('.')[1]).aud === 'https://auth.example.com/token' && seg(primary[0].split('.')[1]).scope === 'accounts' && seg(primary[0].split('.')[0]).kid === 'kid-1', primary[0] && seg(primary[0].split('.')[1]));
  const claims = each.map((t) => seg(t.split('.')[1]));
  check('JWT: any claims, a JWT for each request: text, parameter, concatenated aud, quote and non-ASCII text (an accent and an emoji, written once as UTF-8: BUG-193) in a value, _typ in the header, _expOffset', each.length === n && new Set(each).size === n
    && claims.every((p) => p.iss === 'my-client' && p.aud === 'https://auth.example.com/as/token.oauth2' && p['custom-intent-id'] === 'consent "1"' && p.greet === 'café 😀' && p.exp - p.iat === 600 && p._typ === undefined)
    && seg(each[0].split('.')[0]).typ === 'JWS', claims[0]);
  const auth = r.wire.filter((q) => /\/authorize\?/.test(q.url));
  check('PKCE: the verifier has 43 characters (RFC 7636: 43 to 128) and the challenge is its SHA-256', auth.length === n && auth.every((q) => { const u = new URL(q.url); const v = u.searchParams.get('code_verifier'); return v.length === 43 && /^[A-Za-z0-9-._~]+$/.test(v) && u.searchParams.get('code_challenge') === crypto.createHash('sha256').update(v).digest('base64url'); }), { sent: auth.length });
  result.main = { iterations: r.summary.iterationsDone, requests: r.summary.requests, rcs: r.rcs[0] };
}

// 2. any claims as the primary JWT (renewed by the nine-minute rule)
{
  const dir = path.join(OUT, 'claims-script');
  makeScript(dir, ACTION_CLAIMS);
  const r = run(dir, path.join(OUT, 'claims'), ITERS);
  const toks = r.wire.filter((q) => /client_assertion=/.test(q.body)).map((q) => bodyParam(q, 'client_assertion'));
  check('claims JWT as the primary one: returned 0, verified, the same token in every iteration, typ JWS, claims as written',
    r.rcs.every((x) => x.claims === '0') && toks.length === Number(ITERS) && toks.every(verifyPs) && new Set(toks).size === 1 && seg(toks[0].split('.')[0]).typ === 'JWS'
    && seg(toks[0].split('.')[1])['custom-intent-id'] === 'consentid' && seg(toks[0].split('.')[1]).sub === 'my-client', { sent: toks.length });
}

// 3. the library is not there; a key that is not a key
{
  const dir = path.join(OUT, 'fail-script');
  makeScript(dir, ACTION_FAIL, { withLib: false });
  const r = run(dir, path.join(OUT, 'fail-nolib'), 1);
  check('library missing: the helpers return -1, say why in the log, and the script goes on', r.rcs[0] && r.rcs[0].dpop === '-1' && r.rcs[0].pkce === '-1' && /lre-utils\.js could not be loaded/.test(r.log) && r.wire.some((q) => /\/after$/.test(q.url)), r.rcs[0]);
  makeScript(dir, ACTION_FAIL);
  const r2 = run(dir, path.join(OUT, 'fail-badkey'), 1);
  check('a key that is not a key: lre_jwt returns -1 with a message, the other helpers work, and the script goes on', r2.rcs[0] && r2.rcs[0].jwt === '-1' && r2.rcs[0].dpop === '0' && r2.rcs[0].pkce === '0' && /could not be made for _jwt_token/.test(r2.log) && !/this is not a key/.test(r2.log.replace(/lr_save_string[^\n]*/g, '')) && r2.wire.some((q) => /\/after$/.test(q.url)), r2.rcs[0]);
}

result.checks = checks;
fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(result, null, 2));
for (const c of checks) console.log((c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.ok ? '' : '  -> ' + JSON.stringify(c.detail)));
const bad = checks.filter((c) => !c.ok).length;
console.log(bad ? bad + ' of ' + checks.length + ' checks FAILED' : 'all ' + checks.length + ' checks passed');
process.exit(bad ? 1 : 0);
