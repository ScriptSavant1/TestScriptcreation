'use strict';

/**
 * Script Studio finds the sign-in type from evidence in the recording, never from what a host is called.
 * A site on an internal domain name (.local, .corp, any made-up ending) may sign in with a form; Windows sign-in
 * is set only by a Negotiate / NTLM challenge, an Authorization header, or a 401 the browser answered.
 */

global.RequestFilter = require('../../src/web/public/shared/request-filter.js');
const fs = require('fs');
const path = require('path');
const HostParams = require('../../src/web/public/shared/host-params.js');
const PageResources = require('../../src/web/public/shared/page-resources.js');
const VugenCodegen = require('../../src/web/public/shared/vugen-codegen.js');

const PUB = path.resolve(__dirname, '../../src/web/public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf-8');

let nextId = 1;
function ent(url, o = {}) {
  return Object.assign({
    id: nextId++, url, method: 'GET', status: 200, ct: 'text/html', size: 10, dur: 5, startMs: 0, reqHdrs: [], hdrsMap: {},
    respHdrsMap: {}, body: null, referer: '', _resourceType: 'document', respBody: '', pageref: null, isMarker: false,
    markerType: null, txnName: null, txn: null, filtered: false,
  }, o);
}

function load() {
  // eslint-disable-next-line no-new-func
  return new Function('PageResources', 'HostParams', 'VugenCodegen', 'VUGEN_TEMPLATES',
    read('VuGen-Script-Studio-constants.js') + '\n' + read('VuGen-Script-Studio-correlation.js') + '\n' + read('studio-codegen.js')
    + '\nreturn { detectAuth, authHint, genDefaultCfg, genRtsYml, applySignIn, silentSignIn, signInServer };')(PageResources, HostParams, VugenCodegen, {});
}
const { detectAuth, authHint, genDefaultCfg, genRtsYml, applySignIn, silentSignIn, signInServer } = load();

describe('a site on an internal domain name that signs in with a form', () => {
  // Citrix-style: a page, a redirect to a login page, the form posted — no challenge anywhere
  const entries = (host) => [
    ent(`https://${host}/Citrix/Web/`, { status: 302, respHdrsMap: { location: `https://${host}/Citrix/Web/Login` } }),
    ent(`https://${host}/Citrix/Web/Login`),
    ent(`https://${host}/Citrix/Web/Login`, { method: 'POST', status: 302 }),
    ent(`https://${host}/Citrix/Web/`),
  ];

  test.each(['store.corp.example', 'app.example.local', 'vcs01.dom02.zzz', 'portal.example.internal', 'host.example.com', 'login.microsoftonline.com'])(
    '%s: no Windows sign-in, whatever the ending of the name', (host) => {
      expect(detectAuth(entries(host))).toBeNull();
      expect(authHint(entries(host), null)).toBeNull();
    });

  test('default.cfg keeps integrated authentication off', () => {
    expect(genDefaultCfg(detectAuth(entries('store.corp.example')))).toMatch(/^IntegratedAuthentication=0/m);
  });
});

describe('real evidence still switches Windows sign-in on', () => {
  test('a Negotiate challenge in a response', () => {
    const a = detectAuth([ent('https://app.example.local/', { status: 401, respHdrsMap: { 'www-authenticate': 'Negotiate' } })]);
    expect(a.type).toBe('negotiate');
    expect(a.host).toBe('app.example.local');
  });
  test('an NTLM challenge, and a Negotiate one named later in the header', () => {
    expect(detectAuth([ent('https://a.example/', { status: 401, respHdrsMap: { 'www-authenticate': 'NTLM' } })]).type).toBe('ntlm');
    expect(detectAuth([ent('https://a.example/', { status: 401, respHdrsMap: { 'www-authenticate': 'Basic realm="x", Negotiate' } })]).type).toBe('negotiate');
  });
  test('an Authorization header: Negotiate with an NTLM token is NTLM, other tokens Kerberos', () => {
    const ntlm = 'Negotiate ' + Buffer.from('NTLMSSP\0xxxxxxxx').toString('base64');
    expect(detectAuth([ent('https://a.example/', { hdrsMap: { authorization: ntlm } })]).type).toBe('ntlm');
    const krb = 'Negotiate ' + Buffer.from('\x60\x82\x06\x6e\x06\x06\x2b\x06\x01\x05\x05\x02').toString('base64');
    expect(detectAuth([ent('https://a.example/', { hdrsMap: { authorization: krb } })]).type).toBe('kerberos');
  });
  test('Basic and Digest are as before', () => {
    expect(detectAuth([ent('https://a.example/', { status: 401, respHdrsMap: { 'www-authenticate': 'Basic realm="r"' } })])).toMatchObject({ type: 'basic', realm: 'r' });
    expect(detectAuth([ent('https://a.example/', { status: 401, respHdrsMap: { 'www-authenticate': 'Digest realm="d"' } })]).type).toBe('digest');
  });
});

