'use strict';

/**
 * BUG-193: non-ASCII text in a JWT claim (or in a token whose hash goes into "ath").
 *
 * What the real VuGen engine does (checked with VuGen 2026.3, script encoding ANSI as the tools write it): the text of a LoadRunner parameter, or of a
 * C string in the script, reaches JavaScript as ONE CHARACTER FOR EACH BYTE. UTF-8 text is therefore already encoded when the library sees it, and
 * encoding it again wrote "u-umlaut" as C3 83 C2 BC (and an emoji as four garbled characters) in every token. In a JavaScript engine that decodes
 * text (Node, or a VuGen script in UTF-8) a character outside the Basic Multilingual Plane came as two surrogates, written as two 3-byte halves.
 *
 * _strToBytes now: a string that is only bytes (every character 0 to 255) and is well-formed UTF-8 is kept as it is; every other string is encoded
 * as UTF-8, a surrogate pair as one 4-byte character, a surrogate with no partner as U+FFFD (what TextEncoder does). These tests check that against
 * Node's own UTF-8, and carry it through real tokens (verified with Node's crypto).
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

jest.setTimeout(120000);

const SRC = fs.readFileSync(process.env.LRE_UTILS_PATH || path.resolve(__dirname, '../../lre-utils.js'), 'utf8');
function engine() {
  const store = {};
  const ctx = vm.createContext({ LR: { getParam: (k) => (store[k] !== undefined ? store[k] : ''), setParam: (k, v) => { store[k] = String(v); } } });
  vm.runInContext(SRC, ctx, { filename: 'lre-utils.js' });
  return { ctx, store };
}
const e = engine();
const bytes = (s) => Array.from(e.ctx._strToBytes(s));
/** What VuGen's engine gives for text that is bytes: one character for each byte. */
const asBytesString = (text) => Buffer.from(text, 'utf8').toString('latin1');
const seg = (s) => Buffer.from(s, 'base64url');

describe('_strToBytes: the text as UTF-8, the same as Node writes it', () => {
  test.each([
    ['ASCII', 'plain text 123 "q" \\ {}'],
    ['empty', ''],
    ['Latin letters', 'café üñ'],
    ['a character in the Basic Multilingual Plane', '中文 € Ж'],
    ['an emoji (a surrogate pair)', 'a\u{1F600}b'],
    ['several characters outside the plane', '\u{1F600}\u{1F4A9}\u{10FFFF}\u{10000}'],
    ['mixed', 'xü中\u{1F600}y'],
  ])('a decoded string: %s', (name, s) => {
    expect(bytes(s)).toEqual(Array.from(Buffer.from(s, 'utf8')));
  });

  test('a surrogate with no partner is U+FFFD, as TextEncoder writes it', () => {
    for (const s of ['a\ud83db', '\ude00', 'a\ud83d', '\ud83d😀', 'x\ude00\ud83dy']) {
      expect([s, bytes(s)]).toEqual([s, Array.from(Buffer.from(s, 'utf8'))]);
    }
  });

  test('500 random decoded strings, with characters from every range, equal Node\'s UTF-8', () => {
    const pick = [() => 32 + Math.floor(Math.random() * 95), () => 128 + Math.floor(Math.random() * 128), () => 256 + Math.floor(Math.random() * 1800),
      () => 0x800 + Math.floor(Math.random() * 0xd000), () => 0xe000 + Math.floor(Math.random() * 0x1fff), () => 0x10000 + Math.floor(Math.random() * 0xfffff)];
    for (let i = 0; i < 500; i++) {
      let s = '';
      const n = Math.floor(Math.random() * 12);
      for (let j = 0; j < n; j++) s += String.fromCodePoint(pick[Math.floor(Math.random() * pick.length)]());
      // a text of characters below 256 that happens to be well-formed UTF-8 (e.g. "Ã¼") is, by design, taken as bytes: not a case here
      if (/[\x80-\xff]/.test(s) && s.split('').every((c) => c.charCodeAt(0) < 256)) { try { new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(s, 'latin1')); continue; } catch (e) { /* not UTF-8: encoded as characters */ } }
      expect(bytes(s)).toEqual(Array.from(Buffer.from(s, 'utf8')));
    }
  });
});

