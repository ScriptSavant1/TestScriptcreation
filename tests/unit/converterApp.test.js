'use strict';

/** The converter page's own rules (src/web/public/portal/converter-app.js) — the parts that need no page. */

const A = require('../../src/web/public/portal/converter-app.js');

const R = (n, o) => ({ n, name: 'R' + n, group: 'G', folder: 'G', method: 'GET', address: 'https://a.example.com/' + n, host: 'a.example.com', ...o });

describe('choices', () => {
  test('what a new file starts with; remembered settings, wrong ones ignored', () => {
    expect(A.freshChoices()).toEqual({ fmt: 'devweb', mode: 'single', tt: 1, ll: 'info', wlm: true, lre: 'native', jwt: 'reuse', adv: { corr: true, param: true, auth: true, cmt: true }, out: [], name: '', names: {}, varNames: {}, values: {} });
    expect(A.freshChoices({ fmt: 'web-http', mode: 'multi', tt: 5, ll: 'debug', wlm: false, adv: { cmt: false } })).toMatchObject({ fmt: 'web-http', mode: 'multi', tt: 5, ll: 'debug', wlm: false, adv: { corr: true, cmt: false } });
    expect(A.freshChoices({ fmt: 'x', tt: 99, mode: 1 })).toMatchObject({ fmt: 'devweb', tt: 1, mode: 'single' });
  });
  test('another file keeps the settings, not what belongs to the old file', () => {
    const c = Object.assign(A.freshChoices({ fmt: 'web-http', tt: 3, adv: { auth: false } }), { out: [1], name: 'X', names: { a: 'B' }, varNames: { c: 'D' }, values: { e: 'f' } });
    expect(A.keepSettings(c)).toEqual(Object.assign(A.freshChoices({ fmt: 'web-http', tt: 3, adv: { auth: false } })));
    expect(A.keepSettings(c).adv).not.toBe(c.adv);
  });
  test('the fields sent: the same plain ones as ever, in order', () => {
    expect(A.plainFields('pm', A.freshChoices())).toEqual([['protocol', 'devweb'], ['mode', 'single'], ['thinkTime', 1], ['logLevel', 'info'], ['useCorrelation', true], ['useParameterization', true], ['useAuthentication', true], ['addComments', true]]);
    expect(A.plainFields('jmx', A.freshChoices({ wlm: false })).map((x) => x.join('='))).toEqual(['protocol=devweb', 'thinkTime=1', 'generateWlmExcel=false', 'mode=single', 'useTransactions=true', 'useCorrelation=true', 'useParameterization=true', 'useAuthentication=true', 'addComments=true']);
  });
  test('the fields of an update: only what was chosen', () => {
    expect(A.choiceFields(A.freshChoices())).toEqual([]);
    expect(A.choiceFields(Object.assign(A.freshChoices(), { out: [3, 1], name: 'N', names: { h: 'P' }, varNames: { base_url: 'App' }, values: { a: '1' } }))).toEqual([['leaveOut', '[1,3]'], ['scriptName', 'N'], ['serverNames', '{"h":"P"}'], ['varNames', '{"base_url":"App"}'], ['values', '{"a":"1"}']]);
  });
});

