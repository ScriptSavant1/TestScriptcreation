'use strict';

/**
 * Developer tools — engine/dev-tools.js: each function with a normal, an empty and a malformed input.
 * The extractor and body code is Script Studio's own, loaded as the page loads it.
 */
const fs = require('fs');
const path = require('path');
const D = require('../engine/dev-tools.js');
const os = require('os');
const http = require('http');
const express = require('express');
const server = require('../server.js');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8').replace(/^﻿/, '');
// eslint-disable-next-line no-new-func
const studio = new Function(read('shared/vugen-codegen.js') + '\n' + read('studio-codegen.js') +
  '\nreturn { webHttpCorrCode: webHttpCorrCode, devwebExtractorDecl: devwebExtractorDecl, escBodyBinary: escBodyBinary };').call({});

const b64url = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
const jwt = (payload, header) => `${b64url(header || { alg: 'RS256', typ: 'JWT' })}.${b64url(payload)}.c2ln`;

describe('JSON', () => {
  const src = '{"a":1,"big":12345678901234567890,"e":{},"l":[],"s":"x\\u00e9\\"","n":[true,null,-2.5e3]}';

  test('format matches the usual layout and keeps every literal as written', () => {
    const out = D.jsonFormat(src);
    expect(out).toContain('"big": 12345678901234567890');
    expect(out).toContain('"s": "x\\u00e9\\""');
    expect(out).toContain('"e": {}');
    const plain = { orderId: 'A-1', items: [{ q: 2 }], none: [] };
    expect(D.jsonFormat(JSON.stringify(plain))).toBe(JSON.stringify(plain, null, 4));
  });

  test('minify gives back the text without the spacing', () => {
    expect(D.jsonMinify(D.jsonFormat(src))).toBe(src);
    expect(D.jsonMinify(' "a b" ')).toBe('"a b"');
  });

  test.each([
    ['{\n  "a": 1,\n}', 3, 'property name'],
    ['{"a" 1}', 1, 'colon'],
    ['[1,]', 1, 'value'],
    ['{"a":1', 1, 'ends before'],
    ['{} x', 1, 'after the end'],
    ["{'a':1}", 1, 'property name'],
    ['"tab\there"', 1, 'escaped'],
    ['01', 1, 'after the end'],
    ['', 1, 'nothing'],
  ])('a mistake is named with its line: %j', (text, line, word) => {
    const r = D.jsonCheck(text);
    expect(r.ok).toBe(false);
    expect(r.line).toBe(line);
    expect(r.message).toContain(word);
    expect(() => D.jsonFormat(text)).toThrow(/Line \d+, column \d+/);
  });

  test('accepts and refuses what JSON.parse does', () => {
    for (const t of ['null', '[]', '-0', '1e+2', '{"a":{"b":[1,[2,[]]]}}', '"\\u0041"', ' {"":""} ', '[1 2]', '{,}', '1.', '.5', '"\\x"', '[', '}', 'tru']) {
      let ok = true;
      try { JSON.parse(t); } catch (_) { ok = false; }
      expect([t, D.jsonCheck(t).ok]).toEqual([t, ok]);
    }
  });

  test('very deep nesting does not overflow', () => {
    const deep = '['.repeat(50000) + ']'.repeat(50000);
    expect(D.jsonCheck(deep).ok).toBe(true);
  });

  test('request body for both script formats', () => {
    const t = '{\n "status": "open",\n "total": 61 }';
    expect(D.bodyWeb(t, studio.escBodyBinary)).toBe('"BodyBinary={\\"status\\":\\"open\\",\\"total\\":61}",');
    expect(D.bodyDevWeb(t)).toBe('body: {\n    "status": "open",\n    "total": 61\n},');
    expect(() => D.bodyWeb('nope', studio.escBodyBinary)).toThrow();
  });

  test('a body JavaScript would change is sent as text', () => {
    expect(D.unsafeForJs('{"id":12345678901234567890}')).toBe(true);
    expect(D.unsafeForJs('{"__proto__":1}')).toBe(true);
    expect(D.unsafeForJs('{"a":0.1,"b":1000000000000000000000,"c":123456789012345}')).toBe(false);
    const out = D.bodyDevWeb('{"id": 12345678901234567890}');
    expect(out).toBe('body: "{\\"id\\":12345678901234567890}",');
  });
});