describe('a 401 with no scheme visible (the browser left the header out of the recording)', () => {
  test('answered: the same address worked afterwards → Windows sign-in, said to be the browser\'s answer', () => {
    const a = detectAuth([ent('https://app.example.local/home?x=1', { status: 401 }), ent('https://app.example.local/home?x=2', { status: 200 })]);
    expect(a.type).toBe('negotiate');
    expect(a.evidence).toBe('401 answered');
  });
  test('not answered: only a note, nothing switched on', () => {
    const entries = [ent('https://app.example.local/home', { status: 401 }), ent('https://app.example.local/other', { status: 200 })];
    expect(detectAuth(entries)).toBeNull();
    expect(authHint(entries, null)).toEqual({ host: 'app.example.local', url: 'https://app.example.local/home' });
  });
  test('a bearer API call that failed and was retried with a token is not Windows sign-in', () => {
    const entries = [
      ent('https://api.example.com/items', { status: 401, hdrsMap: { authorization: 'Bearer old' } }),
      ent('https://api.example.com/items', { hdrsMap: { authorization: 'Bearer new' } }),
    ];
    expect(detectAuth(entries).type).toBe('bearer');
    expect(authHint(entries, null)).toBeNull();
  });
  test('a 401 that names Basic is Basic, not a guess', () => {
    const a = detectAuth([ent('https://a.example/p', { status: 401, respHdrsMap: { 'www-authenticate': 'Basic realm="r"' } }), ent('https://a.example/p')]);
    expect(a.type).toBe('basic');
  });
  test('no note when Windows sign-in is already known', () => {
    const entries = [ent('https://a.example/p', { status: 401 })];
    expect(authHint(entries, { type: 'negotiate' })).toBeNull();
  });
});

// an OAuth sign-in with no page and no form: authorize -> resume -> the application's code
const silent = () => [
  ent('https://app.example.local/index.html'),
  ent('https://login.example.zzz/as/authorization.oauth2?client_id=a&response_type=code', { status: 302, respHdrsMap: { location: '/as/x1/resume/authorization.ping' } }),
  ent('https://login.example.zzz/as/x1/resume/authorization.ping', { status: 302, respHdrsMap: { location: 'https://app.example.local/index.html?code=abc' } }),
  ent('https://app.example.local/index.html?code=abc'),
];

describe('the question: signed in without a login form', () => {
  test('redirects alone to a code: asked, naming the sign-in server, nothing switched on', () => {
    expect(silentSignIn(silent()).hostKey).toBe('login.example.zzz');
    expect(detectAuth(silent())).toBeNull();
  });
  test('a login page and a posted form: not asked', () => {
    expect(silentSignIn([
      ent('https://login.example.com/authorize?response_type=code', { status: 302, respHdrsMap: { location: '/login' } }),
      ent('https://login.example.com/login'),
      ent('https://login.example.com/login', { method: 'POST', status: 302, respHdrsMap: { location: '/resume/authorization' } }),
      ent('https://login.example.com/resume/authorization', { status: 302, respHdrsMap: { location: 'https://app.example.com/?code=1' } }),
    ])).toBeNull();
  });
  test('a silent renewal after a form sign-in, or with prompt=none: not asked', () => {
    const renew = (q) => ent('https://login.example.com/authorize?response_type=code' + q, { status: 302, respHdrsMap: { location: 'https://app.example.com/?code=2' } });
    expect(silentSignIn([ent('https://login.example.com/login', { method: 'POST' }), renew('')])).toBeNull();
    expect(silentSignIn([renew('&prompt=none')])).toBeNull();
  });
});

describe('the choice in Script settings', () => {
  test('Auto keeps what was found', () => {
    expect(applySignIn(null, null, silent())).toBeNull();
    const found = { type: 'bearer' };
    expect(applySignIn(found, null, silent())).toBe(found);
  });
  test('Kerberos over a Bearer token: run-time settings on, at the sign-in server', () => {
    const a = applySignIn({ type: 'bearer', host: 'api.example.local' }, { type: 'kerberos' }, silent());
    expect(a).toMatchObject({ type: 'kerberos', chosen: true, hostKey: 'login.example.zzz' });
    expect(genDefaultCfg(a)).toMatch(/^IntegratedAuthentication=1/m);
    expect(genDefaultCfg(a)).toMatch(/^SPNCNameLookup=1/m);
    expect(genRtsYml(a)).toMatch(/enableIntegratedAuthentication: true/);
  });
  test('NTLM with a server given, keeping an unusual port', () => {
    const a = applySignIn(null, { type: 'ntlm', host: 'other.example.local:8443' }, silent());
    expect(a.hostKey).toBe('other.example.local:8443');
    expect(genDefaultCfg(a)).toMatch(/^UseNativeNTLM=1/m);
  });
  test('a server that cannot be one falls back to the sign-in server', () => {
    expect(applySignIn(null, { type: 'ntlm', host: 'a "b' }, silent()).hostKey).toBe('login.example.zzz');
    expect(signInServer([ent('https://only.example/p')]).hostKey).toBe('only.example');
  });
  test('None removes Windows sign-in that was found, and only that', () => {
    expect(applySignIn({ type: 'negotiate' }, { type: 'none' }, silent())).toBeNull();
    const basic = { type: 'basic' };
    expect(applySignIn(basic, { type: 'none' }, silent())).toBe(basic);
  });
});
