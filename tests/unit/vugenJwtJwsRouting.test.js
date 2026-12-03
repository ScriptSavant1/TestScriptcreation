'use strict';

/**
 * Regression test — VuGen's PRIMARY JWT generation (generateVuserInitC()'s
 * jwtInitBlock and generateActionC()'s jwtSetup refresh block) ALWAYS called
 * the fixed-shape createJWT()/refreshJWT(), which hardcode typ:"JWT" and
 * cannot carry custom claims — the same gap DevWeb had (see
 * devwebJwtJwsRouting.test.js), fixed the same way: route to
 * createJWTFromMap()/refreshJWTFromMap() (new function, added to
 * lre-utils.js alongside refreshJWT) whenever the claim map carries
 * extraClaims, literalClaims, or a non-default typ.
 *
 * Also guards two VuGen-specific bugs found and fixed while verifying this
 * end-to-end against the real reported script (see
 * scratchpad-jwt-test/test-full-pipeline.js during development):
 *
 *   1. A hyphenated/arbitrary claim name used as a BARE (unquoted) JS object
 *      key is invalid syntax — "custom-intent-id":value parses fine,
 *      but custom-intent-id:value parses as a subtraction expression.
 *      Every claim name written into the generated object literal must be
 *      quoted.
 *   2. The per-request JWT's extraClaims branch never resolved a templated
 *      aud at all (no lr_save_string() pre-step existed in that branch),
 *      silently sending an empty aud whenever a per-request JWT combined
 *      extraClaims with a concatenated aud expression.
 *
 * Every test here must hold simultaneously with the OLD, already-working
 * scenario: a plain claim map must keep generating byte-identical
 * createJWT()/refreshJWT() C code.
 */

const WebHttpScriptGenerator = require('../../src/generators/vugen/scriptGenerator.js');

