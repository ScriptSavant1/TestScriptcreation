// Script Studio: "What it is" in plain words, and which test data values are hidden until asked for
const E = require('../../src/web/public/portal/studio-editor.js');
const T = require('../../src/web/public/portal/studio-testdata.js');

describe('what a value is, from how it is read', () => {
  const c = { value: 'abc123', valueType: 'token' };
  const say = (extractorType, extractorConfig, body, cand) => E.whatItIs(cand || c, { extractorType, extractorConfig }, body);
  test('JSON, XML, cookie', () => {
    expect(say('jsonpath', { path: '$.a' })).toBe('A value in JSON');
    expect(say('xpath', { path: '/a' })).toBe('A value in XML');
    expect(say('cookie', {})).toBe('A cookie');
  });
  test('response headers', () => {
    expect(say('boundary_header', { lb: 'Location: ', rb: '\r\n' })).toBe('The Location header');
    expect(say('boundary_header', { lb: 'Set-Cookie: sid=' })).toBe('A cookie');
    expect(say('boundary_header', { lb: '?code=' })).toBe('A response header');
  });
  test('a hidden form field only when the page has the value in one', () => {
    expect(say('boundary', {}, '<input type="hidden" name="csrf" value="abc123">')).toBe('A hidden form field');
    expect(say('boundary', {}, '<input type="text" value="abc123">')).toBe('');
  });
  test('tokens with a name of their own and lists keep it', () => {
    ['jwt', 'uuid', 'list', 'array'].forEach((valueType) => expect(say('jsonpath', {}, '', { value: 'x', valueType })).toBe(''));
    expect(say('jsonpath', {}, '', { value: 'x', _selectAll: true })).toBe('');
    expect(E.whatItIs(c, null)).toBe('');
  });
});

describe('secret test data', () => {
  test.each(['Password', 'password', 'userPwd', 'client_secret', 'PIN', 'otp_1', 'Passcode', 'passwd2'])('%s is hidden', (n) => expect(T.isSecret([n])).toBe(true));
  test.each(['Username', 'email', 'passengerName', 'compass', 'pincode_area', 'spinner', 'passport'])('%s is shown', (n) => expect(T.isSecret([n])).toBe(false));
});

describe('the sample recording and the list-from-a-section rule', () => {
  const fs = require('fs'), path = require('path');
  const read = (f) => fs.readFileSync(path.join(__dirname, '../../src/web/public', f), 'utf8');
  test('a HAR of made-up example.com addresses only', () => {
    const har = JSON.parse(read('samples/sample-recording.json'));
    expect(har.log.entries.length).toBeGreaterThan(5);
    har.log.entries.forEach((e) => expect(e.request.url).toMatch(/^https:\/\/(shop|api)\.example\.com\//));
  });
  test('a JSON value inside a list is told by its [n]', () => {
    expect(read('portal/studio-editor.js')).toContain(String.raw`x.kind === "json" && /\[\d+\]/.test(x.where)`);
  });
});
