'use strict';

/**
 * lre-utils.js signs PS256 with the CRT (Chinese remainder theorem) when the private key carries its prime factors, which
 * is about 3.6 times faster in VuGen's engine (a signature took 2.6 to 3.1 s, with CRT 0.74 to 0.83 s). These tests prove:
 *
 *   - the CRT is really used (the long exponent is never used for a key that has the factors)
 *   - the CRT signature is byte for byte the signature the plain way gives (the padding is made with the same salt)
 *   - a key that has no factors, or factors that do not agree with n and d, still signs the plain way and verifies
 *   - a CRT result that is wrong in any way is never signed: the check falls back to the plain way
 *   - every key form and size the library accepted before still works
 *
 * Signatures are checked with Node's own crypto. Keys are made fresh in each run.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

jest.setTimeout(180000);

const SRC = fs.readFileSync(process.env.LRE_UTILS_PATH || path.resolve(__dirname, '../../lre-utils.js'), 'utf8');

/** A fixed pseudo-random series, so two signatures can be made with the same salt. */
function seededMath(seed) {
  let s = seed >>> 0;
  const m = Object.create(Math);
  m.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  return m;
}

function engine(seed) {
  const store = {};
  const ctx = vm.createContext({
    Math: seed === undefined ? Math : seededMath(seed),
    LR: { getParam: (k) => (store[k] !== undefined ? store[k] : ''), setParam: (k, v) => { store[k] = String(v); } },
  });
  vm.runInContext(SRC, ctx, { filename: 'lre-utils.js' });
  return { ctx, store, run: (c) => vm.runInContext(c, ctx) };
}

function verifyPs256(token, publicKey) {
  const [h, p, s] = token.split('.');
  const v = crypto.createVerify('RSA-SHA256');
  v.update(h + '.' + p);
  v.end();
  return v.verify({ key: publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(s, 'base64url'));
}

const pair = (bits, extra) => crypto.generateKeyPairSync('rsa', Object.assign({ modulusLength: bits, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } }, extra || {}));
const k2048 = pair(2048);
const k2048p1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs1', format: 'pem' } });
const k3072 = pair(3072);
const k4096 = pair(4096);
const kE17 = pair(2048, { publicExponent: 17 });

// ---- build an RSA private key (PKCS#1) with chosen fields, to make keys that lack factors or have wrong ones
const derLen = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
const derInt = (buf) => { let b = Buffer.from(buf); while (b.length > 1 && b[0] === 0 && !(b[1] & 0x80)) b = b.subarray(1); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return tlv(0x02, b); };
function pkcs1(fields) {
  const body = Buffer.concat([derInt(Buffer.from([0]))].concat(fields.map((f) => derInt(f))));
  const der = tlv(0x30, body);
  const b64 = der.toString('base64').replace(/(.{64})/g, '$1\n');
  return '-----BEGIN RSA PRIVATE KEY-----\n' + b64 + '\n-----END RSA PRIVATE KEY-----\n';
}
const jwkOf = (privatePem) => {
  const j = crypto.createPrivateKey(privatePem).export({ format: 'jwk' });
  const f = {}; for (const k of ['n', 'e', 'd', 'p', 'q', 'dp', 'dq', 'qi']) f[k] = Buffer.from(j[k], 'base64url');
  return f;
};
const J = jwkOf(k2048.privateKey);
const flip = (buf) => { const b = Buffer.from(buf); b[b.length - 1] ^= 0x01; return b; };
const full = [J.n, J.e, J.d, J.p, J.q, J.dp, J.dq, J.qi];
const without = (i) => full.map((f, k) => (k === i ? flip(f) : f));

/** The exponent sizes (in bits) of every modPow the library did while running f. */
function exponentBits(e, f) {
  e.run('var __bits = []; (function(){ var o = BigInteger.prototype.modPow; BigInteger.prototype.modPow = function(x, m){ __bits.push(x.bitLength()); return o.call(this, x, m); }; })();');
  f();
  return JSON.parse(e.run('JSON.stringify(__bits)'));
}

describe('the CRT values are read from the key', () => {
  test.each([
    ['PKCS#8 2048', k2048.privateKey],
    ['PKCS#1 2048', k2048p1.privateKey],
    ['PKCS#8 3072', k3072.privateKey],
    ['PKCS#8 with escaped newlines (default.cfg form)', k2048.privateKey.split('\n').join('\\n')],
    ['PKCS#8 with &#10;', k2048.privateKey.split('\n').join('&#10;')],
    ['public exponent 17', kE17.privateKey],
  ])('%s: the factors are found and agree', (name, secret) => {
    const e = engine();
    const key = e.ctx._getRsaKey(secret);
    expect(key.crt).not.toBeNull();
    expect(key.crt.p.multiply(key.crt.q).equals(key.n)).toBe(true);
    expect(key.e.bitLength()).toBeGreaterThan(1);
  });

  test('the public exponent is read (65537, and 17 for the other key)', () => {
    const e = engine();
    expect(Array.from(e.ctx._getRsaKey(k2048.privateKey).e.toByteArray())).toEqual([1, 0, 1]);
    expect(Array.from(e.ctx._getRsaKey(kE17.privateKey).e.toByteArray())).toEqual([17]);
  });

  test('the old fields are still there with the same meaning: n, d, modLen', () => {
    const e = engine();
    const key = e.ctx._getRsaKey(k2048.privateKey);
    expect(key.modLen).toBe(256);
    expect(e.ctx._getRsaKey(k3072.privateKey).modLen).toBe(384);
    expect(key.n.bitLength()).toBe(2048);
    expect(key.d.bitLength()).toBeGreaterThan(2000);
  });
});

