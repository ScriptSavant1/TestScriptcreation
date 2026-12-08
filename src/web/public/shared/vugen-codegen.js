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
   is renewed by then: it only brings _jwt_expires_at earlier, never later (signing sets it before the JWT's own exp). No value: it is
   left as it is. */
static int lre_jwt_expiry(void)
{
    char *v;
    v = lr_eval_string("{_jwt_expires_in}");
    if (v[0] < '1' || v[0] > '9') return 0;
    web_js_run(
        "Code=String(Math.min(parseInt(LR.getParam('_jwt_expires_at'), 10) || Infinity, Date.now() + Math.min(parseInt(LR.getParam('_jwt_expires_in'), 10), 540) * 1000));",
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
    // key files need the native engine: the built-in path says so instead of leaving the call undefined
    ['key_file', [], '\nstatic int lre_key_file(const char *key_param, const char *file, const char *password)\n{\n' +
      '    lr_error_message("lre: key files need the Native signing choice");\n    return -1;\n}\n'],
    // the token functions are for Native signing: the built-in path signs with script steps that must not come between
    // their captures and the token request
    ['token', [], '\nstatic int lre_token_needed(void)\n{\n    lr_error_message("lre: the token functions need the Native signing choice");\n    return 1;\n}\n' +
      '\nstatic int lre_token_save(void)\n{\n    return -1;\n}\n'],
  ];
  // the public name of each helper and the part that holds it
  var LRE_NAMES = {
    lre_ensure: 'core', lre_dpop: 'dpop', lre_jwt: 'jwt', lre_jwt_every_call: 'jwt_every', lre_claim_text: 'claims', lre_claim_literal: 'claims',
    lre_claim_param: 'claims', lre_claim_number: 'claims', lre_jwt_claims: 'jwt_claims', lre_jwt_claims_every_call: 'jwt_claims_every', lre_pkce: 'pkce', lre_jwt_expiry: 'jwt_expiry',
    lre_key_file: 'key_file', // native engine only (LRE_ONLY_PARTS.o_key_file); the generators never write this call
    lre_token_needed: 'token', lre_token_save: 'token' // native engine only (LRE_ONLY_PARTS.o_token); the generators never write these calls
  };
  var LRE_HEAD = '/* lre_ helpers: JWT (PS256), DPoP and PKCE through lre-utils.js (guide: LRE-HELPERS-GUIDE).\n' +
    '   They load lre-utils.js when this iteration\'s JavaScript engine lacks it, start the DPoP key, and return 0 or -1\n' +
    '   after one lr_error_message that never holds a key, token or proof. {name} in an argument is a parameter; a key is\n' +
    '   passed by the name of its parameter. The primary JWT is renewed by _jwt_expires_at (before its exp). */\n';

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
  /**
   * The helper file (lre_helpers.h) for the code of a script; '' when it calls no helper.
   * opts.engine 'native': EVERY helper (lreFullHelpers), so a call added by hand works; they sign with the product's own OpenSSL
   * library only (no lre-utils, no fallback; see LRE_ONLY_PARTS). Otherwise only the helpers the code calls and what they need;
   * 'auto': the same with the built-in JavaScript path as the fallback (see LRE_NATIVE_PARTS). Anything else is the
   * built-in text only, exactly as before.
   */
  function lreHelpersFor(code, opts) {
    var used = lreUsed(code);
    if (!used.length) return '';
    if (opts && opts.engine === 'native') return lreFullHelpers();
    var partNames = used.map(function (n) { return LRE_NAMES[n]; });
    if (!(opts && opts.engine === 'auto')) {
      return '#ifndef _LRE_HELPERS_H\n#define _LRE_HELPERS_H\n\n' + LRE_HEAD + '\n' + lreAssemble(partNames) + '\n#endif\n';
    }
    var want = {}, native = '';
    used.forEach(function (n) { (LRE_NATIVE_NEEDS[n] || []).forEach(function (k) { want[k] = true; }); });
    LRE_NATIVE_ORDER.forEach(function (k) { if (want[k]) native += LRE_NATIVE_PARTS[k] + '\n'; });
    return '#ifndef _LRE_HELPERS_H\n#define _LRE_HELPERS_H\n\n' + LRE_HEAD_AUTO + '\n' + lreRenameJs(lreAssemble(partNames)) + '\n' + native + '#endif\n';
  }
  // every helper, without the include guard (the tests compile this)
  var LRE_HELPERS_C = LRE_HEAD + '\n' + lreAssemble(LRE_PARTS.map(function (p) { return p[0]; }));

  // ── native OpenSSL engine (option engine: 'auto') ──────────────────────────────────────────────────────────
  //
  // The same lre_ helpers, signing with the OpenSSL library the product already installs (libcrypto-3.dll in the VuGen / Load
  // Generator bin folder) instead of big-number maths in the JavaScript engine. A script that has them keeps its Action unchanged:
  // the public lre_* names choose the native path when the library can be used and the built-in JavaScript path (lrejs_*, the
  // helpers above) when it cannot, for any reason, call by call. Default is the built-in text only (engine unset / 'builtin').
  // Proof: tests/unit/lreNativeParts.test.js (text), regression-tests/tools/engines/lrenative.js (real VuGen engine, tokens verified).
  var LRE_NATIVE_PARTS = {
    ncore: String.raw`/* native OpenSSL engine: the product's own libcrypto, loaded once for the Vuser; the built-in JavaScript path (lrejs_*) is the fallback */
/* VuGen's headers do not declare these two; without a prototype the interpreter reads the result as int */
char *strstr(const char *s, const char *t);
char *strchr(const char *s, int c);
double atof(const char *s);
char *getenv(const char *name);
char *strpbrk(const char *s, const char *set);
int EVP_EncodeBlock(unsigned char *t, const unsigned char *f, int n);

/* ---- OpenSSL 3.x functions used (all exported by every 3.x libcrypto) ---- */
unsigned int OPENSSL_version_major(void);
void *BIO_new_mem_buf(const void *buf, int len);
int BIO_free(void *a);
void *PEM_read_bio_PrivateKey(void *bp, void **x, void *cb, void *u);
void *EVP_MD_CTX_new(void);
void EVP_MD_CTX_free(void *c);
void *EVP_sha256(void);
int EVP_DigestSignInit(void *ctx, void **pctx, void *type, void *e, void *pkey);
int EVP_PKEY_CTX_set_rsa_padding(void *ctx, int pad);
int EVP_PKEY_CTX_set_rsa_pss_saltlen(void *ctx, int len);
int EVP_DigestSign(void *ctx, unsigned char *sig, unsigned int *siglen, const unsigned char *tbs, unsigned int tbslen);
void EVP_PKEY_free(void *k);
void *EVP_PKEY_CTX_new_id(int id, void *e);
int EVP_PKEY_keygen_init(void *ctx);
int EVP_PKEY_CTX_set_ec_paramgen_curve_nid(void *ctx, int nid);
int EVP_PKEY_keygen(void *ctx, void **ppkey);
void EVP_PKEY_CTX_free(void *c);
void *d2i_ECDSA_SIG(void **a, unsigned char **pp, long len);
void ECDSA_SIG_get0(void *sig, void **pr, void **ps);
int BN_bn2binpad(void *a, unsigned char *to, int tolen);
void ECDSA_SIG_free(void *s);
int EVP_PKEY_get_octet_string_param(void *pkey, const char *name, unsigned char *buf, unsigned int max, unsigned int *outlen);
int EVP_Digest(const void *data, unsigned int count, unsigned char *md, unsigned int *size, void *type, void *impl);
int RAND_bytes(unsigned char *buf, int num);

static int lren_state = 0;                 /* 0 not tried, 1 ready, -1 not usable */
static void *lren_rsa = NULL;              /* the RSA key of this Vuser, kept between iterations */
static char lren_rsa_raw[4096];            /* the key text it was made from */
static void *lren_file_keys[4];            /* keys read from files by lre_key_file, kept between iterations */
static void *lren_sign_key = NULL;         /* the key the next signature uses */
static void *lren_ec = NULL;               /* the DPoP key of this Vuser */
static char lren_ec_x[48];
static char lren_ec_y[48];
static char lren_b1[8192];
static char lren_b2[8192];
static char lren_b3[8192];

/* The full path of a library file found in the folders of an environment variable (PATH, LD_LIBRARY_PATH); 0 when it is not there.
   Looking first keeps the log clean when the library is missing: lr_load_dll would write an error line before the script carries on. */
static int lren_find(const char *file, const char *envname, char sep, char *out, int cap)
{
    char *path, *s, *e;
    int n;
    long f;
    path = getenv(envname);
    if (path == NULL) return 0;
    s = path;
    while (*s) {
        e = strchr(s, sep);
        n = e ? (int)(e - s) : (int)strlen(s);
        if (n > 0 && n + (int)strlen(file) + 2 < cap) {
            strncpy(out, s, n);
            out[n] = 0;
            strcat(out, "/");
            strcat(out, file);
            f = fopen(out, "rb");
            if (f) { fclose(f); return 1; }
        }
        if (!e) break;
        s = e + 1;
    }
    return 0;
}

static int lren_init(void)
{
    char full[400];
    char *os;
    if (sizeof(void *) != 4) return -1;    /* proven on the 32-bit script engine only */
    os = getenv("OS");
    full[0] = 0;
    if (os != NULL && strcmp(os, "Windows_NT") == 0) {
        char *root = getenv("M_LROOT");
        int found = 0;
        if (root != NULL && strlen(root) < 300) {
            sprintf(full, "%s/bin/libcrypto-3.dll", root);
            { long f = fopen(full, "rb"); if (f) { fclose(f); found = 1; } }
        }
        if (!found) found = lren_find("libcrypto-3.dll", "PATH", ';', full, sizeof(full));
        if (!found) strcpy(full, "libcrypto-3.dll");     /* the engine's own search may still find it; if not, one error line, once per Vuser */
    } else {
        if (!lren_find("libcrypto.so.3", "LD_LIBRARY_PATH", ':', full, sizeof(full))) strcpy(full, "libcrypto.so.3");
    }
    if (lr_load_dll(full) != 0) return -1;
    if (OPENSSL_version_major() != 3) return -1;
    return 1;
}

static int lren_ready(void)
{
    if (lren_state == 0) lren_state = lren_init();
    return lren_state == 1;
}

/* Base64URL without padding. The encoding runs in OpenSSL; only the few '+' and '/' (about one in 32 characters) are changed here,
   because a loop over every character is slow in VuGen's interpreter. */
static int lren_b64u(const unsigned char *in, int n, char *out)
{
    char *p;
    int len;
    len = EVP_EncodeBlock((unsigned char *)out, in, n);
    p = out;
    while ((p = strchr(p, '+')) != NULL) *p = '-';
    p = out;
    while ((p = strchr(p, '/')) != NULL) *p = '_';
    p = strchr(out, '=');
    if (p != NULL) { *p = 0; len = (int)(p - out); }
    return len;
}

/* the text s as a JSON string, with the quotes; -1 when it does not fit */
static int lren_jstr(char *dst, int cap, const char *s)
{
    int o = 0;
    unsigned char c;
    char tmp[8];
    int k, tl;
    /* the usual case, a text with nothing to escape, is written by one native call */
    if (strpbrk(s, "\"\\\001\002\003\004\005\006\007\010\011\012\013\014\015\016\017\020\021\022\023\024\025\026\027\030\031\032\033\034\035\036\037") == NULL) {
        k = (int)strlen(s);
        if (k + 3 >= cap) return -1;
        sprintf(dst, "\"%s\"", s);
        return k + 2;
    }
    dst[o++] = '"';
    for (; *s; s++) {
        c = (unsigned char)*s;
        if (c == '"') strcpy(tmp, "\\\"");
        else if (c == '\\') strcpy(tmp, "\\\\");
        else if (c == '\n') strcpy(tmp, "\\n");
        else if (c == '\r') strcpy(tmp, "\\r");
        else if (c == '\t') strcpy(tmp, "\\t");
        else if (c == 8) strcpy(tmp, "\\b");
        else if (c == 12) strcpy(tmp, "\\f");
        else if (c < 32) sprintf(tmp, "\\u%04x", (int)c);
        else { tmp[0] = (char)c; tmp[1] = 0; }
        tl = (int)strlen(tmp);
        if (o + tl + 2 >= cap) return -1;
        for (k = 0; k < tl; k++) dst[o++] = tmp[k];
    }
    dst[o++] = '"';
    dst[o] = 0;
    return o;
}

static void lren_hex_uuid(char *out)
{
    unsigned char b[16];
    const char *H = "0123456789abcdef";
    int i, o = 0;
    RAND_bytes(b, 16);
    b[6] = (unsigned char)((b[6] & 15) | 64);
    b[8] = (unsigned char)((b[8] & 63) | 128);
    for (i = 0; i < 16; i++) {
        if (i == 4 || i == 6 || i == 8 || i == 10) out[o++] = '-';
        out[o++] = H[(b[i] >> 4) & 15];
        out[o++] = H[b[i] & 15];
    }
    out[o] = 0;
}

static void *lren_pem_key(const char *pem, int n)
{
    void *bio, *key;
    bio = BIO_new_mem_buf(pem, n);
    if (!bio) return NULL;
    key = PEM_read_bio_PrivateKey(bio, NULL, NULL, (void *)"");   /* never ask for a password on the console */
    BIO_free(bio);
    return key;
}
`,
    ntime: String.raw`/* ---- time and renewal: the same parameter (_jwt_expires_at, milliseconds) as the JavaScript path ---- */
static double lren_now_ms(void)
{
    return (double)time(NULL) * 1000.0;
}

static int lren_still_valid(const char *out_param)
{
    char ref[160];
    char *v;
    double ea;
    v = lr_eval_string("{_jwt_expires_at}");
    ea = (v[0] == '{' || v[0] == 0) ? 0.0 : atof(v);
    if (lren_now_ms() >= ea) return 0;
    if (strlen(out_param) > 120) return 0;
    sprintf(ref, "{%s}", out_param);
    v = lr_eval_string(ref);
    return strncmp(v, "eyJ", 3) == 0;
}

/* 30 s before the JWT's own exp (half its life when that is a minute or less), never later than nine minutes */
static long lren_renew_after(long life)
{
    long s = life > 60 ? life - 30 : life / 2;
    return s > 540 ? 540 : s;
}

static void lren_set_expiry(long secs)
{
    char t[40];
    sprintf(t, "%.0f", lren_now_ms() + (double)secs * 1000.0);
    lr_save_string(t, "_jwt_expires_at");
}
`,
    nrsa: String.raw`/* ---- the key text of a parameter -> a clean PEM (entities, \n written out, one line) ---- */
static int lren_pem_fix(const char *raw, char *out, int cap)
{
    int n = (int)strlen(raw), i = 0, o = 0, p, q, lab0, lab1, b0, b1, k, col;
    char *w = lren_b1;
    if (n + 2 >= (int)sizeof(lren_b1)) return -1;
    /* 1. entities and written-out line ends */
    while (i < n) {
        if (raw[i] == '&') {
            if (strncmp(raw + i, "&amp;", 5) == 0) { w[o++] = '&'; i += 5; continue; }
            if (strncmp(raw + i, "&lt;", 4) == 0) { w[o++] = '<'; i += 4; continue; }
            if (strncmp(raw + i, "&gt;", 4) == 0) { w[o++] = '>'; i += 4; continue; }
            if (strncmp(raw + i, "&quot;", 6) == 0) { w[o++] = '"'; i += 6; continue; }
            if (raw[i + 1] == '#') {
                int hex = (raw[i + 2] == 'x' || raw[i + 2] == 'X'), v = 0, j = i + 2 + hex, d;
                while (raw[j] && raw[j] != ';' && j - i < 12) {
                    d = raw[j];
                    if (d >= '0' && d <= '9') d -= '0';
                    else if (hex && d >= 'a' && d <= 'f') d = d - 'a' + 10;
                    else if (hex && d >= 'A' && d <= 'F') d = d - 'A' + 10;
                    else break;
                    v = v * (hex ? 16 : 10) + d;
                    j++;
                }
                if (raw[j] == ';') { w[o++] = (char)(v == 13 ? 10 : v); i = j + 1; continue; }
            }
        }
        if (raw[i] == '\\' && (raw[i + 1] == 'n' || raw[i + 1] == 'r')) { w[o++] = 10; i += 2; continue; }
        w[o++] = raw[i++];
    }
    w[o] = 0;
    /* 2. the label and the base64 body */
    p = -1;
    for (i = 0; w[i]; i++) if (strncmp(w + i, "-----BEGIN ", 11) == 0) { p = i; break; }
    if (p < 0) return -1;
    lab0 = p + 11;
    q = lab0;
    while (w[q] && strncmp(w + q, "-----", 5) != 0) q++;
    if (!w[q]) return -1;
    lab1 = q;
    b0 = q + 5;
    b1 = b0;
    while (w[b1] && strncmp(w + b1, "-----END", 8) != 0) b1++;
    if (!w[b1]) return -1;
    /* 3. write it again, 64 characters a line */
    o = 0;
    if (lab1 - lab0 > 40) return -1;
    sprintf(out, "-----BEGIN %.*s-----\n", lab1 - lab0, w + lab0);
    o = (int)strlen(out);
    col = 0;
    for (k = b0; k < b1; k++) {
        i = (unsigned char)w[k];
        if ((i >= 'A' && i <= 'Z') || (i >= 'a' && i <= 'z') || (i >= '0' && i <= '9') || i == '+' || i == '/' || i == '=') {
            if (o + 4 >= cap) return -1;
            out[o++] = (char)i;
            if (++col == 64) { out[o++] = '\n'; col = 0; }
        }
    }
    if (col) out[o++] = '\n';
    if (o + 60 >= cap) return -1;
    out[o] = 0;
    sprintf(out + o, "-----END %.*s-----\n", lab1 - lab0, w + lab0);
    return (int)strlen(out);
}

/* the RSA key of a parameter; the parsed key is kept until the text changes */
static int lren_rsa_load(const char *raw)
{
    int n;
    void *k;
    if (strncmp(raw, "lre-key-file:", 13) == 0) {          /* the parameter was filled by lre_key_file */
        n = atoi(raw + 13);
        if (n < 0 || n > 3 || lren_file_keys[n] == NULL) return -1;
        lren_sign_key = lren_file_keys[n];
        return 0;
    }
    if (lren_rsa != NULL && strcmp(raw, lren_rsa_raw) == 0) { lren_sign_key = lren_rsa; return 0; }
    if (strlen(raw) >= sizeof(lren_rsa_raw)) return -1;
    n = lren_pem_fix(raw, lren_b2, sizeof(lren_b2));
    if (n < 0) return -1;
    k = lren_pem_key(lren_b2, n);
    if (!k) return -1;
    if (lren_rsa) EVP_PKEY_free(lren_rsa);
    lren_rsa = k;
    lren_sign_key = k;
    strcpy(lren_rsa_raw, raw);
    return 0;
}

/* RSA-PSS with SHA-256 and a salt as long as the digest (PS256) */
static int lren_sign_ps256(const char *tbs, unsigned char *sig, unsigned int *len)
{
    void *md, *pctx = NULL;
    int ok;
    unsigned int sl[2];
    md = EVP_MD_CTX_new();
    if (!md) return -1;
    ok = EVP_DigestSignInit(md, &pctx, EVP_sha256(), NULL, lren_sign_key);
    ok = ok && EVP_PKEY_CTX_set_rsa_padding(pctx, 6);
    ok = ok && EVP_PKEY_CTX_set_rsa_pss_saltlen(pctx, -1);
    sl[0] = 512; sl[1] = 0;
    ok = ok && EVP_DigestSign(md, sig, sl, (const unsigned char *)tbs, (unsigned int)strlen(tbs));
    EVP_MD_CTX_free(md);
    if (!ok) return -1;
    *len = sl[0];
    return 0;
}

/* header . payload . signature, for a header and a payload already written as JSON */
static int lren_make_jwt(const char *header, const char *payload, const char *out_param)
{
    unsigned char sig[512];
    unsigned int sl = 0;
    int a, b;
    a = lren_b64u((const unsigned char *)header, (int)strlen(header), lren_b3);
    lren_b3[a] = '.';
    b = lren_b64u((const unsigned char *)payload, (int)strlen(payload), lren_b3 + a + 1);
    if (lren_sign_ps256(lren_b3, sig, &sl) != 0) return -1;
    lren_b3[a + 1 + b] = '.';
    lren_b64u(sig, (int)sl, lren_b3 + a + b + 2);
    lr_save_string(lren_b3, out_param);
    return 0;
}

/* the key parameter named by key_param ("{private_key}" or "private_key") */
static char *lren_key_text(const char *key_param)
{
    char ref[160];
    lre_ref("_lre_key", key_param);
    if (strlen(lr_eval_string("{_lre_key}")) > 150) return "";
    sprintf(ref, "{%s}", lr_eval_string("{_lre_key}"));
    return lr_eval_string(ref);
}
`,
    njwt: String.raw`/* ---- JWT with the standard claims ---- */
static int lren_jwt(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param, int every)
{
    char hdr[600];
    char *pl = lren_b1;
    char id[400], au[600], sc[1400], kd[300], jti[48];
    long now;
    int o;
    if (!every && lren_still_valid(out_param)) return 0;
    if (lren_rsa_load(lren_key_text(key_param)) != 0) return -1;
    lre_arg("_lre_a1", client_id); lre_arg("_lre_a2", aud); lre_arg("_lre_a3", scope); lre_arg("_lre_a4", kid);
    if (lren_jstr(kd, sizeof(kd), lr_eval_string("{_lre_a4}")) < 0) return -1;
    sprintf(hdr, "{\"alg\":\"PS256\",\"typ\":\"JWT\",\"kid\":%s}", kd);
    if (lren_jstr(id, sizeof(id), lr_eval_string("{_lre_a1}")) < 0 || lren_jstr(au, sizeof(au), lr_eval_string("{_lre_a2}")) < 0 ||
        lren_jstr(sc, sizeof(sc), lr_eval_string("{_lre_a3}")) < 0) return -1;
    now = (long)time(NULL);
    lren_hex_uuid(jti);
    o = sprintf(pl, "{\"iss\":%s,\"sub\":%s,\"aud\":%s,\"scope\":%s,\"iat\":%ld,\"exp\":%ld,\"jti\":\"%s\"}", id, id, au, sc, now, now + 300, jti);
    if (o < 0) return -1;
    if (lren_make_jwt(hdr, pl, out_param) != 0) return -1;
    if (!every) lren_set_expiry(lren_renew_after(300));
    return 0;
}
`,
    nclaims: String.raw`/* ---- JWT with any claims: the text the lre_claim_* helpers built; _expOffset, _typ and _alg are not claims ---- */
static int lren_skip_ws(const char *s, int i)
{
    while (s[i] == ' ' || s[i] == '\n' || s[i] == '\t' || s[i] == '\r') i++;
    return i;
}

static int lren_jwt_claims(const char *out_param, const char *kid, const char *key_param, const char *json, int every)
{
    char hdr[600], kd[300], typ[200], alg[200], key[160], jti[48], num[40];
    char *pl = lren_b1;
    int i = 0, o, ks, ke, vs, ve, n, first = 1, isstr;
    long now, expoff = 300;
    strcpy(typ, "JWT"); strcpy(alg, "PS256");
    if (!every && lren_still_valid(out_param)) return 0;
    if (lren_rsa_load(lren_key_text(key_param)) != 0) return -1;
    lre_arg("_lre_a4", kid);
    now = (long)time(NULL);
    lren_hex_uuid(jti);
    o = sprintf(pl, "{\"iat\":%ld,\"exp\":%ld,\"jti\":\"%s\"", now, 0L, jti);
    /* walk the flat object {"name":value,...} */
    i = lren_skip_ws(json, 0);
    if (json[i] != '{') return -1;
    i++;
    for (;;) {
        i = lren_skip_ws(json, i);
        if (json[i] == '}') break;
        if (json[i] == ',') { i++; continue; }
        if (json[i] != '"') return -1;
        ks = i; i++;
        while (json[i] && json[i] != '"') { if (json[i] == '\\') i++; i++; }
        if (!json[i]) return -1;
        i++; ke = i;
        i = lren_skip_ws(json, i);
        if (json[i] != ':') return -1;
        i = lren_skip_ws(json, i + 1);
        vs = i;
        isstr = (json[i] == '"');
        if (isstr) {
            i++;
            while (json[i] && json[i] != '"') { if (json[i] == '\\') i++; i++; }
            if (!json[i]) return -1;
            i++;
        } else {
            while (json[i] && json[i] != ',' && json[i] != '}') i++;
        }
        ve = i;
        n = ke - ks;
        if (n == 12 && strncmp(json + ks, "\"_expOffset\"", 12) == 0) {
            if (ve - vs >= (int)sizeof(num)) return -1;
            strncpy(num, json + vs, ve - vs); num[ve - vs] = 0;
            expoff = atol(isstr ? num + 1 : num);
        } else if (n == 6 && strncmp(json + ks, "\"_typ\"", 6) == 0 && isstr && ve - vs - 2 < (int)sizeof(typ)) {
            strncpy(typ, json + vs + 1, ve - vs - 2); typ[ve - vs - 2] = 0;
        } else if (n == 6 && strncmp(json + ks, "\"_alg\"", 6) == 0 && isstr && ve - vs - 2 < (int)sizeof(alg)) {
            strncpy(alg, json + vs + 1, ve - vs - 2); alg[ve - vs - 2] = 0;
        } else {
            if (o + (ve - vs) + (ke - ks) + 4 >= (int)sizeof(lren_b1)) return -1;
            pl[o++] = ',';
            strncpy(pl + o, json + ks, ke - ks); o += ke - ks;
            pl[o++] = ':';
            strncpy(pl + o, json + vs, ve - vs); o += ve - vs;
            pl[o] = 0;
        }
        first = 0;
    }
    pl[o++] = '}'; pl[o] = 0;
    /* exp was written as 0: the real value goes in now (the offset can come after the other claims) */
    sprintf(num, "%ld", now + expoff);
    { char *e = strstr(pl, "\"exp\":0"); if (!e) return -1; memmove(e + 6 + strlen(num), e + 7, strlen(e + 7) + 1); memcpy(e + 6, num, strlen(num)); }
    if (lren_jstr(kd, sizeof(kd), lr_eval_string("{_lre_a4}")) < 0) return -1;
    {
        char tj[260], aj[260];
        if (lren_jstr(tj, sizeof(tj), typ) < 0 || lren_jstr(aj, sizeof(aj), alg) < 0) return -1;
        sprintf(hdr, "{\"alg\":%s,\"typ\":%s,\"kid\":%s}", aj, tj, kd);
    }
    if (lren_make_jwt(hdr, pl, out_param) != 0) return -1;
    if (!every) lren_set_expiry(lren_renew_after(expoff));
    (void)first; (void)key;
    return 0;
}
`,
    nec: String.raw`static int lren_b64u_val(int c)
{
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '-' || c == '+') return 62;
    if (c == '_' || c == '/') return 63;
    return -1;
}

static int lren_b64u_dec(const char *in, int n, unsigned char *out)
{
    int i, bits = 0, o = 0, v;
    unsigned int acc = 0;
    for (i = 0; i < n; i++) {
        v = lren_b64u_val((unsigned char)in[i]);
        if (v < 0) continue;
        acc = (acc << 6) | (unsigned int)v;
        bits += 6;
        if (bits >= 8) { bits -= 8; out[o++] = (unsigned char)((acc >> bits) & 255); }
    }
    return o;
}

/* ES256: the signature as the 64 bytes r and s */
static int lren_sign_es256(const char *tbs, unsigned char *raw)
{
    void *md, *rr, *ss, *esig;
    unsigned char der[160];
    unsigned char *dp;
    unsigned int sl[2];
    int ok;
    md = EVP_MD_CTX_new();
    if (!md) return -1;
    ok = EVP_DigestSignInit(md, NULL, EVP_sha256(), NULL, lren_ec);
    sl[0] = sizeof(der); sl[1] = 0;
    ok = ok && EVP_DigestSign(md, der, sl, (const unsigned char *)tbs, (unsigned int)strlen(tbs));
    EVP_MD_CTX_free(md);
    if (!ok) return -1;
    dp = der;
    esig = d2i_ECDSA_SIG(NULL, &dp, (long)sl[0]);
    if (!esig) return -1;
    ECDSA_SIG_get0(esig, &rr, &ss);
    BN_bn2binpad(rr, raw, 32);
    BN_bn2binpad(ss, raw + 32, 32);
    ECDSA_SIG_free(esig);
    return 0;
}

/* ---- DPoP: one P-256 key for the Vuser; a fresh proof for each request ---- */
static int lren_ec_public(void)
{
    unsigned char pub[80];
    unsigned int pl[2];
    pl[0] = 0; pl[1] = 0;
    if (!EVP_PKEY_get_octet_string_param(lren_ec, "pub", pub, sizeof(pub), pl) || pl[0] != 65) return -1;
    lren_b64u(pub + 1, 32, lren_ec_x);
    lren_b64u(pub + 33, 32, lren_ec_y);
    return 0;
}

static int lren_ec_make(void)
{
    void *kc, *k = NULL;
    int ok;
    kc = EVP_PKEY_CTX_new_id(408, NULL);
    if (!kc) return -1;
    ok = EVP_PKEY_keygen_init(kc);
    ok = ok && EVP_PKEY_CTX_set_ec_paramgen_curve_nid(kc, 415);
    ok = ok && EVP_PKEY_keygen(kc, &k);
    EVP_PKEY_CTX_free(kc);
    if (!ok || !k) return -1;
    lren_ec = k;
    return lren_ec_public();
}

/* a key given as a JWK in the parameter dpop_jwk ({"kty":"EC","crv":"P-256","x":..,"y":..,"d":..}) */
static int lren_jwk_field(const char *jwk, const char *name, unsigned char *out)
{
    char pat[16];
    const char *p, *e;
    sprintf(pat, "\"%s\":\"", name);
    p = strstr(jwk, pat);
    if (!p) return -1;
    p += strlen(pat);
    e = strchr(p, '"');
    if (!e) return -1;
    return lren_b64u_dec(p, (int)(e - p), out);
}

static int lren_ec_from_jwk(const char *jwk)
{
    unsigned char d[40], x[40], y[40], der[140], pem_b[220];
    static const unsigned char head[] = {0x30,0x77,0x02,0x01,0x01,0x04,0x20};
    static const unsigned char tail[] = {0xA0,0x0A,0x06,0x08,0x2A,0x86,0x48,0xCE,0x3D,0x03,0x01,0x07,0xA1,0x44,0x03,0x42,0x00,0x04};
    int o = 0, i;
    char pem[400];
    void *k;
    if (lren_jwk_field(jwk, "d", d) != 32 || lren_jwk_field(jwk, "x", x) != 32 || lren_jwk_field(jwk, "y", y) != 32) return -1;
    for (i = 0; i < 7; i++) der[o++] = head[i];
    for (i = 0; i < 32; i++) der[o++] = d[i];
    for (i = 0; i < 18; i++) der[o++] = tail[i];
    for (i = 0; i < 32; i++) der[o++] = x[i];
    for (i = 0; i < 32; i++) der[o++] = y[i];
    (void)pem_b;
    {
        char b[240];
        int n = lren_b64u(der, o, b), col = 0;
        strcpy(pem, "-----BEGIN EC PRIVATE KEY-----\n");
        for (i = 0; i < n; i++) {
            int len = (int)strlen(pem);
            pem[len] = b[i] == '-' ? '+' : (b[i] == '_' ? '/' : b[i]);
            pem[len + 1] = 0;
            if (++col == 64) { strcat(pem, "\n"); col = 0; }
        }
        while ((n + (col ? 0 : 0)) % 4 != 0) { strcat(pem, "="); n++; }
        strcat(pem, "\n-----END EC PRIVATE KEY-----\n");
    }
    k = lren_pem_key(pem, (int)strlen(pem));
    if (!k) return -1;
    lren_ec = k;
    return lren_ec_public();
}

static int lren_dpop(const char *out_param, const char *url, const char *method, const char *access_token)
{
    char hdr[300], htu[1200], htm[40], ath[80], tmp[1300];
    char *pl = lren_b1;
    unsigned char dg[40], raw[64];
    unsigned int dl[2];
    char jti[48];
    char *u;
    int i, a, b, c;
    if (lren_ec == NULL) {
        char *jwk = lr_eval_string("{dpop_jwk}");
        if (!(jwk[0] && jwk[0] != '{' && lren_ec_from_jwk(jwk) == 0)) {
            if (lren_ec_make() != 0) return -1;
        }
    }
    lre_arg("_lre_a1", url); lre_arg("_lre_a2", method); lre_arg("_lre_a3", access_token);
    u = lr_eval_string("{_lre_a1}");
    strncpy(tmp, u, sizeof(tmp) - 1); tmp[sizeof(tmp) - 1] = 0;
    for (i = 0; tmp[i]; i++) if (tmp[i] == '?' || tmp[i] == '#') { tmp[i] = 0; break; }
    if (lren_jstr(htu, sizeof(htu), tmp) < 0) return -1;
    strncpy(tmp, lr_eval_string("{_lre_a2}"), 30); tmp[30] = 0;
    for (i = 0; tmp[i]; i++) if (tmp[i] >= 'a' && tmp[i] <= 'z') tmp[i] = (char)(tmp[i] - 32);
    if (lren_jstr(htm, sizeof(htm), tmp) < 0) return -1;
    lren_hex_uuid(jti);
    ath[0] = 0;
    u = lr_eval_string("{_lre_a3}");
    if (u[0]) {
        dl[0] = 0; dl[1] = 0;
        if (!EVP_Digest(u, (unsigned int)strlen(u), dg, dl, EVP_sha256(), NULL)) return -1;
        strcpy(ath, ",\"ath\":\"");
        lren_b64u(dg, 32, ath + strlen(ath));
        strcat(ath, "\"");
    }
    sprintf(hdr, "{\"typ\":\"dpop+jwt\",\"alg\":\"ES256\",\"jwk\":{\"kty\":\"EC\",\"crv\":\"P-256\",\"x\":\"%s\",\"y\":\"%s\"}}", lren_ec_x, lren_ec_y);
    sprintf(pl, "{\"jti\":\"%s\",\"iat\":%ld,\"htu\":%s,\"htm\":%s%s}", jti, (long)time(NULL), htu, htm, ath);
    a = lren_b64u((const unsigned char *)hdr, (int)strlen(hdr), lren_b3);
    lren_b3[a] = '.';
    b = lren_b64u((const unsigned char *)pl, (int)strlen(pl), lren_b3 + a + 1);
    if (lren_sign_es256(lren_b3, raw) != 0) return -1;
    lren_b3[a + 1 + b] = '.';
    c = lren_b64u(raw, 64, lren_b3 + a + b + 2);
    (void)c;
    lr_save_string(lren_b3, out_param);
    return 0;
}
`,
    npkce: String.raw`/* ---- PKCE ---- */
static int lren_pkce(void)
{
    const char *chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    unsigned char r[43], dg[40];
    char ver[48], ch[64];
    unsigned int dl[2];
    int i;
    if (!RAND_bytes(r, 43)) return -1;
    for (i = 0; i < 43; i++) ver[i] = chars[r[i] % 66];
    ver[43] = 0;
    dl[0] = 0; dl[1] = 0;
    if (!EVP_Digest(ver, 43, dg, dl, EVP_sha256(), NULL)) return -1;
    lren_b64u(dg, 32, ch);
    lr_save_string(ver, "pkce_verifier");
    lr_save_string(ch, "pkce_challenge");
    return 0;
}
`,
    nexpiry: String.raw`/* ---- JWT lifetime from the response (expires_in) ---- */
static int lren_jwt_expiry(void)
{
    char *v;
    long s;
    v = lr_eval_string("{_jwt_expires_in}");
    if (v[0] < '1' || v[0] > '9') return 0;
    s = atol(v);
    if (s > 540) s = 540;
    {
        char *c = lr_eval_string("{_jwt_expires_at}");
        double at = (c[0] == '{' || c[0] == 0) ? 0.0 : atof(c);
        if (at > 0.0 && at <= lren_now_ms() + (double)s * 1000.0) return 0;    /* only ever earlier */
    }
    lren_set_expiry(s);
    return 0;
}
`,
    dnote: String.raw`static int lre_native_warned = 0;
static void lre_native_note(const char *what)
{
    if (lre_native_warned) return;
    lre_native_warned = 1;
    lr_log_message("lre: %s through the native library failed; using the built-in JavaScript path from now on for this Vuser", what);
}
`,
    d_ensure: String.raw`static int lre_ensure(int need_key) { return lrejs_ensure(need_key); }
`,
    d_dpop: String.raw`static int lre_dpop(const char *out_param, const char *url, const char *method, const char *access_token)
{
    if (lren_ready()) {
        if (lren_dpop(out_param, url, method, access_token) == 0) return 0;
        lre_native_note("a DPoP proof"); lren_state = -1;
    }
    return lrejs_dpop(out_param, url, method, access_token);
}
`,
    d_jwt: String.raw`static int lre_jwt(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (lren_ready()) {
        if (lren_jwt(out_param, client_id, aud, scope, kid, key_param, 0) == 0) return 0;
        lre_native_note("a JWT"); lren_state = -1;
    }
    return lrejs_jwt(out_param, client_id, aud, scope, kid, key_param);
}
`,
    d_jwt_every: String.raw`static int lre_jwt_every_call(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (lren_ready()) {
        if (lren_jwt(out_param, client_id, aud, scope, kid, key_param, 1) == 0) return 0;
        lre_native_note("a JWT"); lren_state = -1;
    }
    return lrejs_jwt_every_call(out_param, client_id, aud, scope, kid, key_param);
}
`,
    d_claims_text: String.raw`/* the JavaScript claims path for claims that were already taken from the builder (used after a native failure) */
static int lrejs_jwt_claims_from_text(const char *out_param, const char *kid, const char *key_param, int every)
{
    if (lrejs_ensure(0) != 0) return -1;
    lr_save_string(lr_eval_string("{_lre_claims_again}"), "_lre_claims");
    lre_arg("_lre_a4", kid);
    lre_ref("_lre_key", key_param);
    lr_save_string(out_param, "_lre_outname");
    lr_save_string("", "_lre_out");
    if (every)
        web_js_run("Code=createJWTFromMap(LR.getParam('_lre_claims'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')));", "ResultParam=_lre_out", LAST);
    else
        web_js_run("Code=refreshJWTFromMap(LR.getParam('_lre_claims'), LR.getParam('_lre_a4'), LR.getParam(LR.getParam('_lre_key')), LR.getParam('_lre_outname'));", "ResultParam=_lre_out", LAST);
    return lre_take("a JWT", out_param);
}
`,
    d_jwt_claims: String.raw`static int lre_jwt_claims(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    if (lren_ready()) {
        json = lre_claims_take();
        if (json == NULL) { lr_error_message("lre: the claims for %s do not fit", out_param); return -1; }
        if (lren_jwt_claims(out_param, kid, key_param, json, 0) == 0) return 0;
        lre_native_note("a JWT"); lren_state = -1;
        lr_save_string(json, "_lre_claims_again");
        return lrejs_jwt_claims_from_text(out_param, kid, key_param, 0);
    }
    return lrejs_jwt_claims(out_param, kid, key_param);
}
`,
    d_jwt_claims_every: String.raw`static int lre_jwt_claims_every_call(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    if (lren_ready()) {
        json = lre_claims_take();
        if (json == NULL) { lr_error_message("lre: the claims for %s do not fit", out_param); return -1; }
        if (lren_jwt_claims(out_param, kid, key_param, json, 1) == 0) return 0;
        lre_native_note("a JWT"); lren_state = -1;
        lr_save_string(json, "_lre_claims_again");
        return lrejs_jwt_claims_from_text(out_param, kid, key_param, 1);
    }
    return lrejs_jwt_claims_every_call(out_param, kid, key_param);
}
`,
    d_pkce: String.raw`static int lre_pkce(void)
{
    if (lren_ready()) {
        if (lren_pkce() == 0) return 0;
        lre_native_note("the PKCE values"); lren_state = -1;
    }
    return lrejs_pkce();
}
`,
    d_expiry: String.raw`static int lre_jwt_expiry(void)
{
    if (lren_ready()) return lren_jwt_expiry();
    return lrejs_jwt_expiry();
}
`,
  };

  // Which native parts and dispatchers each public helper needs (besides the built-in parts it already needs), and the order they are written in.
  var LRE_NATIVE_NEEDS = {
    lre_ensure: ['d_ensure'],
    lre_dpop: ['dnote', 'ncore', 'nec', 'd_dpop'],
    lre_jwt: ['dnote', 'ncore', 'ntime', 'nrsa', 'njwt', 'd_jwt'],
    lre_jwt_every_call: ['dnote', 'ncore', 'ntime', 'nrsa', 'njwt', 'd_jwt_every'],
    lre_jwt_claims: ['dnote', 'ncore', 'ntime', 'nrsa', 'nclaims', 'd_claims_text', 'd_jwt_claims'],
    lre_jwt_claims_every_call: ['dnote', 'ncore', 'ntime', 'nrsa', 'nclaims', 'd_claims_text', 'd_jwt_claims_every'],
    lre_pkce: ['dnote', 'ncore', 'npkce', 'd_pkce'],
    lre_jwt_expiry: ['dnote', 'ncore', 'ntime', 'nexpiry', 'd_expiry']
  };
  var LRE_NATIVE_ORDER = ['ncore', 'ntime', 'nrsa', 'njwt', 'nclaims', 'nec', 'npkce', 'nexpiry', 'dnote', 'd_ensure', 'd_dpop', 'd_jwt', 'd_jwt_every',
    'd_claims_text', 'd_jwt_claims', 'd_jwt_claims_every', 'd_pkce', 'd_expiry'];
  // the built-in signing helpers keep their code under the lrejs_ names when the native engine is on; the public lre_ names are the dispatchers
  var LRE_JS_RENAMED = ['lre_ensure', 'lre_dpop', 'lre_jwt_every_call', 'lre_jwt_claims_every_call', 'lre_jwt_claims', 'lre_jwt_expiry', 'lre_jwt', 'lre_pkce'];
  function lreRenameJs(text) {
    LRE_JS_RENAMED.forEach(function (n) { text = text.replace(new RegExp('\\b' + n + '\\b', 'g'), n.replace('lre_', 'lrejs_')); });
    return text.replace('then one of the two lrejs_jwt_claims*', 'then one of the two lre_jwt_claims*');
  }
  var LRE_HEAD_AUTO = '/* lre_ helpers: JWT (PS256), DPoP and PKCE (guide: LRE-HELPERS-GUIDE).\n' +
    '   They sign with the OpenSSL library the product already installs, loaded once for the Vuser, and fall back to the built-in\n' +
    '   JavaScript path (lre-utils.js) by themselves when it cannot be used. They return 0 or -1 after one lr_error_message that never\n' +
    '   holds a key, token or proof. {name} in an argument is a parameter; a key is passed by the name of its parameter. The primary JWT\n' +
    '   is renewed by _jwt_expires_at (before its exp). */\n';

  // ── native only (option engine: 'native') ──────────────────────────────────────────────────────────────────
  //
  // The same native signing, with nothing of the built-in path: no lrejs_* code, and the script's files do not include lre-utils.dat.
  // When the OpenSSL library cannot be loaded the helper writes ONE clear error line (per Vuser) and returns -1.
  var LRE_ONLY_PARTS = {
    obase: String.raw`/* keep the value of a {param} text in the parameter name */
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
`,
    oneed: String.raw`static int lre_need_warned = 0;
/* 1 when the OpenSSL library is usable; else one error line for this Vuser and 0 */
static int lre_need(void)
{
    if (lren_ready()) return 1;
    if (!lre_need_warned) {
        lre_need_warned = 1;
        lr_error_message("lre: the OpenSSL library (libcrypto-3) could not be loaded on this machine, so JWT, DPoP and PKCE cannot be signed. Use a machine that has it, or write this script with the Built-in signing choice");
    }
    return 0;
}

static int lre_fail(const char *what, const char *out_param)
{
    lr_error_message("lre: %s could not be made for %s through the OpenSSL library", what, out_param);
    return -1;
}
`,
    o_key_file: String.raw`/* ---- a signing key from a PEM file of the script, with or without a password ---- */
void *BIO_new_file(const char *filename, const char *mode);

static char lre_key_names[4][64];      /* the parameter of each key read */
static char lre_key_files[4][260];     /* the file it was read from */

/* "{name}" gives the value of the parameter; any other text is used exactly as written (a backslash stays) */
static int lre_plain(const char *text, char *out, int cap)
{
    int n;
    n = (int)strlen(text);
    if (n > 2 && text[0] == '{' && text[n - 1] == '}') text = lr_eval_string((char *)text);
    if ((int)strlen(text) >= cap) return -1;
    strcpy(out, text);
    return 0;
}

/* Reads the key once for the Vuser. Afterwards pass key_param to lre_jwt / lre_jwt_claims. The key never goes into a parameter. */
static int lre_key_file(const char *key_param, const char *file, const char *password)
{
    char name[64], path[260], pass[256], mark[24];
    void *bio, *key;
    int i, slot = -1;
    if (!lre_need()) return -1;
    lre_ref("_lre_key", key_param);
    if (strlen(lr_eval_string("{_lre_key}")) >= sizeof(name) || lre_plain(file, path, sizeof(path)) != 0 ||
        lre_plain(password ? password : "", pass, sizeof(pass)) != 0) {
        lr_error_message("lre: the parameter name, file name or password given to lre_key_file is too long");
        return -1;
    }
    strcpy(name, lr_eval_string("{_lre_key}"));
    for (i = 0; i < 4; i++) {
        if (strcmp(lre_key_names[i], name) == 0) { slot = i; break; }
        if (slot < 0 && lre_key_names[i][0] == 0) slot = i;
    }
    if (slot < 0) {
        lr_error_message("lre: %s was not read: four key files are already in use", path);
        return -1;
    }
    if (lren_file_keys[slot] == NULL || strcmp(lre_key_files[slot], path) != 0) {
        bio = BIO_new_file(path, "rb");
        if (!bio) {
            lr_error_message("lre: the key file %s could not be opened (add it to the script's extra files)", path);
            return -1;
        }
        /* an empty text, never NULL: without it the library would ask for the password on the console */
        key = PEM_read_bio_PrivateKey(bio, NULL, NULL, (void *)pass);
        BIO_free(bio);
        memset(pass, 0, sizeof(pass));
        if (!key) {
            lr_error_message("lre: the key file %s could not be read (wrong password, or not a PEM private key)", path);
            return -1;
        }
        if (lren_file_keys[slot]) EVP_PKEY_free(lren_file_keys[slot]);
        lren_file_keys[slot] = key;
        strcpy(lre_key_names[slot], name);
        strcpy(lre_key_files[slot], path);
    }
    sprintf(mark, "lre-key-file:%d", slot);
    lr_save_string(mark, name);
    return 0;
}
`,
    o_token: String.raw`/* ---- access token: lre_token_needed() before your token request, lre_token_save() after it ---- */
static int lre_token_needed(void)
{
    char *v;
    long at, life, early;
    v = lr_eval_string("{_lre_token_at}");
    at = v[0] == '{' ? 0 : atol(v);
    v = lr_eval_string("{_lre_token_life}");
    life = v[0] == '{' ? 0 : atol(v);
    early = life > 120 ? 60 : life / 2;
    if (at != 0 && (long)time(NULL) - at < life - early) return 0;
    lr_save_string("", "access_token");
    lr_save_string("", "_lre_token_expires_in");
    web_reg_save_param_json("ParamName=access_token", "QueryString=$.access_token", "NotFound=Warning", LAST);
    web_reg_save_param_json("ParamName=_lre_token_expires_in", "QueryString=$.expires_in", "NotFound=Warning", LAST);
    return 1;
}

static int lre_token_save(void)
{
    char *v;
    long life;
    v = lr_eval_string("{access_token}");
    if (web_get_int_property(HTTP_INFO_RETURN_CODE) != 200 || v[0] == 0 || v[0] == '{') {
        lr_save_string("0", "_lre_token_at");
        lr_error_message("lre: the token request gave no access token");
        return -1;
    }
    life = atol(lr_eval_string("{_lre_token_expires_in}"));
    if (life <= 0) life = 600;
    lr_param_sprintf("_lre_token_life", "%ld", life);
    lr_param_sprintf("_lre_token_at", "%ld", (long)time(NULL));
    return 0;
}
`,
    o_ensure: String.raw`static int lre_ensure(int need_key) { return lre_need() ? 0 : -1; }
`,
    o_dpop: String.raw`static int lre_dpop(const char *out_param, const char *url, const char *method, const char *access_token)
{
    if (!lre_need()) return -1;
    if (lren_dpop(out_param, url, method, access_token) == 0) return 0;
    return lre_fail("a DPoP proof", out_param);
}
`,
    o_jwt: String.raw`static int lre_jwt(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (!lre_need()) return -1;
    if (lren_jwt(out_param, client_id, aud, scope, kid, key_param, 0) == 0) return 0;
    return lre_fail("a JWT", out_param);
}
`,
    o_jwt_every: String.raw`static int lre_jwt_every_call(const char *out_param, const char *client_id, const char *aud, const char *scope, const char *kid, const char *key_param)
{
    if (!lre_need()) return -1;
    if (lren_jwt(out_param, client_id, aud, scope, kid, key_param, 1) == 0) return 0;
    return lre_fail("a JWT", out_param);
}
`,
    o_jwt_claims: String.raw`static int lre_jwt_claims(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    json = lre_claims_take();
    if (json == NULL) { lr_error_message("lre: the claims for %s do not fit", out_param); return -1; }
    if (!lre_need()) return -1;
    if (lren_jwt_claims(out_param, kid, key_param, json, 0) == 0) return 0;
    return lre_fail("a JWT", out_param);
}
`,
    o_jwt_claims_every: String.raw`static int lre_jwt_claims_every_call(const char *out_param, const char *kid, const char *key_param)
{
    char *json;
    json = lre_claims_take();
    if (json == NULL) { lr_error_message("lre: the claims for %s do not fit", out_param); return -1; }
    if (!lre_need()) return -1;
    if (lren_jwt_claims(out_param, kid, key_param, json, 1) == 0) return 0;
    return lre_fail("a JWT", out_param);
}
`,
    o_pkce: String.raw`static int lre_pkce(void)
{
    if (!lre_need()) return -1;
    if (lren_pkce() == 0) return 0;
    lr_error_message("lre: the PKCE values could not be made through the OpenSSL library");
    return -1;
}
`,
    o_expiry: String.raw`static int lre_jwt_expiry(void)
{
    if (!lre_need()) return -1;
    return lren_jwt_expiry();
}
`
  };
  var LRE_ONLY_NEEDS = {
    lre_ensure: ['o_ensure'],
    lre_dpop: ['ncore', 'nec', 'o_dpop'],
    lre_jwt: ['ncore', 'ntime', 'nrsa', 'njwt', 'o_jwt'],
    lre_jwt_every_call: ['ncore', 'ntime', 'nrsa', 'njwt', 'o_jwt_every'],
    lre_jwt_claims: ['ncore', 'ntime', 'nrsa', 'nclaims', 'o_jwt_claims'],
    lre_jwt_claims_every_call: ['ncore', 'ntime', 'nrsa', 'nclaims', 'o_jwt_claims_every'],
    lre_pkce: ['ncore', 'npkce', 'o_pkce'],
    lre_jwt_expiry: ['ncore', 'ntime', 'nexpiry', 'o_expiry'],
    lre_key_file: ['ncore', 'nrsa', 'o_key_file'],
    lre_token_needed: ['ncore', 'o_token'],
    lre_token_save: ['ncore', 'o_token']
  };
  var LRE_ONLY_ORDER = ['ncore', 'ntime', 'nrsa', 'njwt', 'nclaims', 'nec', 'npkce', 'nexpiry', 'oneed', 'o_key_file', 'o_ensure', 'o_dpop', 'o_jwt', 'o_jwt_every',
    'o_jwt_claims', 'o_jwt_claims_every', 'o_pkce', 'o_expiry', 'o_token'];
  var LRE_HEAD_ONLY = '/* lre_ helpers: JWT (PS256), DPoP and PKCE (guide: LRE-HELPERS-GUIDE).\n' +
    '   They sign with the OpenSSL library the product already installs (libcrypto-3), loaded once for the Vuser. Nothing else is needed.\n' +
    '   They return 0 or -1 after one lr_error_message that never holds a key, token or proof. {name} in an argument\n' +
    '   is a parameter; a key is passed by the name of its parameter. The primary JWT is renewed by _jwt_expires_at (before its exp). */\n';
  function lreOnlyText(used) {
    var want = {}, text = LRE_ONLY_PARTS.obase + '\n', claims = '', i;
    used.forEach(function (n) { (LRE_ONLY_NEEDS[n] || []).forEach(function (k) { want[k] = true; }); });
    // the claim builders (lre_claim_*, lre_claims_take) are plain C: the same text as the built-in helper file
    if (used.some(function (n) { return /^lre_(claim_|jwt_claims)/.test(n); })) {
      for (i = 0; i < LRE_PARTS.length; i++) if (LRE_PARTS[i][0] === 'claims') claims = LRE_PARTS[i][2];
    }
    if (want.o_key_file || want.o_dpop || want.o_jwt || want.o_jwt_every || want.o_jwt_claims || want.o_jwt_claims_every || want.o_pkce || want.o_expiry) want.oneed = true;
    text += claims ? claims + '\n' : '';
    LRE_ONLY_ORDER.forEach(function (k) {
      if (!want[k]) return;
      text += (LRE_NATIVE_PARTS[k] !== undefined ? LRE_NATIVE_PARTS[k].replace('; the built-in JavaScript path (lrejs_*) is the fallback', '') : LRE_ONLY_PARTS[k]) + '\n';
    });
    return text;
  }

  /** lre_helpers.h with every function (native signing): what a native script gets, and the download for scripts written by hand. */
  function lreFullHelpers() {
    return '#ifndef _LRE_HELPERS_H\n#define _LRE_HELPERS_H\n\n' + LRE_HEAD_ONLY + '\n' + lreOnlyText(Object.keys(LRE_NAMES)) + '#endif\n';
  }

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
  exports.LRE_NATIVE_PARTS  = LRE_NATIVE_PARTS;
  exports.lreUsed           = lreUsed;
  exports.lreHelpersFor     = lreHelpersFor;
  exports.lreFullHelpers    = lreFullHelpers;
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