describe('requests', () => {
  const reqs = [R(1, { name: 'Login', group: 'Auth' }), R(2, { name: 'Orders', group: 'Shop', host: 'b.example.com', address: 'https://b.example.com/orders' }), R(3, { name: 'Logout', group: 'Auth' })];
  test('filter by domain, words, a value', () => {
    expect(A.filterRequests(reqs, {}).length).toBe(3);
    expect(A.filterRequests(reqs, { host: 'a.example.com' }).map((r) => r.n)).toEqual([1, 3]);
    expect(A.filterRequests(reqs, { q: 'ORDERS' }).map((r) => r.n)).toEqual([2]);
    expect(A.filterRequests(reqs, { use: { usedBy: [2], setBy: [1] } }).map((r) => r.n)).toEqual([1, 2]);
    expect(A.filterRequests(reqs, { host: 'b.example.com', q: 'login' })).toEqual([]);
  });
  test('groups in order; a tick for several', () => {
    expect(A.groupRequests(reqs).map((g) => [g.name, g.requests.map((r) => r.n)])).toEqual([['Auth', [1, 3]], ['Shop', [2]]]);
    expect([A.stateOf([1, 2], []), A.stateOf([1, 2], [1, 2, 5]), A.stateOf([1, 2], [2])]).toEqual(['all', 'none', 'some']);
  });
  test('needed: a value set only by left-out requests and sent by a kept one; given ones are fine', () => {
    const list = [{ n: 1, sets: ['token'] }, { n: 2, uses: ['token'] }, { n: 3, sets: ['id'] }, { n: 4, sets: ['id'] }, { n: 5, uses: ['id', 'token'] }];
    expect(A.needed(list, [])).toEqual([]);
    expect(A.needed(list, [1])).toEqual([{ name: 'token', by: [1], usedBy: [2, 5] }]);
    expect(A.needed(list, [1], { token: 'x' })).toEqual([]);
    expect(A.needed(list, [3])).toEqual([]);
    expect(A.needed(list, [1, 2, 5])).toEqual([]);
    expect(A.needed(list, [3, 4]).map((x) => [x.name, x.usedBy])).toEqual([['id', [5]]]);
  });
  test('a JMeter thread group in words', () => {
    expect(A.tgText({ type: 'Standard', virtualUsers: 10, rampUpSec: 10, holdSec: 300, iterations: 'Infinite', enabled: true })).toBe('10 users · ramp-up 10 s · hold 5 min · loops until stopped');
    expect(A.tgText({ type: 'SetUp', virtualUsers: 1, rampUpSec: 0, holdSec: 0, iterations: 1 })).toBe('setUp · 1 user · 1 loop');
    expect(A.tgText({ virtualUsers: 5, iterations: 3, holdSec: 90, enabled: false })).toBe('5 users · hold 90 s · 3 loops · off in the test plan');
  });
});

describe('files', () => {
  const F = (path, text = 'x') => ({ path, text });
  test('the main scripts: main.js for DevWeb (its Action.c is a stub), else Action.c', () => {
    expect(A.mainFiles([F('Action.c'), F('main.js')]).map((f) => f.path)).toEqual(['main.js']);
    expect(A.mainFiles([F('a.usr'), F('A/Action.c'), F('B/Action.c')]).map((f) => f.path)).toEqual(['A/Action.c', 'B/Action.c']);
    expect(A.mainFiles([F('main.js', null)])).toEqual([]);
  });
  test('a request\'s script in a multi-script ZIP: by its folder, else by its transaction', () => {
    const files = [F('Browsers/main.js', '"T1"'), F('My_Buyers/main.js', '"T2"')];
    expect(A.fileOf(files, R(1, { group: 'My Buyers' })).path).toBe('My_Buyers/main.js');
    expect(A.fileOf(files, R(1, { group: 'Other', tx: 'T2' })).path).toBe('My_Buyers/main.js');
    expect(A.fileOf(files, null).path).toBe('Browsers/main.js');
    expect(A.fileOf([F('readme.md')], null)).toBeNull();
  });
  test('the tabs: the main file and its neighbours, in the same folder', () => {
    const files = [F('A/Action.c'), F('A/globals.h'), F('A/vuser_init.c'), F('B/Action.c'), F('A/x.usr')];
    expect(A.tabFiles(files, files[0]).map((f) => f.path)).toEqual(['A/Action.c', 'A/vuser_init.c', 'A/globals.h']);
    expect(A.tabFiles([F('main.js'), F('rts.yml'), F('Action.c')], F('main.js')).map((f) => f.path)).toEqual(['main.js', 'rts.yml']);
    expect(A.tabFiles([], null)).toEqual([]);
  });
  test('by folder, the top first', () => { expect(A.fileGroups([{ path: 'B/main.js' }, { path: 'a.md' }, { path: 'A/main.js' }]).map((g) => g.dir)).toEqual(['', 'A', 'B']); });
  test('a request\'s lines: DevWeb, VuGen, none', () => {
    const dev = 'const TS01 = new load.Transaction("SC01_01_A");\nconst TS02 = new load.Transaction("SC01_02_A");\nTS01.start();\nx\nTS01.stop(1);\nTS02.start();\ny\nTS02.stop(1);';
    expect(A.codeRange(dev, 'SC01_02_A')).toEqual([5, 7]); expect(A.codeRange(dev, 'SC01_01_A')).toEqual([2, 4]);
    const c = 'lr_start_transaction("SC01_01_A");\nweb_url();\nlr_end_transaction("SC01_01_A", LR_AUTO);\nlr_start_transaction("SC01_01_AB");\nlr_end_transaction("SC01_01_AB", LR_AUTO);';
    expect(A.codeRange(c, 'SC01_01_A')).toEqual([0, 2]); expect(A.codeRange(c, 'SC01_01_AB')).toEqual([3, 4]);
    expect([A.codeRange(c, 'SC01_09'), A.codeRange('', 'x'), A.codeRange(c, '')]).toEqual([null, null, null]);
  });
});

