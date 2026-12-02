'use strict';

/**
 * The lre_ helpers (C, in shared/vugen-codegen.js as LRE_HELPERS_C) for JWT, DPoP and PKCE. Nothing in the generators
 * uses them yet (design: Docs/redesign/lre-helpers-design.md, step C1). These tests do three things:
 *
 *   1. read the C text and the lines the writers make (always run)
 *   2. compile the C text with gcc, and run the helpers against a stand-in for VuGen's C functions; the calls the
 *      helpers make to web_js_run are carried out by Node on the REAL lre-utils.js, in one JavaScript engine that is
 *      emptied at every new iteration, exactly as VuGen does, with the parameters kept between iterations. What comes
 *      out (tokens, proofs) is verified with Node's own crypto. (Needs gcc; skipped when there is none.)
 *   3. compare the claim builder with JSON.stringify for many odd values
 *
 * The real VuGen engine runs the same helpers in step C2 (regression-tests/tools/engines/lrebaseline.js).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

jest.setTimeout(120000);

const V = require('../../src/web/public/shared/vugen-codegen.js');
const LIB = fs.readFileSync(path.resolve(__dirname, '../../lre-utils.js'), 'utf8');
const hasGcc = (() => { try { return spawnSync('gcc', ['--version']).status === 0; } catch (e) { return false; } })();

/* ------------------------------------------------------------------------------------------------------------ */
describe('the C text and the lines the writers make', () => {
  const C = V.LRE_HELPERS_C;

  test('has every helper', () => {
    for (const name of ['lre_dpop', 'lre_jwt', 'lre_jwt_claims', 'lre_jwt_claims_every_call', 'lre_claim_text', 'lre_claim_param', 'lre_claim_number', 'lre_pkce']) {
      expect(C).toMatch(new RegExp('static (int|void) ' + name + '\\('));
    }
  });

  test('every Code= string is one expression ending in ; with no // and no {param} in it', () => {
    const codes = [...C.matchAll(/"Code=((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThanOrEqual(8);
    for (const c of codes) {
      expect(c).not.toContain('//');
      expect(c).toMatch(/;$/);
      expect(c).not.toMatch(/\{[A-Za-z_]/);
    }
  });

  test('the library is loaded with the file name the scripts have always used', () => {
    expect(C).toContain('"File=lre-utils.js", ENDITEM');
    expect(C).not.toContain('lre-utils.dat"');
  });

  test('no setting and no parameter for the owner to learn: only _lre_ scratch parameters, and the ones lre-utils.js already uses', () => {
    const used = new Set([...C.matchAll(/LR\.getParam\('([^']+)'\)/g)].map((m) => m[1]));
    for (const p of used) expect(['_lre_a1', '_lre_a2', '_lre_a3', '_lre_a4', '_lre_key', '_lre_outname', '_lre_claims', 'dpop_jwk']).toContain(p);
    expect(C).not.toMatch(/jwt_reuse|per_iteration|lr_get_attrib/);
  });

  test('the primary JWT keeps the existing renewal parameter and rule: it calls refreshJWT / refreshJWTFromMap, which use _jwt_expires_at', () => {
    expect(C).toContain('refreshJWT(');
    expect(C).toContain('refreshJWTFromMap(');
    expect(C).not.toContain('_jwt_expires_at"');   // the helpers never write it: lre-utils.js does
  });

  test('the call writers', () => {
    expect(V.lreDpopCall('_dpop_proof', 'https://{Api_Server}/oauth/token', 'POST', '')).toBe('    lre_dpop("_dpop_proof", "https://{Api_Server}/oauth/token", "POST", "");\n');
    expect(V.lreDpopCall('_p', '{u}', 'GET', '{access_token}', '\t')).toBe('\tlre_dpop("_p", "{u}", "GET", "{access_token}");\n');
    expect(V.lreJwtCall('_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}')).toBe('    lre_jwt("_jwt_token", "{client_id}", "{token_url}", "{scope}", "{signing_kid}", "{private_key}");\n');
    expect(V.lrePkceCall()).toBe('    lre_pkce();\n');
    expect(V.lreClaimsCalls([{ name: 'iss', param: 'client_id' }, { name: 'aud', text: 'https://{iam-host}/as/token.oauth2' }, { name: '_expOffset', number: 600 }], '_jwt_token', '{signing_kid}', '{private_key}', false)).toBe(
      '    lre_claim_param("iss", "client_id");\n    lre_claim_text("aud", "https://{iam-host}/as/token.oauth2");\n    lre_claim_number("_expOffset", 600);\n    lre_jwt_claims("_jwt_token", "{signing_kid}", "{private_key}");\n');
    expect(V.lreClaimsCalls([], '_t', 'k', 'key', true)).toBe('    lre_jwt_claims_every_call("_t", "k", "key");\n');
  });

  test('a quote in an argument is escaped for C; a backslash cannot be passed, so the writer says so with null', () => {
    expect(V.lreDpopCall('o', 'https://a/"x"', 'GET', '')).toContain('"https://a/\\"x\\""');
    expect(V.lreDpopCall('o', 'a\\b', 'GET', '')).toBeNull();
    expect(V.lreJwtCall('o', 'a', 'b', 'c\\d', 'k', 'key')).toBeNull();
    expect(V.lreClaimsCalls([{ name: 'a', text: 'x\\y' }], 'o', 'k', 'key')).toBeNull();
    expect(V.lreClaimsCalls([{ name: 'a\\b', param: 'p' }], 'o', 'k', 'key')).toBeNull();
  });

  test('a number claim must be a whole number', () => {
    for (const n of [1.5, NaN, Infinity, '600']) expect(V.lreClaimsCalls([{ name: 'n', number: n }], 'o', 'k', 'key')).toBeNull();
    expect(V.lreClaimsCalls([{ name: 'n', number: -5 }], 'o', 'k', 'key')).toContain('lre_claim_number("n", -5);');
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
const HARNESS = String.raw`
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdarg.h>

#define LAST ((char *)0)
#define SOURCES "SOURCES"
#define ENDITEM "ENDITEM"

typedef struct { char *name; char *val; } Param;
static Param params[256];
static int nparams = 0;
static char linebuf[1048576];

static char *dupstr(const char *s) { char *p = (char *)malloc(strlen(s) + 1); strcpy(p, s); return p; }
static void hex_out(const char *s) { if (!*s) { printf("-"); return; } for (; *s; s++) printf("%02x", (unsigned char)*s); }
static char *hex_in(const char *h)
{
    size_t n, i; char *r; unsigned int b;
    if (strcmp(h, "-") == 0) return dupstr("");
    n = strlen(h) / 2; r = (char *)malloc(n + 1);
    for (i = 0; i < n; i++) { sscanf(h + 2 * i, "%2x", &b); r[i] = (char)b; }
    r[n] = 0; return r;
}

static void lr_save_string(const char *v, const char *name)
{
    int i;
    for (i = 0; i < nparams; i++) if (strcmp(params[i].name, name) == 0) { free(params[i].val); params[i].val = dupstr(v); return; }
    params[nparams].name = dupstr(name); params[nparams].val = dupstr(v); nparams++;
}
static const char *find_param(const char *name, size_t n)
{
    int i;
    for (i = 0; i < nparams; i++) if (strlen(params[i].name) == n && strncmp(params[i].name, name, n) == 0) return params[i].val;
    return NULL;
}
/* {name} is replaced by the value of a known parameter; an unknown {x} stays; a backslash in the text is dropped (as VuGen does) */
static char *lr_eval_string(char *s)
{
    static char ring[8][131072];
    static int ri = 0;
    char *out = ring[ri]; size_t o = 0;
    ri = (ri + 1) % 8;
    while (*s && o < sizeof(ring[0]) - 2) {
        if (*s == '\\') { s++; continue; }
        if (*s == '{') {
            char *e = strchr(s + 1, '}');
            if (e && !memchr(s + 1, '{', (size_t)(e - s - 1))) {
                const char *v = find_param(s + 1, (size_t)(e - s - 1));
                if (v) { size_t l = strlen(v); if (o + l < sizeof(ring[0]) - 2) { memcpy(out + o, v, l); o += l; } s = e + 1; continue; }
            }
        }
        out[o++] = *s++;
    }
    out[o] = 0;
    return out;
}
static void lr_error_message(const char *fmt, ...)
{
    char buf[2048]; va_list ap;
    va_start(ap, fmt); vsnprintf(buf, sizeof(buf), fmt, ap); va_end(ap);
    printf("ERR "); hex_out(buf); printf("\n"); fflush(stdout);
}
static int web_js_run(const char *first, ...)
{
    va_list ap; const char *a; const char *code = ""; const char *result = ""; int src = 0, i, nch; char *tok; char *name; char *val; char *rv;
    a = first; va_start(ap, first);
    while (a) {
        if (strncmp(a, "Code=", 5) == 0) code = a + 5;
        else if (strncmp(a, "ResultParam=", 12) == 0) result = a + 12;
        else if (strcmp(a, SOURCES) == 0) src = 1;
        a = va_arg(ap, const char *);
    }
    va_end(ap);
    printf("CALL %d ", src); hex_out(code); printf(" "); hex_out(result); printf(" %d", nparams);
    for (i = 0; i < nparams; i++) { printf(" "); hex_out(params[i].name); printf(" "); hex_out(params[i].val); }
    printf("\n"); fflush(stdout);
    if (!fgets(linebuf, sizeof(linebuf), stdin)) exit(3);
    tok = strtok(linebuf, " \n");                 /* ANS */
    tok = strtok(NULL, " \n"); i = atoi(tok);      /* ok */
    tok = strtok(NULL, " \n"); rv = hex_in(tok);   /* result */
    if (i && *result) lr_save_string(rv, result);
    tok = strtok(NULL, " \n"); nch = atoi(tok);
    while (nch-- > 0) { name = hex_in(strtok(NULL, " \n")); val = hex_in(strtok(NULL, " \n")); lr_save_string(val, name); }
    return i ? 0 : -1;
}

#include "lre_helpers.h"

int main(void)
{
    char *cmd; char *a[8]; int n, i;
    while (fgets(linebuf, sizeof(linebuf), stdin)) {
        n = 0; cmd = strtok(linebuf, " \n"); if (!cmd) continue;
        while (n < 8 && (a[n] = strtok(NULL, " \n")) != NULL) n++;
        for (i = 0; i < n; i++) a[i] = hex_in(a[i]);
        if (strcmp(cmd, "QUIT") == 0) break;
        else if (strcmp(cmd, "SET") == 0) lr_save_string(a[1], a[0]);
        else if (strcmp(cmd, "GET") == 0) { const char *v = find_param(a[0], strlen(a[0])); printf("VAL "); hex_out(v ? v : ""); printf("\n"); }
        else if (strcmp(cmd, "DPOP") == 0) printf("RET %d\n", lre_dpop(a[0], a[1], a[2], a[3]));
        else if (strcmp(cmd, "JWT") == 0) printf("RET %d\n", lre_jwt(a[0], a[1], a[2], a[3], a[4], a[5]));
        else if (strcmp(cmd, "PKCE") == 0) printf("RET %d\n", lre_pkce());
        else if (strcmp(cmd, "CR") == 0) lre_claims_reset();
        else if (strcmp(cmd, "CT") == 0) lre_claim_text(a[0], a[1]);
        else if (strcmp(cmd, "CP") == 0) lre_claim_param(a[0], a[1]);
        else if (strcmp(cmd, "CN") == 0) lre_claim_number(a[0], atol(a[1]));
        else if (strcmp(cmd, "CJ") == 0) printf("RET %d\n", lre_jwt_claims(a[0], a[1], a[2]));
        else if (strcmp(cmd, "CJE") == 0) printf("RET %d\n", lre_jwt_claims_every_call(a[0], a[1], a[2]));
        else if (strcmp(cmd, "CTAKE") == 0) { char *j = lre_claims_take(); printf("JSON "); if (j) hex_out(j); else printf("!"); printf("\n"); }
        printf("DONE\n"); fflush(stdout);
    }
    return 0;
}
`;

const hex = (s) => (s === '' ? '-' : Buffer.from(String(s), 'utf8').toString('hex'));
const unhex = (h) => (h === '-' ? '' : Buffer.from(h, 'hex').toString('utf8'));

(hasGcc ? describe : describe.skip)('the helpers compiled with gcc, the JavaScript run by Node on the real lre-utils.js', () => {
  let dir, exe;
  const everyVuser = [];

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lre-helpers-'));
    fs.writeFileSync(path.join(dir, 'lre_helpers.h'), V.LRE_HELPERS_C);
    fs.writeFileSync(path.join(dir, 'harness.c'), HARNESS);
    exe = path.join(dir, process.platform === 'win32' ? 'harness.exe' : 'harness');
    const r = spawnSync('gcc', ['-std=gnu89', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-parameter', '-I', dir, '-o', exe, path.join(dir, 'harness.c')], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('gcc failed:\n' + r.stderr);
  });
  afterAll(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

  /** One Vuser: the C helpers as a process, and VuGen's JavaScript engine played by Node. */
  class Vuser {
    constructor(opts) {
      this.opts = opts || {};
      this.ctx = null;
      this.child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] });
      this.lines = []; this.waiter = null;
      const rl = readline.createInterface({ input: this.child.stdout });
      rl.on('line', (l) => { if (this.waiter) { const w = this.waiter; this.waiter = null; w(l); } else this.lines.push(l); });
      this.calls = [];
      this.exited = new Promise((r) => this.child.on('close', r));
      everyVuser.push(this);
    }
    next() { return this.lines.length ? Promise.resolve(this.lines.shift()) : new Promise((r) => { this.waiter = r; }); }
    newIteration() { this.ctx = null; }                                 // VuGen empties its JavaScript engine; parameters stay in C
    close() { try { this.child.stdin.end(); this.child.kill(); } catch (e) { /* gone */ } }

    runCall(src, code, result, params) {
      const store = new Map(params);
      const changes = [];
      const LR = { getParam: (k) => (store.has(k) ? store.get(k) : undefined), setParam: (k, v) => { store.set(k, String(v)); changes.push([k, String(v)]); } };
      if (src) {
        if (this.opts.libraryMissing) return { ok: 0, value: '', changes: [] };
        if (!this.ctx) this.ctx = vm.createContext({ LR });
        this.ctx.LR = LR;
        vm.runInContext(LIB, this.ctx, { filename: 'lre-utils.js' });    // the file is read again: its top level runs again
      } else {
        if (!this.ctx) this.ctx = vm.createContext({ LR });
        this.ctx.LR = LR;
      }
      try {
        const value = String(vm.runInContext(code, this.ctx));
        return { ok: 1, value, changes };
      } catch (e) {
        return { ok: 0, value: '', changes, error: String(e && e.message) };
      }
    }

    async cmd(...parts) {
      const line = parts.map((p, i) => (i === 0 ? p : hex(p))).join(' ');
      this.child.stdin.write(line + '\n');
      const out = { ret: null, err: [], val: null, json: undefined, calls: [] };
      for (;;) {
        const l = await this.next();
        const [t, ...r] = l.split(' ');
        if (t === 'DONE') break;
        if (t === 'RET') out.ret = Number(r[0]);
        else if (t === 'ERR') out.err.push(unhex(r[0]));
        else if (t === 'VAL') out.val = unhex(r[0]);
        else if (t === 'JSON') out.json = r[0] === '!' ? null : unhex(r[0]);
        else if (t === 'CALL') {
          const src = r[0] === '1', code = unhex(r[1]), result = unhex(r[2]), n = Number(r[3]);
          const params = [];
          for (let i = 0; i < n; i++) params.push([unhex(r[4 + 2 * i]), unhex(r[5 + 2 * i])]);
          const ans = this.runCall(src, code, result, params);
          out.calls.push({ src, code, result, error: ans.error });
          this.child.stdin.write(['ANS', ans.ok, hex(ans.value), ans.changes.length].concat(ans.changes.flatMap(([k, v]) => [hex(k), hex(v)])).join(' ') + '\n');
        }
      }
      this.calls.push(...out.calls);
      return out;
    }
    async get(name) { return (await this.cmd('GET', name)).val; }
    async set(name, value) { await this.cmd('SET', name, value); }
  }

  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const seg = (s) => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
  const verifyEs = (proof) => {
    const [h, p, s] = proof.split('.');
    return crypto.verify('sha256', Buffer.from(h + '.' + p), { key: crypto.createPublicKey({ key: seg(h).jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'));
  };
  const verifyPs = (token) => {
    const [h, p, s] = token.split('.');
    const v = crypto.createVerify('RSA-SHA256'); v.update(h + '.' + p); v.end();
    return v.verify({ key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(s, 'base64url'));
  };
  let vu;
  const fresh = async (opts) => { vu = new Vuser(opts); await vu.set('private_key', rsa.privateKey); await vu.set('client_id', 'my-client'); await vu.set('token_url', 'https://auth.example.com/token'); await vu.set('scope', 'accounts'); await vu.set('signing_kid', 'kid-1'); return vu; };
  afterEach(async () => { for (const v of everyVuser.splice(0)) { v.close(); await v.exited; } });

  describe('DPoP', () => {
    test('a proof for a URL with {params}, a query and a fragment: the query and fragment are cut, the method is upper-case, ath is the token hash, the signature verifies', async () => {
      await fresh();
      await vu.set('Api_Server', 'api.example.com');
      await vu.set('access_token', 'tok.en/with+chars=');
      const r = await vu.cmd('DPOP', '_dpop_proof', 'https://{Api_Server}/orders?id=1&x=2#top', 'get', '{access_token}');
      expect(r.ret).toBe(0);
      const proof = await vu.get('_dpop_proof');
      expect(verifyEs(proof)).toBe(true);
      const p = seg(proof.split('.')[1]);
      expect(p.htu).toBe('https://api.example.com/orders');
      expect(p.htm).toBe('GET');
      expect(p.ath).toBe(crypto.createHash('sha256').update('tok.en/with+chars=').digest('base64url'));
    });

    test('no token: no ath (the token request itself)', async () => {
      await fresh();
      expect((await vu.cmd('DPOP', '_p', 'https://a.example/token', 'POST', '')).ret).toBe(0);
      expect(seg((await vu.get('_p')).split('.')[1]).ath).toBeUndefined();
    });

    test('the library is loaded once per iteration, on first use, and the key started once', async () => {
      await fresh();
      const first = await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      expect(first.calls.map((c) => (c.src ? 'load' : /initDpopKey/.test(c.code) ? 'key' : /generateDpopProof/.test(c.code) ? 'proof' : 'check'))).toEqual(['check', 'load', 'key', 'proof']);
      const second = await vu.cmd('DPOP', '_b', 'https://a.example/2', 'GET', '');
      expect(second.calls.map((c) => (c.src ? 'load' : /generateDpopProof/.test(c.code) ? 'proof' : 'check'))).toEqual(['check', 'proof']);
      expect(seg((await vu.get('_a')).split('.')[0]).jwk).toEqual(seg((await vu.get('_b')).split('.')[0]).jwk);
    });

    test('as the generated scripts always did: one key in an iteration (initDpopKey once, a proof for every request); a new iteration starts again and makes a new key', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const jwk1 = seg((await vu.get('_a')).split('.')[0]).jwk;
      for (let i = 0; i < 2; i++) {
        vu.newIteration();
        const r = await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
        expect(r.ret).toBe(0);
        expect(r.calls.filter((c) => c.src).length).toBe(1);                     // the library is loaded again, the key started again
        expect(seg((await vu.get('_a')).split('.')[0]).jwk).not.toEqual(jwk1);   // a new key, as before
        expect(verifyEs(await vu.get('_a'))).toBe(true);
      }
    });

    test('a key the script supplies in dpop_jwk is used in every iteration, as before', async () => {
      await fresh();
      const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
      await vu.set('dpop_jwk', JSON.stringify(kp.privateKey.export({ format: 'jwk' })));
      const xs = new Set();
      for (let i = 0; i < 3; i++) {
        vu.newIteration();
        expect((await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '')).ret).toBe(0);
        xs.add(seg((await vu.get('_a')).split('.')[0]).jwk.x);
      }
      expect(xs.size).toBe(1);
      expect([...xs][0]).toBe(kp.publicKey.export({ format: 'jwk' }).x);
    });

    test('two Vusers have two keys', async () => {
      const a = await fresh();
      await a.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const keyA = seg((await a.get('_a')).split('.')[0]).jwk.x;
      a.close();
      const b = await fresh();
      await b.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      expect(seg((await b.get('_a')).split('.')[0]).jwk.x).not.toBe(keyA);
    });

    test('DPoP and JWT in one iteration load the library once', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', '');
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(0);
      expect(r.calls.filter((c) => c.src).length).toBe(0);
      const r2 = await vu.cmd('DPOP', '_b', 'https://a.example/2', 'GET', '');
      expect(r2.calls.filter((c) => c.src).length).toBe(0);
    });
  });

  describe('JWT, standard claims', () => {
    test('a token with the claims from the parameters; verified; the key is named as {private_key} or as private_key', async () => {
      await fresh();
      for (const keyRef of ['{private_key}', 'private_key']) {
        await vu.set('_jwt_expires_at', '0');
        const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', keyRef);
        expect(r.ret).toBe(0);
        const t = await vu.get('_jwt_token');
        expect(verifyPs(t)).toBe(true);
        expect(seg(t.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWT', kid: 'kid-1' });
        expect(seg(t.split('.')[1])).toMatchObject({ iss: 'my-client', sub: 'my-client', aud: 'https://auth.example.com/token', scope: 'accounts' });
      }
    });

    test('the existing rule: renewed when _jwt_expires_at has passed (9 minutes), the library sets it; the same token until then, also in the next iteration', async () => {
      await fresh();
      const args = ['JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}'];
      await vu.cmd(...args);
      const t1 = await vu.get('_jwt_token');
      const exp = Number(await vu.get('_jwt_expires_at'));
      expect(exp - Date.now()).toBeGreaterThan(8 * 60 * 1000);
      expect(exp - Date.now()).toBeLessThanOrEqual(9 * 60 * 1000);
      await vu.cmd(...args);
      expect(await vu.get('_jwt_token')).toBe(t1);
      vu.newIteration();
      await vu.cmd(...args);
      expect(await vu.get('_jwt_token')).toBe(t1);
      await vu.set('_jwt_expires_at', '0');
      await vu.cmd(...args);
      const t2 = await vu.get('_jwt_token');
      expect(t2).not.toBe(t1);
      expect(verifyPs(t2)).toBe(true);
    });

    test('to sign on every call (a JWT speed test) the script saves 0 in _jwt_expires_at before the call: nothing else is needed', async () => {
      await fresh();
      const seen = new Set();
      for (let i = 0; i < 4; i++) {
        await vu.set('_jwt_expires_at', '0');
        expect((await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}')).ret).toBe(0);
        seen.add(await vu.get('_jwt_token'));
      }
      expect(seen.size).toBe(4);
    });

    test('a different output parameter keeps its own token', async () => {
      await fresh();
      await vu.cmd('JWT', '_jwt_a', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_a')).toMatch(/^eyJ/);
      expect(await vu.get('_jwt_token')).toBe('');
    });
  });

  describe('JWT, any claims', () => {
    const buildClaims = async (pairs) => {
      await vu.cmd('CR');
      for (const [kind, name, value] of pairs) await vu.cmd(kind, name, String(value));
    };

    test('text, parameter and number claims, a concatenated aud, a hyphenated name, _typ and _expOffset: what createJWTFromMap makes', async () => {
      await fresh();
      await vu.set('iam-host', 'auth.example.com');
      await buildClaims([['CP', 'iss', 'client_id'], ['CP', 'sub', 'client_id'], ['CT', 'aud', 'https://{iam-host}/as/token.oauth2'], ['CT', 'custom-intent-id', 'consentid'], ['CT', '_typ', 'JWS'], ['CN', '_expOffset', 600]]);
      const r = await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(0);
      const t = await vu.get('_jwt_token');
      expect(verifyPs(t)).toBe(true);
      expect(seg(t.split('.')[0])).toEqual({ alg: 'PS256', typ: 'JWS', kid: 'kid-1' });
      const p = seg(t.split('.')[1]);
      expect(p).toMatchObject({ iss: 'my-client', sub: 'my-client', aud: 'https://auth.example.com/as/token.oauth2', 'custom-intent-id': 'consentid' });
      expect(p.exp - p.iat).toBe(600);
      expect(Object.keys(p)).not.toContain('_typ');
    });

    test('the primary one is renewed by the same _jwt_expires_at rule; the every-call one is not, and leaves _jwt_expires_at alone', async () => {
      await fresh();
      await buildClaims([['CP', 'iss', 'client_id']]);
      await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      const t1 = await vu.get('_jwt_token');
      const exp1 = await vu.get('_jwt_expires_at');
      await buildClaims([['CP', 'iss', 'client_id']]);
      await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(await vu.get('_jwt_token')).toBe(t1);
      const tokens = new Set();
      for (let i = 0; i < 3; i++) {
        await buildClaims([['CP', 'iss', 'client_id']]);
        expect((await vu.cmd('CJE', '_jwt_req', '{signing_kid}', '{private_key}')).ret).toBe(0);
        tokens.add(await vu.get('_jwt_req'));
      }
      expect(tokens.size).toBe(3);
      expect(await vu.get('_jwt_expires_at')).toBe(exp1);
      expect(await vu.get('_jwt_token')).toBe(t1);
    });

    test('values with quotes, backslashes, new lines, tabs and non-ASCII letters arrive in the token exactly', async () => {
      await fresh();
      const odd = 'say "hi" \\ back\nline\ttab ü 中 end';
      await vu.set('odd', odd);
      await buildClaims([['CP', 'note', 'odd'], ['CT', 'a"b\\c', 'x"y']]);
      expect((await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}')).ret).toBe(0);
      const p = seg((await vu.get('_jwt_token')).split('.')[1]);
      expect(p.note).toBe(odd);
      expect(p['a"b\\c']).toBe('x"y');
    });

    test('the builder starts empty after each use, so claims never leak into the next token', async () => {
      await fresh();
      await buildClaims([['CT', 'first', '1']]);
      await vu.cmd('CJE', '_t1', '{signing_kid}', '{private_key}');
      await buildClaims([['CT', 'second', '2']]);
      await vu.cmd('CJE', '_t2', '{signing_kid}', '{private_key}');
      const p = seg((await vu.get('_t2')).split('.')[1]);
      expect(p.second).toBe('2');
      expect(p.first).toBeUndefined();
    });
  });

  describe('the claim builder against JSON.stringify', () => {
    const expectedJson = (pairs) => '{' + pairs.map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',') + '}';

    test('200 random names and values (control characters, quotes, backslashes, braces, non-ASCII), as text and as parameter', async () => {
      vu = new Vuser();
      const alphabet = ['a', 'Z', '0', ' ', '"', '\\', '/', '\n', '\r', '\t', '\b', '\f', '\u0001', '\u001f', '\u007f', '{', '}', '[', ']', ',', ':', 'é', 'ü', '中', '€', '😀'];
      const rnd = (n) => Array.from({ length: n }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
      for (let i = 0; i < 200; i++) {
        const k = 1 + Math.floor(Math.random() * 4);
        const pairs = [];
        await vu.cmd('CR');
        for (let j = 0; j < k; j++) {
          const name = rnd(1 + Math.floor(Math.random() * 6)), value = rnd(Math.floor(Math.random() * 40));
          pairs.push([name, value]);
          await vu.set('p' + j, value);
          // a text goes through lr_eval_string, which drops a backslash and replaces {known}: so the text claims use values without those
          if (j % 2 === 0) await vu.cmd('CP', name, 'p' + j);
          else { await vu.cmd('CT', name, value.replace(/\\/g, '').replace(/\{[^{}]*\}/g, '')); pairs[j][1] = value.replace(/\\/g, '').replace(/\{[^{}]*\}/g, ''); }
        }
        const out = await vu.cmd('CTAKE');
        expect(out.json).toBe(expectedJson(pairs));
        expect(JSON.parse(out.json)).toBeTruthy();
      }
    });

    test('numbers: zero, negative, large', async () => {
      vu = new Vuser();
      await vu.cmd('CR');
      await vu.cmd('CN', 'a', '0'); await vu.cmd('CN', 'b', '-7'); await vu.cmd('CN', 'c', '2147483647');
      expect((await vu.cmd('CTAKE')).json).toBe('{"a":0,"b":-7,"c":2147483647}');
    });

    test('no claims at all is {}', async () => {
      vu = new Vuser();
      expect((await vu.cmd('CTAKE')).json).toBe('{}');
    });

    test('the buffer: a value that just fits works, one more character is refused, and the builder is usable again afterwards', async () => {
      vu = new Vuser();
      const room = 8192 - 2 /* braces */ - 2 /* quotes of the value */ - 6 /* "n": */ - 2 /* spare */;
      let fit = null;
      for (let n = room + 10; n > 0; n--) {
        await vu.cmd('CR');
        await vu.cmd('CT', 'n', 'x'.repeat(n));
        const j = (await vu.cmd('CTAKE')).json;
        if (j !== null) { fit = n; break; }
      }
      expect(fit).toBeGreaterThan(8000);
      await vu.cmd('CR'); await vu.cmd('CT', 'n', 'x'.repeat(fit + 1));
      expect((await vu.cmd('CTAKE')).json).toBeNull();
      await vu.cmd('CT', 'ok', '1');
      expect((await vu.cmd('CTAKE')).json).toBe('{"ok":"1"}');
    });

    test('a claims text that does not fit makes lre_jwt_claims return -1 with a message, and never calls the engine', async () => {
      await fresh();
      await vu.cmd('CR');
      await vu.cmd('CT', 'n', 'y'.repeat(9000));
      const r = await vu.cmd('CJ', '_jwt_token', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(-1);
      expect(r.err.join(' ')).toMatch(/do not fit/);
      expect(r.calls.length).toBe(0);
    });

    test('a parameter name too long for the builder is refused instead of overflowing', async () => {
      vu = new Vuser();
      await vu.cmd('CR');
      await vu.cmd('CP', 'n', 'p'.repeat(200));
      expect((await vu.cmd('CTAKE')).json).toBeNull();
    });
  });

  describe('PKCE', () => {
    test('makes pkce_verifier and pkce_challenge; the challenge is the SHA-256 of the verifier', async () => {
      await fresh();
      expect((await vu.cmd('PKCE')).ret).toBe(0);
      const v = await vu.get('pkce_verifier'), c = await vu.get('pkce_challenge');
      expect(v).toMatch(/^[A-Za-z0-9\-._~]+$/);
      expect(c).toBe(crypto.createHash('sha256').update(v).digest('base64url'));
    });
  });

  describe('when something is wrong', () => {
    test('the library cannot be loaded: -1, one message that names lre-utils.js, no JavaScript beyond the check', async () => {
      await fresh({ libraryMissing: true });
      for (const c of [['DPOP', '_p', 'https://a.example/x', 'GET', ''], ['JWT', '_t', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}'], ['PKCE']]) {
        const r = await vu.cmd(...c);
        expect(r.ret).toBe(-1);
        expect(r.err.join(' ')).toMatch(/lre-utils\.js could not be loaded/);
      }
    });

    test('a key that is not a key: -1, a message, nothing stored, and the message does not hold the key', async () => {
      await fresh();
      await vu.set('private_key', 'not a key at all, just words');
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      expect(r.ret).toBe(-1);
      expect(r.err.join(' ')).toMatch(/could not be made for _jwt_token/);
      expect(r.err.join(' ')).not.toContain('just words');
      expect(await vu.get('_jwt_token')).toBe('');
    });

    test('a missing key parameter gives -1, not a crash', async () => {
      await fresh();
      const r = await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{no_such_param}');
      expect(r.ret).toBe(-1);
    });

    test('no message ever holds a token, a proof or a key', async () => {
      await fresh();
      await vu.cmd('DPOP', '_p', 'https://a.example/x', 'GET', 'tok-secret-123');
      const msgs = [];
      msgs.push(...(await vu.cmd('JWT', '_x', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{nothing}')).err);
      for (const m of msgs) {
        expect(m).not.toContain('tok-secret-123');
        expect(m).not.toContain('BEGIN PRIVATE KEY');
        expect(m).not.toMatch(/eyJ/);
      }
    });
  });

  describe('every JavaScript the helpers ran', () => {
    test('is one expression ending in ; with no //, and did not throw while the scripts above ran', async () => {
      await fresh();
      await vu.cmd('DPOP', '_a', 'https://a.example/1', 'GET', 't');
      await vu.cmd('JWT', '_jwt_token', '{client_id}', '{token_url}', '{scope}', '{signing_kid}', '{private_key}');
      await vu.cmd('CR'); await vu.cmd('CT', 'a', 'b'); await vu.cmd('CJ', '_j2', '{signing_kid}', '{private_key}');
      await vu.cmd('CT', 'a', 'b'); await vu.cmd('CJE', '_j3', '{signing_kid}', '{private_key}');
      await vu.cmd('PKCE');
      expect(vu.calls.length).toBeGreaterThan(8);
      for (const c of vu.calls) {
        expect(c.code).not.toContain('//');
        expect(c.code).toMatch(/;$/);
        expect(c.error).toBeUndefined();
      }
    });
  });
});