// Every web_js_run "Code=..." argument, decoded from its C string literal into
// the exact JavaScript VuGen's engine receives (\\ → \, \" → ").
function eachCodeArg(cSource) {
  return [...cSource.matchAll(/"Code=((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse('"' + m[1] + '"'));
}
function cJsOf(cSource, startsWith) {
  return eachCodeArg(cSource).find((js) => js.startsWith(startsWith));
}

function makeGenerator(jwtClaimMap, withSetup) {
  const g = new WebHttpScriptGenerator([], { info: { name: 'VugenJwtJwsRoutingTest' } }, {});
  g.hasJwt = true;
  g.jwtClaimMap = jwtClaimMap;
  g.mtlsCertFiles = [];
  g.hasDpop = false;
  g.parameters = new Map();
  g.jsr223ModuleVars = new Set();
  g.requests = [];
  g.perRequestVars = new Map();
  if (withSetup) {
    // a script with a setup request: it runs in vuser_init and may send the token, so the first token is made there (otherwise the first call is in Action)
    g.options = { setupRequests: [{}] };
    g.generateWebFunction = () => '';
  }
  return g;
}

const NEW_SCENARIO_CM = {
  kid: 'signing_kid',
  iss: 'client_id',
  sub: 'client_id',
  scope: 'scope',
  secret: 'secret',
  output: 'jwt_token',
  typ: 'JWS',
  alg: 'PS256',
  literalClaims: {
    'custom-intent-id': 'consentid',
    login_hint_token: 'loginhinttoken',
  },
  _audTemplate: 'https://{iam-host}/as/token.oauth2',
  aud: '_jwt_aud',
};

const OLD_SCENARIO_CM = {
  iss: 'client_id',
  sub: 'client_id',
  aud: 'token_url',
  scope: 'scope',
  kid: 'signing_kid',
  secret: 'private_key',
  output: 'jwt_token',
};

describe('VuGen JWT generation routes to lre_jwt_claims() (createJWTFromMap / refreshJWTFromMap) for JWS/custom-claim scripts', () => {
  test('_jwtClaimMapNeedsTokenFromMap() matches the DevWeb-side decision rule', () => {
    const g = makeGenerator(NEW_SCENARIO_CM);
    expect(g._jwtClaimMapNeedsTokenFromMap(NEW_SCENARIO_CM)).toBe(true);
    expect(g._jwtClaimMapNeedsTokenFromMap(OLD_SCENARIO_CM)).toBe(false);
  });

  const NEW_CALLS = [
    '    lre_claim_text("aud", "https://{iam-host}/as/token.oauth2");',
    '    lre_claim_param("iss", "client_id");',
    '    lre_claim_param("sub", "client_id");',
    '    lre_claim_param("scope", "scope");',
    '    lre_claim_literal("custom-intent-id", "consentid");',
    '    lre_claim_literal("login_hint_token", "loginhinttoken");',
    '    lre_claim_literal("_typ", "JWS");',
    '    lre_claim_number("_expOffset", 600);',
    '    lre_jwt_claims("_jwt_token", "{signing_kid}", "{secret}");',
  ].join('\n') + '\n';

  test('generateVuserInitC() makes the first token with lre_jwt_claims: hyphenated claim names kept, the aud text with its {param}, the literal claims written as they are', () => {
    const g = makeGenerator(NEW_SCENARIO_CM, true);
    const code = g.generateVuserInitC();
    expect(code).toContain(NEW_CALLS);
    expect(code).not.toMatch(/createJWT|web_js_run|SOURCES|_jwt_expires_at|_jwt_aud/);       // lre-utils.js keeps the state; the helper loads it
    expect(code).toContain('lr_output_message("JWT initialized (expires in 9 min).");');
  });

  test('without a setup request vuser_init makes no token (the certificate stays): the first lre_jwt is the one in Action, which signs once and then only after _jwt_expires_at', () => {
    for (const cm of [NEW_SCENARIO_CM, OLD_SCENARIO_CM]) {
      const init = makeGenerator(cm).generateVuserInitC();
      expect(init).not.toMatch(/lre_jwt|lre_claim|JWT initialized/);
      expect(init).toContain('web_set_certificate_ex(');
      expect(makeGenerator(cm).generateActionC()).toMatch(/lre_jwt(_claims)?\("_jwt_token"/);
    }
  });

  test('generateActionC() renews the token by the same rule: the same calls, no JavaScript block', () => {
    const g = makeGenerator(NEW_SCENARIO_CM);
    const code = g.generateActionC();
    expect(code).toContain(NEW_CALLS);
    expect(code).not.toMatch(/refreshJWT|web_js_run|SOURCES/);
  });

  test('a backslash in the aud template cannot go through a helper: the aud is worked out in JavaScript first, as before, and read from _jwt_aud', () => {
    const g = makeGenerator(Object.assign({}, NEW_SCENARIO_CM, { _audTemplate: 'https://{iam-host}\\path' }));
    const code = g.generateActionC();
    expect(cJsOf(code, "LR.setParam('_jwt_aud'")).toContain("LR.getParam('iam-host')");
    expect(code).toContain('    lre_claim_param("aud", "_jwt_aud");\n');
    expect(code).not.toContain('lre_claim_text("aud"');
  });

  test('REGRESSION: a plain old-style claim map writes lre_jwt() with the standard claims, in both files', () => {
    const g1 = makeGenerator(OLD_SCENARIO_CM, true);
    const init = g1.generateVuserInitC();
    const call = '    lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");\n';
    expect(init).toContain(call);
    expect(init).not.toMatch(/lre_claim|lre_jwt_claims|createJWT|web_js_run/);

    const g2 = makeGenerator(OLD_SCENARIO_CM);
    const action = g2.generateActionC();
    expect(action).toContain(call);
    expect(action).not.toMatch(/lre_claim|lre_jwt_claims|refreshJWT|web_js_run/);
  });

  test('the helpers are in lre_helpers.h (one include in globals.h) when the code calls them, only those, and nothing when it calls none', () => {
    const g1 = makeGenerator(OLD_SCENARIO_CM);
    const code = g1.generateVuserInitC() + g1.generateActionC();
    expect(g1.generateGlobalsH(code)).toContain('#include "lre_helpers.h"');
    expect(g1.generateGlobalsH(code)).not.toContain('static int lre_');
    const h = g1.generateLreHelpersH(code);
    expect(h).toContain('static int lre_jwt(');
    expect(h).not.toMatch(/lre_dpop|lre_pkce|lre_claim|lre_jwt_claims|lre_jwt_every_call/);
    // the old call with no code: every random-value helper as before, and the include when the script has a JWT
    expect(makeGenerator(OLD_SCENARIO_CM).generateGlobalsH()).toContain('#include "lre_helpers.h"');
    const g = makeGenerator(OLD_SCENARIO_CM);
    g.hasJwt = false;
    g.hasDpop = false;
    expect(g.generateGlobalsH('lr_start_transaction("x");')).not.toContain('lre_');
    expect(g.generateLreHelpersH('lr_start_transaction("x");')).toBe('');
  });
});

describe('VuGen per-request JWT — hyphenated keys quoted + dynamic aud resolved in the Map branch', () => {
  function makePerRequestGenerator(cm, outputvar) {
    const g = makeGenerator(null);
    g.hasJwt = false; // per-request JWT is independent of the primary JWT flag
    g.perRequestJwt = new Map([['MyRequest', { claimMap: cm, outputvar }]]);
    return g;
  }

  test('extraClaims + hyphenated literalClaims + templated aud all come through as lre_claim_* lines, signed on every call', () => {
    const cm = {
      iss: 'client_id',
      extraClaims: { software_statement: 'software_statement_param' },
      literalClaims: { 'x-custom-claim': 'literal-value' },
      secret: 'secret',
      kid: 'signing_kid',
      _audTemplate: 'https://{host}/token',
      aud: '_jwt_aud',
    };
    const g = makePerRequestGenerator(cm, 'reg_jwt');
    const block = g.generatePerRequestJwtCode({ name: 'MyRequest' }, '  ');

    expect(block).toBe([
      '  lre_claim_text("aud", "https://{host}/token");',
      '  lre_claim_param("iss", "client_id");',
      '  lre_claim_param("software_statement", "software_statement_param");',
      '  lre_claim_literal("x-custom-claim", "literal-value");',
      '  lre_claim_number("_expOffset", 600);',
      '  lre_jwt_claims_every_call("_reg_jwt", "{signing_kid}", "{secret}");',
      '',
    ].join('\n') + '\n');
    expect(block).not.toMatch(/web_js_run|createJWT/);
  });

  test('REGRESSION: a standard-claim-only per-request JWT (no extraClaims) still signs the standard claims on every call (createJWT)', () => {
    const cm = { iss: 'client_id', aud: 'token_url', scope: 'scope', kid: 'signing_kid', secret: 'private_key' };
    const g = makePerRequestGenerator(cm, 'reg_jwt');
    const block = g.generatePerRequestJwtCode({ name: 'MyRequest' }, '  ');
    expect(block).toBe('  lre_jwt_every_call("_reg_jwt", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");\n\n');
    expect(block).not.toMatch(/lre_claim|createJWT|web_js_run/);
  });
});