describe('values and domains', () => {
  const vars = [{ name: 'App', orig: 'base_url', source: 'environment', value: 'https://a', usedBy: [1], setBy: [] }, { name: 'tok', source: 'set', how: 'json $.t', usedBy: [2], setBy: [1] }, { name: 'v', source: 'missing', usedBy: [1], setBy: [] }, { name: 'col', source: 'collection', value: 'c', usedBy: [], setBy: [] }];
  test('grouped by where they come from, those that need a value first; a given one by its name in the file', () => {
    expect(A.valueGroups(vars, {}, '', 'pm').map((g) => [g.key, g.list.map((v) => v.name)])).toEqual([['missing', ['v']], ['set', ['tok']], ['environment', ['App']], ['collection', ['col']]]);
    expect(A.valueGroups(vars, { base_url: 'x', v: '1' }, '', 'pm').map((g) => g.key)).toEqual(['given', 'set', 'collection']);
    expect(A.valueGroups(vars, {}, 'https', 'pm').map((g) => g.list[0].name)).toEqual(['App']);
    expect(A.valueGroups(vars, {}, '', 'jmx')[3].title).toBe('From the test plan');
    expect(A.valueGroups(vars, {}, '', 'pm')[1].title).toBe('Set while the script runs'); // a script's values are not read from a response
  });
  test('how a value is read', () => {
    expect([A.howOf({ how: 'json $.a' }), A.howOf({ how: 'regex a(.+)b' }), A.howOf({ how: 'xpath //a' }), A.howOf({})]).toEqual([{ kind: 'JSON path', text: '$.a' }, { kind: 'regular expression', text: 'a(.+)b' }, { kind: 'XPath', text: '//a' }, { kind: 'set by a script', text: '' }]);
  });
  test('a domain\'s parameter: the script\'s own, or its variables — which of them can be renamed, and why not', () => {
    expect(A.domainNames({ host: 'M.example.com:443', param: 'Static_Server' }, vars)).toEqual([{ type: 'param', name: 'Static_Server', key: 'm.example.com', can: true }]);
    const n = A.domainNames({ host: 'a', vars: ['App', 'tok', 'v', 'nothere'] }, vars);
    expect(n.map((x) => [x.name, x.key, x.can, x.why])).toEqual([['App', 'base_url', true, ''], ['tok', 'tok', false, 'Set while the script runs'], ['v', 'v', false, 'Needs a value first'], ['nothere', 'nothere', false, 'Needs a value first']]);
    expect(A.domainNames({ host: 'localhost' }, vars)).toEqual([]);
  });
  test('the short address: the path', () => {
    expect([A.shortAddress('https://a.example.com/x/{{id}}?q=1'), A.shortAddress('https://a.example.com'), A.shortAddress('{{base}}/x'), A.shortAddress('')]).toEqual(['/x/{{id}}?q=1', '/', '{{base}}/x', '']);
  });
  test('names', () => {
    expect([A.cleanName('  a/b  c*  '), A.cleanName('***'), A.serverKey('API.example.com:443')]).toEqual(['a_b c_', '', 'api.example.com']);
  });
});

