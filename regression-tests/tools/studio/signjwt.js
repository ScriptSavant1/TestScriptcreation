#!/usr/bin/env node
// Script Studio "Sign a JWT" as a user: a recording whose token request sends a client assertion a page's script built.
// Correlate: the card is "Made in the browser"; in the editor the Sign a JWT choice fills the claims from the recorded token,
// the key and key file are typed, the value is accepted and applied; the script then signs it (lre_jwt_claims) right before
// the request, the recorded token is gone, vuser_init reads the key file, and the Download step names the signing guide.
// The same script runs on the real VuGen engine with `node regression-tests/tools/engines/lrenative.js --studio`.
//   node signjwt.js [studioUrl=http://localhost:3999/converter/studio]
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require(path.resolve(__dirname, '../audit/review.js'));
const URL = process.argv[2] || 'http://localhost:3999/converter/studio';
const bj = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = bj({ alg: 'PS256', typ: 'JWT', kid: 'key-1' }) + '.' + bj({ iss: 'client-1', sub: 'client-1', aud: 'https://auth.example.com/token', scope: 'a b', iat: 1700000000, exp: 1700000300, jti: 'x1' }) + '.c2lnbmF0dXJlc2lnbmF0dXJl';
const ent = (url, method, body, ms, respBody) => ({
  startedDateTime: new Date(1700000000000 + ms).toISOString(), time: 50,
  request: Object.assign({ method, url, httpVersion: 'HTTP/2', headers: body ? [{ name: 'Content-Type', value: 'application/x-www-form-urlencoded' }] : [], queryString: [], cookies: [], headersSize: -1, bodySize: -1 },
    body ? { postData: { mimeType: 'application/x-www-form-urlencoded', text: body } } : {}),
  response: { status: 200, statusText: 'OK', httpVersion: 'HTTP/2', headers: [{ name: 'Content-Type', value: 'application/json' }], cookies: [], content: { size: 20, mimeType: 'application/json', text: respBody || '{"ok":true}' }, redirectURL: '', headersSize: -1, bodySize: -1 },
  cache: {}, timings: { send: 1, wait: 40, receive: 9 }, _resourceType: 'xhr',
});
const har = { log: { version: '1.2', creator: { name: 'test', version: '1' }, entries: [
  ent('https://app.example.com/', 'GET', null, 0, '<html>x</html>'),
  ent('https://auth.example.com/token', 'POST', 'grant_type=client_credentials&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=' + JWT, 1000, '{"access_token":"abc","expires_in":3600}'),
  ent('https://app.example.com/api/data', 'GET', null, 2000),
] } };
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log((pass ? 'PASS ' : 'FAIL ') + name + (pass || info === undefined ? '' : ' ' + JSON.stringify(info))); };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signjwt-')), file = path.join(dir, 'signjwt.har');
  fs.writeFileSync(file, JSON.stringify(har));
  const b = await chromium.launch({ channel: 'msedge' });
  const p = await b.newPage({ viewport: { width: 1920, height: 1000 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const idle = () => p.waitForFunction(() => window.SS && !SS.busy() && !document.body.classList.contains('ss-reading'), null, { timeout: 60000 }).then(() => p.waitForTimeout(500));
  await p.goto(URL);
  await p.setInputFiles('#dz1 input[type=file]', file);
  await p.waitForFunction(() => document.body.classList.contains('ss-view-ws') && !document.body.classList.contains('ss-reading'), null, { timeout: 60000 });
  if (await p.isVisible('.bg-review-apply')) await p.click('.bg-review-apply');
  await idle();
  if (!(await p.isVisible('#ss-fmt'))) await p.click('#ss-think-btn');
  await p.click('#ss-fmt [data-fmt=webhttp]'); await p.keyboard.press('Escape'); await idle();
  await p.evaluate(() => SS.step(2)); await p.waitForTimeout(800);
  const cands = await p.evaluate(() => (window.PerfxStudio.state().advisorCandidates || []).map((c) => [c.id, c.varName, !!c._browser]));
  ok('the client assertion is one card, made in the browser', cands.length === 1 && cands[0][2] && /clientAssertion/.test(cands[0][1]), cands);
  await p.evaluate((i) => SSE.open(i), cands[0][0]); await p.waitForTimeout(500);
  const kinds = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#ss-ed-kind [data-kind]')].map((x) => [x.dataset.kind, !x.hidden && !x.disabled])));
  ok('Sign a JWT can be chosen; Generate (UUID) is not offered for a JWT', kinds.jwt === true && kinds.uuid === false, kinds);
  await p.click('#ss-ed-kind [data-kind=jwt]'); await p.waitForTimeout(400);
  const claims = await p.inputValue('#ss-jw-claims');
  ok('the claims of the recorded token are filled in, iat / exp / jti left to the script', /iss = client-1/.test(claims) && /scope = a b/.test(claims) && !/\b(iat|exp|jti)\b/.test(claims), claims);
  ok('the key id is the recorded one', (await p.inputValue('#ss-jw-kid')) === 'key-1');
  await p.fill('#ss-jw-key', 'my_key'); await p.fill('#ss-jw-file', 'signing.pem'); await p.waitForTimeout(200);
  const code = await p.textContent('#ss-ed-code');
  ok('the code shown is the helper call with the chosen key', /lre_jwt_claims\("clientAssertion", "key-1", "my_key"\)/.test(code), code);
  await p.click('#ss-ed-accept'); await p.waitForTimeout(500);
  await p.evaluate(() => advisorApplyAndRegen()); await idle();
  const out = await p.evaluate(() => { const s = window.PerfxStudio.state().scripts || {}; return { ac: s.ac || '', vi: s.vi || '', lreh: (s.lreh || '').length }; });
  ok('Action.c signs it right before the request, with the value as a parameter', /lre_jwt_claims\(/.test(out.ac) && /Value=\{clientAssertion\}/.test(out.ac) && out.ac.indexOf('lre_jwt_claims(') < out.ac.indexOf('web_submit_data("token"'));
  ok('the recorded token is not in the script', !out.ac.includes(JWT.slice(0, 40)));
  ok('vuser_init reads the key file; lre_helpers.h is written', /lre_key_file\("my_key", "signing\.pem"/.test(out.vi) && out.lreh > 1000, { lreh: out.lreh });
  await p.evaluate(() => SS.step(4)); await p.waitForTimeout(600);
  ok('the Download step says the script signs and links the guide', /signs tokens/.test(await p.textContent('#ss-done-sum')) && !!(await p.$('#ss-done-sum a[href$="/downloads/lre-guide"]')));
  ok('no page errors', !errs.length, errs);
  await b.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? failed + ' check(s) failed' : 'every check passed');
  process.exit(failed ? 1 : 0);
})();
