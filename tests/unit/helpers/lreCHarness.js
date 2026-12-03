'use strict';

/**
 * The C harness the lre_ helper tests share: the helpers (and any generated C) are compiled with gcc against a stand-in for the
 * VuGen C functions (parameters, lr_eval_string, web_js_run, lr_error_message); every web_js_run is carried out by Node on the REAL
 * lre-utils.js, in one JavaScript engine that is emptied at every new iteration while the parameters stay, as VuGen does.
 * Used by lreHelpersC.test.js and converterLreHelpers.test.js. Needs gcc (hasGcc).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const V = require('../../../src/web/public/shared/vugen-codegen.js');
const LIB = fs.readFileSync(path.resolve(__dirname, '../../../lre-utils.js'), 'utf8');
const hasGcc = (() => { try { return spawnSync('gcc', ['--version']).status === 0; } catch (e) { return false; } })();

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
#ifdef HAS_lre_dpop
        else if (strcmp(cmd, "DPOP") == 0) printf("RET %d\n", lre_dpop(a[0], a[1], a[2], a[3]));
#endif
#ifdef HAS_lre_jwt
        else if (strcmp(cmd, "JWT") == 0) printf("RET %d\n", lre_jwt(a[0], a[1], a[2], a[3], a[4], a[5]));
#endif
#ifdef HAS_lre_jwt_every_call
        else if (strcmp(cmd, "JWTE") == 0) printf("RET %d\n", lre_jwt_every_call(a[0], a[1], a[2], a[3], a[4], a[5]));
#endif
#ifdef HAS_lre_claim_literal
        else if (strcmp(cmd, "CL") == 0) lre_claim_literal(a[0], a[1]);
#endif
#ifdef HAS_lre_ensure
        else if (strcmp(cmd, "ENS") == 0) printf("RET %d\n", lre_ensure(atoi(a[0])));
#endif
#ifdef HAS_lre_pkce
        else if (strcmp(cmd, "PKCE") == 0) printf("RET %d\n", lre_pkce());
#endif
#ifdef HAS_lre_jwt_expiry
        else if (strcmp(cmd, "EXPIRY") == 0) printf("RET %d\n", lre_jwt_expiry());
#endif
#ifdef HAS_lre_claims_reset
        else if (strcmp(cmd, "CR") == 0) lre_claims_reset();
#endif
#ifdef HAS_lre_claim_text
        else if (strcmp(cmd, "CT") == 0) lre_claim_text(a[0], a[1]);
#endif
#ifdef HAS_lre_claim_param
        else if (strcmp(cmd, "CP") == 0) lre_claim_param(a[0], a[1]);
#endif
#ifdef HAS_lre_claim_number
        else if (strcmp(cmd, "CN") == 0) lre_claim_number(a[0], atol(a[1]));
#endif
#ifdef HAS_lre_jwt_claims
        else if (strcmp(cmd, "CJ") == 0) printf("RET %d\n", lre_jwt_claims(a[0], a[1], a[2]));
#endif
#ifdef HAS_lre_jwt_claims_every_call
        else if (strcmp(cmd, "CJE") == 0) printf("RET %d\n", lre_jwt_claims_every_call(a[0], a[1], a[2]));
#endif
#ifdef HAS_lre_claims_take
        else if (strcmp(cmd, "CTAKE") == 0) { char *j = lre_claims_take(); printf("JSON "); if (j) hex_out(j); else printf("!"); printf("\n"); }
#endif
        printf("DONE\n"); fflush(stdout);
    }
    return 0;
}
`;

const hex = (s) => (s === '' ? '-' : Buffer.from(String(s), 'utf8').toString('hex'));
const unhex = (h) => (h === '-' ? '' : Buffer.from(h, 'hex').toString('utf8'));

/** Text that is bytes, one character for each byte (what VuGen's engine gives JavaScript), and back. */
const unhexBytes = (h) => (h === '-' ? '' : Buffer.from(h, 'hex').toString('latin1'));
const hexBytes = (s) => (s === '' ? '-' : Buffer.from(String(s), 'latin1').toString('hex'));

