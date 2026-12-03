/**
 * VuGen Web HTTP/HTML Correlation Code Emitters
 *
 * SINGLE SOURCE OF TRUTH for all web_reg_save_param* syntax rules.
 *
 * Why this module exists:
 *   The web_reg_save_param bug (June 2026) existed in webHttpScriptGenerator.js
 *   AND VuGen-Script-Studio-app.js simultaneously. The same fix had to be applied
 *   in two places. This module ensures that VuGen syntax rules live in ONE file —
 *   any change propagates to every tool automatically.
 *
 * VuGen 26.1 syntax rules encoded here:
 *   web_reg_save_param        → plain name as 1st arg (NOT "ParamName=")
 *                               Attributes: LB=, RB=, Search=, Ord=
 *   web_reg_save_param_json   → "ParamName=xxx" as 1st arg
 *                               Attributes: QueryString=
 *   web_reg_save_param_regexp → "ParamName=xxx" as 1st arg
 *                               Attributes: RegExp=, Group=, Scope= (NOT Search=),
 *                                           Ordinal= (NOT Ord=)
 *   web_reg_save_param_xpath  → "ParamName=xxx" as 1st arg
 *                               Attributes: QueryString= (NOT XPath=), no Ord=
 *
 * UMD pattern: loads in Node.js (require) AND browser (<script> tag).
 *   Node.js: const _vugen = require('../core/vugenCodegen');
 *   Browser: loads shared/vugen-codegen.js → window.VugenCodegen
 *
 * Consumers:
 *   generators/webHttpScriptGenerator.js  → _vugen.*
 *   web/public/VuGen-Script-Studio-app.js → VugenCodegen.*
 *
 * @see Docs/archive/plans/REARCHITECTURE-PLAN.md — Phase 3
 * @see https://admhelp.microfocus.com/vugen/en/26.1/help/function_reference/
 */

