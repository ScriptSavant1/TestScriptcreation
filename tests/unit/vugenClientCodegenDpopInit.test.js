'use strict';

/**
 * Regression test — a stray ':' instead of ';' at the end of the DPoP init
 * Code= string in the client-side VuGen generator, src/web/public/studio-codegen.js (Script Studio, HAR-based).
 * (The Recorder tool had its own copy of the generator with the same typo; it was merged into Script Studio.)
 *
 * Both emit:
 *   "Code=initDpopKey(LR.getParam('dpop_jwk')); 'DPoP engine initialized successfully';"
 *
 * With the colon typo this rendered as `...successfully':` — a JavaScript
 * syntax error inside VuGen's web_js_run Code= string, which failed with
 * "Error from JS Engine: SyntaxError: invalid label" when the generated
 * vuser_init.c actually ran in real VuGen (reported directly by a user, who
 * found and fixed the character themselves in their own generated file, then
 * asked for a cross-check — this typo turned out to also exist, independently,
 * in both these client-side generators, which the earlier session's fix to
 * the server-side src/generators/vugen/scriptGenerator.js never touched,
 * since that generator's own copy of this string never had the typo — these
 * are three structurally separate implementations, not one shared function).
 *
 * These tests parse the ACTUAL Code= string value out of each generator's
 * real output (not a hand-copied fragment) to confirm it's valid JS on its
 * own — the exact thing VuGen's JS engine has to parse.
 *
 * Note: a prior pass at this cross-check also (incorrectly) assumed both
 * files shared the DPoP-header "always classified as global" bug fixed
 * server-side as BUG-050. Direct end-to-end testing showed both files
 * already exclude "dpop"/"dpop-pf" from that classification via their own
 * pre-existing SKIP_HDR_AC set — no such bug existed here. Only the
 * colon/semicolon typo was real; nothing else was changed in either file.
 */

const fs = require('fs');
const path = require('path');

function extractCodeString(vuserInitOutput) {
  const m = /"Code=([^"]*)"/.exec(vuserInitOutput);
  if (!m) throw new Error('Could not find a Code= string in vuser_init() output');
  return m[1];
}

describe('studio-codegen.js — every Code= string written for DPoP is valid JavaScript', () => {
  function loadStudioCodegen() {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../src/web/public/studio-codegen.js'),
      'utf-8'
    );
    const S = { entries1: [], bgDecisions: new Map(), hasDpop: true, dpopKeyVar: null };
    // eslint-disable-next-line no-new-func
    const factory = new Function('S', 'VuGenCodeGen', 'VugenCodegen', 'VUGEN_TEMPLATES',
      code + '\nreturn { genVuserInit, genGlobalsH, genLreHelpersH };'
    );
    return { fns: factory(S, {}, require('../../src/web/public/shared/vugen-codegen.js'), {}), S };
  }

  test('vuser_init has no DPoP Code= string any more: the helpers in globals.h load the library and start the key', () => {
    const { fns } = loadStudioCodegen();
    const output = fns.genVuserInit();
    expect(output).not.toMatch(/Code=|SOURCES|initDpopKey/);
  });

  test('the init Code= string in globals.h is valid JavaScript (no stray colon), and so is every other one', () => {
    const { fns } = loadStudioCodegen();
    // the helper file for a script that calls the DPoP and PKCE helpers (what Script Studio writes into lre_helpers.h)
    const gh = fns.genLreHelpersH('lre_dpop("_p", "{u}", "GET", ""); lre_pkce();');
    expect(gh).toContain("Code=initDpopKey(LR.getParam('dpop_jwk')); '2';");
    expect(gh).not.toMatch(/'2':|'1':/);
    const codes = [...gh.matchAll(/"Code=([^"]*)"/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(5);   // the state check, the load, the key, the proof, the PKCE call
    for (const c of codes) expect(() => new Function(c)).not.toThrow();
    // and the same for every helper there is
    const all = [...require('../../src/web/public/shared/vugen-codegen.js').LRE_HELPERS_C.matchAll(/"Code=([^"]*)"/g)].map((m) => m[1]);
    expect(all.length).toBeGreaterThanOrEqual(8);
    for (const c of all) expect(() => new Function(c)).not.toThrow();
  });
});
