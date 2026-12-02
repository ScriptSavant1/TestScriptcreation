'use strict';

/**
 * lre-utils.js makes every DPoP key and every ECDSA signature with a fixed-base table (63 points, a comb of 6 rows and 43
 * columns) instead of a generic point multiplication. In VuGen's engine that takes about 70 to 85 ms instead of 650 to
 * 720 ms. These tests prove:
 *
 *   - the 63 embedded points are exactly the right ones, checked against Node's own P-256 (ECDH), not against the library
 *   - the multiplication gives the same point as Node for edge scalars and random ones
 *   - keys made with it match their private key, and proofs signed with it verify
 *   - the table is only read when it is needed (loading the library stays cheap)
 *   - when the table path fails, or the scalar is too large for it, the old multiplication is used instead
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

jest.setTimeout(120000);

const SRC = fs.readFileSync(process.env.LRE_UTILS_PATH || path.resolve(__dirname, '../../lre-utils.js'), 'utf8');
const ROWS = 6, COLUMNS = 43;
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');

function engine() {
  const store = {};
  const ctx = vm.createContext({ LR: { getParam: (k) => (store[k] !== undefined ? store[k] : ''), setParam: (k, v) => { store[k] = String(v); } } });
  vm.runInContext(SRC, ctx, { filename: 'lre-utils.js' });
  return { ctx, run: (c) => vm.runInContext(c, ctx) };
}

/** k*G from Node's own crypto: 64 hex digits of x then 64 of y. k is taken modulo the group order. */
function nodePoint(k) {
  const r = ((k % N) + N) % N;
  const e = crypto.createECDH('prime256v1');
  e.setPrivateKey(Buffer.from(r.toString(16).padStart(64, '0'), 'hex'));
  return e.getPublicKey().subarray(1).toString('hex');
}
/** The same for the library: _mulG(k), then the affine x and y as 64-digit hex. */
function libPoint(e, k) {
  return e.run(`(function(){ var P = _mulG(new BigInteger('${k.toString(16)}', 16));
    function pad(b){ var a = b.toByteArray(), s = '', i, h; while (a.length && a[0] === 0) a.shift(); while (a.length < 32) a.unshift(0);
      for (i = 0; i < a.length; i++) { h = (a[i] & 255).toString(16); s += h.length < 2 ? '0' + h : h; } return s; }
    return pad(P.getX().toBigInteger()) + pad(P.getY().toBigInteger()); })();`);
}

describe('the embedded table', () => {
  const e = engine();

  test('has 63 entries of 86 base64 characters (64 bytes: x then y), without padding', () => {
    const t = JSON.parse(e.run('JSON.stringify(_COMB_B64)'));
    expect(t.length).toBe(63);
    for (const h of t) { expect(h).toMatch(/^[A-Za-z0-9+/]{86}$/); expect(Buffer.from(h, 'base64').length).toBe(64); }
    expect(new Set(t).size).toBe(63);
  });

  test('every entry is the sum of 2^(43 j) * G over the bits j of its index, as Node computes it', () => {
    const t = JSON.parse(e.run('JSON.stringify(_COMB_B64)')).map((b) => Buffer.from(b, 'base64').toString('hex'));
    for (let m = 1; m < 64; m++) {
      let k = 0n;
      for (let j = 0; j < ROWS; j++) if ((m >> j) & 1) k += 1n << BigInt(j * COLUMNS);
      expect([m, t[m - 1]]).toEqual([m, nodePoint(k)]);
    }
  });

  test('the row and column counts in the library are the ones the table was made for', () => {
    expect(e.run('_COMB_ROWS')).toBe(ROWS);
    expect(e.run('_COMB_COLS')).toBe(COLUMNS);
  });

  test('every entry is a point on the curve (y^2 = x^3 - 3x + b)', () => {
    const p = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
    const b = BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
    const t = JSON.parse(e.run('JSON.stringify(_COMB_B64)')).map((b) => Buffer.from(b, 'base64').toString('hex'));
    for (const h of t) {
      const x = BigInt('0x' + h.slice(0, 64)), y = BigInt('0x' + h.slice(64));
      expect((y * y - (x * x * x - 3n * x + b)) % p).toBe(0n);
    }
  });

  test('the table in lre-utils.js is the one scripts/lre-comb-table.js makes', () => {
    const { table, asSource } = require('../../scripts/lre-comb-table.js');
    expect(SRC.split('\r\n').join('\n')).toContain(asSource(table()));
  });

  test('nothing is read from it while the library loads, and only entries that are needed afterwards', () => {
    const fresh = engine();
    expect(fresh.run('Object.keys(_combCache).length')).toBe(0);
    fresh.ctx.initDpopKey('');
    const used = fresh.run('Object.keys(_combCache).length');
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual(63);
  });
});

