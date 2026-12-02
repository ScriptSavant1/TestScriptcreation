'use strict';

/**
 * BUG-190 — a JSON path holding a quote or a backslash (a JSON key can) must be escaped in the extractor code, or the
 * script does not compile. Both copies of the VuGen emitters and Script Studio's DevWeb declaration.
 * An ordinary path is written as before.
 */
const fs = require('fs');
const path = require('path');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8').replace(/^﻿/, '');
// eslint-disable-next-line no-new-func
const studio = new Function(read('shared/vugen-codegen.js') + '\n' + read('studio-codegen.js') + '\nreturn { webHttpCorrCode: webHttpCorrCode, devwebExtractorDecl: devwebExtractorDecl };').call({});

const EMITTERS = { shared: require('../../src/web/public/shared/vugen-codegen.js'), converter: require('../../src/core/vugenCodegen.js') };

describe('BUG-190: JSON paths are escaped in extractor code', () => {
  const quoted = '$.say"hi', slashed = '$.a\\b';
  const corr = (p, all) => ({ name: 'p', extractorType: 'jsonpath', extractorConfig: { path: p, selectAll: all } });

  test.each(Object.keys(EMITTERS))('%s emitters escape quotes and backslashes', (name) => {
    for (const fn of ['emitJson', 'emitJsonAll']) {
      expect(EMITTERS[name][fn]('p', quoted, '')).toContain('"QueryString=$.say\\"hi",');
      expect(EMITTERS[name][fn]('p', slashed, '')).toContain('"QueryString=$.a\\\\b",');
      expect(EMITTERS[name][fn]('p', "$.items[0]['id']", '')).toContain('"QueryString=$.items[0][\'id\']",');
    }
  });

  test('Script Studio: VuGen and DevWeb code', () => {
    expect(studio.webHttpCorrCode(corr(quoted), '')).toContain('"QueryString=$.say\\"hi",');
    for (const all of [false, true]) {
      for (const p of [quoted, slashed]) {
        const decl = studio.devwebExtractorDecl(corr(p, all));
        // the declaration is JavaScript: it must parse and give back the path
        // eslint-disable-next-line no-new-func
        const got = new Function('load', 'return ' + decl)({ JsonPathExtractor: function (n, q) { this.q = q; } });
        expect(got.q).toBe(p);
      }
    }
    expect(studio.devwebExtractorDecl(corr('$.access_token'))).toBe('new load.JsonPathExtractor("p", "$.access_token")');
  });
});
