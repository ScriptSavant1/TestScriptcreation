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

// ── JMeter: one script for each thread group (BUG-207) ──────────────────────────
const JmxConverter = require('../../src/tools/jmx-converter/index.js');
const sampler = (name, p, method, extra, inner) => `<HTTPSamplerProxy guiclass="HttpTestSampleGui" testclass="HTTPSamplerProxy" testname="${name}" enabled="true"><stringProp name="HTTPSampler.domain">api.example.com</stringProp><stringProp name="HTTPSampler.protocol">https</stringProp><stringProp name="HTTPSampler.path">${p}</stringProp><stringProp name="HTTPSampler.method">${method}</stringProp>${extra || ''}</HTTPSamplerProxy><hashTree>${inner || ''}</hashTree>`;
const arg = (n, v) => `<elementProp name="${n}" elementType="HTTPArgument"><boolProp name="HTTPArgument.always_encode">false</boolProp><stringProp name="Argument.name">${n}</stringProp><stringProp name="Argument.value">${v}</stringProp><stringProp name="Argument.metadata">=</stringProp></elementProp>`;
const form = (args) => `<elementProp name="HTTPsampler.Arguments" elementType="Arguments"><collectionProp name="Arguments.arguments">${args}</collectionProp></elementProp>`;
const raw = (text) => `<boolProp name="HTTPSampler.postBodyRaw">true</boolProp><elementProp name="HTTPsampler.Arguments" elementType="Arguments"><collectionProp name="Arguments.arguments"><elementProp name="" elementType="HTTPArgument"><stringProp name="Argument.value">${text}</stringProp></elementProp></collectionProp></elementProp>`;
const jsonAt = '<JSONPostProcessor guiclass="JSONPostProcessorGui" testclass="JSONPostProcessor" testname="at" enabled="true"><stringProp name="JSONPostProcessor.referenceNames">access_token</stringProp><stringProp name="JSONPostProcessor.jsonPathExprs">$.access_token</stringProp></JSONPostProcessor><hashTree/>';
const shareJs = '<JSR223PostProcessor guiclass="TestBeanGUI" testclass="JSR223PostProcessor" testname="share" enabled="true"><stringProp name="scriptLanguage">groovy</stringProp><stringProp name="script">props.put(&quot;shared_token&quot;, vars.get(&quot;access_token&quot;))</stringProp></JSR223PostProcessor><hashTree/>';
const header = (v) => `<HeaderManager guiclass="HeaderPanel" testclass="HeaderManager" testname="h" enabled="true"><collectionProp name="HeaderManager.headers"><elementProp name="" elementType="Header"><stringProp name="Header.name">Authorization</stringProp><stringProp name="Header.value">Bearer ${v}</stringProp></elementProp></collectionProp></HeaderManager><hashTree/>`;
const udv = '<Arguments guiclass="ArgumentsPanel" testclass="Arguments" testname="Auth vars" enabled="true"><collectionProp name="Arguments.arguments"><elementProp name="CLIENT_ID" elementType="Argument"><stringProp name="Argument.name">CLIENT_ID</stringProp><stringProp name="Argument.value">client-from-auth-group</stringProp><stringProp name="Argument.metadata">=</stringProp></elementProp></collectionProp></Arguments><hashTree/>';
const csvSet = '<CSVDataSet guiclass="TestBeanGUI" testclass="CSVDataSet" testname="secrets" enabled="true"><stringProp name="filename">secrets.csv</stringProp><stringProp name="variableNames">secret_col</stringProp><boolProp name="ignoreFirstLine">false</boolProp><stringProp name="delimiter">,</stringProp><boolProp name="recycle">true</boolProp><boolProp name="stopThread">false</boolProp><stringProp name="shareMode">shareMode.all</stringProp></CSVDataSet><hashTree/>';
const group = (name, klass, body) => `<${klass} guiclass="${klass}Gui" testclass="${klass}" testname="${name}" enabled="true"><stringProp name="ThreadGroup.num_threads">1</stringProp><stringProp name="ThreadGroup.ramp_time">1</stringProp></${klass}><hashTree>${body}</hashTree>`;
const plan = (g) => `<?xml version="1.0" encoding="UTF-8"?><jmeterTestPlan version="1.2" properties="5.0" jmeter="5.6.3"><hashTree><TestPlan guiclass="TestPlanGui" testclass="TestPlan" testname="P" enabled="true"/><hashTree>${g}</hashTree></hashTree></jmeterTestPlan>`;
const tokenRaw = (inner = jsonAt) => sampler('Access token', '/token', 'POST', raw('grant_type=client_credentials&amp;client_id=c1&amp;client_secret=s1'), inner);
const accounts = (n, v = '${access_token}') => sampler(n, '/' + n, 'GET', '', header(v));

