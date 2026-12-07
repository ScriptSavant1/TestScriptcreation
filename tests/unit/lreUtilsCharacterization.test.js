'use strict';

/**
 * Characterization tests for lre-utils.js (the VuGen JWT / DPoP / PKCE library), written BEFORE the library is
 * trimmed or sped up. They pin what the library does today so that any later change that alters it is caught:
 *
 *   - the public surface the generators emit (names and argument counts)
 *   - the exact shape of every token (header text, payload key order, claim values)
 *   - every signature, checked with Node's own crypto, never with the library's own maths
 *   - known-answer vectors for SHA-256, HMAC-SHA-256 and ECDSA (RFC 6979, A.2.5)
 *   - the state contract across iterations (VuGen empties its JavaScript engine each iteration, BUG-092)
 *   - every kind of bad input, and what the library does with it today
 *
 * Tests marked KNOWN LIMITATION pin behaviour that is wrong or surprising but has been that way so far. They are
 * here so a change is deliberate: change the expected value only when the owner has decided to change the behaviour.
 *
 * Set LRE_STRESS=1 for the long run (1000 DPoP proofs, 200 JWTs); the default run keeps the suite short.
 * Keys are generated fresh in each run; nothing secret is stored here.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

jest.setTimeout(180000);

const STRESS = !!process.env.LRE_STRESS;
const N_PROOFS = STRESS ? 1000 : 30;
const N_JWTS = STRESS ? 200 : 8;
// LRE_UTILS_PATH lets the same tests run against another copy (a backup, or a changed library) without editing this file.
const SRC = fs.readFileSync(process.env.LRE_UTILS_PATH || path.resolve(__dirname, '../../lre-utils.js'), 'utf8');

/** A LoadRunner parameter store that outlives any number of JavaScript engines. */
function makeParams(initial) {
  const store = Object.assign({}, initial || {});
  const calls = { set: [] };
  return {
    store,
    calls,
    LR: {
      getParam: (k) => (store[k] !== undefined ? store[k] : ''),
      setParam: (k, v) => { calls.set.push(k); store[k] = String(v); },
    },
  };
}

/** One fresh JavaScript engine holding the library, like one iteration after VuGen emptied it. */
function newEngine(params) {
  const p = params || makeParams();
  const ctx = vm.createContext({ LR: p.LR });
  vm.runInContext(SRC, ctx, { filename: 'lre-utils.js' });
  return { ctx, params: p, run: (code) => vm.runInContext(code, ctx) };
}

const dec = (seg) => JSON.parse(Buffer.from(seg, 'base64url').toString('utf8'));
const rawSeg = (seg) => Buffer.from(seg, 'base64url').toString('utf8');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function verifyPs256(token, publicKey, saltLength) {
  const [h, p, s] = token.split('.');
  const v = crypto.createVerify('RSA-SHA256');
  v.update(h + '.' + p);
  v.end();
  return v.verify(
    { key: publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: saltLength === undefined ? crypto.constants.RSA_PSS_SALTLEN_DIGEST : saltLength },
    Buffer.from(s, 'base64url'),
  );
}