/* eslint-disable no-var */
(function (exports) {
  'use strict';

  // ── Internal helper ─────────────────────────────────────────────────────────
  // Escape a value for use inside a VuGen C double-quoted string.
  // Identical to core/utils.js escapeCString — inlined here so this module is
  // self-contained when loaded as a browser <script> without needing utils.js.
  function esc(str) {
    return String(str)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r');
  }

  // ── Scope mapping helpers ───────────────────────────────────────────────────

  /**
   * Map a JMX extractor scope string → VuGen Search= attribute value.
   * Used with web_reg_save_param (boundary extractor).
   * Search=Body is the VuGen default — omit the attribute for body scope.
   *
   * @param  {string} scope  JMX scope: 'response_headers', 'url', 'body', etc.
   * @returns {string}       VuGen Search= value, or '' to omit the attribute.
   */
  function vugenSearchFilter(scope) {
    var map = {
      response_headers: 'Headers',
      request_headers:  'Headers',
      headers:          'Headers',   // legacy alias
      url:              'Noresource' // closest VuGen equivalent
      // body / blank → '' → attribute omitted (VuGen default is Body)
    };
    return map[(scope || '').toLowerCase()] || '';
  }

  /**
   * Map a JMX extractor scope string → VuGen Scope= attribute value.
   * Used with web_reg_save_param_regexp.
   * Note: regexp uses "Scope=" NOT "Search=", and the valid values differ.
   *
   * @param  {string} scope  JMX scope string
   * @returns {string}       VuGen Scope= value, or '' to omit the attribute.
   */
  function vugenRegexpScope(scope) {
    var map = {
      response_headers: 'Headers',
      request_headers:  'Headers',
      headers:          'Headers',
      url:              'All'        // no URL-only scope in regexp; use All
      // body / blank → '' → attribute omitted (default is Body)
    };
    return map[(scope || '').toLowerCase()] || '';
  }

  // ── Emission primitives ─────────────────────────────────────────────────────

  /**
   * Emit a web_reg_save_param() call (boundary / header / cookie extractor).
   *
   * FIRST ARG: plain parameter name — NOT "ParamName=xxx".
   * ATTRIBUTES: LB=, RB=, Search=, Ord=
   *
   * @param {string} name     VuGen parameter name (the value saved at runtime)
   * @param {object} options
   *   @param {string}  [options.lb]       Left boundary string (optional)
   *   @param {string}  [options.rb]       Right boundary string (optional)
   *   @param {string}  [options.search]   Search= value: 'Headers', 'Noresource', etc.
   *                                       Omit or pass '' for default (Body).
   *   @param {number}  [options.ord=1]    Ord= value (which occurrence, 1-based)
   *   @param {boolean} [options.ignoreCase] LB/IC= — the left boundary in any case (a header name)
   * @param {string} indent   Base indentation string for the opening line
   * @returns {string}        C code fragment to insert before the request
   */
  function emitBoundary(name, options, indent) {
    var t  = indent || '  ';
    var ti = t + '    ';
    var o  = options || {};
    var lb = o.lb;
    var rb = o.rb;
    var search = o.search;
    var ord = o.ord !== undefined ? o.ord : 1;

    var s = t + 'web_reg_save_param("' + name + '",\n';
    if (lb) s += ti + '"LB' + (o.ignoreCase ? '/IC' : '') + '=' + esc(lb) + '",\n';
    if (rb) s += ti + '"RB=' + esc(rb) + '",\n';
    if (search) s += ti + '"Search=' + search + '",\n';
    s += ti + '"Ord=' + ord + '",\n';
    s += ti + 'LAST);\n';
    return s;
  }

  /**
   * Emit a web_reg_save_param_json() call.
   *
   * FIRST ARG: "ParamName=xxx" format (required by this function variant).
   * ATTRIBUTES: QueryString=
   *
   * @param {string} name      VuGen parameter name
   * @param {string} jsonPath  JSONPath expression (e.g. '$.access_token')
   * @param {string} indent    Base indentation string
   * @returns {string}         C code fragment
   */
  function emitJson(name, jsonPath, indent) {
    var t  = indent || '  ';
    var ti = t + '    ';
    return t  + 'web_reg_save_param_json("ParamName=' + name + '",\n' +
           ti + '"QueryString=' + esc(jsonPath) + '",\n' +
           ti + 'LAST);\n';
  }

  /**
   * Emit a web_reg_save_param_json() call with SelectAll=Yes.
   * All matching array values are saved as name_1, name_2, … and name_count holds the total.
   * Use when the JSON path targets an array and every element should be captured.
   *
   * @param {string} name      VuGen parameter name
   * @param {string} jsonPath  JSONPath expression targeting an array (e.g. '$.items[*].id')
   * @param {string} indent    Base indentation string
   * @returns {string}         C code fragment
   */
  function emitJsonAll(name, jsonPath, indent) {
    var t  = indent || '  ';
    var ti = t + '    ';
    return t  + 'web_reg_save_param_json("ParamName=' + name + '",\n' +
           ti + '"QueryString=' + esc(jsonPath) + '",\n' +
           ti + '"SelectAll=Yes",\n' +
           ti + 'LAST);\n';
  }

  /**
   * Emit a web_reg_save_param_regexp() call.
   *
   * FIRST ARG: "ParamName=xxx" format.
   * ATTRIBUTES: RegExp=, Group=, Scope= (NOT Search=), Ordinal= (NOT Ord=).
   *
   * @param {string} name     VuGen parameter name
   * @param {object} options
   *   @param {string}  options.pattern     Regular expression string
   *   @param {number}  [options.group=1]   Capture group index (0-10)
   *   @param {string}  [options.scope]     Scope= value: 'Headers', 'All', etc.
   *   @param {number}  [options.ordinal=1] Ordinal= value (which match, 1-based)
   * @param {string} indent   Base indentation string
   * @returns {string}        C code fragment
   */
  function emitRegexp(name, options, indent) {
    var t  = indent || '  ';
    var ti = t + '    ';
    var o  = options || {};
    var group   = o.group   !== undefined ? o.group   : 1;
    var ordinal = o.ordinal !== undefined ? o.ordinal : 1;

    var s = t  + 'web_reg_save_param_regexp("ParamName=' + name + '",\n' +
            ti + '"RegExp=' + esc(o.pattern || '') + '",\n' +
            ti + '"Group=' + group + '",\n';
    s += ti + '"Ordinal=' + ordinal + '",\n';
    // Scope= is a search filter: without SEARCH_FILTERS before it the engine rejects it (Error -26396)
    if (o.scope) s += ti + 'SEARCH_FILTERS,\n' + ti + '"Scope=' + o.scope + '",\n';
    s += ti + 'LAST);\n';
    return s;
  }

  /**
   * Emit a web_reg_save_param_xpath() call.
   *
   * FIRST ARG: "ParamName=xxx" format.
   * ATTRIBUTES: QueryString= (NOT XPath=). No Ord= — use SelectAll=Yes for multiple.
   *
   * @param {string} name        VuGen parameter name
   * @param {string} xpathQuery  XPath expression (e.g. '//token')
   * @param {string} indent      Base indentation string
   * @returns {string}           C code fragment
   */
  function emitXpath(name, xpathQuery, indent) {
    var t  = indent || '  ';
    var ti = t + '    ';
    return t  + 'web_reg_save_param_xpath("ParamName=' + name + '",\n' +
           ti + '"QueryString=' + esc(xpathQuery) + '",\n' +
           ti + 'LAST);\n';
  }

  /**
   * An XPath for web_reg_save_param_xpath that also matches elements in a namespace (SOAP, Atom …): a plain path
   * of element names (/a/b, //token, /a/b[2], optionally ending in /@attribute) becomes local-name() steps
   * (//*[local-name()='token']); anything else is kept as written. DevWeb takes the plain names as they are.
   *
   * @param {string} q  XPath as written
   * @returns {string}  XPath for VuGen
   */
  function vugenXpath(q) {
    var s = String(q || '');
    if (!/^(\/\/?[A-Za-z_][\w.-]*(\[\d+\])?)+(\/@[A-Za-z_][\w.-]*)?$/.test(s)) return s;
    return s.replace(/(\/\/?)([A-Za-z_][\w.-]*)/g, function (m, sl, name) { return sl + "*[local-name()='" + name + "']"; });
  }

  // ── lre_ helpers: JWT, DPoP and PKCE through lre-utils.js ──────────────────────────────────────────────
  //
  // The C text goes into globals.h of a script that uses one of them (the converter and Script Studio both write it
  // from here); the call writers below give the lines a generator puts in Action. Every JavaScript name the helpers
  // use already exists in lre-utils.js, so old and new scripts work with the same library. Design:
  // Docs/redesign/lre-helpers-design.md; proof: tests/unit/lreHelpersC.test.js (the C text is compiled, run against
  // the real library and compared with what the generators wrote before).
  var LRE_RAW = String.raw`/* ==================================================================
   lre_ helpers: JWT (PS256), DPoP and PKCE through lre-utils.js

   They only say what to sign and with what values; they load lre-utils.js
   when it is not in this iteration's JavaScript engine (VuGen empties the
   engine every iteration, parameters stay) and start the DPoP key when a
   proof is made. Every function returns 0 when it worked and -1 when it did
   not, after one lr_error_message that never holds a key, token or proof.
   An argument written {name} is a parameter: its value is used. A key is
   passed by the NAME of its parameter, "{private_key}" or "private_key".
   The primary JWT is renewed by the same rule as before: lre-utils.js keeps
   it in the parameter given as out_param and the time it runs out in
   _jwt_expires_at (9 minutes). To sign on every call (a test of JWT speed),
   save "0" in _jwt_expires_at before the call, or use lre_jwt_claims_every_call.
   ================================================================== */
static char lre_claims[8192];
static int lre_claims_len = 0;
static int lre_claims_bad = 0;
static int lre_claims_count = 0;

/* "0" nothing loaded, "1" lre-utils.js loaded, "2" loaded and the DPoP key started */
static char lre_state(void)
{
    lr_save_string("0", "_lre_state");
    web_js_run(
        "Code=(typeof createJWT === 'function') ? ((typeof _dpopPriv !== 'undefined' && _dpopPriv) ? '2' : '1') : '0';",
        "ResultParam=_lre_state",
        LAST);
    return lr_eval_string("{_lre_state}")[0];
}

static int lre_ensure(int need_key)
{
    char st;
    st = lre_state();
    if (st == '0') {
        lr_save_string("0", "_lre_state");
        web_js_run(
            "Code='1';",
            "ResultParam=_lre_state",
            SOURCES,
            "File=lre-utils.js", ENDITEM,
            LAST);
        if (lr_eval_string("{_lre_state}")[0] != '1') {
            lr_error_message("lre: lre-utils.js could not be loaded (is it in the script's extra files, renamed from lre-utils.dat?)");
            return -1;
        }
        st = '1';
    }
    if (need_key && st != '2') {
        lr_save_string("0", "_lre_state");
        web_js_run(
            "Code=initDpopKey(LR.getParam('dpop_jwk')); '2';",
            "ResultParam=_lre_state",
            LAST);
        if (lr_eval_string("{_lre_state}")[0] != '2') {
            lr_error_message("lre: the DPoP key could not be started");
            return -1;
        }
    }
    return 0;
}

/* keep the value of a {param} text in the parameter name */
static void lre_arg(const char *name, const char *value)
{
    lr_save_string(lr_eval_string((char *)value), name);
}

/* "{private_key}" and "private_key" both name the parameter private_key */
static void lre_ref(const char *name, const char *ref)
{
    char buf[128];
    int n;
    n = (int)strlen(ref);
    if (n > 2 && ref[0] == '{' && ref[n - 1] == '}' && n < (int)sizeof(buf)) {
        memcpy(buf, ref + 1, n - 2);
        buf[n - 2] = 0;
        lr_save_string(buf, name);
    } else {
        lr_save_string(ref, name);
    }
}

/* a signed token (or proof) always starts with the encoded header {"... = eyJ */
static int lre_take(const char *what, const char *out_param)
{
    char *v;
    v = lr_eval_string("{_lre_out}");
    if (strncmp(v, "eyJ", 3) != 0) {
        lr_error_message("lre: %s could not be made for %s (see the log above for the JavaScript error)", what, out_param);
        return -1;
    }
    lr_save_string(v, out_param);
    return 0;
}

/* ---- DPoP ---- */
static int lre_dpop(const char *out_param, const char *url, const char *method, const char *access_token)
{
    if (lre_ensure(1) != 0) return -1;
    lre_arg("_lre_a1", url);
    lre_arg("_lre_a2", method);
    lre_arg("_lre_a3", access_token);
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=generateDpopProof(LR.getParam('_lre_a1').split('?')[0].split('#')[0], LR.getParam('_lre_a2'), LR.getParam('_lre_a3'));",
        "ResultParam=_lre_out",
        LAST);
    return lre_take("a DPoP proof", out_param);
}

/* ---- JWT with the standard claims (iss = sub = client_id, aud, scope) ---- */
static int lre_jwt(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (lre_ensure(0) != 0) return -1;
    lre_arg("_lre_a1", client_id);
    lre_arg("_lre_a2", aud);
    lre_arg("_lre_a3", scope);
    lre_arg("_lre_a4", kid);
    lre_ref("_lre_key", key_param);
    lr_save_string(out_param, "_lre_outname");
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=refreshJWT(LR.getParam('_lre_a1'), LR.getParam('_lre_a2'), LR.getParam('_lre_a3'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')), LR.getParam('_lre_outname'));",
        "ResultParam=_lre_out",
        LAST);
    return lre_take("a JWT", out_param);
}

/* ---- JWT with the standard claims, signed on every call (a JWT for each request) ---- */
static int lre_jwt_every_call(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (lre_ensure(0) != 0) return -1;
    lre_arg("_lre_a1", client_id);
    lre_arg("_lre_a2", aud);
    lre_arg("_lre_a3", scope);
    lre_arg("_lre_a4", kid);
    lre_ref("_lre_key", key_param);
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=createJWT(LR.getParam('_lre_a1'), LR.getParam('_lre_a2'), LR.getParam('_lre_a3'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')));",
        "ResultParam=_lre_out",
        LAST);
    return lre_take("a JWT", out_param);
}

/* ---- JWT with any claims: lre_claim_* first, then one of the two lre_jwt_claims* ---- */
static void lre_claims_reset(void)
{
    lre_claims[0] = '{';
    lre_claims[1] = 0;
    lre_claims_len = 1;
    lre_claims_bad = 0;
    lre_claims_count = 0;
}

static void lre_put(const char *s)
{
    int n;
    n = (int)strlen(s);
    if (lre_claims_len == 0) lre_claims_reset();
    if (lre_claims_len + n + 2 >= (int)sizeof(lre_claims)) {
        lre_claims_bad = 1;
        return;
    }
    memcpy(lre_claims + lre_claims_len, s, n + 1);
    lre_claims_len += n;
}

/* the text s as a JSON string */
static void lre_put_str(const char *s)
{
    char tmp[8];
    unsigned char c;
    lre_put("\"");
    for (; *s; s++) {
        c = (unsigned char)*s;
        if (c == '"') lre_put("\\\"");
        else if (c == '\\') lre_put("\\\\");
        else if (c == '\n') lre_put("\\n");
        else if (c == '\r') lre_put("\\r");
        else if (c == '\t') lre_put("\\t");
        else if (c == 8) lre_put("\\b");
        else if (c == 12) lre_put("\\f");
        else if (c < 32) {
            sprintf(tmp, "\\u%04x", (int)c);
            lre_put(tmp);
        } else {
            tmp[0] = (char)c;
            tmp[1] = 0;
            lre_put(tmp);
        }
    }
    lre_put("\"");
}

static void lre_claim_name(const char *name)
{
    if (lre_claims_len == 0) lre_claims_reset();
    if (lre_claims_count > 0) lre_put(",");
    lre_put_str(name);
    lre_put(":");
    lre_claims_count++;
}

/* a claim with a text value; the text may hold {params} */
static void lre_claim_text(const char *name, const char *text)
{
    lre_claim_name(name);
    lre_put_str(lr_eval_string((char *)text));
}

/* a claim with a text that is written as it is: {braces} in it are not read as parameters */
static void lre_claim_literal(const char *name, const char *text)
{
    lre_claim_name(name);
    lre_put_str(text);
}

/* a claim with the value of a parameter; a parameter that is not set gives no claim */
static void lre_claim_param(const char *name, const char *param)
{
    char ref[128];
    char *v;
    if (strlen(param) + 3 > sizeof(ref)) {
        lre_claims_bad = 1;
        return;
    }
    sprintf(ref, "{%s}", param);
    v = lr_eval_string(ref);
    if (strcmp(v, ref) == 0) return;
    lre_claim_name(name);
    lre_put_str(v);
}

/* a claim with a number (for example _expOffset) */
static void lre_claim_number(const char *name, long value)
{
    char tmp[32];
    lre_claim_name(name);
    sprintf(tmp, "%ld", value);
    lre_put(tmp);
}

/* the claims as one JSON text, and the builder cleared; NULL when something did not fit */
static char *lre_claims_take(void)
{
    static char json[8192];
    if (lre_claims_len == 0) lre_claims_reset();
    if (lre_claims_bad) {
        lre_claims_reset();
        return NULL;
    }
    lre_put("}");
    if (lre_claims_bad) {
        lre_claims_reset();
        return NULL;
    }
    memcpy(json, lre_claims, lre_claims_len + 1);
    lre_claims_reset();
    return json;
}

/* signs the claims; a JWT already made is reused until _jwt_expires_at, as lre_jwt does */
static int lre_jwt_claims(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    json = lre_claims_take();
    if (json == NULL) {
        lr_error_message("lre: the claims for %s do not fit (more than %d characters)", out_param, (int)sizeof(lre_claims) - 3);
        return -1;
    }
    if (lre_ensure(0) != 0) return -1;
    lr_save_string(json, "_lre_claims");
    lre_arg("_lre_a4", kid);
    lre_ref("_lre_key", key_param);
    lr_save_string(out_param, "_lre_outname");
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=refreshJWTFromMap(LR.getParam('_lre_claims'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')), LR.getParam('_lre_outname'));",
        "ResultParam=_lre_out",
        LAST);
    return lre_take("a JWT", out_param);
}

/* signs the claims on every call (a JWT for each request) */
static int lre_jwt_claims_every_call(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    json = lre_claims_take();
    if (json == NULL) {
        lr_error_message("lre: the claims for %s do not fit (more than %d characters)", out_param, (int)sizeof(lre_claims) - 3);
        return -1;
    }
    if (lre_ensure(0) != 0) return -1;
    lr_save_string(json, "_lre_claims");
    lre_arg("_lre_a4", kid);
    lre_ref("_lre_key", key_param);
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=createJWTFromMap(LR.getParam('_lre_claims'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')));",
        "ResultParam=_lre_out",
        LAST);
    return lre_take("a JWT", out_param);
}

/* ---- PKCE: makes pkce_verifier and pkce_challenge ---- */
static int lre_pkce(void)
{
    char *v;
    if (lre_ensure(0) != 0) return -1;
    lr_save_string("", "_lre_out");
    web_js_run(
        "Code=generatePkce();",
        "ResultParam=_lre_out",
        LAST);
    v = lr_eval_string("{_lre_out}");
    if (v[0] == 0 || v[0] == '{') {
        lr_error_message("lre: the PKCE values could not be made");
        return -1;
    }
    return 0;
}

/* ---- JWT lifetime from the response ---- */
/* The token response may say how long it lives (expires_in, in seconds), saved by the script in _jwt_expires_in. Then the primary JWT
   is renewed at that time (_jwt_expires_at), never later than nine minutes (the JWT's own life). No value: _jwt_expires_at is left as it is. */
static int lre_jwt_expiry(void)
{
    char *v;
    v = lr_eval_string("{_jwt_expires_in}");
    if (v[0] < '1' || v[0] > '9') return 0;
    lr_save_string(v, "_lre_exp_s");
    web_js_run(
        "Code=String(Date.now() + Math.min(parseInt(LR.getParam('_lre_exp_s'), 10), 540) * 1000);",
        "ResultParam=_jwt_expires_at",
        LAST);
    return 0;
}
`;

  // The helpers a script uses, and only those. The C text above is cut into parts at its own comments; each part names the parts it
  // needs; a script's helper file (lre_helpers.h, included once from globals.h) is made from the parts its code calls.
  function lreCut(from, to) { var a = LRE_RAW.indexOf(from), b = to ? LRE_RAW.indexOf(to) : LRE_RAW.length; return LRE_RAW.slice(a, b); }
  var LRE_PARTS = [
    // [name, needs, C text]
    ['core', [], lreCut('/* "0" nothing loaded', '/* "{private_key}" and "private_key"') + lreCut('/* a signed token', '/* ---- DPoP ---- */')],
    ['ref', ['core'], lreCut('/* "{private_key}" and "private_key"', '/* a signed token')],
    ['dpop', ['core'], lreCut('/* ---- DPoP ---- */', '/* ---- JWT with the standard claims (iss')],
    ['jwt', ['core', 'ref'], lreCut('/* ---- JWT with the standard claims (iss', '/* ---- JWT with the standard claims, signed on every call')],
    ['jwt_every', ['core', 'ref'], lreCut('/* ---- JWT with the standard claims, signed on every call', '/* ---- JWT with any claims')],
    ['claims', ['core'], lreCut('static char lre_claims[8192];', '/* "0" nothing loaded') + lreCut('/* ---- JWT with any claims', '/* signs the claims; a JWT already made')],
    ['jwt_claims', ['core', 'ref', 'claims'], lreCut('/* signs the claims; a JWT already made', '/* signs the claims on every call')],
    ['jwt_claims_every', ['core', 'ref', 'claims'], lreCut('/* signs the claims on every call', '/* ---- PKCE')],
    ['pkce', ['core'], lreCut('/* ---- PKCE', '/* ---- JWT lifetime from the response')],
    ['jwt_expiry', [], lreCut('/* ---- JWT lifetime from the response', null)],
  ];
  // the public name of each helper and the part that holds it
  var LRE_NAMES = {
    lre_ensure: 'core', lre_dpop: 'dpop', lre_jwt: 'jwt', lre_jwt_every_call: 'jwt_every', lre_claim_text: 'claims', lre_claim_literal: 'claims',
    lre_claim_param: 'claims', lre_claim_number: 'claims', lre_jwt_claims: 'jwt_claims', lre_jwt_claims_every_call: 'jwt_claims_every', lre_pkce: 'pkce', lre_jwt_expiry: 'jwt_expiry'
  };
  var LRE_HEAD = '/* lre_ helpers: JWT (PS256), DPoP and PKCE through lre-utils.js (guide: LRE-HELPERS-GUIDE).\n' +
    '   They load lre-utils.js when this iteration\'s JavaScript engine lacks it, start the DPoP key, and return 0 or -1\n' +
    '   after one lr_error_message that never holds a key, token or proof. {name} in an argument is a parameter; a key is\n' +
    '   passed by the name of its parameter. The primary JWT is renewed by _jwt_expires_at (nine minutes). */\n';

  /** The names of the lre_ helpers a C text calls, e.g. ['lre_jwt'] (nothing for a text that calls none). */
  function lreUsed(code) {
    var found = [], re = /\blre_[a-z_]+(?=\s*\()/g, m;
    code = String(code || '');
    while ((m = re.exec(code)) !== null) if (LRE_NAMES[m[0]] && found.indexOf(m[0]) < 0) found.push(m[0]);
    return found;
  }
  function lreAssemble(partNames) {
    var want = {}, i, j, text = '';
    for (i = 0; i < partNames.length; i++) {
      want[partNames[i]] = true;
      for (j = 0; j < LRE_PARTS.length; j++) if (LRE_PARTS[j][0] === partNames[i]) LRE_PARTS[j][1].forEach(function (n) { want[n] = true; });
    }
    for (i = 0; i < LRE_PARTS.length; i++) if (want[LRE_PARTS[i][0]]) text += LRE_PARTS[i][2];
    return text;
  }
  /** The helper file (lre_helpers.h) for the code of a script: only the helpers it calls and what they need; '' when it calls none. */
  function lreHelpersFor(code) {
    var used = lreUsed(code);
    if (!used.length) return '';
    return '#ifndef _LRE_HELPERS_H\n#define _LRE_HELPERS_H\n\n' + LRE_HEAD + '\n' + lreAssemble(used.map(function (n) { return LRE_NAMES[n]; })) + '\n#endif\n';
  }
  // every helper, without the include guard (the tests compile this)
  var LRE_HELPERS_C = LRE_HEAD + '\n' + lreAssemble(LRE_PARTS.map(function (p) { return p[0]; }));

  // A C string literal for a helper argument. lr_eval_string removes a backslash from a text, so a text with one
  // cannot be passed as it is: the writers return null for it and the generator keeps the old way for that script.
  function lreArg(s, literal) {
    s = String(s);
    return literal || s.indexOf('\\') === -1 ? '"' + esc(s) + '"' : null;
  }
  function lreLine(indent, name, args) {
    for (var i = 0; i < args.length; i++) if (args[i] === null) return null;
    return (indent === undefined ? '    ' : indent) + name + '(' + args.join(', ') + ');\n';
  }

  /** lre_dpop("out", "url with {params}", "METHOD", "token or {param} or empty"); */
  function lreDpopCall(out, url, method, token, indent) {
    return lreLine(indent, 'lre_dpop', [lreArg(out), lreArg(url), lreArg(method), lreArg(token || '')]);
  }

  /**
   * lre_jwt("out", client_id, aud, scope, kid, key): the standard claims; each argument may be {param}. The token is
   * renewed by the nine-minute rule (_jwt_expires_at); with everyCall it is lre_jwt_every_call: signed on every call.
   */
  function lreJwtCall(out, clientId, aud, scope, kid, key, indent, everyCall) {
    return lreLine(indent, everyCall ? 'lre_jwt_every_call' : 'lre_jwt', [lreArg(out), lreArg(clientId), lreArg(aud), lreArg(scope), lreArg(kid), lreArg(key)]);
  }

  /**
   * The lines for a JWT with any claims: one lre_claim_* line for each claim, then lre_jwt_claims (renewed by the
   * 9-minute rule) or, with everyCall, lre_jwt_claims_every_call.
   * claims = [{name, text} | {name, literal} | {name, param} | {name, number}]; text may hold {params}, literal is written as it is.
   */
  function lreClaimsCalls(claims, out, kid, key, everyCall, indent) {
    var ind = indent === undefined ? '    ' : indent, s = '', i, c, line;
    for (i = 0; i < claims.length; i++) {
      c = claims[i];
      if (c.param !== undefined) line = lreLine(ind, 'lre_claim_param', [lreArg(c.name), lreArg(c.param)]);
      else if (c.literal !== undefined) line = lreLine(ind, 'lre_claim_literal', [lreArg(c.name), lreArg(c.literal, true)]);
      else if (c.number !== undefined) {
        if (typeof c.number !== 'number' || !isFinite(c.number) || Math.floor(c.number) !== c.number) return null;
        line = lreLine(ind, 'lre_claim_number', [lreArg(c.name), String(c.number)]);
      } else line = lreLine(ind, 'lre_claim_text', [lreArg(c.name), lreArg(c.text)]);
      if (line === null) return null;
      s += line;
    }
    line = lreLine(ind, everyCall ? 'lre_jwt_claims_every_call' : 'lre_jwt_claims', [lreArg(out), lreArg(kid), lreArg(key)]);
    return line === null ? null : s + line;
  }

  /** lre_pkce(); */
  function lrePkceCall(indent) {
    return (indent === undefined ? '    ' : indent) + 'lre_pkce();\n';
  }

  // ── Exports ─────────────────────────────────────────────────────────────────
  exports.emitBoundary      = emitBoundary;
  exports.emitJson          = emitJson;
  exports.emitJsonAll       = emitJsonAll;
  exports.emitRegexp        = emitRegexp;
  exports.emitXpath         = emitXpath;
  exports.vugenXpath        = vugenXpath;
  exports.vugenSearchFilter = vugenSearchFilter;
  exports.vugenRegexpScope  = vugenRegexpScope;
  exports.escapeCString     = esc; // exposed so callers don't need core/utils too
  exports.LRE_HELPERS_C     = LRE_HELPERS_C;
  exports.lreUsed           = lreUsed;
  exports.lreHelpersFor     = lreHelpersFor;
  exports.lreDpopCall       = lreDpopCall;
  exports.lreJwtCall        = lreJwtCall;
  exports.lreClaimsCalls    = lreClaimsCalls;
  exports.lrePkceCall       = lrePkceCall;

})(
  // UMD: works in Node.js (module.exports) and browser (window.VugenCodegen)
  typeof module !== 'undefined'
    ? module.exports
    : (typeof globalThis !== 'undefined'
        ? (globalThis.VugenCodegen = {})
        : (this.VugenCodegen = {}))  // IE11 / old environments fallback
);
