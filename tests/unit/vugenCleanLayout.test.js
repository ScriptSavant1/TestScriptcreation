'use strict';

/**
 * The VuGen scripts of the converter are kept short where it costs nothing:
 *  - vuser_init reads each setting with one call of a small function, no variable for each (before: nine globals and two lines each);
 *  - the setup note about lre-utils is three lines;
 *  - Action does not start with a pointer to vuser_init that only says "the SSL setting".
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
let tmp;
let files;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clean-layout-'));
  const out = path.join(tmp, 'out');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(ROOT, 'collection-examples/jwt_ps256_20api_collection.json'),
    '-e', path.join(ROOT, 'collection-examples/jwt_ps256_environment.json'), '-o', out, '--protocol', 'web-http', '--log-level', 'error'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('convert failed: ' + r.stderr);
  files = {};
  for (const f of fs.readdirSync(out)) if (fs.statSync(path.join(out, f)).isFile()) files[f] = fs.readFileSync(path.join(out, f), 'utf8');
});
afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

describe('vuser_init reads the settings with one function', () => {
  test('one helper, one call for each setting, no variable for each setting', () => {
    const vi = files['vuser_init.c'];
    expect(vi).toContain('void read_setting(char *name)\n{\n    char *value = lr_get_attrib_string(name);\n    if (value) lr_save_string(value, name);\n}\n');
    expect(vi).not.toMatch(/\battrib_\w+/);   // a variable named attrib_<setting>; lr_get_attrib_string is the engine's own function
    const calls = vi.match(/read_setting\("[^"]+"\);/g) || [];
    expect(calls.length).toBe(9);
    expect(calls).toContain('read_setting("private_key");');
    expect(vi.indexOf('void read_setting')).toBeLessThan(vi.indexOf('vuser_init()'));
  });

  test('the settings are the ones default.cfg [CommandArguments] holds', () => {
    const args = (files['default.cfg'].split('[CommandArguments]')[1] || '').split('\n').map((l) => l.split('=')[0].trim()).filter(Boolean);
    const called = (files['vuser_init.c'].match(/read_setting\("([^"]+)"\);/g) || []).map((s) => /"([^"]+)"/.exec(s)[1]);
    for (const n of called) expect(args).toContain(n);
  });
});

describe('the setup note and the Action pointer', () => {
  test('the note on lre-utils is three lines and still says what to do', () => {
    const vi = files['vuser_init.c'];
    const note = vi.slice(0, vi.indexOf('*/') + 2);
    expect(note.split('\n').length).toBe(3);
    expect(note).toContain('SETUP REQUIRED');
    expect(note).toContain('Rename it to lre-utils.js');
    expect(note).toContain('Extra Files');
    expect(vi).not.toMatch(/={10}/);
  });

  test('Action does not point at vuser_init for the SSL setting alone', () => {
    // this script has no server parameters and no headers every request sends, so there is nothing to point at
    expect(files['Action.c']).not.toContain('Set in vuser_init');
    expect(files['Action.c'].startsWith('Action()\n{\n\n    lre_jwt(')).toBe(true);
  });
});