describe('Base64', () => {
  test('encodes and decodes text, also outside ASCII', () => {
    for (const t of ['', 'a', 'Performance test', 'é — 漢 😀', 'x'.repeat(100000)]) {
      expect(D.b64Encode(t)).toBe(Buffer.from(t, 'utf8').toString('base64'));
      if (t) expect(D.b64Decode(D.b64Encode(t))).toMatchObject({ ok: true, binary: false, text: t });
    }
  });

  test('URL-safe form', () => {
    expect(D.b64Encode('>>>???', true)).toBe(Buffer.from('>>>???').toString('base64url'));
    expect(D.b64Decode(Buffer.from('>>>???').toString('base64url')).text).toBe('>>>???');
  });

  test('bytes that are not text are shown in hexadecimal', () => {
    expect(D.b64Decode(Buffer.from([0xff, 0xfe, 0x00]).toString('base64'))).toMatchObject({ binary: true, text: 'ff fe 00', size: 3 });
  });

  test.each(['', '   ', 'not base64!', 'abcde', 'ab=c'])('refuses %j', (t) => {
    expect(D.b64Decode(t).ok).toBe(false);
  });

  test('a Basic sign-in header', () => {
    const v = Buffer.from('loaduser:pa:ss').toString('base64');
    expect(D.basicAuth('Authorization: Basic ' + v)).toEqual({ user: 'loaduser', password: 'pa:ss' });
    expect(D.basicAuth('basic ' + v)).toEqual({ user: 'loaduser', password: 'pa:ss' });
    expect(D.basicAuth(v)).toBeNull();
    expect(D.basicAuth('Basic ' + Buffer.from('nocolon').toString('base64'))).toBeNull();
    expect(D.basicAuth('')).toBeNull();
  });
});

describe('JWT', () => {
  const now = Date.UTC(2026, 11, 1, 10, 0, 0);
  const s = now / 1000;

  test('header, payload, times and what is left', () => {
    const r = D.decodeJwt('Authorization: Bearer ' + jwt({ sub: 'user-104', iat: s - 60, exp: s + 14 * 60 + 5 }), now);
    expect(r).toMatchObject({ ok: true, state: 'valid', note: 'Expires in 14 minutes', alg: 'RS256', signature: 'c2ln' });
    expect(JSON.parse(r.payload).sub).toBe('user-104');
    expect(r.times).toEqual({ iat: (s - 60) * 1000, nbf: null, exp: (s + 845) * 1000 });
  });

  test('expired, not yet valid, no expiry', () => {
    expect(D.decodeJwt(jwt({ exp: s - 7200 }), now)).toMatchObject({ state: 'expired', note: 'Expired 2 hours ago' });
    expect(D.decodeJwt(jwt({ nbf: s + 86400, exp: s + 90000 }), now)).toMatchObject({ state: 'notyet', note: 'Not valid for another 1 day' });
    expect(D.decodeJwt(jwt({ a: 1 }), now)).toMatchObject({ state: 'noexp' });
    expect(D.decodeJwt(jwt({ exp: 'soon' }), now)).toMatchObject({ state: 'noexp' });
  });

  test.each(['', 'abc', 'a.b', 'a.b.c.d.e', 'x.y.z', b64url('{"alg":1}') + '.' + b64url('not json') + '.s'])('refuses %j with a reason', (t) => {
    const r = D.decodeJwt(t, now);
    expect(r.ok).toBe(false);
    expect(r.message).toBeTruthy();
  });

  test('span', () => {
    expect([D.span(1000), D.span(59000), D.span(60000), D.span(-7200000), D.span(0)]).toEqual(['1 second', '59 seconds', '1 minute', '2 hours', '0 seconds']);
  });
});

describe('URL', () => {
  test('encode and decode', () => {
    expect(D.urlEncode('a b&c=é')).toBe('a%20b%26c%3D%C3%A9');
    expect(D.urlDecode('a%20b%26c%3D%C3%A9')).toEqual({ ok: true, text: 'a b&c=é' });
    expect(D.urlEncode('')).toBe('');
    expect(D.urlEncode('x\uD800y')).toBe('x%EF%BF%BDy');
  });

  test('a bad % is named', () => {
    expect(D.urlDecode('100% sure')).toMatchObject({ ok: false, message: expect.stringContaining('position 4') });
    expect(D.urlDecode('%ff')).toMatchObject({ ok: false, message: expect.stringContaining('UTF-8') });
  });

  test('query table: from a URL or a query by itself; {{variables}} stay', () => {
    expect(D.queryTable('https://shop.example.com/s?q=wireless+mouse&p=%7Bx%7D&v={{id}}&flag#top')).toEqual([
      { name: 'q', value: 'wireless mouse' }, { name: 'p', value: '{x}' }, { name: 'v', value: '{{id}}' }, { name: 'flag', value: '' },
    ]);
    expect(D.queryTable('a=1&b=%zz')).toEqual([{ name: 'a', value: '1' }, { name: 'b', value: '%zz' }]);
    expect(D.queryTable('https://shop.example.com/path')).toEqual([]);
    expect(D.queryTable('')).toEqual([]);
  });
});