function verifyEs256(proof, publicKeyObject) {
  const [h, p, s] = proof.split('.');
  const key = publicKeyObject || crypto.createPublicKey({ key: dec(h).jwk, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
}

// Errors thrown inside the library's own engine are not instances of this realm's TypeError / SyntaxError: compare the name.
const errName = (fn) => { try { fn(); } catch (e) { return e && e.name; } return null; };
const b64u = (buf) => Buffer.from(buf).toString('base64url');
const sha256b64u = (s) => b64u(crypto.createHash('sha256').update(s).digest());
const BS = String.fromCharCode(92);

// Keys of several kinds, made once.
const rsa2048 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const rsa2048p1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } });
const rsa3072 = crypto.generateKeyPairSync('rsa', { modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const ecKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256', publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });

/* ------------------------------------------------------------------------------------------------------------ */
describe('public surface the generators rely on', () => {
  const eng = newEngine();
  const expected = {
    initDpopKey: 1, generateDpopProof: 3, generateDpopProofs: 1, generatePkce: 0,
    createJWT: 5, createJWTFromMap: 3, refreshJWT: 6, refreshJWTFromMap: 4,
  };
  test.each(Object.entries(expected))('%s is a function taking %i arguments', (name, arity) => {
    expect(typeof eng.ctx[name]).toBe('function');
    expect(eng.ctx[name].length).toBe(arity);
  });

  test('loading the library calls nothing in LoadRunner and sets no parameter', () => {
    expect(eng.params.calls.set).toEqual([]);
  });

  test('the file stays light: it was 76,728 bytes before the speed-ups and the clean-up, and must not grow back past 70,000', () => {
    expect(fs.statSync(path.resolve(__dirname, '../../lre-utils.js')).size).toBeLessThan(70000);
  });

  test('the readable file and the shipped .dat copy are the same bytes', () => {
    expect(fs.readFileSync(path.resolve(__dirname, '../../lre-utils.dat')).equals(fs.readFileSync(path.resolve(__dirname, '../../lre-utils.js')))).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('known-answer vectors for the primitives', () => {
  const eng = newEngine();
  const bytes = (s) => Array.from(Buffer.from(s, 'latin1'));

  test('SHA-256 of the standard strings', () => {
    const hex = (arr) => Buffer.from(arr).toString('hex');
    expect(hex(eng.ctx._sha256([]))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex(eng.ctx._sha256(bytes('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(eng.ctx._sha256(bytes('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')))).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  test('SHA-256 equals Node for lengths around every block boundary', () => {
    for (const len of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 121, 127, 128, 129, 255, 300, 1000]) {
      const data = crypto.randomBytes(len);
      expect(Buffer.from(eng.ctx._sha256(Array.from(data))).toString('hex')).toBe(crypto.createHash('sha256').update(data).digest('hex'));
    }
  });

  test('HMAC-SHA-256: RFC 4231 test case 1, and random keys including one longer than a block', () => {
    const key = new Array(20).fill(0x0b);
    expect(Buffer.from(eng.ctx._hmacSha256(key, bytes('Hi There'))).toString('hex')).toBe('b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
    for (const klen of [1, 16, 32, 64, 65, 131]) {
      const k = crypto.randomBytes(klen), d = crypto.randomBytes(77);
      expect(Buffer.from(eng.ctx._hmacSha256(Array.from(k), Array.from(d))).toString('hex')).toBe(crypto.createHmac('sha256', k).update(d).digest('hex'));
    }
  });

  test('base64 and base64url equal Node for lengths 0 to 20, with and without padding rules', () => {
    for (let len = 0; len <= 20; len++) {
      const d = crypto.randomBytes(len);
      expect(eng.ctx._b64Encode(Array.from(d))).toBe(d.toString('base64'));
      expect(eng.ctx._b64uEncode(Array.from(d))).toBe(d.toString('base64url'));
      expect(Buffer.from(eng.ctx._b64uDecode(d.toString('base64url'))).equals(d)).toBe(true);
    }
  });

  test('ECDSA P-256: RFC 6979 A.2.5 key and message "sample" give the published r, and s in low form', () => {
    const x = Array.from(Buffer.from('C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721', 'hex'));
    const sig = Buffer.from(eng.ctx._ecdsaSign(x, bytes('sample')));
    expect(sig.length).toBe(64);
    const n = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
    const sPublished = BigInt('0xf7cb1c942d657c41d436c7a1b6e29f65f3e900dbb9aff4064dc4ab2f843acda8');
    expect(sig.subarray(0, 32).toString('hex')).toBe('efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716');
    expect(BigInt('0x' + sig.subarray(32).toString('hex'))).toBe(n - sPublished); // the published s is the high one: the library flips it
    // and Node accepts it for the matching public key
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(Buffer.from(x));
    const pub = ecdh.getPublicKey();
    const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33)) }, format: 'jwk' });
    expect(crypto.verify('sha256', Buffer.from('sample'), { key, dsaEncoding: 'ieee-p1363' }, sig)).toBe(true);
  });

  test('ECDSA signing is deterministic for the same key and message, and different for another message', () => {
    const k = Array.from(crypto.randomBytes(32)); k[0] &= 0x7f;
    const a = eng.ctx._ecdsaSign(k, bytes('one')), b = eng.ctx._ecdsaSign(k, bytes('one')), c = eng.ctx._ecdsaSign(k, bytes('two'));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Buffer.from(a).equals(Buffer.from(c))).toBe(false);
  });

  test('_decodeHtmlEntities decodes the entities a key arrives with, and leaves the ones it never handled', () => {
    expect(eng.ctx._decodeHtmlEntities('a&amp;b&#10;c&#xA;d&lt;e&gt;f&quot;g&#39;h&#13;i&#xD;j')).toBe('a&b\nc\nd<e>f"g\'h\ri\rj');
    expect(eng.ctx._decodeHtmlEntities('p&#x41;q&#65;r')).toBe('pAqAr'); // numeric entities in general
    // KNOWN LIMITATION: &apos; and named entities beyond the five basic ones are left as they are
    expect(eng.ctx._decodeHtmlEntities('x&apos;y&nbsp;z')).toBe('x&apos;y&nbsp;z');
  });

  test('_uuidv4 gives version-4 identifiers that do not repeat', () => {
    const ids = Array.from({ length: 300 }, () => eng.ctx._uuidv4());
    ids.forEach((id) => expect(id).toMatch(UUID_V4));
    expect(new Set(ids).size).toBe(300);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('createJWT (PS256): positive', () => {
  const eng = newEngine();

  test('the header text is exactly this, in this key order', () => {
    const t = eng.ctx.createJWT('client-1', 'https://auth.example.com/token', 'read write', 'kid-1', rsa2048.privateKey);
    expect(rawSeg(t.split('.')[0])).toBe('{"alg":"PS256","typ":"JWT","kid":"kid-1"}');
  });

  test('the payload has these claims in this order, exp is iat + 300, jti is a version-4 UUID', () => {
    const before = Math.floor(Date.now() / 1000);
    const t = eng.ctx.createJWT('client-1', 'https://auth.example.com/token', 'read write', 'kid-1', rsa2048.privateKey);
    const after = Math.floor(Date.now() / 1000);
    const p = dec(t.split('.')[1]);
    expect(Object.keys(p)).toEqual(['iss', 'sub', 'aud', 'scope', 'iat', 'exp', 'jti']);
    expect(p).toMatchObject({ iss: 'client-1', sub: 'client-1', aud: 'https://auth.example.com/token', scope: 'read write' });
    expect(p.iat).toBeGreaterThanOrEqual(before);
    expect(p.iat).toBeLessThanOrEqual(after);
    expect(p.exp).toBe(p.iat + 300);
    expect(p.jti).toMatch(UUID_V4);
  });

  test.each([
    ['PKCS#8, real newlines', () => rsa2048.privateKey, rsa2048.publicKey],
    ['PKCS#1, real newlines', () => rsa2048p1.privateKey, rsa2048p1.publicKey],
    ['3072-bit key', () => rsa3072.privateKey, rsa3072.publicKey],
    ['PKCS#8 with the two characters backslash-n for each newline (default.cfg form)', () => rsa2048.privateKey.split('\n').join(BS + 'n'), rsa2048.publicKey],
    ['PKCS#8 with backslash-r backslash-n', () => rsa2048.privateKey.split('\n').join(BS + 'r' + BS + 'n'), rsa2048.publicKey],
    ['PKCS#8 with &#10; for each newline (XML / JMX export)', () => rsa2048.privateKey.split('\n').join('&#10;'), rsa2048.publicKey],
    ['PKCS#8 with &#xA;', () => rsa2048.privateKey.split('\n').join('&#xA;'), rsa2048.publicKey],
    ['PKCS#8 with CRLF line ends', () => rsa2048.privateKey.split('\n').join('\r\n'), rsa2048.publicKey],
    ['PKCS#8 on one line with spaces', () => rsa2048.privateKey.split('\n').join(' '), rsa2048.publicKey],
    ['PKCS#8 with blanks around it', () => '  \n' + rsa2048.privateKey + '\n  ', rsa2048.publicKey],
    ['PKCS#8 with the markers cut off (body only)', () => rsa2048.privateKey.replace(/-----[^-]+-----/g, ''), rsa2048.publicKey],
  ])('signature verifies with Node: %s', (name, secret, pub) => {
    const t = newEngine().ctx.createJWT('c', 'a', 's', 'k', secret());
    expect(verifyPs256(t, pub)).toBe(true);
    expect(t.split('.').length).toBe(3);
  });

  test('two tokens for the same input differ in jti and signature (random salt), and both verify', () => {
    const a = eng.ctx.createJWT('c', 'a', 's', 'k', rsa2048.privateKey), b = eng.ctx.createJWT('c', 'a', 's', 'k', rsa2048.privateKey);
    expect(a).not.toBe(b);
    expect(dec(a.split('.')[1]).jti).not.toBe(dec(b.split('.')[1]).jti);
    expect(verifyPs256(a, rsa2048.publicKey) && verifyPs256(b, rsa2048.publicKey)).toBe(true);
  });

  test(`${N_JWTS} tokens in a row all verify (one engine, key cached)`, () => {
    for (let i = 0; i < N_JWTS; i++) {
      expect(verifyPs256(eng.ctx.createJWT('c' + i, 'a', 's', 'k', rsa2048.privateKey), rsa2048.publicKey)).toBe(true);
    }
  });

  test('the signature uses a 32-byte salt (a verifier that expects another salt length rejects it)', () => {
    const t = eng.ctx.createJWT('c', 'a', 's', 'k', rsa2048.privateKey);
    expect(verifyPs256(t, rsa2048.publicKey, 32)).toBe(true);
    expect(verifyPs256(t, rsa2048.publicKey, 20)).toBe(false);
  });

  test('the signature is as long as the key (256 bytes for 2048 bits, 384 for 3072)', () => {
    expect(Buffer.from(eng.ctx.createJWT('c', 'a', 's', 'k', rsa2048.privateKey).split('.')[2], 'base64url').length).toBe(256);
    expect(Buffer.from(eng.ctx.createJWT('c', 'a', 's', 'k', rsa3072.privateKey).split('.')[2], 'base64url').length).toBe(384);
  });

  test('quotes, backslashes and non-ASCII letters inside the Basic Multilingual Plane survive', () => {
    const t = eng.ctx.createJWT('ü"\\中', 'a', '', 'kü', rsa2048.privateKey);
    expect(dec(t.split('.')[1])).toMatchObject({ iss: 'ü"\\中', scope: '' });
    expect(dec(t.split('.')[0]).kid).toBe('kü');
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
  });

  test('BUG-193: a character outside the Basic Multilingual Plane (an emoji) is written as one 4-byte UTF-8 character (more in lreUtilsUtf8.test.js)', () => {
    const t = eng.ctx.createJWT('a😀b', 'a', 's', 'k', rsa2048.privateKey);
    expect(dec(t.split('.')[1]).iss).toBe('a😀b');
    expect(Buffer.from(t.split('.')[1], 'base64url').includes(Buffer.from('f09f9880', 'hex'))).toBe(true);
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('createJWTFromMap (PS256, any claims): positive', () => {
  const eng = newEngine();
  const claims = (obj) => JSON.stringify(obj);
  const payloadOf = (t) => dec(t.split('.')[1]);
  const headerOf = (t) => dec(t.split('.')[0]);

  test('default header text and the claims the library adds itself, first', () => {
    const t = eng.ctx.createJWTFromMap(claims({ iss: 'x', 'custom-intent-id': 'abc' }), 'k1', rsa2048.privateKey);
    expect(rawSeg(t.split('.')[0])).toBe('{"alg":"PS256","typ":"JWT","kid":"k1"}');
    const p = payloadOf(t);
    expect(Object.keys(p)).toEqual(['iat', 'exp', 'jti', 'iss', 'custom-intent-id']);
    expect(p.exp - p.iat).toBe(300);
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
  });

  test('_typ and _alg change the header text only and never reach the payload', () => {
    const t = eng.ctx.createJWTFromMap(claims({ _typ: 'JWS', _alg: 'RS256', a: 1 }), 'k', rsa2048.privateKey);
    expect(headerOf(t)).toEqual({ alg: 'RS256', typ: 'JWS', kid: 'k' });
    expect(Object.keys(payloadOf(t))).not.toContain('_typ');
    expect(Object.keys(payloadOf(t))).not.toContain('_alg');
    // KNOWN LIMITATION: the header says RS256 but the signature is still PS256 (BUGS.md, "PS256-only")
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
    expect(crypto.createVerify('RSA-SHA256').update(t.split('.').slice(0, 2).join('.')).verify({ key: rsa2048.publicKey, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(t.split('.')[2], 'base64url'))).toBe(false);
  });

  test.each([
    [0, 0], [60, 60], [-5, -5], ['60', 60], [86400, 86400],
  ])('_expOffset %p gives exp = iat + %p', (offset, delta) => {
    const p = payloadOf(eng.ctx.createJWTFromMap(claims({ _expOffset: offset }), 'k', rsa2048.privateKey));
    expect(p.exp - p.iat).toBe(delta);
    expect(Object.keys(p)).not.toContain('_expOffset');
  });

  test('claims of every JSON type round-trip: numbers, booleans, null, nested objects and arrays', () => {
    const p = payloadOf(eng.ctx.createJWTFromMap(claims({ n: 1.5, t: true, f: false, z: null, o: { a: [1, 'two', { b: 3 }] }, s: 'x"y\\z' }), 'k', rsa2048.privateKey));
    expect(p).toMatchObject({ n: 1.5, t: true, f: false, z: null, o: { a: [1, 'two', { b: 3 }] }, s: 'x"y\\z' });
  });

  test('a claim the caller names iat, exp, jti or iss replaces the library value (the caller wins)', () => {
    const p = payloadOf(eng.ctx.createJWTFromMap(claims({ iat: 5, exp: 7, jti: 'mine' }), 'k', rsa2048.privateKey));
    expect(p).toMatchObject({ iat: 5, exp: 7, jti: 'mine' });
  });

  test('hyphenated, dotted and empty claim names are kept', () => {
    const p = payloadOf(eng.ctx.createJWTFromMap(claims({ 'a-b': 1, 'c.d': 2, '': 3 }), 'k', rsa2048.privateKey));
    expect(p).toMatchObject({ 'a-b': 1, 'c.d': 2, '': 3 });
  });

  test.each([
    ['PKCS#8', rsa2048.privateKey, rsa2048.publicKey],
    ['PKCS#1', rsa2048p1.privateKey, rsa2048p1.publicKey],
    ['escaped newlines', rsa2048.privateKey.split('\n').join(BS + 'n'), rsa2048.publicKey],
    ['HTML entities', rsa2048.privateKey.split('\n').join('&#10;'), rsa2048.publicKey],
  ])('signature verifies with Node: %s', (name, secret, pub) => {
    expect(verifyPs256(newEngine().ctx.createJWTFromMap(claims({ iss: 'x' }), 'k', secret), pub)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('JWT: bad input (what the library does today)', () => {
  const eng = newEngine();
  const publicOnly = rsa2048.publicKey;

  test.each([
    ['empty secret', ''],
    ['undefined secret', undefined],
    ['text that is not a key', 'not a key at all'],
    ['base64 of nothing useful', 'AAAA'],
  ])('%s throws "RSA parse: expected outer SEQUENCE"', (name, secret) => {
    expect(() => eng.ctx.createJWT('a', 'b', 'c', 'k', secret)).toThrow(/RSA parse: expected outer SEQUENCE/);
    expect(() => eng.ctx.createJWTFromMap('{}', 'k', secret)).toThrow(/RSA parse: expected outer SEQUENCE/);
  });

  test('a public key throws an INTEGER-tag parse error', () => {
    expect(() => eng.ctx.createJWT('a', 'b', 'c', 'k', publicOnly)).toThrow(/RSA parse: expected INTEGER tag/);
  });

  test('an EC private key throws an INTEGER-tag parse error', () => {
    expect(() => eng.ctx.createJWT('a', 'b', 'c', 'k', ecKey.privateKey)).toThrow(/RSA parse: expected INTEGER tag/);
  });

  test('KNOWN LIMITATION: a truncated key throws a TypeError, not a readable message', () => {
    expect(errName(() => eng.ctx.createJWT('a', 'b', 'c', 'k', rsa2048.privateKey.slice(0, 400) + '\n-----END PRIVATE KEY-----'))).toBe('TypeError');
  });

  test('the error message never contains any part of the key', () => {
    const body = rsa2048.privateKey.replace(/-----[^-]+-----|\s/g, '');
    const probes = [body.slice(0, 24), body.slice(100, 124), body.slice(300, 324)];
    for (const secret of [ecKey.privateKey, rsa2048.privateKey.slice(0, 400) + '\n-----END PRIVATE KEY-----', 'junk ' + body.slice(0, 10)]) {
      try { eng.ctx.createJWT('a', 'b', 'c', 'k', secret); } catch (e) {
        for (const probe of probes) expect(String(e.message)).not.toContain(probe);
      }
    }
  });

  test('createJWTFromMap: broken or empty claims text throws a SyntaxError', () => {
    expect(errName(() => eng.ctx.createJWTFromMap('{bad', 'k', rsa2048.privateKey))).toBe('SyntaxError');
    expect(errName(() => eng.ctx.createJWTFromMap('', 'k', rsa2048.privateKey))).toBe('SyntaxError');
  });

  test('KNOWN LIMITATION: createJWTFromMap takes an array as claims and writes its indexes as claim names', () => {
    const p = dec(eng.ctx.createJWTFromMap('[1,2]', 'k', rsa2048.privateKey).split('.')[1]);
    expect(p).toMatchObject({ 0: 1, 1: 2 });
  });

  test('KNOWN LIMITATION: a missing kid is written as the text "undefined"', () => {
    expect(dec(eng.ctx.createJWTFromMap('{}', undefined, rsa2048.privateKey).split('.')[0]).kid).toBe('undefined');
  });

  test('KNOWN LIMITATION: _expOffset that is not a number gives exp null', () => {
    expect(dec(eng.ctx.createJWTFromMap('{"_expOffset":"abc"}', 'k', rsa2048.privateKey).split('.')[1]).exp).toBeNull();
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('refreshJWT / refreshJWTFromMap: the state contract', () => {
  const args = ['c', 'a', 's', 'k', rsa2048.privateKey];

  test('first call (no expiry stored) signs, and stores a renewal time 30 s before the JWT\'s own exp (270 s); it does not store the token itself', () => {
    const e = newEngine();
    const t = e.ctx.refreshJWT(...args, '_jwt_token');
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
    const ahead = Number(e.params.store._jwt_expires_at) - Date.now();
    expect(ahead).toBeGreaterThan(270 * 1000 - 5000);
    expect(ahead).toBeLessThanOrEqual(270 * 1000);
    expect(e.params.calls.set).toEqual(['_jwt_expires_at']); // the token is stored by the caller's ResultParam
  });

  test('before the expiry the stored token is returned unchanged, whatever arguments are passed (no signing happens)', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: String(Date.now() + 60000), _jwt_token: 'STORED' }));
    expect(e.ctx.refreshJWT('other', 'x', 'y', 'z', 'not even a key', '_jwt_token')).toBe('STORED');
    expect(e.ctx.refreshJWTFromMap('{bad json', 'k', 'not a key', '_jwt_token')).toBe('STORED');
    expect(e.params.calls.set).toEqual([]);
  });

  test('a custom token parameter name is honoured when reading', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: String(Date.now() + 60000), my_tok: 'MINE', _jwt_token: 'OTHER' }));
    expect(e.ctx.refreshJWT(...args, 'my_tok')).toBe('MINE');
  });

  test('at or after the expiry a new token is signed and the expiry moves', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: String(Date.now()), _jwt_token: 'OLD' }));
    const t = e.ctx.refreshJWT(...args, '_jwt_token');
    expect(t).not.toBe('OLD');
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
    expect(Number(e.params.store._jwt_expires_at)).toBeGreaterThan(Date.now() + 260 * 1000);
  });

  test('a garbage expiry value counts as expired', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: 'abc', _jwt_token: 'OLD' }));
    expect(verifyPs256(e.ctx.refreshJWT(...args, '_jwt_token'), rsa2048.publicKey)).toBe(true);
  });

  test('KNOWN LIMITATION: an expiry in the future with no stored token returns an empty string, silently', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: String(Date.now() + 60000) }));
    expect(e.ctx.refreshJWT(...args, '_jwt_token')).toBe('');
  });

  test('refreshJWTFromMap follows the same contract with arbitrary claims', () => {
    const e = newEngine();
    const t = e.ctx.refreshJWTFromMap(JSON.stringify({ iss: 'x', 'custom-intent-id': 'abc' }), 'k', rsa2048.privateKey, '_jwt_token');
    expect(dec(t.split('.')[1])).toMatchObject({ iss: 'x', 'custom-intent-id': 'abc' });
    expect(verifyPs256(t, rsa2048.publicKey)).toBe(true);
    expect(Number(e.params.store._jwt_expires_at) - Date.now()).toBeGreaterThan(260 * 1000);
  });

  test('renewal is before the JWT\'s own exp and never later than nine minutes', () => {
    const e = newEngine();
    for (const [life, secs] of [[300, 270], [600, 540], [3600, 540], [120, 90], [61, 31], [60, 30], [20, 10]]) {
      expect([life, e.ctx._jwtRenewMs(life)]).toEqual([life, secs * 1000]);
    }
    for (const [off, secs] of [[600, 540], [200, 170]]) {
      const v = newEngine();
      v.ctx.refreshJWTFromMap(JSON.stringify({ iss: 'x', _expOffset: off }), 'k', rsa2048.privateKey, '_jwt_token');
      const ahead = Number(v.params.store._jwt_expires_at) - Date.now();
      expect(ahead).toBeGreaterThan(secs * 1000 - 5000);
      expect(ahead).toBeLessThanOrEqual(secs * 1000);
    }
  });

  test('an empty secret with an expired token throws, with the parse error', () => {
    const e = newEngine(makeParams({ _jwt_expires_at: '0' }));
    expect(() => e.ctx.refreshJWT('c', 'a', 's', 'k', '', '_jwt_token')).toThrow(/RSA parse/);
  });

  test('across iterations: the engine is emptied, the parameters stay, so the same token is reused until it expires', () => {
    const params = makeParams();
    const it1 = newEngine(params);
    const t1 = it1.ctx.refreshJWT(...args, '_jwt_token');
    params.store._jwt_token = t1;                         // what ResultParam=_jwt_token does
    const it2 = newEngine(params);                        // a new engine: nothing but the parameters carries over
    expect(it2.ctx.refreshJWT(...args, '_jwt_token')).toBe(t1);
    params.store._jwt_expires_at = '0';                   // the nine minutes have passed
    const it3 = newEngine(params);
    const t3 = it3.ctx.refreshJWT(...args, '_jwt_token');
    expect(t3).not.toBe(t1);
    expect(verifyPs256(t3, rsa2048.publicKey)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('DPoP (ES256): positive', () => {
  test('initDpopKey with nothing makes a key and says so', () => {
    const e = newEngine();
    expect(e.ctx.initDpopKey('')).toBe('ok:generated');
    expect(e.ctx.initDpopKey()).toBe('ok:generated');
  });

  test('proof header: typ dpop+jwt, alg ES256, the public key as a JWK with no private part, in this order', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const proof = e.ctx.generateDpopProof('https://api.example.com/orders', 'GET', '');
    const h = dec(proof.split('.')[0]);
    expect(Object.keys(h)).toEqual(['typ', 'alg', 'jwk']);
    expect(h.typ).toBe('dpop+jwt');
    expect(h.alg).toBe('ES256');
    expect(Object.keys(h.jwk)).toEqual(['kty', 'crv', 'x', 'y']);
    expect(h.jwk).toMatchObject({ kty: 'EC', crv: 'P-256' });
    expect(Buffer.from(h.jwk.x, 'base64url').length).toBe(32);
    expect(Buffer.from(h.jwk.y, 'base64url').length).toBe(32);
  });

  test('proof payload: jti, iat, htu, htm; the method is upper-cased, the URL is used exactly as given', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const before = Math.floor(Date.now() / 1000);
    const proof = e.ctx.generateDpopProof('https://api.example.com/o?x=1#f', 'post', '');
    const p = dec(proof.split('.')[1]);
    expect(Object.keys(p)).toEqual(['jti', 'iat', 'htu', 'htm']);
    expect(p.jti).toMatch(UUID_V4);
    expect(p.iat).toBeGreaterThanOrEqual(before);
    expect(p.iat).toBeLessThanOrEqual(before + 2);
    expect(p.htu).toBe('https://api.example.com/o?x=1#f');   // the caller builds the URL without query; the library does not strip it
    expect(p.htm).toBe('POST');
  });

  test('ath is added only when a token is given, and equals base64url(SHA-256(token))', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const withTok = dec(e.ctx.generateDpopProof('https://a.example/x', 'GET', 'tok.en/with+chars=').split('.')[1]);
    expect(Object.keys(withTok)).toEqual(['jti', 'iat', 'htu', 'htm', 'ath']);
    expect(withTok.ath).toBe(sha256b64u('tok.en/with+chars='));
    for (const none of ['', undefined, null]) {
      expect(Object.keys(dec(e.ctx.generateDpopProof('https://a.example/x', 'GET', none).split('.')[1]))).toEqual(['jti', 'iat', 'htu', 'htm']);
    }
  });

  test(`${N_PROOFS} proofs, each with its own jti, all verify with Node and carry a low-S signature`, () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const seen = new Set();
    const halfN = BigInt('0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8');
    for (let i = 0; i < N_PROOFS; i++) {
      const proof = e.ctx.generateDpopProof('https://api.example.com/r/' + i, i % 2 ? 'GET' : 'POST', i % 3 ? 'token-' + i : '');
      expect(verifyEs256(proof)).toBe(true);
      const sig = Buffer.from(proof.split('.')[2], 'base64url');
      expect(sig.length).toBe(64);
      expect(BigInt('0x' + sig.subarray(32).toString('hex')) <= halfN).toBe(true);
      seen.add(dec(proof.split('.')[1]).jti);
    }
    expect(seen.size).toBe(N_PROOFS);
  });

  test('one key serves every proof of the engine; a new engine without a saved key makes another key', () => {
    const e1 = newEngine(), e2 = newEngine();
    e1.ctx.initDpopKey(''); e2.ctx.initDpopKey('');
    const jwk = (e, u) => dec(e.ctx.generateDpopProof(u, 'GET', '').split('.')[0]).jwk;
    expect(jwk(e1, 'https://a/1')).toEqual(jwk(e1, 'https://a/2'));
    expect(jwk(e1, 'https://a/1')).not.toEqual(jwk(e2, 'https://a/1'));
  });

  test('a saved key (a JWK with d) is loaded: proofs carry its public part and verify; the private part is never written', () => {
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const jwk = kp.privateKey.export({ format: 'jwk' });
    const e = newEngine();
    expect(e.ctx.initDpopKey(JSON.stringify(jwk))).toBe('ok:loaded');
    const proof = e.ctx.generateDpopProof('https://a.example/x', 'GET', 't');
    expect(dec(proof.split('.')[0]).jwk).toEqual({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y });
    expect(proof).not.toContain(jwk.d);
    expect(verifyEs256(proof, kp.publicKey)).toBe(true);
  });

  test('across iterations: with a saved key in the parameter the public key stays the same in a new engine', () => {
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const params = makeParams({ dpop_jwk: JSON.stringify(kp.privateKey.export({ format: 'jwk' })) });
    const it1 = newEngine(params), it2 = newEngine(params);
    it1.run("initDpopKey(LR.getParam('dpop_jwk'));");
    it2.run("initDpopKey(LR.getParam('dpop_jwk'));");
    const x = (e) => dec(e.ctx.generateDpopProof('https://a/x', 'GET', '').split('.')[0]).jwk.x;
    expect(x(it1)).toBe(x(it2));
  });

  test('the proof is usable as the generated script uses it: a Code= expression, result stored by the caller', () => {
    const params = makeParams({ dpop_jwk: '', _base: 'https://api.example.com' });
    const e = newEngine(params);
    expect(e.run("initDpopKey(LR.getParam('dpop_jwk')); 'DPoP engine ready';")).toBe('DPoP engine ready');
    const proof = e.run("generateDpopProof(LR.getParam('_base') + '/orders', 'GET', 'access-1');");
    expect(verifyEs256(proof)).toBe(true);
    expect(dec(proof.split('.')[1]).htu).toBe('https://api.example.com/orders');
  });

  test('generateDpopProofs (batch): one proof per entry, stored under paramName; returns them as JSON', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const out = JSON.parse(e.ctx.generateDpopProofs(JSON.stringify([
      { htu: 'https://a.example/x', htm: 'GET', accessToken: 't', paramName: 'p1' },
      { htu: 'https://a.example/y', htm: 'POST', paramName: 'p2' },
    ])));
    expect(Object.keys(out)).toEqual(['p1', 'p2']);
    expect(e.params.store.p1).toBe(out.p1);
    expect(dec(out.p1.split('.')[1]).ath).toBe(sha256b64u('t'));
    expect(dec(out.p2.split('.')[1]).ath).toBeUndefined();
    expect(verifyEs256(out.p1) && verifyEs256(out.p2)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('DPoP: bad input (what the library does today)', () => {
  test('a proof before any key exists throws a readable error', () => {
    expect(() => newEngine().ctx.generateDpopProof('https://a/x', 'GET', '')).toThrow('DPoP key not initialised — call initDpopKey() first');
  });

  test('after the engine is emptied the key is gone, and the proof throws until initDpopKey runs again (BUG-092)', () => {
    const p = makeParams();
    const it1 = newEngine(p);
    it1.ctx.initDpopKey('');
    expect(() => it1.ctx.generateDpopProof('https://a/x', 'GET', '')).not.toThrow();
    const it2 = newEngine(p);
    expect(() => it2.ctx.generateDpopProof('https://a/x', 'GET', '')).toThrow(/not initialised/);
    it2.ctx.initDpopKey('');
    expect(() => it2.ctx.generateDpopProof('https://a/x', 'GET', '')).not.toThrow();
  });

  test.each([
    ['broken JSON', '{bad', /^ok:fallback:/],
    ['a JWK without d', JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b' }), /^ok:generated$/],
    ['another curve', JSON.stringify({ kty: 'EC', crv: 'P-384', x: 'a', y: 'b', d: 'c' }), /^ok:generated$/],
    ['an RSA JWK', JSON.stringify({ kty: 'RSA', n: 'a', e: 'AQAB', d: 'c' }), /^ok:generated$/],
    ['not an object', '"text"', /^ok:generated$/],
  ])('initDpopKey with %s falls back to a fresh key and still produces valid proofs', (name, input, result) => {
    const e = newEngine();
    expect(e.ctx.initDpopKey(input)).toMatch(result);
    expect(verifyEs256(e.ctx.generateDpopProof('https://a.example/x', 'GET', ''))).toBe(true);
  });

  test('KNOWN LIMITATION: missing arguments are written as the text "undefined" / "UNDEFINED"', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    const p = dec(e.ctx.generateDpopProof(undefined, undefined, undefined).split('.')[1]);
    expect(p.htu).toBe('undefined');
    expect(p.htm).toBe('UNDEFINED');
  });

  test('batch: text that is not JSON throws a SyntaxError', () => {
    const e = newEngine();
    e.ctx.initDpopKey('');
    expect(errName(() => e.ctx.generateDpopProofs('nope'))).toBe('SyntaxError');
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe('PKCE', () => {
  test('stores the verifier and the challenge as parameters and returns the verifier', () => {
    const e = newEngine();
    const v = e.ctx.generatePkce();
    expect(e.params.store.pkce_verifier).toBe(v);
    expect(e.params.store.pkce_challenge).toBe(sha256b64u(v));
    expect(v).toMatch(/^[A-Za-z0-9\-._~]+$/);
  });

  test('every call makes a new verifier', () => {
    const e = newEngine();
    const set = new Set(Array.from({ length: 50 }, () => e.ctx.generatePkce()));
    expect(set.size).toBe(50);
  });

  test('BUG-192: the verifier has 43 characters, the shortest RFC 7636 allows (43 to 128), all unreserved characters', () => {
    const e = newEngine();
    for (let i = 0; i < 30; i++) {
      const v = e.ctx.generatePkce();
      expect(v.length).toBe(43);
      expect(v).toMatch(/^[A-Za-z0-9-._~]{43}$/);
      expect(e.params.store.pkce_challenge).toBe(sha256b64u(v));
      expect(e.params.store.pkce_challenge.length).toBe(43);   // the challenge: base64url of 32 bytes
    }
  });
});
