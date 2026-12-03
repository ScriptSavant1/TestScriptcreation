'use strict';

/**
 * The token response may say how long it lives (expires_in). The converter's VuGen script saves it in the request that sends the primary JWT
 * and lets lre_jwt_expiry() set _jwt_expires_at from it (never over nine minutes); a response without it leaves the default (nine minutes).
 * Only that request does this. The helper itself is tested in lreHelperParts.test.js.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');
let tmp;
let files;

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jwt-expiry-'));
  const out = path.join(tmp, 'out');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'src/cli.js'), 'convert', '-i', path.join(ROOT, 'collection-examples/jwt_ps256_20api_collection.json'),
    '-e', path.join(ROOT, 'collection-examples/jwt_ps256_environment.json'), '-o', out, '--protocol', 'web-http', '--log-level', 'error'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('convert failed: ' + r.stderr);
  files = {};
  for (const f of fs.readdirSync(out)) if (fs.statSync(path.join(out, f)).isFile()) files[f] = fs.readFileSync(path.join(out, f), 'utf8');
});
afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

describe('converter VuGen script: the JWT lifetime from the token response', () => {
  test('the request that sends the JWT saves expires_in (a missing one is only a warning) and sets the lifetime after it', () => {
    const a = files['Action.c'];
    const reg = 'lr_save_string("", "_jwt_expires_in");\n    web_reg_save_param_json("ParamName=_jwt_expires_in",\n        "QueryString=$.expires_in",\n        "NotFound=Warning",\n        LAST);\n';
    expect(a).toContain(reg);
    const at = a.indexOf(reg);
    expect(a.indexOf('web_custom_request("_Generate_JWT_and_Get_Access_Token"', at)).toBeGreaterThan(at);
    expect(a.indexOf('lre_jwt_expiry();')).toBeGreaterThan(a.indexOf('client_assertion={_jwt_token}'));
    expect(a.indexOf('lre_jwt_expiry();')).toBeLessThan(a.indexOf('lr_end_transaction("SC01_01_'));
  });

  test('no other request does: one registration and one call in the script', () => {
    const a = files['Action.c'];
    expect(a.match(/_jwt_expires_in"\)?,?\n?/g).length).toBeGreaterThan(0);
    expect((a.match(/lre_jwt_expiry\(\);/g) || []).length).toBe(1);
    expect((a.match(/ParamName=_jwt_expires_in/g) || []).length).toBe(1);
    expect(files['vuser_init.c']).not.toMatch(/lre_jwt|expires/);
  });

  test('the helper file holds lre_jwt_expiry (and is included once from globals.h)', () => {
    expect(files['lre_helpers.h']).toContain('static int lre_jwt_expiry(void)');
    expect(files['globals.h']).toContain('#include "lre_helpers.h"');
    expect(files['globals.h']).not.toContain('lre_jwt_expiry');
  });
});
