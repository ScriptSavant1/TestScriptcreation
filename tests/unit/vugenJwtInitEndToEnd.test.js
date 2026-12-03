'use strict';

/**
 * End-to-end replay of a generated VuGen vuser_init JWT flow, reproducing a
 * real user report (Web HTTP/HTML only — DevWeb worked):
 *
 *   vuser_init.c(73): Warning -26311: Problem with // line comment for the
 *     "Code=LR.setParam('_jwt_aud', 'https://'+LR.getParam('iam-host')+...)" argument
 *   vuser_init.c(77): Error -26000: ... lre-utils.js:2517: Error: RSA parse:
 *     expected outer SEQUENCE
 *
 * Two independent causes:
 *   1. default.cfg's [CommandArguments] stores a multi-line PEM on one line
 *      with each newline written as the two characters "\n";
 *      lr_get_attrib_string() returns that unchanged, and lre-utils.js's key
 *      parser didn't strip them (DevWeb's normalisePem() always did).
 *   2. 'https://' appeared literally inside a web_js_run Code= string; VuGen
 *      scans Code= for "//" line comments and warns.
 *
 * This test chains the REAL pieces: the VuGen files generator writes
 * default.cfg, the secret is read back exactly as lr_get_attrib_string()
 * would, the lre_ helper calls the generator now writes into vuser_init.c
 * (they replaced the two web_js_run blocks) are carried out by the helpers
 * compiled with gcc and the real lre-utils.js, and the resulting JWT's
 * signature is verified independently with Node's crypto.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const WebHttpScriptGenerator = require('../../src/generators/vugen/scriptGenerator.js');
const WebHttpMandatoryFilesGenerator = require('../../src/generators/vugen/filesGenerator.js');
const { hasGcc, buildHarness, Vuser, runLreLines } = require('./helpers/lreCHarness.js');

const b64uJson = (s) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

function codeArgs(cSource) {
  return [...cSource.matchAll(/"Code=((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"'));
}

function verifyPs256(token, publicKey) {
  const [h, p, s] = token.split('.');
  const v = crypto.createVerify('RSA-SHA256');
  v.update(h + '.' + p);
  v.end();
  return v.verify(
    { key: publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST },
    s.replace(/-/g, '+').replace(/_/g, '/'),
    'base64',
  );
}

describe('VuGen vuser_init JWT — full chain from default.cfg to a verified token', () => {
  const keys = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  // The user's real claim map (Postman script: typ JWS, two literal custom
  // claims, aud built from "https://" + iam-host + "/as/token.oauth2").
  const cm = {
    kid: 'signing_kid', iss: 'client_id', sub: 'client_id', scope: 'scope', secret: 'secret',
    output: 'jwt_token', typ: 'JWS', alg: 'PS256',
    literalClaims: { 'custom-intent-id': 'consentid', login_hint_token: 'loginhinttoken' },
    _audTemplate: 'https://{iam-host}/as/token.oauth2', aud: '_jwt_aud',
  };

  function readCommandArgs(defaultCfg) {
    // Mirrors lr_get_attrib_string(): the raw text after "name=" on that line.
    const section = defaultCfg.split('[CommandArguments]')[1] || '';
    const out = {};
    for (const line of section.split('\n')) {
      const i = line.indexOf('=');
      if (i > 0) out[line.slice(0, i)] = line.slice(i + 1).replace(/\r$/, '');
    }
    return out;
  }

  (hasGcc ? test : test.skip)('secret survives default.cfg, the helper calls in vuser_init run, and the JWT verifies with every claim correct', async () => {
    // 1. default.cfg as the converter writes it.
    const globals = new Map([
      ['client_id', { paramValue: 'my-client' }],
      ['scope', { paramValue: 'accounts' }],
      ['signing_kid', { paramValue: 'kid-123' }],
      ['secret', { paramValue: keys.privateKey }],
      ['iam-host', { paramValue: 'auth.example.com' }],
    ]);
    const cfg = new WebHttpMandatoryFilesGenerator({}).generateDefaultCfg(null, false, true, false, globals);
    const lrParams = readCommandArgs(cfg);
    expect(lrParams.secret).toContain('\\n'); // stored with escaped newlines, exactly the real-world shape
    expect(lrParams.secret).not.toContain('\n');

    // 2. vuser_init.c as the converter generates it: helper calls, no JavaScript in a Code= string.
    const g = new WebHttpScriptGenerator([], { info: { name: 'E2E' } }, {});
    Object.assign(g, { hasJwt: true, jwtClaimMap: cm, mtlsCertFiles: [], hasDpop: false, parameters: new Map(), jsr223ModuleVars: new Set() });
    // a script with a setup request: it runs in vuser_init and may send the token, so the first token is made there (otherwise the first call is in Action)
    g.options = { setupRequests: [{}] };
    g.generateWebFunction = () => '';
    const code = g.generateVuserInitC();
    expect(code).not.toMatch(/web_js_run|Code=|SOURCES/);   // so no "//" for VuGen to warn about (MWAR-26311), and no JavaScript to get wrong
    expect(code).toContain('lre_claim_text("aud", "https://{iam-host}/as/token.oauth2");');
    expect(code).toContain('lre_jwt_claims("_jwt_token", "{signing_kid}", "{secret}");');
    expect(g.generateGlobalsH(code)).toContain('#include "lre_helpers.h"');
    expect(g.generateLreHelpersH(code)).toContain('static int lre_jwt_claims(');
    expect(g.generateLreHelpersH(code)).not.toContain('static int lre_dpop(');   // only what vuser_init calls

    // 3. Run them: the parameters are what lr_get_attrib_string() gives, the helpers are the compiled globals.h text, the JavaScript is the real library.
    const harness = buildHarness(g.generateLreHelpersH(code));
    const vu = new Vuser(harness.exe);
    try {
      for (const [k, v] of Object.entries(lrParams)) await vu.set(k, v);
      const done = await runLreLines(vu, code);
      expect(done.filter((d) => d.ret !== null).map((d) => [d.name, d.ret])).toEqual([['lre_jwt_claims', 0]]);   // threw "RSA parse: expected outer SEQUENCE" before the fix
      const token = await vu.get('_jwt_token');

      // 4. Verify independently.
      expect(verifyPs256(token, keys.publicKey)).toBe(true);
      const [h, p] = token.split('.');
      expect(b64uJson(h)).toMatchObject({ alg: 'PS256', typ: 'JWS', kid: 'kid-123' });
      expect(b64uJson(p)).toMatchObject({
        aud: 'https://auth.example.com/as/token.oauth2',
        iss: 'my-client', sub: 'my-client', scope: 'accounts',
        'custom-intent-id': 'consentid', login_hint_token: 'loginhinttoken',
      });
    } finally {
      vu.close();
      await vu.exited;
      harness.dispose();
    }
  });

  test('lre-utils.js parses the key in every encoding it can arrive in', () => {
    const sandbox = { Math, Date, JSON, LR: { getParam: () => '', setParam: () => {} } };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../../lre-utils.js'), 'utf8'), sandbox);
    const BS = String.fromCharCode(92);
    const variants = {
      realNewlines: keys.privateKey,
      escapedLF: keys.privateKey.split('\n').join(BS + 'n'),
      escapedCRLF: keys.privateKey.split('\n').join(BS + 'r' + BS + 'n'),
      htmlEntity: keys.privateKey.split('\n').join('&#10;'),
    };
    for (const [name, secret] of Object.entries(variants)) {
      const token = sandbox.createJWTFromMap('{"iss":"x"}', 'kid', secret);
      expect([name, verifyPs256(token, keys.publicKey)]).toEqual([name, true]);
    }
  });
});