describe('one list for all files: each file read for what is inside it', () => {
  const col = JSON.stringify({ info: { name: 'Shop', schema: 'x' }, item: [{ request: {} }, { item: [{ request: {} }, { request: {} }] }] });
  const env = JSON.stringify({ name: 'Test', values: [{ key: 'a' }, { key: 'b' }] });
  test('Postman / Bruno: by content, not by name', () => {
    expect(A.readAs('pm', 'dev.json', col)).toEqual({ use: 'main', desc: 'Postman collection “Shop” · 3 requests' });
    expect(A.readAs('pm', 'my environment.json', col).use).toBe('main');
    expect(A.readAs('pm', 'a.json', env)).toEqual({ use: 'env', desc: 'Postman environment “Test” · 2 values' });
    expect(A.readAs('pm', 'b.json', JSON.stringify({ name: 'B', items: [{ type: 'http' }, { type: 'folder', items: [{ type: 'http' }] }] })).desc).toBe('Bruno collection “B” · 2 requests');
    expect(A.readAs('pm', 'e.json', JSON.stringify({ name: 'E', variables: [{}] })).use).toBe('env');
    expect(A.readAs('pm', 'dev.bru', ['vars {', '  host: x', '}', ''].join('\n')).use).toBe('env');
    expect(A.readAs('pm', 'get.bru', ['meta {', '  name: g', '}', 'get {', '}', ''].join('\n')).use).toBe('main');
    expect(A.readAs('pm', 'c.yaml', null).use).toBe('main'); expect(A.readAs('pm', 'c.zip', null).use).toBe('main');
    expect(A.readAs('pm', 'k.P12', null).use).toBe('cert');
    // not readable: unchanged rule of the name (a broken file still reaches the server, which says what is wrong)
    expect(A.readAs('pm', 'x.json', '{ not json').use).toBe('main'); expect(A.readAs('pm', 'Test environment.json', null).use).toBe('env');
    expect(A.readAs('pm', 'notes.txt', null)).toMatchObject({ use: 'off', why: expect.stringContaining('not sent') });
    expect(A.readAs('pm', 'p.jmx', null)).toMatchObject({ use: 'off', why: expect.stringContaining('JMeter converter') });
  });
  test('JMeter', () => {
    expect(A.readAs('jmx', 'p.jmx', '<TestPlan guiclass="x" testname="Checkout"><ThreadGroup a="1"></ThreadGroup><SetupThreadGroup a="1"/>')).toEqual({ use: 'main', desc: 'JMeter test plan “Checkout” · 2 thread groups' });
    expect(A.readAs('jmx', 'u.csv', 'user,pass\na,b')).toEqual({ use: 'csv', desc: 'CSV · 2 columns: user, pass' });
    expect(A.readAs('jmx', 'k.jks', null)).toMatchObject({ use: 'off', why: expect.stringContaining('keytool -importkeystore') });
    expect(A.readAs('jmx', 'c.json', col)).toMatchObject({ use: 'off', why: expect.stringContaining('Postman / Bruno converter') });
  });
  test('the uses a file can have', () => {
    expect([A.usesFor('pm', 'a.json'), A.usesFor('pm', 'a.yml'), A.usesFor('pm', 'a.pem'), A.usesFor('pm', 'a.txt'), A.usesFor('jmx', 'a.csv')]).toEqual([['main', 'env'], ['main'], ['cert', 'sign'], [], ['csv']]);
  });
  test('where they go: the first of a kind takes its place, a second is listed as not used; certificates add up, none twice, up to 10', () => {
    const F = (name) => ({ name }), it = (name, use, why) => ({ file: F(name), use, why });
    const r = A.placeAdded('pm', { main: null, env: null, csv: [], cert: [F('a.pem')], off: [] }, [it('s.json', 'main'), it('o.json', 'main'), it('d.json', 'env'), it('a.pem', 'cert'), it('b.key', 'cert'), it('n.txt', 'off', 'why')]);
    expect([r.main.name, r.env.name, r.cert.map((x) => x.name).join(), r.off.map((x) => x.file.name + ':' + x.why).join('|')]).toEqual(['s.json', 'd.json', 'a.pem,b.key', 'o.json:One collection at a time: choose Collection to use this one.|n.txt:why']);
    // added later: replaces the one there, as Change did
    expect(A.placeAdded('pm', r, [it('x.json', 'main')]).main.name).toBe('x.json');
    const many = A.placeAdded('jmx', { cert: [], csv: [], off: [] }, Array.from({ length: 11 }, (x, n) => it(n + '.p12', 'cert')));
    expect([many.cert.length, many.off[0].why]).toEqual([10, 'Up to 10 certificates.']);
  });
});

describe('text', () => {
  test('what went wrong, in words', () => {
    expect(A.errorText('conversion_failed', 'jmx')).toContain('JMeter test plan'); expect(A.errorText('conversion_failed', 'pm')).toContain('Postman or Bruno');
    expect(A.errorText('rate_limit_exceeded')).toContain('Too many'); expect(A.errorText('Odd text')).toBe('Odd text'); expect(A.errorText()).toBe('Unknown error');
  });
  test('code is escaped and marked', () => {
    expect(A.colorLine('const a = "<b>"; // x & y')).toBe('<span class="cx-kw">const</span> a = <span class="cx-str">&quot;&lt;b&gt;&quot;</span>; <span class="cx-com">// x &amp; y</span>');
    expect(A.colorLine('x'.repeat(3000))).toBe('x'.repeat(3000));
    expect(A.colorLine('lr_think_time(5);')).toContain('<span class="cx-fun">lr_think_time</span>');
  });
});

