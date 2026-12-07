'use strict';
// A collection that signs a JWT, with certificate and key files uploaded: which one signs, which one is for mutual TLS.
const fs = require('fs'), os = require('os'), path = require('path');
const { planCerts } = require('../../src/core/certFiles');
const page = require('../../src/web/public/portal/converter-app.js');
const { settingsOptions } = require('../../src/core/scriptSettings');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'certs-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = '-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n';
const ENC = '-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n-----END ENCRYPTED PRIVATE KEY-----\n';
const CERT = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';
const put = (files) => Object.fromEntries(Object.entries(files).map(([n, t]) => { const p = path.join(dir, n); fs.writeFileSync(p, t); return [n, p]; }));
const pair = (certFile, keyFile = certFile) => ({ certFile, keyFile, format: 'PEM' });

describe('planCerts', () => {
  test('transport.pem and a signing pair: the .key signs, only transport.pem is for TLS', () => {
    const paths = put({ 'transport.pem': CERT + KEY, 'signing.pem': CERT, 'signing.key': KEY });
    const r = planCerts(paths, [pair('transport.pem'), pair('signing.pem', 'signing.key')]);
    expect(r.signing).toEqual({ file: 'signing.key', encrypted: false });
    expect(r.transport.map((p) => p.certFile)).toEqual(['transport.pem']);
  });
  test('a certificate pair with no "sign" in the name stays for TLS and nothing signs from a file', () => {
    const r = planCerts(put({ 'client.pem': CERT, 'client.key': ENC }), [pair('client.pem', 'client.key')]);
    expect(r.signing).toBeNull();
    expect(r.transport).toEqual([{ certFile: 'client.pem', keyFile: 'client.key', format: 'PEM', encrypted: true }]);
  });
  test('a "sign" file without a private key is not a signing key', () => {
    expect(planCerts(put({ 'signing.pem': CERT }), [pair('signing.pem')]).signing).toBeNull();
  });
  test('a certificate-only signing.pem never becomes the TLS certificate by itself', () => {
    const paths = put({ 'signing.pem': CERT, 'transport.pem': CERT + KEY });
    expect(planCerts(paths, [pair('signing.pem'), pair('transport.pem')]).transport.map((p) => p.certFile)).toEqual(['transport.pem']);
    expect(planCerts(paths, [pair('signing.pem')], 'none').transport.map((p) => p.certFile)).toEqual(['signing.pem']);
  });
  test('the choice wins over the names: another file, or none', () => {
    const paths = put({ 'jwt.key': ENC, 'signing.key': KEY });
    expect(planCerts(paths, [], 'jwt.key').signing).toEqual({ file: 'jwt.key', encrypted: true });
    expect(planCerts(paths, [], 'none').signing).toBeNull();
    expect(planCerts(paths, [], '../../etc/passwd').signing).toBeNull();
  });
});

describe('DevWeb: jwt-helper reads the signing key file', () => {
  const crypto = require('crypto');
  const pair = (passphrase) => crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: Object.assign({ type: 'pkcs8', format: 'pem' }, passphrase ? { cipher: 'aes-256-cbc', passphrase } : {}) });
  const verifies = (jwt, publicKey) => {
    const [h, p, s] = jwt.split('.');
    return crypto.verify('sha256', Buffer.from(h + '.' + p), { key: publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }, Buffer.from(s, 'base64url'));
  };
  let helper;
  beforeEach(() => {
    jest.resetModules();
    global.load = { global: {}, config: { user: { args: {} } }, utils: { uuid: () => crypto.randomUUID() } };
    helper = require('../../jwt-helper.js');
  });
  afterAll(() => { delete global.load; });

  test('with a password: the file signs, even when the parameters hold another key', () => {
    const file = pair('pw {x}'), env = pair();
    const p = put({ 'signing.key': file.privateKey })['signing.key'];
    helper.useSigningKeyFile('secret', p, 'pw {x}');
    const params = { secret: env.privateKey };
    global.load.config.user.args = { secret: env.privateKey };
    expect(verifies(helper.getJwtToken(params, { secret: 'secret' }), file.publicKey)).toBe(true);
    expect(verifies(helper.getJwtTokenFromMap({ secret: 'secret' }, params), file.publicKey)).toBe(true);
    // a JWT that signs with another parameter keeps its own key
    expect(verifies(helper.getJwtTokenFromMap({ secret: 'other' }, { other: env.privateKey }), env.publicKey)).toBe(true);
  });

  test('without the call nothing changes: the key of the parameters signs', () => {
    const env = pair();
    expect(verifies(helper.getJwtToken({ private_key: env.privateKey }, {}), env.publicKey)).toBe(true);
  });

  test('a wrong password or a missing file says so, without the key or the password', () => {
    const p = put({ 'signing.key': pair('right-pass').privateKey })['signing.key'];
    let message = '';
    try { helper.useSigningKeyFile('secret', p, 'wrong-pass'); } catch (e) { message = e.message; }
    expect(message).toMatch(/signing\.key could not be read/);
    expect(message).not.toMatch(/wrong-pass|PRIVATE KEY-----/);
    expect(() => helper.useSigningKeyFile('secret', p + '.none', '')).toThrow(/could not be opened/);
  });
});

describe('the page and the server agree', () => {
  test('the same default signing file by name', () => {
    const names = ['transport.pem', 'signing.pem', 'signing.key'];
    expect(page.signingOf(names, '')).toBe('signing.key');
    expect(page.signingOf(names, 'none')).toBe('');
    expect(page.signingOf(names, 'transport.pem')).toBe('transport.pem');
    expect(page.signingOf(['client.pem', 'client.key'], '')).toBe('');
  });
  test('only .pem and .key files offer Signing key', () => {
    expect(page.usesFor('pm', 'a.key')).toEqual(['cert', 'sign']);
    expect(page.usesFor('jmx', 'a.p12')).toEqual(['cert']);
  });
  test('the form field reaches the converter options', () => {
    expect(settingsOptions({ signingKey: 'jwt.key' }).signingKey).toBe('jwt.key');
    expect(settingsOptions({})).toEqual({});
  });
});