describe('_strToBytes: text that is already bytes (what the real engine gives) is kept', () => {
  test.each([
    ['u-umlaut', 'ü'],
    ['e-acute and a space', 'café au lait'],
    ['an emoji', 'a\u{1F600}b'],
    ['Chinese', '中文'],
    ['all of them', 'ü \u{1F600} 中 café €'],
  ])('UTF-8 bytes, one character each: %s comes out as the same bytes', (name, text) => {
    const s = asBytesString(text);
    expect(s.split('').every((c) => c.charCodeAt(0) < 256)).toBe(true);
    expect(bytes(s)).toEqual(Array.from(Buffer.from(text, 'utf8')));
  });

  test('500 random UTF-8 byte strings come out unchanged', () => {
    for (let i = 0; i < 500; i++) {
      let t = '';
      const n = 1 + Math.floor(Math.random() * 10);
      for (let j = 0; j < n; j++) t += String.fromCodePoint([0x41 + (j % 20), 0xe9, 0x416, 0x4e2d, 0x20ac, 0x1f600][Math.floor(Math.random() * 6)]);
      expect(bytes(asBytesString(t))).toEqual(Array.from(Buffer.from(t, 'utf8')));
    }
  });

  test('bytes that are NOT well-formed UTF-8 (Latin-1 text) are encoded as characters, as before', () => {
    // "e-acute" as the single byte E9 (Latin-1 / ANSI), a lone continuation byte, a truncated sequence
    expect(bytes('café')).toEqual([99, 97, 102, 0xc3, 0xa9]);
    expect(bytes('a¼b')).toEqual([97, 0xc2, 0xbc, 98]);
    expect(bytes('xÃ')).toEqual([120, 0xc3, 0x83]);
    expect(bytes('ð\u009f\u0098')).toEqual([0xc3, 0xb0, 0xc2, 0x9f, 0xc2, 0x98]);
  });

  test.each([
    ['too long a form of a character (C0 80)', [0xc0, 0x80]],
    ['too long a form (E0 80 80)', [0xe0, 0x80, 0x80]],
    ['a surrogate written in UTF-8 (ED A0 80)', [0xed, 0xa0, 0x80]],
    ['above U+10FFFF (F4 90 80 80)', [0xf4, 0x90, 0x80, 0x80]],
    ['a lead byte F8', [0xf8, 0x88, 0x80, 0x80, 0x80]],
    ['a lead byte with the wrong continuation (C3 28)', [0xc3, 0x28]],
    ['a truncated sequence at the end (E2 82)', [0xe2, 0x82]],
  ])('malformed UTF-8 is not kept as it is: %s', (name, arr) => {
    const s = String.fromCharCode(...arr);
    const out = bytes(s);
    expect(out).not.toEqual(arr);
    expect(out).toEqual(Array.from(Buffer.from(s, 'utf8')));   // each character encoded as a character
  });

  test('valid UTF-8 edge cases are kept: U+0080, U+07FF, U+0800, U+FFFF, U+10000, U+10FFFF', () => {
    for (const cp of [0x80, 0x7ff, 0x800, 0xd7ff, 0xe000, 0xffff, 0x10000, 0x10ffff]) {
      const text = String.fromCodePoint(cp);
      expect([cp, bytes(asBytesString(text))]).toEqual([cp, Array.from(Buffer.from(text, 'utf8'))]);
    }
  });

  test('a string with a character above 255 is never read as bytes', () => {
    expect(bytes('Ã¼中')).toEqual(Array.from(Buffer.from('Ã¼中', 'utf8')));
  });
});

describe('tokens with non-ASCII claims', () => {
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const verify = (t) => { const [h, p, s] = t.split('.'); const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end(); return v.verify({ key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url')); };
  const TEXT = 'café ü 中 \u{1F600}';

  test('claims that came as bytes (the real engine): the token holds the text once, as UTF-8, and verifies', () => {
    const t = e.ctx.createJWTFromMap(JSON.stringify({ note: asBytesString(TEXT), lit: asBytesString('\u{1F600}') }), asBytesString('kü'), rsa.privateKey);
    expect(verify(t)).toBe(true);
    const p = JSON.parse(seg(t.split('.')[1]).toString('utf8'));
    expect(p.note).toBe(TEXT);
    expect(p.lit).toBe('\u{1F600}');
    expect(JSON.parse(seg(t.split('.')[0]).toString('utf8')).kid).toBe('kü');
    expect(seg(t.split('.')[1]).includes(Buffer.from('c383', 'hex'))).toBe(false);   // no double encoding
  });

  test('claims that came decoded (Node, or a script in UTF-8): the same bytes, an emoji as four bytes', () => {
    const t = e.ctx.createJWT(TEXT, 'aud', 'scope', 'k', rsa.privateKey);
    expect(verify(t)).toBe(true);
    const payload = seg(t.split('.')[1]);
    expect(JSON.parse(payload.toString('utf8')).iss).toBe(TEXT);
    expect(payload.includes(Buffer.from('f09f9880', 'hex'))).toBe(true);
    expect(payload.includes(Buffer.from('eda0bd', 'hex'))).toBe(false);                // no half of a surrogate pair
  });

  test('the same text as bytes or as characters gives the same token body', () => {
    const a = e.ctx.createJWT(TEXT, 'aud', 'scope', 'k', rsa.privateKey), b = e.ctx.createJWT(asBytesString(TEXT), 'aud', 'scope', 'k', rsa.privateKey);
    expect(JSON.parse(seg(a.split('.')[1]).toString('utf8')).iss).toBe(JSON.parse(seg(b.split('.')[1]).toString('utf8')).iss);
  });

  test('"ath" of a token with non-ASCII text hashes the UTF-8 bytes of the text, whichever way the text came', () => {
    e.ctx.initDpopKey('');
    const token = 'tokén-\u{1F600}';
    const want = crypto.createHash('sha256').update(Buffer.from(token, 'utf8')).digest('base64url');
    for (const arg of [token, asBytesString(token)]) {
      const proof = e.ctx.generateDpopProof('https://a.example/x', 'GET', arg);
      expect(JSON.parse(seg(proof.split('.')[1]).toString('utf8')).ath).toBe(want);
    }
  });

  test('ASCII tokens and every earlier ASCII result are unchanged', () => {
    const t = e.ctx.createJWT('client-1', 'https://a.example/t', 'read', 'kid-1', rsa.privateKey);
    expect(verify(t)).toBe(true);
    expect(seg(t.split('.')[0]).toString('utf8')).toBe('{"alg":"PS256","typ":"JWT","kid":"kid-1"}');
  });
});