describe('the CRT is used, and gives the same signature as the plain way', () => {
  test('with a key that has the factors, no modPow uses the long exponent; with the plain way one does', () => {
    const e = engine();
    const key = e.ctx._getRsaKey(k2048.privateKey);
    const msg = Array.from(Buffer.from('some message to sign'));
    const crtBits = exponentBits(e, () => e.ctx._rsaPssSign(msg, key.n, key.d, key.crt, key.e));
    expect(Math.max(...crtBits)).toBeLessThanOrEqual(1024);       // dp and dq, and the check with e
    const e2 = engine();
    const key2 = e2.ctx._getRsaKey(k2048.privateKey);
    const plainBits = exponentBits(e2, () => e2.ctx._rsaPssSign(msg, key2.n, key2.d));
    expect(Math.max(...plainBits)).toBeGreaterThan(2000);
  });

  test('createJWT, createJWTFromMap and refreshJWT all sign by CRT', () => {
    const e = engine();
    const bits = exponentBits(e, () => {
      e.ctx.createJWT('c', 'a', 's', 'k', k2048.privateKey);
      e.ctx.createJWTFromMap('{"iss":"x"}', 'k', k2048.privateKey);
      e.ctx.refreshJWT('c', 'a', 's', 'k', k2048.privateKey, '_t');
    });
    expect(bits.length).toBeGreaterThan(0);
    expect(Math.max(...bits)).toBeLessThanOrEqual(1024);
  });

  test.each([
    ['2048 PKCS#8', k2048.privateKey, 1],
    ['2048 PKCS#1', k2048p1.privateKey, 2],
    ['3072', k3072.privateKey, 3],
    ['4096', k4096.privateKey, 4],
    ['public exponent 17', kE17.privateKey, 5],
  ])('byte for byte the same signature as the plain way (same salt): %s', (name, secret, seed) => {
    const msg = Array.from(Buffer.from('the signing input, header.payload ' + name));
    const a = engine(seed), b = engine(seed);
    const ka = a.ctx._getRsaKey(secret), kb = b.ctx._getRsaKey(secret);
    expect(ka.crt).not.toBeNull();
    const withCrt = a.ctx._rsaPssSign(msg, ka.n, ka.d, ka.crt, ka.e);
    const plain = b.ctx._rsaPssSign(msg, kb.n, kb.d);
    expect(Array.from(withCrt)).toEqual(Array.from(plain));
    expect(withCrt.length).toBe(ka.modLen);
  });

  test.each([
    ['2048 PKCS#8', k2048],
    ['2048 PKCS#1', { privateKey: k2048p1.privateKey, publicKey: k2048p1.publicKey }],
    ['3072', k3072],
    ['4096', k4096],
    ['public exponent 17', kE17],
  ])('the token verifies with Node: %s', (name, kp) => {
    const e = engine();
    for (let i = 0; i < 3; i++) expect(verifyPs256(e.ctx.createJWT('c' + i, 'a', 's', 'k', kp.privateKey), kp.publicKey)).toBe(true);
    expect(verifyPs256(e.ctx.createJWTFromMap('{"iss":"x","a-b":1}', 'k', kp.privateKey), kp.publicKey)).toBe(true);
  });

  test('every secret form that worked before still gives a verifying token', () => {
    const BS = String.fromCharCode(92);
    const forms = [
      k2048.privateKey, k2048.privateKey.split('\n').join(BS + 'n'), k2048.privateKey.split('\n').join(BS + 'r' + BS + 'n'),
      k2048.privateKey.split('\n').join('&#10;'), k2048.privateKey.split('\n').join('\r\n'), k2048.privateKey.split('\n').join(' '),
      k2048.privateKey.replace(/-----[^-]+-----/g, ''),
    ];
    for (const f of forms) expect(verifyPs256(engine().ctx.createJWT('c', 'a', 's', 'k', f), k2048.publicKey)).toBe(true);
  });
});