describe('JWT and DPoP signing choice (lre): shown beside Think time only for a script that signs', () => {
  test('signsIn: lre_helpers.h among the files of the answer', () => {
    expect(A.signsIn({ files: [{ path: 'Action.c' }, { path: 'lre_helpers.h' }] })).toBe(true);
    expect(A.signsIn({ files: [{ path: 'sub/lre_helpers.h' }] })).toBe(true);
    expect(A.signsIn({ files: [{ path: 'Action.c' }, { path: 'globals.h' }] })).toBe(false);
    expect(A.signsIn({ files: [{ path: 'my_lre_helpers.h' }] })).toBe(false);
    for (const v of [null, undefined, {}, { files: null }]) expect(A.signsIn(v)).toBe(false);
  });
  test('native unless built-in is chosen; only the two known values are taken', () => {
    expect(A.freshChoices().lre).toBe('native');
    expect(A.freshChoices({ lre: 'builtin' }).lre).toBe('builtin');
    for (const v of ['NATIVE', 'auto', '', null, 1, true, ['native']]) expect(A.freshChoices({ lre: v }).lre).toBe('native');
  });
  test('another file keeps it', () => {
    expect(A.keepSettings(A.freshChoices({ fmt: 'web-http', lre: 'builtin' })).lre).toBe('builtin');
  });
  test('the form field is sent only when it is on and the script is VuGen: Built-in sends what it always sent', () => {
    for (const kind of ['pm', 'jmx']) {
      const base = A.plainFields(kind, A.freshChoices({ fmt: 'web-http', lre: 'builtin' }));
      expect(base.map((x) => x[0])).not.toContain('lreEngine');
      expect(A.plainFields(kind, A.freshChoices({ fmt: 'web-http' }))).toEqual(base.concat([['lreEngine', 'native']]));
      expect(A.plainFields(kind, A.freshChoices({ fmt: 'devweb' })).map((x) => x[0])).not.toContain('lreEngine');
    }
  });
});

describe('access token choice (jwt): reuse until it expires, or a new JWT every iteration', () => {
  test('jwtIn: a JWT helper among the files (VuGen lre_helpers.h or DevWeb jwt-helper.js)', () => {
    expect(A.jwtIn({ files: [{ path: 'lre_helpers.h' }] })).toBe(true);
    expect(A.jwtIn({ files: [{ path: 'jwt-helper.js' }] })).toBe(true);
    expect(A.jwtIn({ files: [{ path: 'main.js' }] })).toBe(false);
    expect(A.jwtIn(null)).toBe(false);
  });
  test('default reuse; wrong remembered values are ignored; kept for a changed file', () => {
    expect(A.freshChoices().jwt).toBe('reuse');
    expect(A.freshChoices({ jwt: 'every' }).jwt).toBe('every');
    for (const v of ['EVERY', '', null, 1, true]) expect(A.freshChoices({ jwt: v }).jwt).toBe('reuse');
    expect(A.keepSettings(A.freshChoices({ jwt: 'every' })).jwt).toBe('every');
  });
  test('only "every" is sent (the answer is unchanged otherwise), for both scripts and both tools', () => {
    for (const kind of ['pm', 'jmx']) for (const fmt of ['web-http', 'devweb']) {
      expect(A.plainFields(kind, A.freshChoices({ fmt })).map((x) => x[0])).not.toContain('jwtMode');
      expect(A.plainFields(kind, A.freshChoices({ fmt, jwt: 'every' }))).toContainEqual(['jwtMode', 'every']);
    }
  });
});

test('the download is named as the title shows the script', () => {
  const App = require('../../src/web/public/portal/converter-app.js');
  expect(App.zipName('JWT PS256 OAuth Flow - 20 API Example', 'loadrunner_script.zip')).toBe('JWT_PS256_OAuth_Flow_-_20_API_Example.zip');
  expect(App.zipName('Shop flow', 'Shop_flow.zip')).toBe(require('../../src/core/scriptSettings').safeZipName('Shop flow'));
  expect(App.zipName('a/b:c', '')).toBe(require('../../src/core/scriptSettings').safeZipName('a/b:c'));
  expect(App.zipName('***', 'loadrunner_script.zip')).toBe('loadrunner_script.zip');
});
