'use strict';
// BUG-205: with one script for each folder, a folder that sends another folder's token gets its own token request.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { withTokenRequests } = require('../../src/core/folderTokens');
const Converter = require('../../src/tools/collection-converter/index.js');

const test_ = (name, value) => ({ listen: 'test', script: { exec: ['pm.environment.set("' + name + '", pm.response.json().' + name + ');'] } });
const token = (name = 'Access token', extra = []) => ({ name, event: [test_('access_token')], request: { method: 'POST', header: [], url: { raw: 'https://auth.example.com/token' },
  body: { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'client_credentials' }, { key: 'client_id', value: 'c1' }].concat(extra) } } });
const api = (name) => ({ name, request: { method: 'GET', header: [{ key: 'Authorization', value: 'Bearer {{access_token}}' }], url: { raw: 'https://api.example.com/' + name } } });
const flat = (item, folder) => ({ name: item.name, folder, method: item.request.method, url: item.request.url.raw, headers: item.request.header || [],
  body: item.request.body || null, tests: item.event || [], preScripts: [], postScripts: [] });
const names = (list) => list.map((r) => r.name);

describe('withTokenRequests', () => {
  const t = flat(token(), 'Sign in'), a = flat(api('accounts'), 'Accounts'), b = flat(api('cards'), 'Cards');

  test('a folder that sends the token gets the token request first', () => {
    const r = withTokenRequests([t, a, b], [a], null);
    expect(names(r.requests)).toEqual(['Access token', 'accounts']);
    expect(names(r.borrowed)).toEqual(['Access token']);
    expect(r.variables).toEqual(['access_token']);
  });

  test('the folder that has the token request is left as it is', () => {
    expect(withTokenRequests([t, a], [t], null)).toEqual({ requests: [t], borrowed: [], variables: [] });
  });

  test('a folder written before the sign-in folder still gets it', () => {
    expect(names(withTokenRequests([a, t], [a], null).requests)).toEqual(['Access token', 'accounts']);
  });

  test('of two token requests the one nearest before the request is taken', () => {
    const t2 = flat(token('Second token'), 'Admin');
    expect(names(withTokenRequests([t, a, t2, b], [b], null).requests)).toEqual(['Second token', 'cards']);
  });

  test('it is copied once, before the first request that needs it', () => {
    const open = flat({ name: 'open', request: { method: 'GET', header: [], url: { raw: 'https://api.example.com/open' } } }, 'Accounts');
    expect(names(withTokenRequests([t, open, a, b], [open, a, b], null).requests)).toEqual(['open', 'Access token', 'accounts', 'cards']);
  });

  test('what the token request needs from another request comes with it', () => {
    const reg = flat({ name: 'Register', event: [test_('registration_id')], request: { method: 'POST', header: [], url: { raw: 'https://auth.example.com/register' } } }, 'Sign in');
    const t3 = flat(token('Token', [{ key: 'client_id', value: '{{registration_id}}' }]), 'Sign in');
    expect(names(withTokenRequests([reg, t3, a], [a], null).requests)).toEqual(['Register', 'Token', 'accounts']);
  });

  test('a refresh_token request is never copied: client_credentials is, else nothing', () => {
    const refresh = flat(token('Refresh'), 'Sign in');
    refresh.body = { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'refresh_token' }] };
    expect(names(withTokenRequests([t, refresh, a], [a], null).requests)).toEqual(['Access token', 'accounts']);
    expect(names(withTokenRequests([refresh, a], [a], null).requests)).toEqual(['accounts']);
  });

  test('client_credentials is preferred to password', () => {
    const pw = flat(token('Password'), 'Sign in');
    pw.body = { mode: 'urlencoded', urlencoded: [{ key: 'grant_type', value: 'password' }] };
    expect(names(withTokenRequests([t, pw, a], [a], null).requests)).toEqual(['Access token', 'accounts']);
    expect(names(withTokenRequests([pw, a], [a], null).requests)).toEqual(['Password', 'accounts']);
  });

  test('a value the environment gives is not fetched for the token request', () => {
    const reg = flat({ name: 'Register', event: [test_('registration_id')], request: { method: 'POST', header: [], url: { raw: 'https://auth.example.com/register' } } }, 'Sign in');
    const t3 = flat(token('Token', [{ key: 'client_id', value: '{{registration_id}}' }]), 'Sign in');
    expect(names(withTokenRequests([reg, t3, a], [a], null, { registration_id: 'r1' }).requests)).toEqual(['Token', 'accounts']);
  });

  test('a value that no token request gives is not copied', () => {
    const list = flat({ name: 'list', event: [test_('accountId')], request: { method: 'GET', header: [], url: { raw: 'https://api.example.com/list' } } }, 'A');
    const one = flat({ name: 'one', request: { method: 'GET', header: [], url: { raw: 'https://api.example.com/item/{{accountId}}' } } }, 'B');
    expect(names(withTokenRequests([list, one], [one], null).requests)).toEqual(['one']);
  });
});

describe('the multi-script conversion', () => {
  let tmp;
  beforeAll(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'multi-token-')); });
  afterAll(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  test.each([['web-http', 'Action.c'], ['devweb', 'main.js']])('%s: every script that sends the token gets it', async (protocol, file) => {
    const coll = path.join(tmp, protocol + '.json'), out = path.join(tmp, protocol);
    fs.writeFileSync(coll, JSON.stringify({ info: { name: 'Multi', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [{ name: 'Sign in', item: [token()] }, { name: 'Accounts', item: [api('accounts')] }, { name: 'Cards', item: [api('cards')] }] }));
    const log = console.log, warn = console.warn;
    console.log = () => {}; console.warn = () => {};
    let results;
    try { results = await new Converter({ inputFile: coll, outputDir: out, protocol, mode: 'multi', logLevel: 'error' }).convert(); } finally { console.log = log; console.warn = warn; }
    for (const folder of ['Accounts', 'Cards']) {
      const code = fs.readFileSync(path.join(out, folder, file), 'utf8');
      expect(code).toContain('client_credentials');
      expect(code.indexOf('client_credentials')).toBeLessThan(code.lastIndexOf('access_token'));
      expect(code).not.toContain('CROSS-FOLDER DEPENDENCIES');
    }
    expect(results.crossFolderWarnings).toEqual([]);
    expect(results.scripts.map((s) => s.requests)).toEqual([1, 2, 2]);
  });
});