describe('a key without usable factors still signs, the plain way', () => {
  const cases = [
    ['no factors at all (n, e, d only)', () => full.slice(0, 3)],
    ['only p and q', () => full.slice(0, 5)],
    ['a wrong dp', () => without(5)],
    ['a wrong dq', () => without(6)],
    ['a wrong qInv', () => without(7)],
    ['a wrong p', () => without(3)],
    ['a wrong q', () => without(4)],
    ['p and q swapped, the rest left', () => [J.n, J.e, J.d, J.q, J.p, J.dp, J.dq, J.qi]],
  ];
  test.each(cases)('%s: no crt, valid token', (name, build) => {
    const pem = pkcs1(build());
    const e = engine();
    expect(e.ctx._getRsaKey(pem).crt).toBeNull();
    const bits = exponentBits(e, () => { expect(verifyPs256(e.ctx.createJWT('c', 'a', 's', 'k', pem), k2048.publicKey)).toBe(true); });
    expect(Math.max(...bits)).toBeGreaterThan(2000);   // the long exponent: the plain way
  });

  test('the control: the same builder with every field right does give a crt', () => {
    expect(engine().ctx._getRsaKey(pkcs1(full)).crt).not.toBeNull();
  });
});

describe('a CRT result that is wrong is never signed', () => {
  test.each([['dp'], ['dq'], ['qi'], ['p'], ['q']])('a damaged %s after the key was read: the check catches it and the plain way signs', (field) => {
    const e = engine();
    const key = e.ctx._getRsaKey(k2048.privateKey);
    e.ctx.__damage = field;
    e.run("(function(){ var c = _getRsaKey(" + JSON.stringify(k2048.privateKey) + ").crt; var f = __damage; c[f] = c[f].add(BigInteger.ONE); })();");
    expect(key.crt).not.toBeNull();
    const t = e.ctx.createJWT('c', 'a', 's', 'k', k2048.privateKey);
    expect(verifyPs256(t, k2048.publicKey)).toBe(true);
  });

  test('_rsaPrivate returns exactly m^d mod n whatever the crt holds', () => {
    const e = engine();
    const key = e.ctx._getRsaKey(k2048.privateKey);
    e.ctx.__key = key;
    const same = e.run(`(function(){
      var m = new BigInteger('1234567890abcdef1234567890abcdef1234567890abcdef', 16);
      var want = m.modPow(__key.d, __key.n);
      var good = _rsaPrivate(m, __key.n, __key.d, __key.crt, __key.e);
      var bad = { p: __key.crt.p, q: __key.crt.q, dp: __key.crt.dp.add(BigInteger.ONE), dq: __key.crt.dq, qi: __key.crt.qi };
      var fallback = _rsaPrivate(m, __key.n, __key.d, bad, __key.e);
      var none = _rsaPrivate(m, __key.n, __key.d, null, __key.e);
      var noE = _rsaPrivate(m, __key.n, __key.d, __key.crt, null);
      return [good.equals(want), fallback.equals(want), none.equals(want), noE.equals(want)].join(',');
    })();`);
    expect(same).toBe('true,true,true,true');
  });

  test('a message that is 0, 1 or n - 1 gives the same result both ways', () => {
    const e = engine();
    e.ctx.__key = e.ctx._getRsaKey(k2048.privateKey);
    const out = e.run(`(function(){
      var r = [], ms = [BigInteger.ZERO, BigInteger.ONE, __key.n.subtract(BigInteger.ONE)], i;
      for (i = 0; i < ms.length; i++) r.push(_rsaPrivate(ms[i], __key.n, __key.d, __key.crt, __key.e).equals(ms[i].modPow(__key.d, __key.n)));
      return r.join(',');
    })();`);
    expect(out).toBe('true,true,true');
  });
});

describe('what did not change', () => {
  test('_rsaPssSign still works with its old three arguments', () => {
    const e = engine();
    const key = e.ctx._getRsaKey(k2048.privateKey);
    const sig = Buffer.from(e.ctx._rsaPssSign(Array.from(Buffer.from('abc')), key.n, key.d));
    const v = crypto.createVerify('RSA-SHA256'); v.update('abc'); v.end();
    expect(v.verify({ key: k2048.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, sig)).toBe(true);
  });

  test('the key cache still reads a key once', () => {
    const e = engine();
    const a = e.ctx._getRsaKey(k2048.privateKey), b = e.ctx._getRsaKey(k2048.privateKey);
    expect(a).toBe(b);
  });

  test('the bad-input errors are the same as before for a public key, an EC key and nothing', () => {
    const e = engine();
    const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256', privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
    expect(() => e.ctx.createJWT('a', 'b', 'c', 'k', '')).toThrow(/RSA parse: expected outer SEQUENCE/);
    expect(() => e.ctx.createJWT('a', 'b', 'c', 'k', k2048.publicKey)).toThrow(/RSA parse: expected INTEGER tag/);
    expect(() => e.ctx.createJWT('a', 'b', 'c', 'k', ec.privateKey)).toThrow(/RSA parse: expected INTEGER tag/);
  });
});
