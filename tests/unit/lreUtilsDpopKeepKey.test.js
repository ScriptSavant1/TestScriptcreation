'use strict';

/**
 * initDpopKey() keeps the DPoP key of a Vuser in the LoadRunner parameter dpop_jwk when it had to make one, so the next
 * iteration (VuGen empties its JavaScript engine every iteration, but parameters stay) loads the same key instead of
 * making another: one key per Vuser, which is how a client behaves, and one key creation less per iteration.
 *
 *   - the generated scripts are unchanged: they already call initDpopKey(LR.getParam('dpop_jwk'))
 *   - a key the caller supplies is never replaced
 *   - the parameter dpop_key_per_iteration = 1 turns the saving off (a new key every iteration, as before)
 *   - the private key is only ever in that parameter: never in a proof, a result or an error
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

jest.setTimeout(120000);

const SRC = fs.readFileSync(process.env.LRE_UTILS_PATH || path.resolve(__dirname, '../../lre-utils.js'), 'utf8');

function params(initial) {
  const store = Object.assign({}, initial || {});
  const sets = [];
  return { store, sets, LR: { getParam: (k) => (store[k] !== undefined ? store[k] : ''), setParam: (k, v) => { sets.push(k); store[k] = String(v); } } };
}
/** One iteration: a fresh engine on the Vuser's parameters, and the call the generated script makes at the top of Action. */
function iteration(p) {
  const ctx = vm.createContext({ LR: p.LR });
  vm.runInContext(SRC, ctx, { filename: 'lre-utils.js' });
  const result = vm.runInContext("initDpopKey(LR.getParam('dpop_jwk'));", ctx);
  return { ctx, result };
}
const dec = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
const jwkOfProof = (ctx) => dec(ctx.generateDpopProof('https://api.example.com/x', 'GET', '').split('.')[0]).jwk;
const verify = (proof) => {
  const [h, p, s] = proof.split('.');
  const key = crypto.createPublicKey({ key: dec(h).jwk, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
};
const publicOf = (dB64u) => {
  const e = crypto.createECDH('prime256v1');
  e.setPrivateKey(Buffer.from(dB64u, 'base64url'));
  const pub = e.getPublicKey();
  return { x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') };
};

describe('the key is kept in dpop_jwk', () => {
  test('the first iteration makes a key and saves it as a JWK with a private part that belongs to the public part', () => {
    const p = params();
    const it = iteration(p);
    expect(it.result).toBe('ok:generated');
    const saved = JSON.parse(p.store.dpop_jwk);
    expect(Object.keys(saved)).toEqual(['kty', 'crv', 'x', 'y', 'd']);
    expect(saved).toMatchObject({ kty: 'EC', crv: 'P-256' });
    expect(Buffer.from(saved.d, 'base64url').length).toBe(32);
    expect(publicOf(saved.d)).toEqual({ x: saved.x, y: saved.y });                 // d really is the private key of x, y
    expect(jwkOfProof(it.ctx)).toEqual({ kty: 'EC', crv: 'P-256', x: saved.x, y: saved.y });
    crypto.createPrivateKey({ key: saved, format: 'jwk' });                          // Node accepts it as a private key
  });

  test('the saved key is the one the first iteration signs with', () => {
    const p = params();
    const it = iteration(p);
    expect(verify(it.ctx.generateDpopProof('https://a.example/x', 'POST', 't'))).toBe(true);
    const saved = JSON.parse(p.store.dpop_jwk);
    const key = crypto.createPrivateKey({ key: saved, format: 'jwk' });
    expect(crypto.createPublicKey(key).export({ format: 'jwk' }).x).toBe(dec(it.ctx.generateDpopProof('https://a.example/x', 'GET', '').split('.')[0]).jwk.x);
  });

  test('five iterations of one Vuser: the first makes the key, the others load it, the public key never changes', () => {
    const p = params();
    const results = [], keys = [];
    for (let i = 0; i < 5; i++) {
      const it = iteration(p);
      results.push(it.result);
      keys.push(jwkOfProof(it.ctx).x);
      expect(verify(it.ctx.generateDpopProof('https://api.example.com/r/' + i, 'GET', 'tok'))).toBe(true);
    }
    expect(results).toEqual(['ok:generated', 'ok:loaded', 'ok:loaded', 'ok:loaded', 'ok:loaded']);
    expect(new Set(keys).size).toBe(1);
    expect(p.sets.filter((k) => k === 'dpop_jwk').length).toBe(1);                   // saved once, not on every iteration
  });

  test('two Vusers (two parameter stores) have two different keys', () => {
    const a = params(), b = params();
    expect(jwkOfProof(iteration(a).ctx).x).not.toBe(jwkOfProof(iteration(b).ctx).x);
  });

  test('every proof of a later iteration still has its own jti, time and valid signature', () => {
    const p = params();
    iteration(p);
    const it = iteration(p);
    const a = it.ctx.generateDpopProof('https://a.example/x', 'GET', ''), b = it.ctx.generateDpopProof('https://a.example/x', 'GET', '');
    expect(dec(a.split('.')[1]).jti).not.toBe(dec(b.split('.')[1]).jti);
    expect(verify(a) && verify(b)).toBe(true);
  });
});

describe('what is not touched', () => {
  test('a key the caller supplies (a JWK with d) is used and never replaced', () => {
    const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const given = JSON.stringify(kp.privateKey.export({ format: 'jwk' }));
    const p = params({ dpop_jwk: given });
    const it = iteration(p);
    expect(it.result).toBe('ok:loaded');
    expect(p.store.dpop_jwk).toBe(given);
    expect(p.sets).toEqual([]);
  });

  test('the explicit call the key-per-request scripts make, initDpopKey(""), makes a new key every time and keeps the latest', () => {
    const p = params();
    const ctx = vm.createContext({ LR: p.LR });
    vm.runInContext(SRC, ctx);
    const seen = new Set();
    for (let i = 0; i < 4; i++) {
      expect(ctx.initDpopKey('')).toBe('ok:generated');
      seen.add(jwkOfProof(ctx).x);
      expect(JSON.parse(p.store.dpop_jwk).x).toBe(jwkOfProof(ctx).x);
    }
    expect(seen.size).toBe(4);
  });

  test('a broken value in dpop_jwk is replaced by a fresh saved key, and the next iteration loads that one', () => {
    const p = params({ dpop_jwk: '{not json' });
    const it = iteration(p);
    expect(it.result).toMatch(/^ok:fallback:/);
    const saved = JSON.parse(p.store.dpop_jwk);
    expect(iteration(p).result).toBe('ok:loaded');
    expect(jwkOfProof(iteration(p).ctx).x).toBe(saved.x);
  });

  test.each([
    ['a JWK without d', JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'a', y: 'b' })],
    ['another curve', JSON.stringify({ kty: 'EC', crv: 'P-384', x: 'a', y: 'b', d: 'c' })],
  ])('%s is not a usable key: a fresh one is made and saved', (name, value) => {
    const p = params({ dpop_jwk: value });
    expect(iteration(p).result).toBe('ok:generated');
    expect(JSON.parse(p.store.dpop_jwk).d).toBeDefined();
  });
});

describe('the switch dpop_key_per_iteration = 1', () => {
  test('nothing is saved and every iteration gets a new key, as before', () => {
    const p = params({ dpop_key_per_iteration: '1' });
    const xs = [];
    for (let i = 0; i < 3; i++) {
      const it = iteration(p);
      expect(it.result).toBe('ok:generated');
      xs.push(jwkOfProof(it.ctx).x);
    }
    expect(new Set(xs).size).toBe(3);
    expect(p.store.dpop_jwk).toBeUndefined();
    expect(p.sets).toEqual([]);
  });

  test('any other value leaves the saving on', () => {
    for (const v of ['0', 'no', '', 'true']) {
      const p = params({ dpop_key_per_iteration: v });
      iteration(p);
      expect(p.store.dpop_jwk).toBeDefined();
    }
  });
});

describe('the private key stays where it belongs', () => {
  test('it is never in a proof, in the result of initDpopKey, or in any parameter other than dpop_jwk', () => {
    const p = params();
    const it = iteration(p);
    const d = JSON.parse(p.store.dpop_jwk).d;
    const proof = it.ctx.generateDpopProof('https://a.example/x', 'GET', 'tok');
    expect(proof).not.toContain(d);
    expect(String(it.result)).not.toContain(d);
    for (const [k, v] of Object.entries(p.store)) if (k !== 'dpop_jwk') expect(String(v)).not.toContain(d);
    expect(p.sets).toEqual(['dpop_jwk']);
  });

  test('the batch function and the library load write no other parameter', () => {
    const p = params();
    const it = iteration(p);
    it.ctx.generateDpopProofs(JSON.stringify([{ htu: 'https://a.example/x', htm: 'GET', paramName: 'p1' }]));
    expect(p.sets.sort()).toEqual(['dpop_jwk', 'p1']);
  });
});