/** Compile the harness with the helper text (V.LRE_HELPERS_C unless given); returns the program and a way to remove it. */
function buildHarness(helpersC) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lre-helpers-'));
  fs.writeFileSync(path.join(dir, 'lre_helpers.h'), helpersC || V.LRE_HELPERS_C);
  fs.writeFileSync(path.join(dir, 'harness.c'), HARNESS);
  const exe = path.join(dir, process.platform === 'win32' ? 'harness.exe' : 'harness');
  // the harness knows a command only when the helper it calls is in the header: a script's own lre_helpers.h holds just the helpers it uses
  const text = fs.readFileSync(path.join(dir, 'lre_helpers.h'), 'utf8');
  const defs = [...text.matchAll(/^static [a-z ]+\*? ?(lre_[a-z_]+)\(/gm)].map((m) => '-DHAS_' + m[1]);
  const r = spawnSync('gcc', ['-std=gnu89', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-Wno-unused-parameter'].concat(defs, ['-I', dir, '-o', exe, path.join(dir, 'harness.c')]), { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('gcc failed:\n' + r.stderr);
  return { dir, exe, dispose() { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } };
}

/** One Vuser: the C helpers as a process, and VuGen's JavaScript engine played by Node. */
class Vuser {
  constructor(exe, opts) {
    this.opts = opts || {};
    this.ctx = null;
    this.child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.lines = []; this.waiter = null;
    const rl = readline.createInterface({ input: this.child.stdout });
    rl.on('line', (l) => { if (this.waiter) { const w = this.waiter; this.waiter = null; w(l); } else this.lines.push(l); });
    this.calls = [];
    this.exited = new Promise((r) => this.child.on('close', r));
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
      vm.runInContext(this.opts.lib || LIB, this.ctx, { filename: 'lre-utils.js' });    // the file is read again: its top level runs again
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
        // VuGen's engine gives a parameter's text as ONE CHARACTER FOR EACH BYTE (checked on the real engine, script encoding ANSI): so do we
        for (let i = 0; i < n; i++) params.push([unhexBytes(r[4 + 2 * i]), unhexBytes(r[5 + 2 * i])]);
        const ans = this.runCall(src, code, result, params);
        out.calls.push({ src, code, result, error: ans.error });
        this.child.stdin.write(['ANS', ans.ok, hexBytes(ans.value), ans.changes.length].concat(ans.changes.flatMap(([k, v]) => [hexBytes(k), hexBytes(v)])).join(' ') + '\n');
      }
    }
    this.calls.push(...out.calls);
    return out;
  }
  async get(name) { return (await this.cmd('GET', name)).val; }
  async set(name, value) { await this.cmd('SET', name, value); }
}


/** The arguments of a C call written by the generators: "strings" (with \" \\ \n escapes) and whole numbers. */
function cArgs(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    while (s[i] === ' ' || s[i] === ',') i++;
    if (i >= s.length) break;
    if (s[i] === '"') {
      let v = '';
      i++;
      while (s[i] !== '"') {
        if (s[i] === '\\') { i++; v += s[i] === 'n' ? '\n' : s[i] === 'r' ? '\r' : s[i] === 't' ? '\t' : s[i]; } else v += s[i];
        i++;
      }
      i++;
      out.push(v);
    } else {
      let j = i;
      while (j < s.length && s[j] !== ',') j++;
      out.push(s.slice(i, j).trim());
      i = j;
    }
  }
  return out;
}
const LINE_COMMANDS = {
  lre_dpop: 'DPOP', lre_jwt: 'JWT', lre_jwt_every_call: 'JWTE', lre_claim_text: 'CT', lre_claim_literal: 'CL', lre_claim_param: 'CP',
  lre_claim_number: 'CN', lre_jwt_claims: 'CJ', lre_jwt_claims_every_call: 'CJE', lre_pkce: 'PKCE', lre_ensure: 'ENS', lre_jwt_expiry: 'EXPIRY',
};
/**
 * Carry out the lre_ calls found in a generated C text, one after the other, in the Vuser (the other lines are not run). Returns
 * [{ name, args, ret, out }] with ret = what the helper returned (0 or -1; null for the lre_claim_* lines, which return nothing) and out = the
 * value of the output parameter after the call (the token or proof), for the helpers that make one.
 */
async function runLreLines(vu, cText) {
  const done = [];
  for (const line of String(cText).split('\n')) {
    const m = /^\s*(lre_\w+)\((.*)\);\s*$/.exec(line);
    if (!m || !LINE_COMMANDS[m[1]]) continue;
    const args = cArgs(m[2]);
    const r = await vu.cmd(LINE_COMMANDS[m[1]], ...args.map(String));
    const out = ['lre_dpop', 'lre_jwt', 'lre_jwt_every_call', 'lre_jwt_claims', 'lre_jwt_claims_every_call'].includes(m[1]) ? await vu.get(args[0]) : null;
    done.push({ name: m[1], args, ret: r.ret, err: r.err, out });
  }
  return done;
}

module.exports = { hasGcc, hex, unhex, buildHarness, Vuser, LIB, cArgs, runLreLines };