describe('XML', () => {
  const src = '<?xml version="1.0"?><order xmlns="http://example.com/o"><id>A-1</id><items><item sku="K>1"/></items><note><![CDATA[a<b]]></note><!-- c --></order>';

  test('format and minify', () => {
    const out = D.xmlFormat(src);
    expect(out.split('\n')).toEqual(['<?xml version="1.0"?>', '<order xmlns="http://example.com/o">', '    <id>A-1</id>', '    <items>',
      '        <item sku="K>1"/>', '    </items>', '    <note><![CDATA[a<b]]></note>', '    <!-- c -->', '</order>']);
    expect(D.xmlMinify(out)).toBe(src);
  });

  test('text is never changed', () => {
    const mixed = '<p>one <b>two</b> three</p>';
    expect(D.xmlFormat(mixed)).toBe(mixed);
    const kept = '<a xml:space="preserve">\n  <b> </b>\n</a>';
    expect(D.xmlMinify(kept)).toBe(kept);
    expect(D.xmlMinify('<a>   </a>')).toBe('<a>   </a>');
  });

  test.each(['', 'text', '<a><b></a></b>', '<a>', '</a>', '<a/><b/>', '<a></a>x', '<a b="1></a>'])('refuses %j', (t) => {
    expect(() => D.xmlFormat(t)).toThrow();
  });
});

describe('what was pasted', () => {
  test.each([
    [jwt({ a: 1 }), 'jwt'], ['Bearer ' + jwt({ a: 1 }), 'jwt'], ['{"a":1}', 'json'], ['[1', 'json'], ['<a/>', 'xml'],
    ['https://shop.example.com/?a=1', 'url'], ['a%20b', 'url'], ['Basic ' + Buffer.from('u:p').toString('base64'), 'b64'],
    ['UGVyZm9ybWFuY2UgdGVzdDE=', 'b64'], ['', ''], ['hello world', ''], ['performancetest', ''],
  ])('%j → %s', (t, kind) => { expect(D.detect(t)).toBe(kind); });
});

describe('extractor code is Script Studio\'s own', () => {
  test('parameter name from the path', () => {
    expect(['$.access_token', '$.items[0].sku', "$['a-b']", '/order/id', '//item/@sku', '$', ''].map(D.pathName))
      .toEqual(['access_token', 'sku', 'a_b', 'id', 'sku', 'value', 'value']);
  });

  test('JSON path', () => {
    const r = D.extractor('jsonpath', '$.access_token', studio);
    expect(r.web).toContain('web_reg_save_param_json("ParamName=access_token",');
    expect(r.web.startsWith('web_reg_save_param_json(')).toBe(true);   // at the margin, no leading tab
    expect(r.web.endsWith('LAST);')).toBe(true);                       // nothing trailing, nothing cut
    expect(r.web).toContain('"QueryString=$.access_token",');
    expect(r.devweb).toBe('new load.JsonPathExtractor("access_token", "$.access_token")');
  });

  test('XPath: local-name() steps for VuGen, plain names for DevWeb', () => {
    const r = D.extractor('xpath', '/order/id', studio);
    expect(r.web).toContain("\"QueryString=/*[local-name()='order']/*[local-name()='id']\",");
    expect(r.devweb).toBe('new load.XpathExtractor("id", "/order/id")');
  });
});