async function jmx(label, xml, protocol, mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jmx-multi-token-')), file = path.join(dir, 'p.jmx'), out = path.join(dir, 'out');
  fs.writeFileSync(file, xml);
  const log = console.log, warn = console.warn;
  console.log = () => {}; console.warn = () => {};
  let results;
  try { results = await new JmxConverter({ inputFile: file, outputDir: out, protocol, mode, logLevel: 'error', lreEngine: 'native' }).convert(); } finally { console.log = log; console.warn = warn; }
  const read = (...p) => fs.readFileSync(path.join(out, ...p), 'utf8');
  return { out, results, read, exists: (...p) => fs.existsSync(path.join(out, ...p)), main: (g) => (protocol === 'devweb' ? read(g, 'main.js') : read(g, 'Action.c')) };
}
const count = (text, what) => text.split(what).length - 1;

describe.each([['web-http'], ['devweb']])('JMeter, one script for each thread group, %s', (protocol) => {
  const normal = plan(group('SignIn', 'ThreadGroup', tokenRaw()) + group('Accounts', 'ThreadGroup', accounts('accounts')) + group('Cards', 'ThreadGroup', accounts('cards')));
  const setUp = plan(group('Auth', 'SetupThreadGroup', tokenRaw()) + group('Accounts', 'ThreadGroup', accounts('accounts')) + group('Cards', 'ThreadGroup', accounts('cards')));

  test('a group that sends the token gets its own token request; the group that has it keeps one', async () => {
    const r = await jmx('normal', normal, protocol, 'multi');
    for (const g of ['Accounts', 'Cards']) {
      const code = r.main(g);
      expect(count(code, 'client_credentials')).toBe(1);
      expect(code.indexOf('client_credentials')).toBeLessThan(code.lastIndexOf('access_token'));
    }
    expect(count(r.main('SignIn'), 'client_credentials')).toBe(1);
    expect(r.results.scripts.map((s) => s.requestCount)).toEqual([1, 2, 2]);
  });

  test('a token request from a setUp group is copied into the action, not into the start of the script', async () => {
    const r = await jmx('setup', setUp, protocol, 'multi');
    const code = r.main('Accounts');
    expect(count(code, 'client_credentials')).toBe(1);
    if (protocol === 'devweb') expect(code.indexOf('client_credentials')).toBeGreaterThan(code.indexOf("load.action('Action'"));
    else expect(r.read('Accounts', 'vuser_init.c')).not.toContain('client_credentials');
    // the setUp group's own script is as before: its token request runs at the start (initialize / vuser_init)
    expect(count(protocol === 'devweb' ? r.read('Auth', 'main.js') : r.read('Auth', 'vuser_init.c'), 'client_credentials')).toBe(1);
  });

  test('a single script is as before: the token request once', async () => {
    const r = await jmx('single', normal, protocol, 'single');
    expect(count(r.main(''), 'client_credentials')).toBe(1);
  });

  test('a form-style token request keeps the variables and the data file of its own group', async () => {
    const tokenForm = sampler('Access token', '/token', 'POST', form(arg('grant_type', 'client_credentials') + arg('client_id', '${CLIENT_ID}') + arg('client_secret', '${secret_col}')), jsonAt);
    const r = await jmx('form', plan(group('Auth', 'ThreadGroup', udv + csvSet + tokenForm) + group('Accounts', 'ThreadGroup', accounts('accounts'))), protocol, 'multi');
    expect(count(r.main('Accounts'), 'client_credentials')).toBe(1);
    expect(r.read('Accounts', protocol === 'devweb' ? 'rts.yml' : 'default.cfg')).toContain('CLIENT_ID=client-from-auth-group'.replace('=', protocol === 'devweb' ? ': ' : '='));
    expect(r.read('Accounts', protocol === 'devweb' ? 'parameters.yml' : 'ParameterFile.prm')).toContain('secret_col');
  });

  test('a value another group sets by a property is not guessed: the script and the result say so', async () => {
    const shared = plan(group('Auth', 'SetupThreadGroup', tokenRaw(shareJs + jsonAt)) + group('Accounts', 'ThreadGroup', accounts('accounts', '${__P(shared_token)}')));
    const r = await jmx('property', shared, protocol, 'multi');
    expect(r.main('Accounts')).toContain('VALUES FROM ANOTHER THREAD GROUP');
    expect(r.main('Accounts')).toContain('shared_token: set by a script (props.put) in thread group "Auth", read by "Accounts"');
    expect(r.main('Accounts')).not.toContain('client_credentials');
    expect(r.results.crossFolderWarnings).toEqual(['shared_token: set by a script (props.put) in thread group "Auth", read by "Accounts"']);
    expect(r.main('Auth')).not.toContain('VALUES FROM ANOTHER THREAD GROUP');
  });
});