describe('_mulG gives the same point as Node', () => {
  const e = engine();
  const edge = [
    1n, 2n, 3n, 63n, 64n, 65n,
    N - 1n, N - 2n, N >> 1n, (N >> 1n) + 1n,
    1n << 42n, 1n << 43n, 1n << 85n, 1n << 86n, 1n << 128n, 1n << 200n, 1n << 215n, 1n << 255n, (1n << 255n) + 1n,
    (1n << 256n) - 1n < N ? (1n << 256n) - 1n : N - 3n,
    BigInt('0x' + 'ff'.repeat(31)), BigInt('0x' + '55'.repeat(32)) % N, BigInt('0x' + 'aa'.repeat(32)) % N,
    N + 5n,   // more than the group order: same point as 5
  ];
  test.each(edge.map((k) => [k.toString(16).slice(0, 18) + (k.toString(16).length > 18 ? '...' : ''), k]))('scalar 0x%s', (name, k) => {
    expect(libPoint(e, k)).toBe(nodePoint(k));
  });

  test('60 random scalars', () => {
    for (let i = 0; i < 60; i++) {
      const k = BigInt('0x' + crypto.randomBytes(32).toString('hex')) % N;
      if (k === 0n) continue;
      expect(libPoint(e, k)).toBe(nodePoint(k));
    }
  });

  test('scalar 0 gives the point at infinity', () => {
    expect(e.run("_mulG(new BigInteger('0', 16)).isInfinity()")).toBe(true);
  });

  test('a scalar the table cannot hold (more than 258 bits) still gives the right point, by the old way', () => {
    const k = (1n << 300n) + 7n;
    expect(libPoint(e, k)).toBe(nodePoint(k));
  });
});

describe('keys and signatures made with it', () => {
  test('a generated DPoP key has the public key of its private key', () => {
    const e = engine();
    for (let i = 0; i < 12; i++) {
      e.ctx.initDpopKey('');
      const priv = Buffer.from(e.run('_dpopPriv'));
      const jwk = JSON.parse(e.run('JSON.stringify(_dpopPubJwk)'));
      const pub = nodePoint(BigInt('0x' + priv.toString('hex')));
      expect(Buffer.from(jwk.x, 'base64url').toString('hex') + Buffer.from(jwk.y, 'base64url').toString('hex')).toBe(pub);
    }
  });

  test('proofs verify with Node, and the ECDSA known answer (RFC 6979) is unchanged', () => {
    const e = engine();
    e.ctx.initDpopKey('');
    for (let i = 0; i < 10; i++) {
      const proof = e.ctx.generateDpopProof('https://api.example.com/r/' + i, 'GET', i % 2 ? 'tok' : '');
      const [h, p, s] = proof.split('.');
      const jwk = JSON.parse(Buffer.from(h, 'base64url').toString()).jwk;
      const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
      expect(crypto.verify('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
    }
    const x = Array.from(Buffer.from('C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721', 'hex'));
    const sig = Buffer.from(e.ctx._ecdsaSign(x, Array.from(Buffer.from('sample')))).toString('hex');
    expect(sig.slice(0, 64)).toBe('efd48b2aacb6a8fd1140dd9cd45e81d69d2c877b56aaf991c34d0ea84eaf3716');
  });

  test('a saved key (with d) is used as before: no multiplication is needed to load it', () => {
    const e = engine();
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    e.run('var __calls = 0; (function(){ var o = _mulG; _mulG = function(k){ __calls++; return o(k); }; })();');
    expect(e.ctx.initDpopKey(JSON.stringify(kp.privateKey.export({ format: 'jwk' })))).toBe('ok:loaded');
    expect(e.run('__calls')).toBe(0);
  });
});

describe('the old multiplication stays as the fallback', () => {
  test('normal path: multiply2D is not used for a key or a proof', () => {
    const e = engine();
    e.run('var __m2d = 0; (function(){ var o = ECPointFp.prototype.multiply2D; ECPointFp.prototype.multiply2D = function(b){ __m2d++; return o.call(this, b); }; })();');
    e.ctx.initDpopKey('');
    e.ctx.generateDpopProof('https://a.example/x', 'GET', 't');
    expect(e.run('__m2d')).toBe(0);
  });

  test('if the table cannot be read, the key and the proof are still made, by multiply2D, and verify', () => {
    const e = engine();
    e.run('var __m2d = 0; (function(){ var o = ECPointFp.prototype.multiply2D; ECPointFp.prototype.multiply2D = function(b){ __m2d++; return o.call(this, b); }; })(); _COMB_B64 = null;');
    e.ctx.initDpopKey('');
    const proof = e.ctx.generateDpopProof('https://a.example/x', 'GET', 't');
    expect(e.run('__m2d')).toBe(2);   // one for the key, one for the signature
    const [h, p, s] = proof.split('.');
    const jwk = JSON.parse(Buffer.from(h, 'base64url').toString()).jwk;
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    expect(crypto.verify('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))).toBe(true);
  });
});