describe('the on / off switch', () => {
  const file = path.join(os.tmpdir(), 'dev-tools-switch-' + process.pid + '.json');
  let warn;
  beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { warn.mockRestore(); if (fs.existsSync(file)) fs.unlinkSync(file); });

  test('the shipped file turns the tools on', () => { expect(server.enabled()).toBe(true); });

  test('true and false are followed, a byte order mark does no harm', () => {
    fs.writeFileSync(file, '{ "enabled": false }');
    expect(server.enabled(file)).toBe(false);
    fs.writeFileSync(file, '\uFEFF{"enabled":true}');
    expect(server.enabled(file)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });

  test.each(['{ "enabled": "no" }', '{ enabled: false }', ''])('a file that cannot be used (%j) leaves them on and says so', (text) => {
    fs.writeFileSync(file, text);
    expect(server.enabled(file)).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('the page and its files answer 404 while off', async () => {
    let on = true;
    const app = express();
    server.mount(app, express, () => on);
    const listener = app.listen(0);
    const status = (url) => new Promise((done, fail) => http.get('http://127.0.0.1:' + listener.address().port + url, (r) => { r.resume(); done(r.statusCode); }).on('error', fail));
    const urls = ['/dev-tools', '/converter/dev-tools', '/dt/page.js', '/converter/dt/engine/dev-tools.js'];
    try {
      for (const u of urls) expect([u, await status(u)]).toEqual([u, 200]);
      on = false;
      for (const u of urls) expect([u, await status(u)]).toEqual([u, 404]);
    } finally { listener.close(); }
  });
});

describe('click to get the path', () => {
  const E = require('../../src/web/public/portal/studio-editor.js');
  const text = [
    '{',
    '  "id": "A-1",',
    '  "customer": { "email": "a@example.com", "content type": "x", "it\'s": 1 },',
    '  "items": [',
    '    { "sku": "B-1", "tags": ["new", "gift"] },',
    '    { "sku": "P-4", "tags": [] }',
    '  ],',
    '  "empty": [],',
    '  "mixed": [1, { "a": 2 }],',
    '  "orders": [ { "lines": [ { "n": 1 }, { "n": 2 } ] } ],',
    '  "last": null',
    '}',
  ].join('\n');
  const nodes = D.jsonNodes(text);
  const at = (what, from) => text.indexOf(what, from ? text.indexOf(from) : 0) + 1;
  const pick = (what, from) => D.jsonPick(nodes, at(what, from));
  const pathOf = (what, from) => D.jsonPathOf(pick(what, from).path);

  test('a value or its name gives the same path', () => {
    expect(pathOf('a@example.com')).toBe('$.customer.email');
    expect(pathOf('"email"')).toBe('$.customer.email');
    expect(pick('a@example.com').choice).toBe(false);
    expect(text.slice(...pick('a@example.com').mark)).toBe('"a@example.com"');
    expect(pathOf('null')).toBe('$.last');
  });
  test('names that need brackets', () => {
    expect(pathOf('content type')).toBe("$.customer['content type']");
    expect(pathOf('it\'s')).toBe('$.customer["it\'s"]');
    expect(D.jsonPathOf(['*'])).toBeNull();
    expect(D.jsonPathOf(['a\'b"c'])).toBeNull();
  });
  test('inside a list: this one, or all of the innermost list', () => {
    const p = pick('P-4');
    expect(p.choice).toBe(true);
    expect(D.jsonPathOf(p.path)).toBe('$.items[1].sku');
    expect(D.jsonPathOf(D.jsonPathAll(p.path))).toBe('$.items[*].sku');
    const deep = pick('2 }', '"orders"');
    expect(D.jsonPathOf(deep.path)).toBe('$.orders[0].lines[1].n');
    expect(D.jsonPathOf(D.jsonPathAll(deep.path))).toBe('$.orders[0].lines[*].n');
  });
  test('a list: of objects asks which field, of values takes all, otherwise the list itself', () => {
    expect(pick('"items"')).toMatchObject({ kind: 'fields', fields: ['sku'], count: 2, path: ['items'] });
    expect(D.jsonPathOf(pick('"tags"').path)).toBe('$.items[0].tags[*]');
    expect(pathOf('"empty"')).toBe('$.empty');
    expect(pathOf('"mixed"')).toBe('$.mixed');
  });
  test('brackets, the end of a word, the whole text and blank places', () => {
    expect(D.jsonPathOf(D.jsonPick(nodes, text.indexOf('{ "email"')).path)).toBe('$.customer');
    expect(D.jsonPathOf(D.jsonPick(nodes, text.indexOf('"A-1"') + 5).path)).toBe('$.id');
    expect(D.jsonPick(nodes, 0)).toBeNull();
    expect(D.jsonPick(nodes, 2)).toBeNull();
    const list = '[{"a":1},{"a":2}]';
    expect(D.jsonPick(D.jsonNodes(list), 0)).toMatchObject({ kind: 'fields', fields: ['a'], path: [] });
    expect(D.jsonPathOf(D.jsonPick(D.jsonNodes(list), list.indexOf('2')).path)).toBe('$[1].a');
  });
  test('every path a click can give is one Studio\'s reader follows to the clicked value', () => {
    const doc = JSON.parse(text);
    nodes.filter((n) => n.type === 'value').forEach((n) => {
      const found = E.jnodes(doc, D.jsonPathOf(n.path));
      expect(found.nodes).toEqual([JSON.parse(text.slice(n.s, n.e))]);
    });
  });
  test('very deep JSON is walked without running out of stack', () => {
    const deep = '['.repeat(20000) + ']'.repeat(20000);
    expect(D.jsonNodes(deep).length).toBe(20000);
  });
  test('all matches: SelectAll and a list in the code', () => {
    const one = D.extractor('jsonpath', '$.items[1].sku', studio), all = D.extractor('jsonpath', '$.items[*].sku', studio, true);
    expect(one.web).not.toMatch(/SelectAll/);
    expect(all.web).toMatch(/"SelectAll=Yes",/);
    expect(all.devweb).toBe('new load.JsonPathExtractor("sku", "$.items[*].sku", true)');
  });
});
