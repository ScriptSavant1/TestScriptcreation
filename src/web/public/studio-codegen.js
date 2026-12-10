// VuGen Script Studio — Code Generators
// Split from VuGen-Script-Studio-app.js — Phase 4B
// Contains: utility helpers, extractor emitters, HAR filter,
//            genMainJS, genActionC, USR file generators, auth detection.
// Dependencies: VuGen-Script-Studio-constants.js (S state),
//               VuGen-Script-Studio-correlation.js, shared/vugen-codegen.js
// ═══════════════════════════════════════════════════════════════════════════
// UTILITY: escape for JS strings, template literals
// ═══════════════════════════════════════════════════════════════════════════
function escJs(s) {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}
function escTpl(s) {
  return String(s).replace(/`/g, "\\`").replace(/\$\{/g, "\\${");
}
// DevWeb: a URL with Studio's substitution markers -> the inside of a template literal
function _mjUrlTpl(s) {
  return escTpl(s)
    .replace(/\x00DYNSTART_([^]+?)\x00DYNEND/g, "${load.global.$1}")
    .replace(/\x00DYNRND_([^]+?)\x00DYNEND/g, (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`)
    .replace(/\x00PARAM_([^]+?)\x00PARAMEND/g, "${load.params.$1}")
    .replace(/\x00SRVHOST_([^\x00]+)\x00/g, "${$1}");
}

// A page the browser opened (navigation or form post), as opposed to a call made by the page's JavaScript
function _isNavigation(e) {
  const rt = (e._resourceType || "").toLowerCase();
  if (rt) return rt === "document";
  const mode = (e.hdrsMap || {})["sec-fetch-mode"];
  if (mode) return mode === "navigate";
  return /^(text\/html|application\/xhtml)/i.test(e.ct || "");
}

// A VuGen URL with {Param} parts as a JavaScript expression for web_js_run: "https://{Api_Server}/a/{Id}" ->
// 'https://' + LR.getParam('Api_Server') + '/a/' + LR.getParam('Id')
function _cUrlToJs(cUrl) {
  const parts = String(cUrl).split(/\{([A-Za-z_][A-Za-z0-9_]*)\}/);
  const js = [];
  parts.forEach((p, i) => {
    if (i % 2) js.push(`LR.getParam('${p}')`);
    else if (p) js.push(`'${p.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
  });
  return js.join(" + ") || "''";
}

// Split an escaped C string into chunks of about `size` characters, never inside an escape sequence
// (\" \\ \n \xHH …) — a chunk ending in the first half of "\\" made the next quote part of the string (BUG-091).
function _cChunks(s, size) {
  const out = [];
  let cur = "", i = 0;
  while (i < s.length) {
    let len = 1;
    if (s[i] === "\\") len = s[i + 1] === "x" ? 4 : 2;
    if (cur.length + len > size && cur.length) { out.push(cur); cur = ""; }
    cur += s.substr(i, len);
    i += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

// Server parameters (shared/host-params.js, same as the Recorder): every server of the script gets one parameter named
// by its role (App_Server, Api_Server …), set once per Vuser — VuGen: set_server() in vuser_init; DevWeb: a const in
// main.js — and used in every URL, header and body that carries it. S.hostParams = { main, keys, map: {host: name} }.
function _stPlanHosts(entries) {
  S.hostParams = HostParams.plan(
    entries || [],
    (e) => !e.filtered && !e.isMarker && shouldIncludeEntry(e, S.bgDecisions),
    S.hostNames || {},
    [S.dpopTokenVar || "AccessToken"].concat((S.correlations || []).map((c) => c.name), (S.params || []).map((p) => p.csvKey)),
  );
  S.serverHost = S.hostParams.main ? { host: S.hostParams.main } : null;
  return S.hostParams.map;
}

// Replace each server that follows a scheme with a placeholder, in the three forms recordings carry: https://host,
// https:\/\/host (JSON with escaped slashes) and https%3A%2F%2Fhost (redirect_uri=…). A longer name goes first, so
// "api.shop.com" is never half-replaced by "shop.com". Compiled patterns are kept per map (one map per script).
const _subHostsCache = new WeakMap();
// The script ID in transaction names (SC01_01_LOGIN): a recording made with Start recording and a script ID
// carries it (log._perfx_scriptId, CDP Recorder 0.2.3); any other recording keeps SC01, as before.
function _scId() {
  const id = S.har1 && S.har1.log && S.har1.log._perfx_scriptId;
  return /^[A-Z][A-Z0-9]{0,11}$/.test(id || "") ? id : "SC01";
}

function _subHostsRules(hostVarMap) {
  let rules = _subHostsCache.get(hostVarMap);
  if (rules) return rules;
  const end = "(?![A-Za-z0-9_\\-]|\\.[A-Za-z0-9])";
  rules = Object.entries(hostVarMap)
    .filter(([h]) => h)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([_h, _v]) => {
      const esc = _h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return {
        h: _h.toLowerCase().split(":")[0],
        plain: new RegExp("(https?:(?://|\\\\/\\\\/))" + esc + "(:[0-9]+)?" + end, "gi"),
        enc: new RegExp("(https?%3A%2F%2F)" + esc.replace(/:/g, "%3A") + end, "gi"),
        v: _v,
      };
    });
  _subHostsCache.set(hostVarMap, rules);
  return rules;
}
function _subHosts(val, hostVarMap) {
  let r = val, ch = false;
  if (!r) return { text: r, changed: false };
  const low = String(r).toLowerCase();
  for (const x of _subHostsRules(hostVarMap)) {
    if (low.indexOf(x.h) < 0) continue;   // quick skip: this server is not in the text
    const n = r.replace(x.plain, "$1\x00HDRH_" + x.v + "\x00$2").replace(x.enc, "$1\x00HDRH_" + x.v + "\x00");
    if (n !== r) { ch = true; r = n; }
  }
  return { text: r, changed: ch };
}
// DevWeb value: a "string", or a `template` with ${Server} where a server was replaced
function subHdrValMj(val, hostVarMap) {
  const s = _subHosts(val, hostVarMap);
  if (!s.changed) return '"' + escJs(val) + '"';
  return "`" + escTpl(s.text).replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}") + "`";
}
// Raw text with \x00HDRH_Name\x00 placeholders (DevWeb bodies are emitted by the caller)
function subRawMj(text, hostVarMap) {
  return _subHosts(text, hostVarMap);
}
// Web HTTP/HTML (C): {Server} parameter notation
function subHdrValC(val, hostVarMap) {
  return _subHosts(val, hostVarMap).text.replace(/\x00HDRH_([^\x00]+)\x00/g, "{$1}");
}
function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function shouldIncludeEntry(entry, bgDecisions) {
  const cls = entry._perfx_class;
  if (!cls || cls === 'action' || cls === 'unknown') return true;
  if (cls === 'once') return false;
  if (cls === 'periodic') {
    const decision = bgDecisions?.get(entry._normalizedUrl) ?? 'exclude';
    return decision === 'all';
  }
  return true;
}
function getSetupEntries(entries, bgDecisions) {
  return entries.filter(e => {
    if (e.filtered || e.isMarker) return false;
    if (e._perfx_class === 'once') return true;
    if (e._perfx_class === 'periodic') {
      return (bgDecisions?.get(e._normalizedUrl) ?? 'exclude') === 'once';
    }
    return false;
  });
}
function fmtSize(b) {
  if (!b || b <= 0) return "-";
  if (b < 1024) return b + "B";
  if (b < 1048576) return (b / 1024).toFixed(1) + "KB";
  return (b / 1048576).toFixed(1) + "MB";
}
// Returns the JSON-string-escaped form of a value (e.g. {"a":"b"} → {\"a\":\"b\"})
// without the outer quotes. Returns null when not needed (no " or \ in value).
// Used to detect values that appear as JSON string values embedded inside a larger JSON body.
function _jsonStrEscVariant(val) {
  if (!val || typeof val !== 'string') return null;
  if (!val.includes('"') && !val.includes('\\')) return null;
  return JSON.stringify(val).slice(1, -1);
}

// Returns the C-string-escaped form used in VuGen Body= after rawBodyText is C-escaped.
// The VuGen body goes through: replace(\ → \\) then replace(" → \"). To find a value
// that was originally a JSON-string value (i.e. had \" in the raw body), we apply the
// same two transforms to the JSON-escaped variant of rawVal.
function _cEscJsonVariant(rawVal) {
  const jv = _jsonStrEscVariant(rawVal);
  if (!jv) return null;
  return jv.split('\\').join('\\\\').split('"').join('\\"');
}

// Returns true if body text requires BodyBinary= (non-printable chars outside \t \n \r range)
function needsBinary(text) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 126) return true;
    if (c < 32 && c !== 9 && c !== 10 && c !== 13) return true;
  }
  return false;
}
// Replace the FIRST occurrence of `key` (at any nesting depth) that holds an Array
// with `sentinel`, mutating `obj` in-place. Returns true if replaced.
// Depth-limited to guard against deeply nested / circular structures.
function _deepReplaceArrayKey(obj, key, sentinel, _depth) {
  _depth = _depth || 0;
  if (_depth > 12 || !obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) {
    for (let _i = 0; _i < obj.length; _i++) {
      if (_deepReplaceArrayKey(obj[_i], key, sentinel, _depth + 1)) return true;
    }
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(obj, key) && Array.isArray(obj[key])) {
    obj[key] = sentinel;
    return true;
  }
  for (const k of Object.keys(obj)) {
    if (_deepReplaceArrayKey(obj[k], key, sentinel, _depth + 1)) return true;
  }
  return false;
}

// Escape body for BodyBinary= — encodes as C string safe for VuGen's attribute parser.
// Non-ASCII chars are emitted as UTF-8 bytes using \xHH sequences.
function escBodyBinary(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34)
      out += '\\"'; // " → \"
    else if (c === 92)
      out += "\\\\"; // \ → \\
    else if (c === 9)
      out += "\\t"; // tab
    else if (c === 10)
      out += "\\n"; // LF
    else if (c === 13)
      out += "\\r"; // CR
    else if (c < 32)
      out += "\\x" + c.toString(16).padStart(2, "0").toUpperCase(); // other ctrl
    else if (c < 127)
      out += text[i]; // printable ASCII
    else if (c < 0x800) {
      // 2-byte UTF-8 (U+0080..U+07FF)
      out +=
        "\\x" +
        (0xc0 | (c >> 6)).toString(16).toUpperCase().padStart(2, "0");
      out +=
        "\\x" +
        (0x80 | (c & 0x3f)).toString(16).toUpperCase().padStart(2, "0");
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      // surrogate pair → 4-byte UTF-8
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        const cp = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
        out +=
          "\\x" +
          (0xf0 | (cp >> 18)).toString(16).toUpperCase().padStart(2, "0");
        out +=
          "\\x" +
          (0x80 | ((cp >> 12) & 0x3f))
            .toString(16)
            .toUpperCase()
            .padStart(2, "0");
        out +=
          "\\x" +
          (0x80 | ((cp >> 6) & 0x3f))
            .toString(16)
            .toUpperCase()
            .padStart(2, "0");
        out +=
          "\\x" +
          (0x80 | (cp & 0x3f))
            .toString(16)
            .toUpperCase()
            .padStart(2, "0");
        i++; // consume low surrogate
      }
    } else {
      // 3-byte UTF-8 (U+0800..U+FFFF)
      out +=
        "\\x" +
        (0xe0 | (c >> 12)).toString(16).toUpperCase().padStart(2, "0");
      out +=
        "\\x" +
        (0x80 | ((c >> 6) & 0x3f))
          .toString(16)
          .toUpperCase()
          .padStart(2, "0");
      out +=
        "\\x" +
        (0x80 | (c & 0x3f)).toString(16).toUpperCase().padStart(2, "0");
    }
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// EXTRACTOR CODE GENERATORS
// ═══════════════════════════════════════════════════════════════════════════
// DevWeb (and VuGen) have a built-in cookie jar that automatically stores
// Set-Cookie values and sends them in subsequent Cookie headers.  A correlation
// whose ONLY usages are in Cookie request headers therefore needs zero code —
// the runtime handles it end-to-end.
//
// Suppression is based purely on usage locations, NOT extractorType.
// In 2-HAR diff mode a cookie value may be sourced from a JSON body
// (extractorType "boundary"/"jsonpath") yet still only appear in Cookie
// request headers — extractorType is irrelevant; all that matters is that
// no usage requires a script-level substitution.
//
// Exception: if any usage is "url_path" (;jsessionid=xxx) or "header" or
// "body_*", the value IS referenced in the generated code — keep the corr.
function isSuppressibleCookieCorr(c) {
  if (!c.usages || c.usages.length === 0) return false;
  return c.usages.every((u) => u.location === "cookie");
}
// A value the script makes itself, with no extractor: "generate" (a header token made fresh per request) and "uuid"
// (BUG-151: a value made in the browser, generated by the script)
function _noExtractor(c) {
  return c.extractorType === "generate" || c.extractorType === "uuid" || c.extractorType === "jwt";
}
// A JWT the script signs itself (the editor's "Sign a JWT", VuGen Web HTTP/HTML only): the browser made the value.
function _signsJwt() {
  return (S.correlations || []).some((c) => c.extractorType === "jwt");
}
// The lines that sign each "jwt" correlation once, before the first written request at or after its first use (the same
// place rule as _uuidSets): the claims (lre_claim_*), then lre_jwt_claims. The helper keeps the token and signs it again
// shortly before it expires (everyCall: signed on each call). cfg = {claims, kid, key, everyCall} — shared/vugen-codegen.js.
function _jwtSets(correlations, idx, ind, done) {
  let s = "";
  for (const c of correlations) {
    if (c.extractorType !== "jwt" || done.has(c)) continue;
    if (!(c.usages || []).some((u) => u.reqIdx <= idx)) continue;
    done.add(c);
    const cfg = c.extractorConfig || {};
    const calls = VugenCodegen.lreClaimsCalls(cfg.claims || [], c.name, cfg.kid || "", cfg.key || "signing_key", !!cfg.everyCall, ind);
    if (calls === null) { s += `${ind}/* ${c.name}: not signed here: a claim has a backslash, which a helper argument cannot carry */
`; continue; }
    s += `${ind}// ${c.name}: a JWT the script signs (the recording had one made in the browser)
` + calls;
  }
  return s;
}
// The key files the signing reads, once per Vuser in vuser_init: lre_key_file(parameter, file, password)
function _jwtKeyFiles() {
  const seen = new Set();
  let s = "";
  for (const c of S.correlations || []) {
    if (c.extractorType !== "jwt") continue;
    const cfg = c.extractorConfig || {};
    if (!cfg.keyFile || seen.has(cfg.key)) continue;
    seen.add(cfg.key);
    s += `\tif (lre_key_file("${escJs(cfg.key)}", "${escJs(cfg.keyFile)}", ${cfg.keyPassword ? 'lr_get_attrib_string("signing_key_password")' : '""'}) != 0) {\n\t\tlr_exit(LR_EXIT_VUSER, LR_FAIL);\n\t}\n`;
  }
  return s ? "\t// Signing key file(s): add them to the script's Extra Files (the key's password, if any: Runtime Settings > Additional attributes > signing_key_password)\n" + s + "\n" : "";
}
// The new UUIDs to set before the request at idx: each "uuid" correlation once, before the first written request at or
// after its first use (a use on a request that is not written — a followed redirect, a left-out one — moves it to the
// next one). One correlation per recorded value: a value the recording renewed is renewed at the same places, one it
// kept is made once per iteration. done = the correlations set already (one Set per script).
function _uuidSets(correlations, idx, fmt, ind, done) {
  let s = "";
  for (const c of correlations) {
    if (c.extractorType !== "uuid" || done.has(c)) continue;
    if (!(c.usages || []).some((u) => u.reqIdx <= idx)) continue;
    done.add(c);
    s += fmt === "vugen" ? `${ind}perfx_uuid("${c.name}");\n` : `${ind}load.global.${c.name} = load.utils.uuid();\n`;
  }
  return s;
}
// VuGen C: random values the script makes ("uuid" and "generate" correlations). rand() gives 15 bits, so each 16-bit
// group is two calls mixed; seeded once per Vuser (its time and Vuser id), so two Vusers do not make the same values.
// perfx_uuid = a version 4 UUID in a parameter; perfx_r32 = 32 random bits (the "generate" hex tokens).
const PERFX_RAND_C =
  "/* Random values the script makes (new UUIDs, tokens): seeded once per Vuser */\n" +
  "int perfx_r16()\n{\n" +
  "\tstatic int seeded = 0;\n\tint id, scid;\n\tchar *group;\n" +
  "\tif (!seeded) {\n\t\tlr_whoami(&id, &group, &scid);\n\t\tsrand((unsigned int)time(0) ^ (unsigned int)(id * 7919));\n\t\tseeded = 1;\n\t}\n" +
  "\treturn ((rand() << 8) ^ rand()) & 0xffff;\n}\n\n" +
  "unsigned int perfx_r32()\n{\n\treturn ((unsigned int)perfx_r16() << 16) | (unsigned int)perfx_r16();\n}\n\n" +
  "void perfx_uuid(char *name)\n{\n" +
  "\tlr_param_sprintf(name, \"%04x%04x-%04x-4%03x-%04x-%04x%04x%04x\",\n" +
  "\t\tperfx_r16(), perfx_r16(), perfx_r16(), perfx_r16() & 0x0fff,\n" +
  "\t\t(perfx_r16() & 0x3fff) | 0x8000, perfx_r16(), perfx_r16(), perfx_r16());\n}\n\n";
// A value in the query of an address in a header, from what the tools store: the parameter name, escaped for a
// regexp; null for anything else. "code=" alone also finds "auth_code=", and the parameters may not stay in this order.
function headerQueryParam(cfg) {
  const lb = cfg.lb || "";
  if (!/^[\r\n]*$/.test(cfg.rb || "") && cfg.rb !== "&") return null;
  const m = (lb.length < 30 && /^([^\s:/?&=]+)=$/.exec(lb)) || /^location: [^\r\n]*[?&]([^?&=]+)=$/i.exec(lb);
  return m ? m[1].replace(/[.*+?^$()[\]{}|\\]/g, "\\$&") : null;
}

// DevWeb reads each response header on its own as "Name: value", with no line ending, so \r\n (VuGen's right
// boundary, kept in the config) never matches: an empty right boundary reads to the end of the header. It also sorts
// the query of a Location it follows, so a query value may have no "&" after it, or another parameter: read by regexp.
// A relative Location reaches the extractor as a full address, so "Location: /path/" becomes "/path/".
function devwebHeaderExtractorDecl(name, cfg) {
  const lb = cfg.lb || "", toEnd = /^[\r\n]*$/.test(cfg.rb || "");
  const param = headerQueryParam(cfg);
  if (param) {
    const expression = `[?&]${param}=([^&]*)`;
    return `new load.RegexpExtractor("${name}", {expression: "${escJs(expression)}", flags: "", scope: load.ExtractorScope.Headers})`;
  }
  return `new load.BoundaryExtractor("${name}", {leftBoundary: "${escJs(lb.replace(/^location: (?=\/)/i, ""))}", rightBoundary: "${toEnd ? "" : escJs(cfg.rb)}", scope: load.ExtractorScope.Headers})`;
}

// Returns the bare constructor expression for an extractor (no indentation).
// Used by both genCorrelationsJS (file declarations) and devwebExtractorCode (inline).
// A list read with every match (jsonpath + selectAll): each use sends the value at its place in the list (listIdx, from
// the Correlation Advisor) — DevWeb load.global.name[K-1] (an array), VuGen {name_K} (SelectAll). Any other correlation,
// or a use with no place: the name.
// (BUG-150)
// A list chosen in the editor (corr.list): "nth" → always that element; "random" / "rotate" → name_selected, picked once
// per iteration before its first use (_listPicker).
function _isList(corr) {
  var cfg = corr && corr.extractorConfig;
  return !!cfg && ((corr.extractorType === "jsonpath" && cfg.selectAll) || ((corr.extractorType === "boundary" || corr.extractorType === "regexp") && cfg.all));
}
function _listRef(corr, u, fmt) {
  if (!_isList(corr)) return corr.name;
  var L = corr.list || {};
  if (L.pick === "random" || L.pick === "rotate") return corr.name + "_selected";
  var k = L.pick === "nth" ? L.nth : u && u.listIdx;
  if (!k) return corr.name;
  return fmt === "devweb" ? corr.name + "[" + (k - 1) + "]" : corr.name + "_" + k;
}
// The pick of a list used one value at random or the next value each iteration, among its matches from..to (all when
// not set; to is cut to the number found). DevWeb: after the request that gives the list; VuGen: a web_js_run before
// its first use (VuGen keeps saved parameters from one iteration to the next, so {name_turn} counts the iterations).
function _listPicker(corr, fmt) {
  var L = corr.list || {}, n = corr.name, f = L.from || 1, to = L.to || 0;
  if (L.pick !== "random" && L.pick !== "rotate") return "";
  if (fmt === "devweb") {
    var at = L.pick === "random" ? "Math.floor(Math.random() * (t - f + 1))" : "((load.config.runtime.iteration || 1) - 1) % (t - f + 1)";
    return "    // " + n + ": " + (L.pick === "random" ? "one value at random" : "the next value each iteration") + (L.from ? " (values " + f + "-" + (to || "last") + ")" : "") + "\n" +
      "    load.global." + n + "_selected = (function (a, f, t) { a = [].concat(a || []); t = Math.min(t || a.length, a.length); return t >= f ? a[f - 1 + " + at + "] : \"\"; })(load.global." + n + ", " + f + ", " + to + ");\n";
  }
  var idx = L.pick === "random" ? "f+Math.floor(Math.random()*(t-f+1))" : "f+(k%(t-f+1))";
  return "\t/* " + n + ": " + (L.pick === "random" ? "one value at random" : "the next value each iteration") + (L.from ? " (values " + f + "-" + (to || "last") + ")" : "") + " */\n" +
    "\tweb_js_run(\n" +
    "\t\t\"Code=var n=parseInt(LR.getParam('" + n + "_count'),10)||0,f=" + f + ",t=" + (to || "n") + ",k=0;try{k=parseInt(LR.getParam('" + n + "_turn'),10)||0;}catch(x){k=0;}\"\n" +
    "\t\t\"if(t>n){t=n;}LR.setParam('" + n + "_turn',String(k+1));LR.setParam('" + n + "_selected',t>=f?LR.getParam('" + n + "_'+(" + idx + ")):'');\",\n" +
    "\t\t\"ResultParam=_list_pick_result\",\n" +
    "\t\tLAST);\n\n";
}

function devwebExtractorDecl(corr) {
  const { name, extractorType, extractorConfig: cfg } = corr;
  switch (extractorType) {
    case "jsonpath":
      return cfg.selectAll
        ? `new load.JsonPathExtractor("${name}", "${escJs(cfg.path)}", true)`
        : `new load.JsonPathExtractor("${name}", "${escJs(cfg.path)}")`;
    case "cookie":
      return `new load.CookieExtractor("${name}", {cookieName: "${cfg.cookieName}"})`;
    case "html":
      return `new load.HtmlExtractor("${name}", "${cfg.selector}", "${cfg.attr || "value"}")`;
    case "boundary_header":
      return devwebHeaderExtractorDecl(name, cfg);
    case "regexp":
      // Chosen in the correlation editor: the first ( ) group of the expression is the value
      // (all: every match, a list — the options of a <select> written any way)
      return `new load.RegexpExtractor("${name}", {expression: "${escJs(cfg.pattern)}", flags: ""${cfg.all ? ", occurrence: load.ExtractorOccurrenceType.All" : ""}})`;
    case "xpath":
      // Plain element names: DevWeb matches them in any namespace (VuGen gets local-name() steps)
      return `new load.XpathExtractor("${name}", "${escJs(cfg.path)}")`;

    case "generate":
    case "uuid":
    case "jwt":
      return null;
    case "boundary":
    default:
      return `new load.BoundaryExtractor("${name}", {leftBoundary: "${escJs(cfg.lb)}", rightBoundary: "${escJs(cfg.rb)}", ${cfg.all ? "occurrence: load.ExtractorOccurrenceType.All, " : ""}scope: load.ExtractorScope.Body})`;
  }
}

function devwebExtractorCode(corr) {
  const decl = devwebExtractorDecl(corr);
  return decl ? `            ${decl}` : null;
}

// Generates correlations.js — all response extractor declarations, exported for main.js.
// Returns null when there are no applicable correlations.
function genCorrelationsJS(correlations) {
  const relevant = correlations.filter(
    (c) => !_noExtractor(c) && !isSuppressibleCookieCorr(c),
  );
  if (relevant.length === 0) return null;

  // Deduplicate: same name + same config → keep first; same name + different config → rename with _2, _3
  const seenNames = new Set();
  const deduped = [];
  for (const c of relevant) {
    if (!seenNames.has(c.name)) {
      seenNames.add(c.name);
      deduped.push(c);
    } else {
      // Check if it's an exact duplicate (same type + path)
      const existing = deduped.find(d => d.name === c.name);
      const sameConfig = existing &&
        existing.extractorType === c.extractorType &&
        JSON.stringify(existing.extractorConfig) === JSON.stringify(c.extractorConfig);
      if (sameConfig) continue; // true duplicate — skip silently
      // Different config with same name — rename with numeric suffix
      let suffix = 2;
      while (seenNames.has(c.name + '_' + suffix)) suffix++;
      const uniqueName = c.name + '_' + suffix;
      seenNames.add(uniqueName);
      deduped.push({ ...c, name: uniqueName });
    }
  }

  let o = "// correlations.js — Auto-generated by VuGen Script Studio\n";
  o += "// Response extractors shared across all action blocks in main.js.\n";
  o += "// 'load' is globally available in the DevWeb runtime — no import needed.\n\n";

  const exports = [];
  for (const c of deduped) {
    if (c.extractorType === 'array_reconstruct') {
      // Emit one SelectAll extractor per column
      const cfg = c.extractorConfig || {};
      const srcBase = cfg.columns && cfg.columns.length > 0
        ? cfg.columns[0].sourceJsonPath.replace(/\[.*\].*$/, '')
        : '?';
      o += `// Array reconstruct: ${cfg.targetArrayKey}  (source: ${srcBase})\n`;
      for (const col of (cfg.columns || [])) {
        if (col._placeholder) continue; // no extractor until user adds the correlation
        o += `const ${col.varName}Extractor = new load.JsonPathExtractor("${col.varName}", "${escJs(col.sourceJsonPath)}", true);\n`;
        exports.push(col.varName + 'Extractor');
      }
      o += '\n';
    } else {
      const decl = devwebExtractorDecl(c);
      if (decl) {
        o += `const ${c.name}Extractor = ${decl};\n`;
        exports.push(c.name + 'Extractor');
      }
    }
  }

  o += "\nmodule.exports = {\n";
  for (const exp of exports) o += `    ${exp},\n`;
  o += "};\n";
  return o;
}

// ── Dynamic date detection & substitution ─────────────────────────────────
// Detects date-pattern values in HAR query params and request bodies, and
// substitutes them with runtime helper function calls so generated scripts
// use dates relative to today rather than hard-coded recording-time dates.
//
// Supported patterns (all checked against the HAR recording timestamp):
//   YYYY-MM-DD        → getTodayDate() / getDateDaysAgo(N) / getFutureDateDays(N)
//   ISO datetime Z    → getTodayStartUTC() / getTodayEndUTC() / getDateDaysAgoUTC(N)
//   13-digit epoch ms → getEpochMsDaysAgo(N)
//   10-digit epoch s  → getEpochSecsDaysAgo(N)
// Values outside ±730 days of the recording date are left as static strings.

const _DATE_ISO_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const _DATE_ISODT_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T\d{2}:\d{2}:\d{2}/;
const _DATE_EPOCH_MS_RE = /^\d{13}$/;
const _DATE_EPOCH_SEC_RE = /^1\d{9}$/;
// Non-padded datetime: "2026-5-15 23:59:59" / "2026-4-15 0:0:0" (HP ALM/PC graph filter format)
const _DATE_NPAD_DT_RE = /^\d{4}-\d{1,2}-\d{1,2}[T ]\d{1,2}:\d{1,2}:\d{1,2}(?:\.\d+)?$/;
// RFC 1123 / HTTP Date: "Fri, 15 May 2026 08:55:32 GMT"
const _DATE_RFC1123_RE = /^[A-Za-z]{3},\s+\d{1,2}\s+[A-Za-z]{3}\s+\d{4}\s+\d{2}:\d{2}:\d{2}\s+GMT$/;
// Embedded non-padded datetime pattern source (no g flag — regex created with g inside functions)
const _DATE_NPAD_EMBED_SRC = "\\d{4}-\\d{1,2}-\\d{1,2}[T ]\\d{1,2}:\\d{1,2}:\\d{1,2}(?:\\.\\d+)?";
const _DATE_MAX_DAYS = 730; // ignore dates outside 2-year window from recording date

// Returns {fn, arg} describing the runtime call to reproduce this value, or null.
// value: string or number; recordingMs: epoch ms of the HAR recording start.
// entryMs: optional, the HAR entry's own start time (used for RFC 1123 current-time detection).
function detectDateSubstitution(value, recordingMs, entryMs) {
  if (!recordingMs || value === undefined || value === null) return null;
  const str = String(value).trim();
  if (!str) return null;

  if (_DATE_ISO_RE.test(str)) {
    const d = new Date(str + "T00:00:00Z");
    if (isNaN(d.getTime())) return null;
    const recDay = new Date(recordingMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const offsetDays = Math.round((recDay.getTime() - d.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS) return null;
    if (offsetDays === 0) return { fn: "getTodayDate", arg: null };
    if (offsetDays > 0) return { fn: "getDateDaysAgo", arg: offsetDays };
    return { fn: "getFutureDateDays", arg: -offsetDays };
  }

  if (_DATE_ISODT_RE.test(str)) {
    let d;
    try { d = new Date(str); } catch { return null; }
    if (isNaN(d.getTime())) return null;
    const recDay = new Date(recordingMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const dDay = new Date(d.getTime());
    dDay.setUTCHours(0, 0, 0, 0);
    const offsetDays = Math.round((recDay.getTime() - dDay.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS) return null;
    // Month-boundary detection: first/last day of the recording month
    const recDate = new Date(recordingMs);
    if (d.getUTCFullYear() === recDate.getUTCFullYear() && d.getUTCMonth() === recDate.getUTCMonth()) {
      if (d.getUTCDate() === 1 && d.getUTCHours() === 0 && d.getUTCMinutes() === 0) {
        return { fn: "getStartOfCurrentMonthUTC", arg: null };
      }
      const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      if (d.getUTCDate() === lastDay && d.getUTCHours() >= 22 && d.getUTCMinutes() >= 59) {
        return { fn: "getEndOfCurrentMonthUTC", arg: null };
      }
    }
    const isEnd = d.getUTCHours() === 23 && d.getUTCMinutes() >= 59 && d.getUTCSeconds() >= 59;
    if (offsetDays === 0) return isEnd ? { fn: "getTodayEndUTC", arg: null } : { fn: "getTodayStartUTC", arg: null };
    if (offsetDays > 0) return { fn: "getDateDaysAgoUTC", arg: offsetDays };
    return null; // future datetime — leave as static
  }

  if (_DATE_EPOCH_MS_RE.test(str)) {
    const ms = parseInt(str, 10);
    // Check local-time midnight / end-of-day first (getStartDateMillis / getEndDateMillis)
    const _dLocal = new Date(ms);
    const _lhr = _dLocal.getHours(), _lmn = _dLocal.getMinutes(), _lsc = _dLocal.getSeconds();
    const _isLocalStart = _lhr === 0 && _lmn === 0 && _lsc === 0;
    const _isLocalEnd   = _lhr === 23 && _lmn === 59 && _lsc >= 59;
    if (_isLocalStart || _isLocalEnd) {
      const recDayL = new Date(recordingMs); recDayL.setHours(0, 0, 0, 0);
      const dDayL   = new Date(ms);          dDayL.setHours(0, 0, 0, 0);
      const localOff = Math.round((recDayL.getTime() - dDayL.getTime()) / 86400000);
      if (localOff < 0 || localOff > _DATE_MAX_DAYS) return null;
      if (_isLocalEnd) return { fn: "getEndDateMillis", arg: null };
      return { fn: "getStartDateMillis", arg: localOff > 0 ? localOff : null };
    }
    // UTC-based epoch ms fallback
    const recDay = new Date(recordingMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const dDay = new Date(ms);
    dDay.setUTCHours(0, 0, 0, 0);
    const offsetDays = Math.round((recDay.getTime() - dDay.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS || offsetDays < 0) return null;
    // offset=0 → use Date.now() (current precise epoch ms), not UTC midnight
    if (offsetDays === 0) return { fn: "Date.now", arg: null };
    return { fn: "getEpochMsDaysAgo", arg: offsetDays };
  }

  if (_DATE_EPOCH_SEC_RE.test(str)) {
    const ms = parseInt(str, 10) * 1000;
    const recDay = new Date(recordingMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const dDay = new Date(ms);
    dDay.setUTCHours(0, 0, 0, 0);
    const offsetDays = Math.round((recDay.getTime() - dDay.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS || offsetDays < 0) return null;
    return { fn: "getEpochSecsDaysAgo", arg: offsetDays };
  }

  // Non-padded datetime: "2026-5-15 23:59:59" / "2026-4-15 0:0:0" (HP ALM/PC graph filter format)
  if (_DATE_NPAD_DT_RE.test(str)) {
    const spIdx = str.search(/[T ]/);
    if (spIdx < 0) return null;
    const dp = str.slice(0, spIdx).split("-").map(Number);
    const tp = str.slice(spIdx + 1).split(":").map(Number);
    if (dp.length < 3 || tp.length < 3) return null;
    const [yr, mo, dy] = dp;
    const [hr, mn, sc] = tp;
    const d = new Date(Date.UTC(yr, mo - 1, dy));
    if (isNaN(d.getTime())) return null;
    const recDay = new Date(recordingMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const offsetDays = Math.round((recDay.getTime() - d.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS) return null;
    const isEnd = hr === 23 && mn >= 59 && sc >= 59;
    const isStart = hr === 0 && mn === 0 && sc === 0;
    if (isEnd && offsetDays >= 0) return { fn: "getEndDateForGraph", arg: null };
    if (isStart && offsetDays >= 0) return { fn: "getStartDateForGraph", arg: offsetDays };
    return null;
  }

  // RFC 1123 / HTTP Date: "Fri, 15 May 2026 08:55:32 GMT"
  if (_DATE_RFC1123_RE.test(str)) {
    let d;
    try { d = new Date(str); } catch { return null; }
    if (isNaN(d.getTime())) return null;
    // Use entry-level time for offset calculation when available (more accurate than recording start)
    const refMs = entryMs || recordingMs;
    const recDay = new Date(refMs);
    recDay.setUTCHours(0, 0, 0, 0);
    const dDay = new Date(d.getTime());
    dDay.setUTCHours(0, 0, 0, 0);
    // offsetDays: positive = future relative to recording day
    const offsetDays = Math.round((dDay.getTime() - recDay.getTime()) / 86400000);
    if (Math.abs(offsetDays) > _DATE_MAX_DAYS) return null;
    const hr = d.getUTCHours(), mn = d.getUTCMinutes(), sc = d.getUTCSeconds();
    // Accept hr >= 22 for end-of-day to handle UTC+1 timezone (22:59:59 UTC = 23:59:59 local)
    const isEnd = hr >= 22 && mn >= 59 && sc >= 59;
    // Accept hr === 0 (UTC) or hr === 23 (UTC+1 midnight = start of local day)
    const isUTCStart = hr === 0 && mn === 0 && sc === 0;
    const isUTCPlusOneStart = hr === 23 && mn === 0 && sc === 0;
    if (isEnd && offsetDays > 0) return { fn: "getEndOfFutureDayUTC", arg: offsetDays };
    if (isEnd) return { fn: "getEndOfTodayUTC", arg: null };
    if (isUTCStart && offsetDays === 0) return { fn: "getStartOfTodayUTC", arg: null };
    // UTC+1 midnight: 23:00 UTC on day N = start of day N+1 in UTC+1 local time
    if (isUTCPlusOneStart && offsetDays <= -1) {
      const daysAgo = -(offsetDays + 1);
      return { fn: "getStartDaysAgoUTC", arg: daysAgo > 0 ? daysAgo : null };
    }
    // "Current time" — only when entryMs is provided and value is within 5 min of the entry's recording time
    if (entryMs && Math.abs(d.getTime() - entryMs) < 300000) return { fn: "getCurrentTimeUTC", arg: null };
    return null;
  }

  return null;
}

// Scan a complex string value for embedded non-padded datetime substrings and replace them
// with ${fn()} template expressions. Returns modified content (safe inside a template literal)
// or null if no date substrings were found.
function substituteEmbeddedDates(str, recordingMs) {
  if (!recordingMs || !str || str.length < 10) return null;
  const re = new RegExp(_DATE_NPAD_EMBED_SRC, "g");
  const replacements = [];
  let m;
  while ((m = re.exec(str)) !== null) {
    const frag = m[0];
    const ds = detectDateSubstitution(frag, recordingMs);
    if (ds) {
      const call = ds.arg !== null ? `${ds.fn}(${ds.arg})` : `${ds.fn}()`;
      replacements.push({ frag, call });
    }
  }
  if (replacements.length === 0) return null;
  let out = escTpl(str);
  for (const { frag, call } of replacements) {
    const safe = frag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(safe, "g"), `\${${call}}`);
  }
  return out;
}

// Pre-scan all entries (read-only) and return the Set of date helper function names needed.
// Called before genMainJS output starts so we know what to emit at module level.
function prescanDateHelpers(entries, recordingMs) {
  const fns = new Set();
  if (!recordingMs) return fns;
  function chk(v, entryMs) {
    if (typeof v !== "string" || !v) return;
    const ds = detectDateSubstitution(v, recordingMs, entryMs);
    if (ds) { fns.add(ds.fn); return; }
    // Also scan for non-padded datetime patterns embedded in complex string values
    const re = new RegExp(_DATE_NPAD_EMBED_SRC, "g");
    let m;
    while ((m = re.exec(v)) !== null) {
      const eDs = detectDateSubstitution(m[0], recordingMs);
      if (eDs) fns.add(eDs.fn);
    }
  }
  for (const e of entries) {
    if (e.filtered || e.isMarker) continue;
    // Query params — pass entry's own startMs for RFC 1123 current-time detection
    const qIdx = e.url ? e.url.indexOf("?") : -1;
    if (qIdx >= 0) {
      for (const pair of e.url.slice(qIdx + 1).split("&")) {
        const eqI = pair.indexOf("=");
        if (eqI < 0) continue;
        let val;
        try { val = decodeURIComponent(pair.slice(eqI + 1).replace(/\+/g, " ")); } catch { val = pair.slice(eqI + 1); }
        chk(val, e.startMs);
      }
    }
    // Request body
    if (e.body && e.body.text) {
      const mime = (e.body.mimeType || "").split(";")[0].trim();
      if (mime === "application/json" || mime === "text/json") {
        try {
          (function scanJ(v) {
            if (typeof v === "string") chk(v);
            else if (typeof v === "number") chk(String(v));
            else if (Array.isArray(v)) v.forEach(scanJ);
            else if (v && typeof v === "object") Object.values(v).forEach(scanJ);
          })(JSON.parse(e.body.text));
        } catch {}
      } else if (mime === "application/x-www-form-urlencoded") {
        for (const pair of e.body.text.split("&")) {
          const eqI = pair.indexOf("=");
          if (eqI < 0) continue;
          let val;
          try { val = decodeURIComponent(pair.slice(eqI + 1).replace(/\+/g, " ")); } catch { val = pair.slice(eqI + 1); }
          chk(val);
        }
      }
    }
  }
  return fns;
}

// Emit only the date helper function definitions that were actually used.
function emitDateHelpers(usedFns) {
  if (!usedFns || usedFns.size === 0) return "";
  const defs = {
    // ISO date (YYYY-MM-DD)
    getTodayDate:              "function getTodayDate() { return new Date().toISOString().split('T')[0]; }",
    getDateDaysAgo:            "function getDateDaysAgo(n) { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().split('T')[0]; }",
    getFutureDateDays:         "function getFutureDateDays(n) { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().split('T')[0]; }",
    // ISO UTC datetime
    getTodayStartUTC:          "function getTodayStartUTC() { const d = new Date(); d.setUTCHours(0,0,0,0); return d.toISOString(); }",
    getTodayEndUTC:            "function getTodayEndUTC() { const d = new Date(); d.setUTCHours(23,59,59,999); return d.toISOString(); }",
    getDateDaysAgoUTC:         "function getDateDaysAgoUTC(n) { const d = new Date(); d.setDate(d.getDate() - n); d.setUTCHours(0,0,0,0); return d.toISOString(); }",
    // ISO UTC month boundaries
    getStartOfCurrentMonthUTC: "function getStartOfCurrentMonthUTC() { const d = new Date(); d.setUTCDate(1); d.setUTCHours(0,0,0,0); return d.toISOString(); }",
    getEndOfCurrentMonthUTC:   "function getEndOfCurrentMonthUTC() { const d = new Date(); d.setUTCMonth(d.getUTCMonth()+1, 0); d.setUTCHours(23,59,59,999); return d.toISOString(); }",
    // Epoch milliseconds
    getEpochMsDaysAgo:         "function getEpochMsDaysAgo(n) { const d = new Date(); if (n) d.setDate(d.getDate() - n); d.setUTCHours(0,0,0,0); return d.getTime(); }",
    getEpochSecsDaysAgo:       "function getEpochSecsDaysAgo(n) { const d = new Date(); if (n) d.setDate(d.getDate() - n); d.setUTCHours(0,0,0,0); return Math.floor(d.getTime() / 1000); }",
    // Non-padded datetime (HP ALM/PC graph filter format: "2026-5-15 23:59:59")
    getEndDateForGraph:        "function getEndDateForGraph() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()} 23:59:59`; }",
    getStartDateForGraph:      "function getStartDateForGraph(n) { const d = new Date(); if (n) d.setDate(d.getDate() - n); return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()} 0:0:0`; }",
    // RFC 1123 / HTTP date format (used in timeslot queries)
    getCurrentTimeUTC:         "function getCurrentTimeUTC() { return new Date().toUTCString(); }",
    getEndOfTodayUTC:          "function getEndOfTodayUTC() { const d = new Date(); d.setUTCHours(23,59,59,999); return d.toUTCString(); }",
    getStartOfTodayUTC:        "function getStartOfTodayUTC() { const d = new Date(); d.setUTCHours(0,0,0,0); return d.toUTCString(); }",
    getStartDaysAgoUTC:        "function getStartDaysAgoUTC(n) { const d = new Date(); if (n) d.setDate(d.getDate() - n); d.setUTCHours(0,0,0,0); return d.toUTCString(); }",
    getEndOfFutureDayUTC:      "function getEndOfFutureDayUTC(n) { const d = new Date(); d.setDate(d.getDate() + n); d.setUTCHours(23,59,59,999); return d.toUTCString(); }",
    // Local-time epoch milliseconds (fromDate / toDate in booking/scheduler systems)
    getStartDateMillis:        "function getStartDateMillis(n) { const d = new Date(); if (n) d.setDate(d.getDate() - n); d.setHours(0,0,0,0); return d.getTime(); }",
    getEndDateMillis:          "function getEndDateMillis() { const d = new Date(); d.setHours(23,59,59,999); return d.getTime(); }",
  };
  const ordered = Object.keys(defs).filter((fn) => usedFns.has(fn));
  if (ordered.length === 0) return "";
  let out = "// Date helpers — compute dates relative to today at runtime\n";
  for (const fn of ordered) out += defs[fn] + "\n";
  return out + "\n";
}

// ── Basic auth credential detection ───────────────────────────────────────────
// When Authorization: Basic <base64(user:pass)> appears in the HAR, the generator
// emits `const encodedCredentials = btoa(...)` at module level and substitutes the
// raw base64 value everywhere it appears (auth header, request body, query params).
// Returns {b64, userKey, passKey} or null.  userKey/passKey are the load.params CSV
// keys to use; matched against S.params values if available, otherwise "username"/"password".
function prescanBasicAuth(entries) {
  if (!S.auth || ["ntlm", "kerberos", "negotiate"].includes(S.auth.type)) return null;
  for (const e of entries) {
    if (e.filtered || e.isMarker) continue;
    for (const hdr of e.reqHdrs || []) {
      if (hdr.name.toLowerCase() !== "authorization") continue;
      const bm = /^Basic\s+([A-Za-z0-9+/=]{8,})\s*$/i.exec(hdr.value);
      if (!bm) continue;
      let decoded;
      try { decoded = atob(bm[1]); } catch { continue; }
      const ci = decoded.indexOf(":");
      if (ci <= 0) continue;
      const decodedUser = decoded.slice(0, ci);
      const decodedPass = decoded.slice(ci + 1);
      let userKey = "username", passKey = "password";
      if (S.params) {
        const uParam = S.params.find((p) => p.value === decodedUser);
        const pParam = S.params.find((p) => p.value === decodedPass);
        if (uParam) userKey = uParam.csvKey;
        if (pParam) passKey = pParam.csvKey;
      }
      return { b64: bm[1], userKey, passKey };
    }
  }
  return null;
}

// ── Auto-follow redirect detection ────────────────────────────────────────────
// Entry i was auto-followed if its URL matches the Location header of the
// previous real entry, and that entry had a redirect status (300-303, 307).
// Extractors from auto-follow entries are re-anchored to the triggering entry.
// Web HTTP/HTML: web_reg_save_param placed before anchor scans ALL responses in chain
// (IgnoreRedirections=No default) — finds value in the final redirect's response body.
// DevWeb: extractor on triggering request sees final response automatically.
function buildAutoFollowMap(entries) {
  const autoFollowSet = new Set();
  for (let i = 1; i < entries.length; i++) {
    const curr = entries[i];
    if (curr.filtered || curr.isMarker) continue;
    let prevI = i - 1;
    while (
      prevI >= 0 &&
      (entries[prevI].filtered || entries[prevI].isMarker)
    )
      prevI--;
    if (prevI < 0) continue;
    const prev = entries[prevI];
    // 300-303, 307, 308 are browser-auto-followed redirects
    if (
      ![301, 302, 303, 307, 308].includes(prev.status) &&
      prev.status !== 300
    )
      continue;
    const locVal = (prev.respHdrsMap || {})["location"];
    if (!locVal) continue;
    try {
      const loc = new URL(locVal, prev.url);
      const tgt = new URL(curr.url);
      // Compare origin + pathname, then query via URLSearchParams (handles %-encoding differences)
      if (loc.origin === tgt.origin && loc.pathname === tgt.pathname) {
        const lp = [...new URLSearchParams(loc.search)].sort((a, b) =>
          a[0] < b[0] ? -1 : 1,
        );
        const tp = [...new URLSearchParams(tgt.search)].sort((a, b) =>
          a[0] < b[0] ? -1 : 1,
        );
        if (
          lp.length === tp.length &&
          lp.every((p, k) => p[0] === tp[k][0] && p[1] === tp[k][1])
        )
          autoFollowSet.add(i);
      }
    } catch {
      if (locVal === curr.url || curr.url.endsWith(locVal))
        autoFollowSet.add(i);
    }
  }
  // Also detect 401 challenge entries: same URL+method re-issued after 401.
  // VuGen handles 401→Negotiate/NTLM automatically via web_set_user() — skip the 401 entry,
  // keep only the successful (non-401) response entry.
  for (let i = 0; i < entries.length - 1; i++) {
    const curr = entries[i];
    if (curr.filtered || curr.isMarker || curr.status !== 401) continue;
    let nextI = i + 1;
    while (
      nextI < entries.length &&
      (entries[nextI].filtered || entries[nextI].isMarker)
    )
      nextI++;
    if (nextI >= entries.length) continue;
    const next = entries[nextI];
    try {
      if (
        new URL(next.url).href === new URL(curr.url).href &&
        next.method === curr.method
      )
        autoFollowSet.add(i);
    } catch {
      if (next.url === curr.url && next.method === curr.method)
        autoFollowSet.add(i);
    }
  }

  const anchorOf = {};
  for (const i of autoFollowSet) {
    let j = i - 1;
    while (
      j >= 0 &&
      (autoFollowSet.has(j) || entries[j].filtered || entries[j].isMarker)
    )
      j--;
    anchorOf[i] = j >= 0 ? j : 0;
  }
  return { autoFollowSet, anchorOf };
}

function webHttpCorrCode(corr, indent) {
  const { name, extractorType, extractorConfig: cfg } = corr;
  const t = indent || "\t";
  switch (extractorType) {
    case "jsonpath":
      return cfg.selectAll
        ? VugenCodegen.emitJsonAll(name, cfg.path, t)
        : VugenCodegen.emitJson(name, cfg.path, t);

    case "cookie":
      // web_reg_save_param_cookie does NOT exist — extract from Set-Cookie header boundary.
      return VugenCodegen.emitBoundary(name, {
        lb: `${cfg.cookieName}=`, rb: ';', search: 'Headers', ord: 1,
      }, t);

    case "html": {
      // Map CSS selector + attr back to LB/RB boundary (no HTML extractor in VuGen C API)
      const sel = cfg.selector || "";
      const attr = cfg.attr || "value";
      const dataM = sel.match(/^\[data-([a-z][a-z0-9-]*)\]$/i);
      if (dataM) {
        return VugenCodegen.emitBoundary(name, {
          lb: `data-${dataM[1]}="`, rb: '"', ord: 1,
        }, t);
      }
      const metaM = sel.match(/^meta\[name=['"]([^'"]+)['"]\]$/i);
      if (metaM) {
        return VugenCodegen.emitBoundary(name, {
          lb: `name="${escJs(metaM[1])}" content="`, rb: '"', ord: 1,
        }, t);
      }
      const nameM = sel.match(/\[name=['"]([^'"]+)['"]\]/);
      const fieldName = nameM ? nameM[1] : sel;
      return VugenCodegen.emitBoundary(name, {
        lb: `name="${escJs(fieldName)}" ${attr}="`, rb: '"', ord: 1,
      }, t);
    }

    case "boundary_header": {
      const param = headerQueryParam(cfg);
      if (param) {
        return VugenCodegen.emitRegexp(name, {
          pattern: `[?&]${param}=([^&\\r\\n]*)`, scope: 'Headers',
        }, t);
      }
      // LB/IC: the engine compares case, and a server may write the header name differently (Studio stores lower case)
      return VugenCodegen.emitBoundary(name, {
        lb: cfg.lb, rb: cfg.rb || '\r\n', search: 'Headers', ord: 1, ignoreCase: /^[\w-]+: /.test(cfg.lb || ""),
      }, t);
    }

    case "uuid":
      // A value the browser made: a new UUID before the first request that sends it (perfx_uuid, PERFX_RAND_C)
      return `${t}perfx_uuid("${name}");\n`;

    case "jwt":
      return "";   // signed by _jwtSets, before the first request that sends it

    case "generate": {
      // Client-side token generation — lr_param_sprintf, not a web_reg_save_param call
      // (random digits from the seeded perfx_r32 of PERFX_RAND_C: rand() alone gives 15 bits, so "%08x" of it always
      // began with 0000, and an unseeded rand() can give two Vusers the same values)
      const pat = cfg.pattern || "alphanumeric";
      if (pat === "uuid") return `${t}perfx_uuid("${name}");\n`;
      if (pat === "hex64")
        return `${t}lr_param_sprintf("${name}",\n${t}\t"%08x%08x%08x%08x%08x%08x%08x%08x",\n${t}\tperfx_r32(),perfx_r32(),perfx_r32(),perfx_r32(),perfx_r32(),perfx_r32(),perfx_r32(),perfx_r32());\n`;
      if (pat === "hex32")
        return `${t}lr_param_sprintf("${name}",\n${t}\t"%08x%08x%08x%08x",\n${t}\tperfx_r32(),perfx_r32(),perfx_r32(),perfx_r32());\n`;
      if (pat === "hex16")
        return `${t}lr_param_sprintf("${name}",\n${t}\t"%08x%08x",\n${t}\tperfx_r32(),perfx_r32());\n`;
      {
        const len = cfg.length || 19;
        const full8 = Math.floor(len / 8);
        const rem = len % 8;
        let fmt = "";
        const args = [];
        for (let i = 0; i < full8; i++) { fmt += "%08x"; args.push("perfx_r32()"); }
        if (rem > 0) { fmt += `%0${rem}x`; args.push(`(perfx_r32() & 0x${"f".repeat(rem)})`); }   // exactly rem digits
        return `${t}lr_param_sprintf("${name}",\n${t}\t"${fmt}",\n${t}\t${args.join(",")});\n`;
      }
    }

    case "array_reconstruct": {
      // Emit one web_reg_save_param_json with SelectAll=Yes per column
      const cols = (cfg && cfg.columns) || [];
      return cols.map(col => VugenCodegen.emitJsonAll(col.varName, col.sourceJsonPath, t)).join('');
    }

    case "regexp":
      // Chosen in the correlation editor: the first ( ) group of the expression is the value
      // (all: every match — {name_1} … {name_N} and {name_count}, as Ord=ALL)
      return VugenCodegen.emitRegexp(name, { pattern: cfg.pattern, group: 1, ordinal: cfg.all ? "ALL" : 1 }, t);

    case "xpath":
      return VugenCodegen.emitXpath(name, VugenCodegen.vugenXpath(cfg.path), t);

    case "boundary":
    default:
      return VugenCodegen.emitBoundary(name, {
        lb: cfg.lb, rb: cfg.rb || '"', ord: cfg.all ? "ALL" : 1,
      }, t);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// HEADER FILTER (same as VuGen-Recorder)
// ═══════════════════════════════════════════════════════════════════════════
function filtHdrs(e) {
  const h = {};
  for (const hdr of e.reqHdrs || []) {
    const k = hdr.name.toLowerCase();
    if (!SKIP_HDRS.has(k) && !k.startsWith(":")) h[hdr.name] = hdr.value;
  }
  return h;
}

function rqName(url) {
  try {
    const p = new URL(url);
    const segs = p.pathname.split("/").filter(Boolean);
    let r = segs[segs.length - 1] || p.hostname.split(".")[0] || "req";
    r =
      r
        .replace(/\.[^.]+$/, "")
        .replace(/[^a-zA-Z0-9]/g, "_")
        .replace(/^_+|_+$/g, "")
        .replace(/_+/g, "_")
        .substring(0, 30) || "request";
    if (/^\d/.test(r)) r = "req_" + r;
    return r;
  } catch {
    return "request";
  }
}

// Check whether a form/body field key is a known user-input parameter (not a server-generated token).
// Strips dot-prefix (order.creditCard → creditCard) and colon-prefix before matching PARAM_KEYS_MAP.
// Returns the matching entry or null.
function matchParamKey(key) {
  const keysToTry = [key];
  const dotIdx = key.lastIndexOf(".");
  if (dotIdx >= 0) {
    const s = key.substring(dotIdx + 1);
    if (s) keysToTry.push(s);
  }
  const colonIdx = key.lastIndexOf(":");
  if (colonIdx >= 0) {
    const s = key.substring(colonIdx + 1);
    if (s) keysToTry.push(s);
  }
  for (const pm of PARAM_KEYS_MAP) {
    if (keysToTry.some((k) => pm.pattern.test(k))) return pm;
  }
  return null;
}

function detectParams(entries, correlations) {
  // Build set of all values already handled as correlations (skip those)
  const corrValues = new Set();
  for (const c of correlations) {
    if (c.value1) corrValues.add(c.value1);
    if (c.value) corrValues.add(c.value);
    for (const u of c.usages || []) {
      if (u.originalValue) corrValues.add(u.originalValue);
      if (u.tokenValue) corrValues.add(u.tokenValue);
    }
  }
  for (const c of S.candidates || []) {
    if (c.fullValue) corrValues.add(c.fullValue);
    if (c.value) corrValues.add(c.value);
  }

  const params = [];
  const seen = new Map(); // csvKey → index in params

  function processField(reqIdx, key, value, location) {
    if (!value || value.length === 0) return;
    if (
      [
        "0",
        "1",
        "false",
        "true",
        "on",
        "off",
        "yes",
        "no",
        "null",
        "undefined",
      ].includes(String(value).toLowerCase())
    )
      return;
    if (String(value).length < 2) return;
    const sv = String(value);
    const isKnownParam = !!matchParamKey(key);
    // Known param fields (login, password, username, etc.) bypass the corrValues gate:
    // the same value (e.g. the username) may also appear as a correlation target, but it
    // must still be parameterised so multi-user tests use load.params.Username, not a
    // correlated value that is the same for every virtual user.
    if (!isKnownParam) {
      if (
        corrValues.has(sv) ||
        corrValues.has(decodeURIComponent(sv)) ||
        corrValues.has(encodeURIComponent(sv))
      )
        return;
    }
    // Allow known user-input param fields (creditCard, username, etc.) to bypass the isDynamic gate.
    // These are user-entered values that look like tokens (e.g. 16-digit card = numericId) but are
    // never in a server response — they must be parameterised, not correlated.
    if (isDynamic(sv) && !isKnownParam) return;
    // Try full key, dot-suffix ("order.creditCard"→"creditCard"), and colon-suffix ("f:cust:firstName"→"firstName")
    const keysToTry = [key];
    const dotIdx = key.lastIndexOf(".");
    if (dotIdx >= 0) {
      const s = key.substring(dotIdx + 1);
      if (s && !keysToTry.includes(s)) keysToTry.push(s);
    }
    const colonIdx = key.lastIndexOf(":");
    if (colonIdx >= 0) {
      const s = key.substring(colonIdx + 1);
      if (s && !keysToTry.includes(s)) keysToTry.push(s);
    }
    for (const pm of PARAM_KEYS_MAP) {
      if (keysToTry.some((k) => pm.pattern.test(k))) {
        if (seen.has(pm.csvKey)) {
          const idx = seen.get(pm.csvKey);
          const already = params[idx].usages.some(
            (u) => u.reqIdx === reqIdx && u.key === key,
          );
          if (!already)
            params[idx].usages.push({ reqIdx, key, location });
        } else {
          const ni = params.length;
          params.push({
            name: pm.name,
            csvKey: pm.csvKey,
            value: sv,
            usages: [{ reqIdx, key, location }],
          });
          seen.set(pm.csvKey, ni);
        }
        break;
      }
    }
  }

  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];
    if (e.filtered || e.isMarker) continue;
    if (e.body && e.body.text) {
      const mime = (e.body.mimeType || "").toLowerCase();
      if (!mime.includes("json")) {
        try {
          const p = new URLSearchParams(e.body.text);
          p.forEach((v, k) => processField(idx, k, v, "body_form"));
        } catch {}
      } else {
        try {
          function _scanJson(o) {
            if (!o || typeof o !== "object") return;
            for (const [k, v] of Object.entries(o)) {
              if (typeof v === "string")
                processField(idx, k, v, "body_json");
              else if (v && typeof v === "object") _scanJson(v);
            }
          }
          _scanJson(JSON.parse(e.body.text));
        } catch {}
      }
    }
    if (e.body && e.body.params) {
      for (const p of e.body.params)
        processField(idx, p.name, p.value, "body_form");
    }
    try {
      const u = new URL(e.url);
      u.searchParams.forEach((v, k) => processField(idx, k, v, "query"));
    } catch {}
  }
  return params;
}

// ═══════════════════════════════════════════════════════════════════════════
// PARAMETER FILE GENERATORS
// ═══════════════════════════════════════════════════════════════════════════
// Each parameter may carry the user's choices (Script Studio's Test data table): p.take "sequential" | "random" |
// "unique", p.update "iteration" | "once", p.file (data file name without extension; default collection_data — one
// shared file, so values that belong together stay on one row), p.rows (the data rows; default [p.value]).
// Without them the files are exactly as before.
const PARAM_FILE = "collection_data";
function _paramFile(p) { return p.file || PARAM_FILE; }
function genParamsYml() {
  if (!S.params || S.params.length === 0) return "parameters: []\n";
  let o = "parameters:\n";
  for (const p of S.params) {
    o += `  - name: ${p.csvKey}\n    type: csv\n    fileName: ${_paramFile(p)}.csv\n`;
    o += `    columnName: ${p.csvKey}\n    nextValue: ${p.update === "once" ? "once" : "iteration"}\n    nextRow: ${p.take === "random" ? "random" : p.take === "unique" ? "unique" : "sequential"}\n    onEnd: loop\n`;
  }
  return o;
}

function genParamFilePrm() {
  if (!S.params || S.params.length === 0) return "";
  let o = "";
  for (const p of S.params) {
    const origVal = String(p.value || "").replace(/"/g, '\\"');
    o += `[parameter:${p.csvKey}]\n`;
    o += `ColumnName="${p.csvKey}"\n`;
    o += `Delimiter=","\n`;
    o += `GenerateNewVal="${p.update === "once" ? "Once" : "EachIteration"}"\n`;
    o += `OriginalValue="${origVal}"\n`;
    o += `OutOfRangePolicy="ContinueWithLast"\n`;
    o += `ParamName="${p.csvKey}"\n`;
    o += `SelectNextRow="${p.take === "random" ? "Random" : p.take === "unique" ? "Unique" : "Sequential"}"\n`;
    o += `StartRow="1"\n`;
    o += `Table="${_paramFile(p)}.dat"\n`;
    o += `TableLocation="Local"\n`;
    o += `Type="Table"\n`;
    o += `auto_allocate_block_size="1"\n`;
    o += `value_for_each_vuser=""\n`;
    o += "\n";
  }
  return o;
}

// one data file: a header of parameter names, then a row per user (p.rows, or the recorded value)
function _paramDataText(params) {
  if (!params.length) return "";
  const header = params.map((p) => p.csvKey).join(",");
  const cell = (p, v) => {
    // If param is ONLY used in JSON/XML body and the value contains double-quotes,
    // store the JSON-escaped form so VuGen substitutes correctly inside JSON string values.
    // e.g. {"condition":"or"} → {\"condition\":\"or\"} avoids breaking the outer JSON body.
    const _allJson = p.usages && p.usages.every(
      u => u.location === 'body_json' || u.location === 'body_xml'
    );
    v = String(v == null ? "" : v);
    const effectiveValue = (_allJson && v && v.includes('"'))
      ? JSON.stringify(v).slice(1, -1)   // JSON-escaped (backslash-quote pairs)
      : v;
    return effectiveValue.includes(",") || effectiveValue.includes('"')
      ? `"${effectiveValue.replace(/"/g, '""')}"`
      : effectiveValue;
  };
  const rowsOf = (p) => (p.rows && p.rows.length ? p.rows : [p.value]);
  const n = Math.max.apply(null, params.map((p) => rowsOf(p).length));
  let o = header + "\n";
  for (let r = 0; r < n; r++) {
    // a parameter with fewer rows repeats its last value
    o += params.map((p) => { const rs = rowsOf(p); return cell(p, rs[Math.min(r, rs.length - 1)]); }).join(",") + "\n";
  }
  return o;
}
// the shared data file (collection_data) — the parameters without a file of their own
function genCollectionDataCsv() {
  if (!S.params || S.params.length === 0) return "";
  return _paramDataText(S.params.filter((p) => _paramFile(p) === PARAM_FILE));
}
// every data file: { name (without extension): text } — the shared one first
function genParamDataFiles() {
  const out = {};
  (S.params || []).forEach((p) => { const f = _paramFile(p); if (!out[f]) out[f] = []; out[f].push(p); });
  const files = {};
  Object.keys(out).sort((a, b) => (a === PARAM_FILE ? -1 : b === PARAM_FILE ? 1 : a < b ? -1 : 1)).forEach((f) => { files[f] = _paramDataText(out[f]); });
  return files;
}

// ═══════════════════════════════════════════════════════════════════════════
// Groups HAR entries that fired concurrently (time-interval overlap) into Promise.all blocks.
// autoFollowSet: Set<idx> of redirect/challenge entries excluded from the generated script.
// excludeSet:    Set<idx> of entries that must remain sequential (DPoP proofs, extractor captures).
// Returns Map<idx, {size, pos}> — only entries in groups of size >= 2 are present.
// skipSet: entries not scripted at all (page resources) — ignored, never break a group.
function buildConcurrentGroups(entries, autoFollowSet, excludeSet, skipSet) {
  const groupMap = new Map();
  let buf = [];
  let maxEnd = 0;

  function flush() {
    if (buf.length >= 2) {
      buf.forEach((idx, pos) => groupMap.set(idx, { size: buf.length, pos }));
    }
    buf = []; maxEnd = 0;
  }

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (skipSet && skipSet.has(i)) continue;
    if (e.isMarker || e.filtered || autoFollowSet.has(i) || (excludeSet && excludeSet.has(i))) {
      flush(); continue;
    }
    // Navigation requests always break groups — they trigger the concurrent burst after them
    if ((e.hdrsMap && e.hdrsMap["sec-fetch-mode"]) === "navigate") { flush(); continue; }
    const startMs = e.startMs || 0;
    if (!startMs) { flush(); continue; } // no HAR timing (NetLog) → sequential
    const endMs = startMs + Math.max(e.dur || 0, 1);
    if (buf.length === 0 || startMs < maxEnd) {
      buf.push(i);
      if (endMs > maxEnd) maxEnd = endMs;
    } else {
      flush();
      buf.push(i);
      maxEnd = endMs;
    }
  }
  flush();
  return groupMap;
}

// DEVWEB CODE GENERATOR
// ═══════════════════════════════════════════════════════════════════════════
// Think time written between transactions (never after the last one). S.thinkTime = { mode, sec } from the page:
//   fixed    — the same number of seconds every time (default: 3, as Studio has always written)
//   recorded — the pause in the recording: from the end of the transaction's last request to the start of the next
//              request in the script, in whole seconds; a pause under one second writes nothing
//   none     — no think time
function _thinkCfg() {
  const t = S.thinkTime || {};
  const mode = t.mode === "none" || t.mode === "recorded" ? t.mode : "fixed";
  const sec = Number.isInteger(t.sec) && t.sec >= 1 && t.sec <= 3600 ? t.sec : 3;
  return { mode, sec };
}
// seconds to wait after the transaction that ends at entries[idx], or null for none
function _thinkAfter(entries, idx) {
  const c = _thinkCfg();
  if (c.mode === "none") return null;
  if (c.mode === "fixed") return c.sec;
  let end = 0;
  for (let j = idx - 1; j >= 0; j--) {
    const x = entries[j];
    if (x.isMarker) { if (x.markerType === "start") break; continue; }
    if (!x.filtered && x.startMs) end = Math.max(end, x.startMs + (x.dur || 0));
  }
  const next = entries.find((x, j) => j > idx && !x.isMarker && !x.filtered && x.startMs);
  if (!end || !next) return null;
  const s = Math.round((next.startMs - end) / 1000);
  return s >= 1 ? s : null;
}

function genMainJS(entries, correlations) {
  let o = "";
  let rid = 1;
  const nc = {};

  // Build lookup maps
  const corrSources = new Map(); // reqIdx → [corr]
  const corrUsages = new Map(); // reqIdx → [{name,location,key,originalValue,prefix,tokenValue}]
  for (const corr of correlations) {
    if (!corrSources.has(corr.sourceIdx))
      corrSources.set(corr.sourceIdx, []);
    corrSources.get(corr.sourceIdx).push(corr);
    for (const u of corr.usages) {
      if (!corrUsages.has(u.reqIdx)) corrUsages.set(u.reqIdx, []);
      corrUsages.get(u.reqIdx).push({
        ...u,
        name: _listRef(corr, u, "devweb"),
        extractorType: corr.extractorType,
      });
    }
  }

  // Pre-compute filtered correlations (used throughout this function)
  const nonGenCorrs = correlations.filter(
    (c) => !_noExtractor(c) && !isSuppressibleCookieCorr(c),
  );
  const hasCorrFile = nonGenCorrs.length > 0;

  // Date detection pre-scan — read-only pass to find which helper functions are needed
  const _dateRecMs =
    entries.find((e) => !e.isMarker && !e.filtered && e.startMs > 0)?.startMs || 0;
  const _dateFns = prescanDateHelpers(entries, _dateRecMs);

  // Basic auth credential pre-scan — detect Authorization: Basic <b64(user:pass)>
  const _basicAuth = prescanBasicAuth(entries);

  // Detect auto-follow redirect entries and remap their extractors to the anchor entry.
  // In DevWeb, load.WebRequest follows redirects automatically; the extractor placed
  // on the triggering request sees the final redirect's response body/headers.
  const { autoFollowSet: mjAutoFollowSet, anchorOf: mjAnchorOf } =
    buildAutoFollowMap(entries);
  // corrSourcesRemap: anchorIdx → [corr]  (extractors from skipped entries moved here)
  const corrSourcesRemap = new Map();
  for (const [idx, corrs] of corrSources) {
    const effectiveIdx = mjAutoFollowSet.has(idx)
      ? (mjAnchorOf[idx] ?? idx)
      : idx;
    if (!corrSourcesRemap.has(effectiveIdx))
      corrSourcesRemap.set(effectiveIdx, []);
    for (const c of corrs) {
      if (corrSourcesRemap.get(effectiveIdx).includes(c)) continue;
      // Skip extractor if ALL usages are in auto-follow entries — value never used in generated script
      if (
        c.usages &&
        c.usages.length > 0 &&
        c.usages.every((u) => mjAutoFollowSet.has(u.reqIdx))
      )
        continue;
      corrSourcesRemap.get(effectiveIdx).push(c);
    }
  }

  // Default headers: the ones EVERY request of the script sent with the same value (the browser's user agent and
  // language: one value on the requests that recorded them) — the same rule as web_add_auto_header in VuGen. Any other
  // header goes on the requests that sent it (it used to be the first request's headers, sent with every request).
  const defHdrs = {};
  {
    const _absorbed = PageResources.groupPageResources(entries, mjAutoFollowSet, (x) => shouldIncludeEntry(x, S.bgDecisions),
      new Set([...corrSources.keys(), ...corrUsages.keys()])).absorbed;
    const _steps = entries.filter((e, i) => !e.filtered && !e.isMarker && !mjAutoFollowSet.has(i) && !_absorbed.has(i) && shouldIncludeEntry(e, S.bgDecisions));
    const _NEVER = /^(authorization|proxy-authorization|cookie2?|dpop(-pf)?|origin|access-control-request-(method|headers)|referer|content-type)$|csrf|xsrf/i;
    const _vals = {}, _cnt = {}, _names = {};
    for (const e of _steps) {
      const here = new Set();
      for (const [name, v] of Object.entries(filtHdrs(e))) {
        const k = name.toLowerCase();
        if (here.has(k) || _NEVER.test(k)) continue;
        here.add(k);
        if (!(k in _vals)) { _vals[k] = v; _names[k] = name; }
        else if (_vals[k] !== v) _vals[k] = null;
        _cnt[k] = (_cnt[k] || 0) + 1;
      }
    }
    for (const k in _vals)
      if (_vals[k] !== null && (_cnt[k] === _steps.length || k === "user-agent" || k === "accept-language")) defHdrs[_names[k]] = _vals[k];
  }
  const _defLc = {};
  for (const k in defHdrs) _defLc[k.toLowerCase()] = defHdrs[k];
  // Build set of header keys that are dynamic (correlated or unresolved) — exclude from global defaults
  const dynHdrKeysMj = new Set();
  for (const corr of correlations) {
    for (const u of corr.usages) {
      if (u.location === "header")
        dynHdrKeysMj.add((u.key || "").toLowerCase());
    }
  }
  if (S.candidates) {
    for (const cand of S.candidates) {
      for (const cu of cand.usages) {
        if (cu.location === "header")
          dynHdrKeysMj.add((cu.key || "").toLowerCase());
      }
    }
  }
  // When Basic auth credentials are detected, manage the Authorization header explicitly
  // via encodedCredentials — do not treat it as a dynamic/candidate correlation.
  if (_basicAuth) dynHdrKeysMj.delete("authorization");

  // ── module-level declarations ─────────────────────────────────────────────
  const mjHostVarMap = _stPlanHosts(entries);
  const _shMainMj = S.hostParams.main;

  // DPoP helper require (module-level)
  if (S.hasDpop) {
    o +=
      "// DPoP Helper \u2014 EC P-256 key generation and DPoP proof signing\n";
    o += "const { getDpopProof } = require('./dpop-helper.js');\n";
  }
  // Correlations file \u2014 pre-declared extractors shared across all action blocks
  if (hasCorrFile) {
    o += "const corr = require('./correlations');\n";
  }
  if (S.hasDpop || hasCorrFile) o += "\n";

  // Servers
  o += _stDwServerBlock(mjHostVarMap, _shMainMj);
  const _think = _thinkCfg();
  if (_think.mode === "fixed") {
    o += "// Think time between transactions (seconds) — Runtime Settings > Think Time decides how it is used, as in VuGen\n";
    o += "let think_time = " + _think.sec + ";\n\n";
  }

  // Basic auth credentials — set at the start of each iteration (below): load.params only exists inside
  // initialize / action, so computing them here stopped the script before it started
  if (_basicAuth) {
    o += `let encodedCredentials = '';   // Basic sign-in: username:password from the parameters, set in Action\n\n`;
  }

  // Default request options (module-level)
  o += "// Default request options\n";
  o += "load.WebRequest.defaults.returnBody = false;\n";
  o += "load.WebRequest.defaults.downloadHtmlStaticResources = true;\n";
  o += "load.WebRequest.defaults.headers = {\n";
  for (const [k, v] of Object.entries(defHdrs)) {
    // Skip headers that are dynamic (correlated or unresolved candidate) — handled per-request
    if (dynHdrKeysMj.has(k)) continue;
    // Suppress Negotiate/NTLM tokens — session-specific, handled by setUserCredentials
    if (
      k.toLowerCase() === "authorization" &&
      /^(negotiate|ntlm)\s/i.test(v)
    )
      continue;
    // Substitute any correlated value embedded inside a default header string
    let dv = v;
    let isDynDef = false;
    for (const c of correlations) {
      for (const u of c.usages) {
        const rawVal = u.tokenValue || u.originalValue;
        if (rawVal && dv.includes(rawVal)) {
          dv = dv.split(rawVal).join(`\x00DYNSTART_${_listRef(c, u, "devweb")}\x00DYNEND`);
          isDynDef = true;
        }
      }
    }
    if (isDynDef) {
      const expr = escTpl(dv).replace(
        /\x00DYNSTART_([^]+?)\x00DYNEND/g,
        "${load.global.$1}",
      ).replace(/\x00DYNRND_([^]+?)\x00DYNEND/g, (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`);
      o += `    "${escJs(k)}": \`${expr}\`,\n`;
    } else {
      o += `    "${escJs(k)}": ${subHdrValMj(v, mjHostVarMap)},\n`;
    }
  }
  o += "};\n\n";

  // Transaction declarations (module-level)
  const txnNames = S.txns.map((t) => t.name);
  const hasMarkers = txnNames.length > 0;
  o += "// Transaction declarations\n";
  if (hasMarkers) {
    txnNames.forEach((nm, i) => {
      const tsNum = String(i + 1).padStart(2, "0");
      const scName = `${_scId()}_${tsNum}_${nm.replace(/^[Tt]\d+[_-]/, "").toUpperCase()}`;
      o += `let TS${tsNum} = new load.Transaction("${scName}");\n`;
    });
  } else {
    o += 'let TS01 = new load.Transaction("' + _scId() + '_01_Transaction");\n';
  }
  o += "\n";

  // Global correlation variables (module-level) — cookie-only correlations suppressed
  // because the runtime cookie jar handles them automatically (no code needed).
  if (nonGenCorrs.length > 0) {
    o += "// Correlated dynamic values — extracted at runtime\n";
    for (const c of nonGenCorrs) {
      if (c.extractorType === 'array_reconstruct') {
        // Emit null initializers for each column varName, not the array key itself
        for (const col of (c.extractorConfig && c.extractorConfig.columns) || []) {
          o += `load.global.${col.varName} = null;\n`;
        }
      } else {
        o += `load.global.${c.name} = null;\n`;
      }
    }
    o += "\n";
  }
  if (S.candidates && S.candidates.length > 0) {
    const hdrCands = S.candidates.filter((c) =>
      c.usages.some((u) => u.location === "header"),
    );
    if (hdrCands.length > 0) {
      o +=
        "// Unresolved dynamic headers — add extractors on the responses that set these values\n";
      for (const cand of hdrCands) {
        const safeHint = sanitizeCandHint(cand.hint);
        o += `load.global.${safeHint} = null; // TODO: add extractor\n`;
      }
      o += "\n";
    }
    const otherCands = S.candidates.filter(
      (c) => !c.usages.some((u) => u.location === "header"),
    );
    if (otherCands.length > 0) {
      o +=
        "// TODO: Unresolved correlations — source response body was not captured in HAR.\n";
      o +=
        '// Re-record with DevTools "Disable cache" enabled (\u2699 \u2192 Disable cache) to trace source.\n';
      o +=
        "// Once the extraction source is identified, add a TextCheckExtractor or JsonPathExtractor\n";
      o +=
        "// to the response that returns the value, and assign it to load.global.<name>.\n";
      for (const cand of otherCands) {
        const safeHint = sanitizeCandHint(cand.hint);
        const usedAt = (cand.usages || [])
          .map((u) => u.reqUrl || u.reqIdx)
          .filter(Boolean)
          .slice(0, 2)
          .join(", ");
        o += `//   • ${safeHint} — used in: ${usedAt || "request body"}\n`;
      }
      o += "\n";
    }
  }

  // ── Module-level gen_* functions — declared before initialize so callable from any action ──
  const genCorrsMj = correlations.filter((c) => c.extractorType === "generate");
  if (genCorrsMj.length > 0) {
    o += "// Dynamic token generators — return a fresh value each time they are called\n";
    for (const c of genCorrsMj) {
      const pat = c.extractorConfig.pattern || "alphanumeric";
      const len = c.extractorConfig.length || 19;
      o += `function gen_${c.name}() {\n`;
      if (pat === "uuid") o += `    return load.utils.uuid();\n`;
      else if (pat === "hex64")
        o += `    return load.utils.randomString(64, {hex: true});\n`;
      else if (pat === "hex32")
        o += `    return load.utils.randomString(32, {hex: true});\n`;
      else if (pat === "hex16")
        o += `    return load.utils.randomString(16, {hex: true});\n`;
      else o += `    return load.utils.randomString(${len});\n`;
      o += `}\n`;
    }
    o += "\n";
  }

  // Date helper functions — only emitted when date patterns were found in the HAR
  o += emitDateHelpers(_dateFns);

  // ── initialize ────────────────────────────────────────────────────────────
  const AUTH_LABELS_JS = {
    kerberos: "Kerberos",
    ntlm: "NTLM",
    negotiate: "Negotiate (Kerberos/NTLM)",
    basic: "Basic",
    digest: "Digest",
  };
  o += 'load.initialize("Initialize", async function() {\n';
  o += '    load.log("Initializing Vuser " + load.config.user.userId, load.LogLevel.debug);\n';

  if (S.hasDpop) {
    o +=
      "    // DPoP key pair \u2014 generated once, reused for all proofs in this VUser\n";
    o += "    load.global.dpop_jwk = null;\n\n";
  }
  if (S.auth && AUTH_LABELS_JS[S.auth.type]) {
    const lbl = AUTH_LABELS_JS[S.auth.type];
    o += `    // ${lbl} Authentication\n`;
    if (S.auth.type === "kerberos" || S.auth.type === "negotiate") {
      o += `    // Runtime Settings: Replay -> enableIntegratedAuthentication: true\n`;
      o += `    // Runtime Settings: Replay -> useCanonicalNameInSPN: true\n`;
    } else if (S.auth.type === "ntlm") {
      o += `    // Runtime Settings: Replay -> enableIntegratedAuthentication: true\n`;
    }
    const hostArg =
      S.auth.type === "basic" || S.auth.type === "digest"
        ? '"*"'
        : `"${S.auth.hostKey || S.auth.host || "server"}"`;
    const isWinAuth =
      S.auth.type === "kerberos" ||
      S.auth.type === "ntlm" ||
      S.auth.type === "negotiate";
    o += `    load.setUserCredentials({\n`;
    o += `        username: load.params['username'],\n`;
    o += `        password: load.params['password'],\n`;
    if (isWinAuth) o += `        domain: load.params['domain'],\n`;
    o += `        host: ${hostArg}\n`;
    o += `    });\n\n`;
  }
  const _setupEntriesMj = getSetupEntries(entries, S.bgDecisions);
  if (_setupEntriesMj.length > 0) {
    o += '\n    // Setup requests — background-detected endpoints, run once at initialize\n';
    for (const _se of _setupEntriesMj) {
      o += `    await (new load.WebRequest({ url: '${escJs(_se.url || '')}', method: '${(_se.method || 'GET').toUpperCase()}' })).send();\n`;
    }
    o += '\n';
  }
  o += '    load.log("Initialization complete", load.LogLevel.debug);\n';
  o += "});\n\n";

  // ── action ────────────────────────────────────────────────────────────────
  o += 'load.action("Action", async function() {\n';
  o += '    load.log("Starting action - Iteration " + load.config.runtime.iteration, load.LogLevel.debug);\n';
  if (_basicAuth) {
    o += `    encodedCredentials = btoa(\`\${load.params.${_basicAuth.userKey}}:\${load.params.${_basicAuth.passKey}}\`);\n`;
  }
  if (S.hasPkce) {
    o += "    // PKCE — generate fresh code_verifier + code_challenge for this iteration\n";
    o += "    {\n";
    o += "        const _pkceChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';\n";
    o += "        const _vBytes = crypto.getRandomValues(new Uint8Array(43));\n";
    o += "        load.global.pkce_verifier = Array.from(_vBytes).map(b => _pkceChars[b % _pkceChars.length]).join('');\n";
    o += "        const _hBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(load.global.pkce_verifier));\n";
    o += "        load.global.pkce_challenge = btoa(String.fromCharCode(...new Uint8Array(_hBuf)))\n";
    o += "            .replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');\n";
    o += "    }\n\n";
  }
  if (!hasMarkers) {
    o += "    TS01.start();\n\n";
  }
  // Build concurrent group map from HAR timing overlap.
  // Entries with extractors (response capture) and DPoP entries stay sequential.
  const _mjExclude = new Set();
  for (let _i = 0; _i < entries.length; _i++) {
    const _e = entries[_i];
    const _hasSrc = corrSourcesRemap.has(_i) && (corrSourcesRemap.get(_i) || []).some((c) => !_noExtractor(c) && !isSuppressibleCookieCorr(c));
    if (_hasSrc) _mjExclude.add(_i);
    if (S.hasDpop && (_e.reqHdrs || []).some((h) => /^dpop(-pf)?$/i.test(h.name))) _mjExclude.add(_i);
  }
  // a request that sends a generated UUID stays on its own: the new value is set right before it, never inside Promise.all
  for (const c of correlations) if (c.extractorType === "uuid") for (const u of c.usages || []) _mjExclude.add(u.reqIdx);
  const _uuidDoneJ = new Set();
  // Static resources (CSS/JS/images…) belong to their page request, not separate requests
  const mjPageRes = PageResources.groupPageResources(entries, mjAutoFollowSet, (x) => shouldIncludeEntry(x, S.bgDecisions),
    new Set([...corrSources.keys(), ...corrUsages.keys()])); // correlation sources/usages stay standalone requests
  const mjGroupMap = buildConcurrentGroups(entries, mjAutoFollowSet, _mjExclude, mjPageRes.absorbed);

  let currentTxn = null; // {name, tsNum}

  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];

    // Handle transaction markers
    if (e.isMarker) {
      if (e.markerType === "start") {
        const ti = txnNames.indexOf(e.txnName);
        const tsNum = String(ti + 1).padStart(2, "0");
        currentTxn = { name: e.txnName, tsNum };
        o += `    TS${tsNum}.start();\n\n`;
      } else {
        if (currentTxn) {
          o += `    TS${currentTxn.tsNum}.stop();\n`;
          // think time between transactions, not after the last one (Runtime Settings > Think Time applies)
          const _tt = entries.some((x, j) => j > idx && x.isMarker && x.markerType === "end") ? _thinkAfter(entries, idx) : null;
          o += _tt == null ? "\n" : _think.mode === "fixed" ? `    load.thinkTime(think_time);\n\n` : `    load.thinkTime(${_tt});\n\n`;
          currentTxn = null;
        }
      }
      continue;
    }

    if (e.filtered) continue;
    if (!shouldIncludeEntry(e, S.bgDecisions)) continue;
    if (mjPageRes.absorbed.has(idx)) continue; // downloaded as part of its page request

    // Skip auto-follow redirect entries (300-303/307) and 401 challenge entries — VuGen handles these automatically.
    // Correlation extractors have been re-anchored to the triggering entry above.
    if (mjAutoFollowSet.has(idx)) {
      o += `    // HTTP ${e.status} → VuGen auto-follows redirect to ${escJs(e.url)} (omitted)\n`;
      continue;
    }

    // Determine concurrent group membership — drives Promise.all grouping and indentation
    const _ginfo = mjGroupMap.get(idx);
    const _inGrp = !!(_ginfo && _ginfo.size >= 2);
    const _grpFirst = !_ginfo || _ginfo.pos === 0;
    const _grpLast  = !_ginfo || _ginfo.pos === _ginfo.size - 1;
    const ind = _inGrp ? "        " : "    ";        // request-line indent (8 or 4 spaces)
    const pi  = _inGrp ? "            " : "        ";  // property indent (12 or 8 spaces)
    const si  = _inGrp ? "                " : "            "; // sub-item indent (16 or 12 spaces)

    // Count auto-follows triggered by this entry and add a note
    {
      let _j = idx + 1,
        _fc = 0;
      while (_j < entries.length && mjAutoFollowSet.has(_j)) {
        _fc++;
        _j++;
      }
      if (_fc > 0)
        o += `${ind}// Note: VuGen auto-follows ${_fc} redirect(s) after this request — extractors scan the final response\n`;
    }

    const rn = (() => {
      const base = rqName(e.url);
      nc[base] = (nc[base] || 0) + 1;
      return nc[base] > 1 ? base + "_" + nc[base] : base;
    })();
    const numStr = String(rid).padStart(2, "0");
    const varN = `webResponse_${numStr}`;
    const hasSrc =
      corrSourcesRemap.has(idx) &&
      (corrSourcesRemap.get(idx) || []).some(
        (c) => !_noExtractor(c) && !isSuppressibleCookieCorr(c),
      );
    const reqUsages = corrUsages.get(idx) || [];

    // Build headers (only diff from defaults, apply correlation replacements)
    const allHdrs = filtHdrs(e);
    const extraHdrs = {}; // k → {value, dynamic, expr}
    for (const [k, v] of Object.entries(allHdrs)) {
      // Basic auth: replace raw base64 with parameterised encodedCredentials expression
      if (_basicAuth && k.toLowerCase() === "authorization" && v.includes(_basicAuth.b64)) {
        extraHdrs[k] = { dynamic: true, expr: `Basic \${encodedCredentials}` };
        continue;
      }
      const hdrUsage = reqUsages.find(
        (u) =>
          u.location === "header" &&
          u.key.toLowerCase() === k.toLowerCase(),
      );
      if (hdrUsage) {
        if (hdrUsage.extractorType === "generate") {
          // Call per-request generator inline — only this request gets the fresh token
          extraHdrs[k] = {
            dynamic: true,
            expr: `\${gen_${hdrUsage.name}()}`,
          };
          continue;
        }
        // Replace with dynamic expression — also substitute hostname in prefix
        let rawPfx = hdrUsage.prefix || "";
        for (const [_hh, _hv] of Object.entries(mjHostVarMap).sort(
          (a, b) => b[0].length - a[0].length,
        )) {
          if (!_hh) continue;
          const _re = _hh.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          rawPfx = rawPfx.replace(
            new RegExp(
              "(https?://)" + _re + "(:[0-9]+)?(?=[/?#\\s\"'`]|$)",
              "g",
            ),
            "$1\x00HDRH_" + _hv + "\x00$2",
          );
        }
        const subPfx = escTpl(rawPfx).replace(
          /\x00HDRH_([^\x00]+)\x00/g,
          "${$1}",
        );
        const expr = subPfx
          ? `${subPfx}\${load.global.${hdrUsage.name}}`
          : `\${load.global.${hdrUsage.name}}`;
        extraHdrs[k] = { dynamic: true, expr };
      } else if (k.toLowerCase() === "accept" && v === "*/*") {
        // DevWeb default — never needed
      } else if (
        k.toLowerCase() === "authorization" &&
        /^(negotiate|ntlm)\s/i.test(v)
      ) {
        // Negotiate/NTLM challenge — handled by load.setUserCredentials, never emit as static header
      } else if (
        _defLc[k.toLowerCase()] === undefined ||
        _defLc[k.toLowerCase()] !== v ||
        dynHdrKeysMj.has(k)
      ) {
        // Check if this header value is an unresolved candidate — never emit static dynamic values
        let candHintMj = null;
        if (S.candidates) {
          for (const cand of S.candidates) {
            if (
              cand.usages.some(
                (cu) =>
                  cu.location === "header" &&
                  (cu.key || "").toLowerCase() === k.toLowerCase(),
              )
            ) {
              candHintMj = sanitizeCandHint(cand.hint);
              break;
            }
          }
        }
        extraHdrs[k] = {
          dynamic: false,
          value: v,
          todo: candHintMj || null,
        };
      }
    }
    // Substitute correlated values embedded inside non-correlation header strings
    // e.g. jsessionid in Referer URL, or a token embedded mid-string in a custom header
    for (const [k, hh] of Object.entries(extraHdrs)) {
      if (hh.dynamic) continue; // already a full correlation replacement
      let v = hh.value;
      let changed = false;
      for (const c of correlations) {
        for (const u of c.usages) {
          const rawVal = u.tokenValue || u.originalValue;
          if (rawVal && v.includes(rawVal)) {
            v = v.split(rawVal).join(`\x00DYNSTART_${_listRef(c, u, "devweb")}\x00DYNEND`);
            changed = true;
          }
        }
      }
      if (changed) {
        // Also substitute hostnames in non-placeholder portions before escaping
        let vSub = v;
        for (const [_hh, _hv] of Object.entries(mjHostVarMap).sort(
          (a, b) => b[0].length - a[0].length,
        )) {
          if (!_hh) continue;
          const _re = _hh.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          vSub = vSub.replace(
            new RegExp(
              "(https?://)" + _re + "(:[0-9]+)?(?=[/?#\\s\"'`\\x00]|$)",
              "g",
            ),
            "$1\x00HDRH_" + _hv + "\x00$2",
          );
        }
        const expr = escTpl(vSub)
          .replace(/\x00DYNSTART_([^]+?)\x00DYNEND/g, "${load.global.$1}")
          .replace(/\x00DYNRND_([^]+?)\x00DYNEND/g, (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`  )
          .replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}");
        extraHdrs[k] = { dynamic: true, expr };
      }
    }

    // Array reconstruction: detect body_array usages for this request
    const _arrReconstrForReq = correlations.filter(
      (c) => c.extractorType === 'array_reconstruct' &&
             c.usages.some((u) => u.reqIdx === idx && u.location === 'body_array'),
    );

    // Build body with correlation replacements
    let bodyText = null;
    let bodyHasDynamic = false;
    // Sentinel map: sentinel string → JS variable reference for array reconstruct
    const _arrSentinelMap = new Map();
    if (e.body && e.body.text) {
      bodyText = e.body.text;
      // Replace array keys with sentinels BEFORE other substitutions
      if (_arrReconstrForReq.length > 0) {
        const bodyMimeTmp = ((e.body && e.body.mimeType) || '').split(';')[0].trim();
        if (bodyMimeTmp === 'application/json' || bodyMimeTmp === 'text/json') {
          try {
            const _bObj = JSON.parse(bodyText);
            let _modified = false;
            for (const c of _arrReconstrForReq) {
              for (const u of c.usages) {
                if (u.reqIdx !== idx || u.location !== 'body_array') continue;
                const arrKey = u.key || (c.extractorConfig && c.extractorConfig.targetArrayKey);
                if (!arrKey) continue;
                const sentinel = '@@ARRAY_RECONSTR_' + arrKey + '@@';
                const varRef = `_${c.name}_arr`;
                // Try top-level first, then deep-search for nested array keys
                const _replaced = Object.prototype.hasOwnProperty.call(_bObj, arrKey) && Array.isArray(_bObj[arrKey])
                  ? (_bObj[arrKey] = sentinel, true)
                  : _deepReplaceArrayKey(_bObj, arrKey, sentinel);
                if (_replaced) {
                  _arrSentinelMap.set(sentinel, varRef);
                  _modified = true;
                }
              }
            }
            if (_modified) {
              bodyText = JSON.stringify(_bObj, null, 2);
              bodyHasDynamic = true; // force template literal path
            }
          } catch {}
        }
      }
      // Resolved correlations — replace in body (JSON, form-urlencoded, XML)
      const bodyUsages = reqUsages.filter(
        (u) =>
          u.location === "body_json" ||
          u.location === "body_form" ||
          u.location === "body_xml",
      );
      for (const u of bodyUsages) {
        const rawVal = u.tokenValue || u.originalValue;
        // Try exact, URL-encoded, and URL-decoded variants
        const variants = [
          rawVal,
          encodeURIComponent(rawVal),
          decodeURIComponent(rawVal || ""),
          String(rawVal).replace(/ /g, "+"),
        ];
        let _bodyReplaced = false;
        for (const sv of variants) {
          if (sv && bodyText.includes(sv)) {
            bodyText = bodyText.replace(sv, `\x00DYNSTART_${u.name}\x00DYNEND`);
            bodyHasDynamic = true;
            _bodyReplaced = true;
            break;
          }
        }
        // 5th variant: JSON-escaped form — catches values embedded as JSON string values
        // e.g. {"json":"{\"condition\":\"or\"}"} where rawVal = {"condition":"or"}
        if (!_bodyReplaced) {
          const _jv = _jsonStrEscVariant(rawVal);
          if (_jv && bodyText.includes(_jv)) {
            bodyText = bodyText.replace(_jv, `\x00DYNJSON_${u.name}\x00DYNEND`);
            bodyHasDynamic = true;
          }
        }
      }
      // Standalone anchor replacements from array_reconstruct correlations.
      // Uses the DYNRND sentinel (a random element) — extraction already covered by the
      // array_reconstruct column, so no duplicate load.JsonPathExtractor is emitted.
      for (const c of correlations) {
        if (c.extractorType !== 'array_reconstruct') continue;
        const _anchorVarDW = c.extractorConfig && c.extractorConfig.countVar;
        if (!_anchorVarDW) continue;
        for (const u of c.usages) {
          if (u.reqIdx !== idx || u.location !== 'body_json_standalone') continue;
          const _rawSt = u.tokenValue || u.originalValue;
          if (!_rawSt || !bodyText || !bodyText.includes(_rawSt)) continue;
          bodyText = bodyText.replace(_rawSt, `\x00DYNRND_${_anchorVarDW}\x00DYNEND`);
          bodyHasDynamic = true;
        }
      }
      // Unresolved candidate values — replace with TODO placeholder
      if (S.candidates && S.candidates.length > 0) {
        const eBase = e.url.split("?")[0];
        for (const cand of S.candidates) {
          for (const cu of cand.usages) {
            const cuBase = cu.reqUrl ? cu.reqUrl.split("?")[0] : "";
            if (cuBase !== eBase) continue;
            if (
              cu.location !== "body_form" &&
              cu.location !== "body_json" &&
              cu.location !== "body_xml"
            )
              continue;
            const rawVal = cand.fullValue || cand.value;
            const variants = [
              rawVal,
              encodeURIComponent(rawVal),
              decodeURIComponent(rawVal || ""),
              String(rawVal).replace(/ /g, "+"),
            ];
            let _candReplaced = false;
            for (const sv of variants) {
              if (sv && bodyText.includes(sv)) {
                bodyText = bodyText.replace(
                  sv,
                  `\x00DYNSTART_${cand.hint}\x00DYNEND`,
                );
                bodyHasDynamic = true;
                _candReplaced = true;
                break;
              }
            }
            if (!_candReplaced) {
              const _jv = _jsonStrEscVariant(rawVal);
              if (_jv && bodyText.includes(_jv)) {
                bodyText = bodyText.replace(_jv, `\x00DYNJSON_${cand.hint}\x00DYNEND`);
                bodyHasDynamic = true;
              }
            }
          }
        }
      }
      // Parameter substitution — replace user-entered values with load.params.*
      if (S.params && S.params.length > 0) {
        for (const param of S.params) {
          for (const pu of param.usages) {
            if (pu.reqIdx !== idx) continue;
            if (
              pu.location !== "body_form" &&
              pu.location !== "body_json" &&
              pu.location !== "body_xml"
            )
              continue;
            // Skip if this value should be replaced by a date helper function
            if (_dateRecMs && detectDateSubstitution(String(param.value), _dateRecMs)) continue;
            const rawVal = param.value;
            const variants = [
              rawVal,
              encodeURIComponent(rawVal),
              decodeURIComponent(rawVal || ""),
              String(rawVal).replace(/ /g, "+"),
            ];
            let _paramReplaced = false;
            for (const sv of variants) {
              if (sv && bodyText.includes(sv)) {
                bodyText = bodyText.replace(
                  sv,
                  `\x00PARAM_${param.csvKey}\x00PARAMEND`,
                );
                bodyHasDynamic = true;
                _paramReplaced = true;
                break;
              }
            }
            if (!_paramReplaced) {
              const _jv = _jsonStrEscVariant(rawVal);
              if (_jv && bodyText.includes(_jv)) {
                bodyText = bodyText.replace(_jv, `\x00PARAMJSON_${param.csvKey}\x00PARAMEND`);
                bodyHasDynamic = true;
              }
            }
          }
        }
      }
    }

    // Build URL with correlation and param query substitutions
    let urlOut = e.url,
      urlHasDynamic = false;
    // URL path substitutions: matrix params (;jsessionid=xxx) AND REST path segment UUIDs
    const mjPathUsages = reqUsages.filter(
      (u) => u.location === "url_path" || u.location === "url_path_seg",
    );
    for (const u of mjPathUsages) {
      const rawVal = u.tokenValue || u.originalValue;
      if (rawVal && urlOut.includes(rawVal)) {
        urlOut = urlOut.replace(rawVal, `\x00DYNSTART_${u.name}\x00DYNEND`);
        urlHasDynamic = true;
      }
    }
    const queryUsages = reqUsages.filter((u) => u.location === "query");
    for (const u of queryUsages) {
      const rawVal = u.tokenValue || u.originalValue;
      const variants = [
        rawVal,
        encodeURIComponent(rawVal),
        decodeURIComponent(rawVal || ""),
        String(rawVal).replace(/ /g, "+"),
      ];
      const _uqSentinel = `\x00DYNSTART_${u.name}\x00DYNEND`;
      for (const sv of variants) {
        if (sv && urlOut.includes(sv)) {
          urlOut = urlOut.replace(sv, _uqSentinel);
          urlHasDynamic = true;
          break;
        }
      }
    }
    if (S.params && S.params.length > 0) {
      for (const param of S.params) {
        for (const pu of param.usages) {
          if (pu.reqIdx !== idx || pu.location !== "query") continue;
          // Skip if this value should be replaced by a date helper function
          if (_dateRecMs) {
            let _dpDec;
            try { _dpDec = decodeURIComponent(String(param.value).replace(/\+/g, " ")); } catch { _dpDec = String(param.value); }
            if (detectDateSubstitution(String(param.value), _dateRecMs, e.startMs) ||
                (_dpDec !== String(param.value) && detectDateSubstitution(_dpDec, _dateRecMs, e.startMs))) {
              continue;
            }
          }
          const rawVal = param.value;
          const variants = [
            encodeURIComponent(rawVal),
            rawVal,
            String(rawVal).replace(/ /g, "+"),
          ];
          for (const sv of variants) {
            if (sv && urlOut.includes(sv)) {
              urlOut = urlOut.replace(
                sv,
                `\x00PARAM_${param.csvKey}\x00PARAMEND`,
              );
              urlHasDynamic = true;
              break;
            }
          }
        }
      }
    }

    // Server parameters — every server becomes its parameter name (shared/host-params.js)
    for (const [_uh, _uv] of Object.entries(mjHostVarMap).sort(
      (a, b) => b[0].length - a[0].length,
    )) {
      if (!_uh) continue;
      const _ure = new RegExp(
        "^(https?://)" +
          _uh.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
          "(:[0-9]+)?(?=[/?#]|$)",
      );
      const _um = urlOut.match(_ure);
      if (_um) {
        urlOut =
          _um[1] +
          "\x00SRVHOST_" +
          _uv +
          "\x00" +
          (_um[2] || "") +
          urlOut.slice(_um[0].length);
        urlHasDynamic = true;
        break;
      }
    }

    // Split urlOut into base URL + query string parts
    const qMarkIdx = urlOut.indexOf("?");
    let urlBaseOut = urlOut,
      urlQsOut = "";
    if (qMarkIdx >= 0) {
      urlBaseOut = urlOut.slice(0, qMarkIdx);
      urlQsOut = urlOut.slice(qMarkIdx + 1);
    }
    const urlBaseDyn = urlBaseOut.includes("\x00");

    const srcCorrsForReq = (corrSourcesRemap.get(idx) || []).filter(
      (c) => !_noExtractor(c) && !isSuppressibleCookieCorr(c),
    );

    // New UUIDs for values the browser made — before the request, outside any Promise.all (a group's later member waits)
    if (!_inGrp || _grpFirst) o += _uuidSets(correlations, idx, "devweb", "    ", _uuidDoneJ);

    // Open Promise.all block before the first entry in a concurrent group
    if (_inGrp && _grpFirst) o += `    await Promise.all([\n`;

    const bodyMime = ((e.body && e.body.mimeType) || "")
      .split(";")[0]
      .trim();
    if (bodyMime === "multipart/form-data") {
      o += `${ind}// TODO: Multipart body detected. For file uploads in DevWeb:\n`;
      o += `${ind}// const formData = new load.FormData();\n`;
      o += `${ind}// formData.append('fieldName', load.utils.readFile('filename.pdf'), 'filename.pdf');\n`;
      o += `${ind}// Then use: body: formData  (remove the body property below and replace)\n`;
    }
    o += `${ind}// ${rn}\n`;
    const _pr = mjPageRes.byPage.get(idx);
    if (_pr) {
      const _skip = _pr.skipped.length ? `; ${_pr.skipped.length} failed or repeated not scripted` : "";
      if (!_pr.isPage) o += `${ind}// Resources loaded during this step (no page load in this transaction): ${_pr.extra.length} listed in resources[]${_skip}\n`;
      else if (!_pr.htmlKnown) o += `${ind}// Page HTML was not recorded: its ${_pr.extra.length} resource(s) are listed in resources[]${_skip}\n`;
      else o += `${ind}// Page resources: ${_pr.inHtml.length} images/stylesheets in the page HTML download automatically (downloadHtmlStaticResources)` +
        (_pr.extra.length ? `; ${_pr.extra.length} other (scripts, CSS/JS-loaded files) ${_pr.extra.length===1?"is":"are"} listed in resources[]` : "") +
        (_pr.skipped.length ? `; ${_pr.skipped.length} failed or repeated not scripted` : "") + `\n`;
    }

    // DPoP proof generation — a fresh proof per request (DPoP entries are always sequential). A DPoP proof names the
    // URL this request is sent to (correlated parts included); a DPoP-PF proof keeps the URL it was recorded for.
    // "ath" (hash of the access token) only when the request presents a token — the token this request sends.
    if (S.hasDpop) {
      const dpopHdrs = (e.reqHdrs || []).filter((h) =>
        /^dpop(-pf)?$/i.test(h.name),
      );
      const authU = reqUsages.find((u) => u.location === "header" && /^authorization$/i.test(u.key || ""));
      const authH = (e.reqHdrs || []).find((h) => /^authorization$/i.test(h.name));
      const authM = authH && /^(?:bearer|dpop)\s+(.+)$/i.exec(authH.value || "");
      const tokenJs = authU ? `load.global.${authU.name}` : authM ? `'${authM[1].replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : "";
      for (const dh of dpopHdrs) {
        const dk = dh.name.toLowerCase();
        const varName = dk === "dpop-pf" ? "dpop_pf_proof" : "dpop_proof";
        let htuJs = urlBaseDyn ? "`" + _mjUrlTpl(urlBaseOut) + "`" : subHdrValMj(e.url.split("?")[0].split("#")[0], mjHostVarMap);
        if (dk === "dpop-pf") {
          try {
            const pl = JSON.parse(atob(dh.value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
            if (pl.htu) htuJs = subHdrValMj(String(pl.htu), mjHostVarMap);
          } catch {}
        }
        o += `        load.global.${varName} = getDpopProof(${htuJs}, '${e.method}', load.global.dpop_jwk${dk === "dpop" && tokenJs ? ", " + tokenJs : ""});\n`;
      }
    }

    // Emit array reconstruction builder IIFE before this request (if it uses a body_array)
    if (_arrReconstrForReq.length > 0 && !_inGrp) {
      for (const c of _arrReconstrForReq) {
        const cfg = c.extractorConfig || {};
        const arrKey = cfg.targetArrayKey || c.name;
        const varRef = `_${c.name}_arr`;
        const countVar = cfg.countVar || ((cfg.columns && cfg.columns[0] && cfg.columns[0].varName) || 'items');
        const ind4 = '    ';
        const ind6 = '      ';
        o += `${ind4}// Build ${arrKey} array from correlated values\n`;
        o += `${ind4}const ${varRef} = (() => {\n`;
        o += `${ind6}const _src = load.global.${countVar} || [];\n`;
        o += `${ind6}return _src.map(function(_v, _i) {\n`;
        o += `${ind6}  return {\n`;
        for (const col of (cfg.columns || [])) {
          if (col._placeholder) {
            o += `${ind6}    "${col.targetKey}": "", /* TODO: add ${col.varName} correlation */\n`;
          } else if (col.varName === countVar) {
            o += `${ind6}    "${col.targetKey}": _v || "",\n`;
          } else {
            o += `${ind6}    "${col.targetKey}": (load.global.${col.varName} || [])[_i] || "",\n`;
          }
        }
        for (const sf of (cfg.staticFields || [])) {
          o += `${ind6}    "${sf.targetKey}": ${JSON.stringify(sf.value)},\n`;
        }
        o += `${ind6}  };\n`;
        o += `${ind6}});\n`;
        o += `${ind4}})();\n\n`;
      }
    }

    // Request opening — no `await` inside Promise.all; hasSrc entries are always sequential
    if (_inGrp) {
      o += `${ind}new load.WebRequest({\n`;
    } else if (srcCorrsForReq.length > 0) {
      o += `    const ${varN} = await new load.WebRequest({\n`;
    } else {
      o += `    await new load.WebRequest({\n`;
    }
    o += `${pi}id: ${rid},\n`;
    // Base URL
    if (urlBaseDyn) {
      o += `${pi}url: \`${_mjUrlTpl(urlBaseOut)}\`,\n`;
    } else {
      o += `${pi}url: ${subHdrValMj(e.url.split("?")[0], mjHostVarMap)},\n`;
    }
    // queryString object
    if (urlQsOut) {
      o += `${pi}queryString: {\n`;
      for (const pair of urlQsOut.split("&")) {
        const eqI = pair.indexOf("=");
        const rawK = eqI >= 0 ? pair.slice(0, eqI) : pair;
        const rawV = eqI >= 0 ? pair.slice(eqI + 1) : "";
        let key;
        try {
          key = decodeURIComponent(rawK);
        } catch {
          key = rawK;
        }
        if (rawV.includes("\x00")) {
          let vx = escTpl(rawV);
          vx = vx.replace(
            /\x00DYNSTART_([^]+?)\x00DYNEND/g,
            "${load.global.$1}",
          );
          vx = vx.replace(
            /\x00DYNRND_([^]+?)\x00DYNEND/g,
            (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`
          );
          vx = vx.replace(
            /\x00PARAM_([^]+?)\x00PARAMEND/g,
            "${load.params.$1}",
          );
          const { text: vxSub, changed: vxCh } = subRawMj(
            vx,
            mjHostVarMap,
          );
          const vxFinal = vxCh
            ? vxSub.replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}")
            : vx;
          o += `${si}"${escJs(key)}": \`${vxFinal}\`,\n`;
        } else {
          let val;
          try {
            val = decodeURIComponent(rawV.replace(/\+/g, " "));
          } catch {
            val = rawV;
          }
          const _qds = _dateRecMs ? detectDateSubstitution(val, _dateRecMs, e.startMs) : null;
          if (_qds) {
            const _qcall = _qds.arg !== null ? `${_qds.fn}(${_qds.arg})` : `${_qds.fn}()`;
            o += `${si}"${escJs(key)}": \`\${${_qcall}}\`,\n`;
          } else {
            const _qEmbed = _dateRecMs ? substituteEmbeddedDates(val, _dateRecMs) : null;
            if (_qEmbed) {
              o += `${si}"${escJs(key)}": \`${_qEmbed}\`,\n`;
            } else if (_basicAuth && val === _basicAuth.b64) {
              o += `${si}"${escJs(key)}": \`\${encodedCredentials}\`,\n`;
            } else {
              o += `${si}"${escJs(key)}": ${subHdrValMj(val, mjHostVarMap)},\n`;
            }
          }
        }
      }
      o += `${pi}},\n`;
    }
    o += `${pi}method: "${e.method}",\n`;

    // Inject DPoP headers with dynamic proof values
    if (S.hasDpop) {
      const dpopHdrs = (e.reqHdrs || []).filter((h) =>
        /^dpop(-pf)?$/i.test(h.name),
      );
      for (const dh of dpopHdrs) {
        const dk = dh.name.toLowerCase();
        const varName = dk === "dpop-pf" ? "dpop_pf_proof" : "dpop_proof";
        extraHdrs[dh.name] = {
          dynamic: true,
          expr: `\${load.global.${varName}}`,
        };
      }
    }
    if (Object.keys(extraHdrs).length > 0) {
      o += `${pi}headers: {\n`;
      for (const [k, h] of Object.entries(extraHdrs)) {
        if (h.dynamic) o += `${si}"${escJs(k)}": \`${h.expr}\`,\n`;
        else if (h.todo) {
          // Preserve scheme prefix (Bearer / Token) if present in the original value
          const _schemeMatch = h.value && /^(Bearer|Token|Basic|Digest|API-Key)\s/i.exec(h.value);
          const _prefix = _schemeMatch ? _schemeMatch[0] : "";
          o += `${si}// TODO: corr — add extractor on the response that issues this token.\n`;
          o += `${si}"${escJs(k)}": \`${_prefix}\${load.global.${h.todo}}\`,\n`;
        } else
          o += `${si}"${escJs(k)}": ${subHdrValMj(h.value, mjHostVarMap)},\n`;
      }
      o += `${pi}},\n`;
    }
    // NetLog source: body was not captured — emit TODO comment
    if (
      e._fromNetLog &&
      bodyText === null &&
      e.method !== "GET" &&
      e.method !== "HEAD"
    ) {
      o += `${pi}// TODO: POST body not available in NetLog — add body property with your recorded request body\n`;
    }
    if (bodyText !== null) {
      const isFormBody =
        bodyMime === "application/x-www-form-urlencoded" &&
        bodyText.indexOf("=") >= 0;
      if (isFormBody) {
        const pairs = bodyText.split("&");
        o += `${pi}body: {\n`;
        for (const pair of pairs) {
          const eq = pair.indexOf("=");
          const rawK = eq >= 0 ? pair.substring(0, eq) : pair;
          const rawV = eq >= 0 ? pair.substring(eq + 1) : "";
          let k = rawK;
          try {
            k = decodeURIComponent(rawK.replace(/\+/g, " "));
          } catch (ex) {}
          const hasDyn =
            rawV.includes("\x00DYNSTART_") || rawV.includes("\x00DYNRND_") || rawV.includes("\x00PARAM_");
          if (hasDyn) {
            let vExpr = escTpl(rawV);
            vExpr = vExpr.replace(
              /\x00DYNSTART_([^]+?)\x00DYNEND/g,
              "${load.global.$1}",
            );
            vExpr = vExpr.replace(
              /\x00DYNRND_([^]+?)\x00DYNEND/g,
              (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`
            );
            vExpr = vExpr.replace(
              /\x00PARAM_([^]+?)\x00PARAMEND/g,
              "${load.params.$1}",
            );
            const { text: vSub, changed: vCh } = subRawMj(
              vExpr,
              mjHostVarMap,
            );
            const vFinal = vCh
              ? vSub.replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}")
              : vExpr;
            o += `${si}"${escJs(k)}": \`${vFinal}\`,\n`;
          } else {
            let v = rawV;
            try {
              v = decodeURIComponent(rawV.replace(/\+/g, " "));
            } catch (ex) {}
            const _fds = _dateRecMs ? detectDateSubstitution(v, _dateRecMs) : null;
            if (_fds) {
              const _fcall = _fds.arg !== null ? `${_fds.fn}(${_fds.arg})` : `${_fds.fn}()`;
              o += `${si}"${escJs(k)}": \`\${${_fcall}}\`,\n`;
            } else {
              const _fEmbed = _dateRecMs ? substituteEmbeddedDates(v, _dateRecMs) : null;
              if (_fEmbed) {
                o += `${si}"${escJs(k)}": \`${_fEmbed}\`,\n`;
              } else if (_basicAuth && v === _basicAuth.b64) {
                o += `${si}"${escJs(k)}": \`\${encodedCredentials}\`,\n`;
              } else {
                o += `${si}"${escJs(k)}": ${subHdrValMj(v, mjHostVarMap)},\n`;
              }
            }
          }
        }
        o += `${pi}},\n`;
      } else if (bodyHasDynamic) {
        let esc1 = escTpl(bodyText);
        esc1 = esc1.replace(
          /\x00DYNSTART_([^]+?)\x00DYNEND/g,
          "${load.global.$1}",
        );
        // DYNRND (a rebuilt list's standalone value): a random element of the extracted array at runtime
        esc1 = esc1.replace(
          /\x00DYNRND_([^]+?)\x00DYNEND/g,
          (_, nm) => `\${(load.global.${nm}||[]).length?load.global.${nm}[Math.floor(Math.random()*load.global.${nm}.length)]:''}`
        );
        // JSON-in-JSON: re-escape the value at runtime so it is safe inside a JSON string value
        esc1 = esc1.replace(
          /\x00DYNJSON_([^]+?)\x00DYNEND/g,
          (_, nm) => '${JSON.stringify(load.global.' + nm + "||'').slice(1,-1)}",
        );
        esc1 = esc1.replace(
          /\x00PARAM_([^]+?)\x00PARAMEND/g,
          "${load.params.$1}",
        );
        esc1 = esc1.replace(
          /\x00PARAMJSON_([^]+?)\x00PARAMEND/g,
          (_, k) => '${JSON.stringify(load.params.' + k + "||'').slice(1,-1)}",
        );
        // Replace array reconstruction sentinels: "@@ARRAY_RECONSTR_key@@" → ${JSON.stringify(_key_arr)}
        for (const [sentinel, varRef] of _arrSentinelMap) {
          esc1 = esc1.replace(
            new RegExp('"' + sentinel.replace(/[@@]/g, '\\$&') + '"', 'g'),
            '${JSON.stringify(' + varRef + ')}',
          );
        }
        // Apply hostname substitution to the already-resolved expression (hostname sub on static parts)
        const { text: esc1Sub, changed: esc1Ch } = subRawMj(
          esc1,
          mjHostVarMap,
        );
        const esc1Final = esc1Ch
          ? esc1Sub.replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}")
          : esc1;
        o += `${pi}body: \`${esc1Final}\`,\n`;
      } else if (
        bodyMime === "application/json" ||
        bodyMime === "text/json"
      ) {
        // Pretty-print JSON body as formatted JS object literal
        const { text: bSub, changed: bCh } = subRawMj(
          bodyText,
          mjHostVarMap,
        );
        if (bCh) {
          o += `${pi}body: \`${escTpl(bSub).replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}")}\`,\n`;
        } else {
          try {
            const parsed = JSON.parse(bodyText);
            // Build substitution map for JSON string/number values:
            // includes both date patterns and encoded credentials.
            const _jsonDates = new Map();
            // _jsonEmbedded: complex strings containing embedded non-padded datetime substrings
            const _jsonEmbedded = new Map();
            if (_basicAuth) {
              // encodedCredentials variable replaces the raw base64 value
              _jsonDates.set(_basicAuth.b64, "encodedCredentials");
            }
            if (_dateRecMs) {
              (function _findJd(v) {
                if (typeof v === "string") {
                  if (!_jsonDates.has(v) && !_jsonEmbedded.has(v)) {
                    const ds = detectDateSubstitution(v, _dateRecMs);
                    if (ds) {
                      _jsonDates.set(v, ds.arg !== null ? `${ds.fn}(${ds.arg})` : `${ds.fn}()`);
                    } else {
                      const emb = substituteEmbeddedDates(v, _dateRecMs);
                      if (emb) _jsonEmbedded.set(v, emb);
                    }
                  }
                } else if (typeof v === "number") {
                  const sk = String(v);
                  if (!_jsonDates.has(sk)) {
                    const ds = detectDateSubstitution(sk, _dateRecMs);
                    if (ds) _jsonDates.set(sk, ds.arg !== null ? `${ds.fn}(${ds.arg})` : `${ds.fn}()`);
                  }
                } else if (Array.isArray(v)) { v.forEach(_findJd); }
                else if (v && typeof v === "object") { Object.values(v).forEach(_findJd); }
              })(parsed);
            }
            if (_jsonDates.size > 0 || _jsonEmbedded.size > 0) {
              // Render as a JS object literal where each substituted field gets its own
              // template literal value — avoids nested template literal syntax errors.
              function _renderJsVal(v, depth) {
                const ind = "    ".repeat(depth);
                const indm1 = "    ".repeat(depth - 1);
                if (v === null) return "null";
                if (typeof v === "boolean") return String(v);
                if (typeof v === "number") {
                  const sk = String(v);
                  // Epoch date → plain function call (no template literal needed)
                  return _jsonDates.has(sk) ? _jsonDates.get(sk) : sk;
                }
                if (typeof v === "string") {
                  // Standalone date / credential → `${fn()}` template literal
                  if (_jsonDates.has(v)) return `\`\${${_jsonDates.get(v)}}\``;
                  // Embedded dates → `$query={...'${fn()}'...}` template literal
                  if (_jsonEmbedded.has(v)) return `\`${_jsonEmbedded.get(v)}\``;
                  return JSON.stringify(v);
                }
                if (Array.isArray(v)) {
                  if (!v.length) return "[]";
                  return `[\n${v.map(i => `${ind}${_renderJsVal(i, depth + 1)}`).join(",\n")}\n${indm1}]`;
                }
                if (typeof v === "object") {
                  const keys = Object.keys(v);
                  if (!keys.length) return "{}";
                  const pairs = keys.map(k => `${ind}${JSON.stringify(k)}: ${_renderJsVal(v[k], depth + 1)}`).join(",\n");
                  return `{\n${pairs}\n${indm1}}`;
                }
                return JSON.stringify(v);
              }
              const _rendered = _renderJsVal(parsed, 1);
              const _rLines = _rendered.split("\n");
              o += `${pi}body: ${_rLines.map((l, i) => (i === 0 ? l : pi + l)).join("\n")},\n`;
            } else {
              const lines = JSON.stringify(parsed, null, 4).split("\n");
              o += `${pi}body: ${lines.map((l, i) => (i === 0 ? l : pi + l)).join("\n")},\n`;
            }
          } catch {
            o += `${pi}body: \`${escTpl(bodyText)}\`,\n`;
          }
        }
      } else {
        const { text: bSub, changed: bCh } = subRawMj(
          bodyText,
          mjHostVarMap,
        );
        if (bCh)
          o += `${pi}body: \`${escTpl(bSub).replace(/\x00HDRH_([^\x00]+)\x00/g, "${$1}")}\`,\n`;
        else o += `${pi}body: \`${escTpl(bodyText)}\`,\n`;
      }
    }
    if (srcCorrsForReq.length > 0) {
      o += `${pi}returnBody: true,\n`;
      // Flatten extractors: array_reconstruct emits one extractor ref per column
      const extractorRefs = srcCorrsForReq.flatMap((c) => {
        if (c.extractorType === 'array_reconstruct') {
          return ((c.extractorConfig && c.extractorConfig.columns) || [])
            .map(col => `corr.${col.varName}Extractor`);
        }
        return [`corr.${c.name}Extractor`];
      });
      o += `${pi}extractors: [${extractorRefs.join(", ")}],\n`;
    }
    if (_pr && _pr.extra.length) {
      o += `${pi}resources: [\n`;
      for (const ri of _pr.extra) o += `${si}${subHdrValMj(entries[ri].url, mjHostVarMap)},\n`;
      o += `${pi}],\n`;
    }
    // Request closing — concurrent: .send(), + optional Promise.all close; sequential: .send();\n\n
    if (_inGrp) {
      o += `${ind}}).send(),\n`;
      if (_grpLast) o += `    ]);\n\n`;
    } else {
      o += `    }).send();\n\n`;
      // Store extracted values (only for sequential entries with extractors)
      if (srcCorrsForReq.length > 0) {
        for (const c of srcCorrsForReq) {
          if (c.extractorType === 'array_reconstruct') {
            for (const col of (c.extractorConfig && c.extractorConfig.columns) || []) {
              o += `    load.global.${col.varName} = ${varN}.extractors.${col.varName};\n`;
            }
          } else {
            o += `    load.global.${c.name} = ${varN}.extractors.${c.name};\n`;
            if (_isList(c)) o += _listPicker(c, "devweb");
          }
        }
        o += "\n";
      }
    }
    rid++;
  }

  // Close TS01 and the action block (only when no transaction markers defined)
  if (!hasMarkers) {
    o += "    TS01.stop();\n\n";
  }
  o += '    load.log("Action complete", load.LogLevel.debug);\n';
  o += "});\n\n";

  // ── finalize ──────────────────────────────────────────────────────────────
  o += 'load.finalize("Finalize", async function() {\n';
  o += '    load.log("Finalizing Vuser " + load.config.user.userId, load.LogLevel.debug);\n';
  o += "    // Cleanup code here if needed\n";
  o += '    load.log("Finalization complete", load.LogLevel.debug);\n';
  o += "});\n";
  return _stDwDropUnusedServers(o, mjHostVarMap);
}

// DevWeb servers — the same rule as VuGen's set_server(): a user argument with the parameter's name wins (rts.yml
// userArguments, or -userArgs), else the recorded server. Same as both converters.
function _stDwServerBlock(map, main) {
  const e = Object.entries(map || {});
  if (!e.length) return "";
  let o =
    "// Servers — change a value here to run against another environment, or set a user argument with the same\n" +
    "// name (rts.yml userArguments, or -userArgs) — it wins over the value here\n";
  for (const [h, v] of e) o += `const ${v} = load.config.user.args["${v}"] || '${h}';${h === main ? "   // main application" : ""}\n`;
  return o + "\n";
}
// A server that ended up in no URL, header or body of the script is not declared
function _stDwDropUnusedServers(o, map) {
  const e = Object.entries(map || {});
  let dropped = 0;
  for (const [h, v] of e) {
    const decl = `const ${v} = load.config.user.args["${v}"] || '${h}';`;
    const i = o.indexOf(decl);
    if (i < 0) continue;
    const eol = o.indexOf("\n", i);
    if (!(o.slice(0, i) + o.slice(eol)).includes("${" + v + "}")) {
      o = o.slice(0, i) + o.slice(eol + 1);
      dropped++;
    }
  }
  if (e.length && dropped === e.length) o = o.replace(/\/\/ Servers — change a value here[^\n]*\n\/\/ name \(rts\.yml[^\n]*\n\n/, "");
  return o;
}

// ═══════════════════════════════════════════════════════════════════════════
// WEB HTTP/HTML CODE GENERATOR
// ═══════════════════════════════════════════════════════════════════════════
function genActionC(entries, correlations) {
  const nc = {};
  function name(url) {
    let r = "request";
    try {
      const p = new URL(url);
      const segs = p.pathname.split("/").filter(Boolean);
      r = segs[segs.length - 1] || p.hostname.split(".")[0] || "req";
      r =
        r
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9]/g, "_")
          .replace(/^_+|_+$/g, "")
          .replace(/_+/g, "_")
          .substring(0, 24) || "request";
      if (/^\d/.test(r)) r = "req_" + r;
    } catch {}
    nc[r] = (nc[r] || 0) + 1;
    return nc[r] > 1 ? r + "_" + nc[r] : r;
  }

  // Build lookup maps
  const corrSources = new Map();
  const corrUsages = new Map();
  for (const corr of correlations) {
    if (!corrSources.has(corr.sourceIdx))
      corrSources.set(corr.sourceIdx, []);
    corrSources.get(corr.sourceIdx).push(corr);
    for (const u of corr.usages) {
      if (!corrUsages.has(u.reqIdx)) corrUsages.set(u.reqIdx, []);
      corrUsages.get(u.reqIdx).push({
        ...u,
        name: _listRef(corr, u, "vugen"),
        extractorType: corr.extractorType,
      });
    }
  }

  // Detect auto-follow redirect entries and remap extractors to the anchor entry.
  // web_reg_save_param placed before the triggering request scans ALL responses in
  // the auto-redirect chain (IgnoreRedirections=No default) — scans ALL intermediate
  // responses including the final destination body.
  const { autoFollowSet: acAutoFollowSet, anchorOf: acAnchorOf } =
    buildAutoFollowMap(entries);
  // Static resources (CSS/JS/images…) belong to their page step, as in HTML mode — not separate steps
  const acPageRes = PageResources.groupPageResources(entries, acAutoFollowSet, (x) => shouldIncludeEntry(x, S.bgDecisions),
    new Set([...corrSources.keys(), ...corrUsages.keys()])); // correlation sources/usages stay standalone requests
  // corrSourcesRemap: anchorIdx → [corr]  (extractors from skipped entries moved to anchor)
  const corrSourcesRemap = new Map();
  for (const [idx, corrs] of corrSources) {
    const effectiveIdx = acAutoFollowSet.has(idx)
      ? (acAnchorOf[idx] ?? idx)
      : idx;
    if (!corrSourcesRemap.has(effectiveIdx))
      corrSourcesRemap.set(effectiveIdx, []);
    for (const c of corrs) {
      // Skip extractor if ALL usages are in auto-follow entries — value never used in generated script
      if (
        c.usages &&
        c.usages.length > 0 &&
        c.usages.every((u) => acAutoFollowSet.has(u.reqIdx))
      )
        continue;
      corrSourcesRemap.get(effectiveIdx).push(c);
    }
  }

  // ── Header analysis: determine universal (auto) vs per-request headers ────
  // Headers handled by VuGen attributes or managed internally — never emit via web_add_header
  const SKIP_HDR_AC = new Set([
    // VuGen attributes handle these — never emit via web_add_header
    "referer", // → "Referer=" attribute in web_url / web_custom_request
    "content-type", // → "EncType=" attribute (or auto for web_submit_data ITEMDATA)
    "content-length", // computed automatically by VuGen engine
    "host", // always added by VuGen from the URL
    "connection", // HTTP keep-alive managed by VuGen internally
    "keep-alive", // same — connection persistence managed by VuGen
    "transfer-encoding", // chunked encoding handled by VuGen
    "upgrade-insecure-requests", // browser-only security hint
    "expect", // 100-continue — connection-level, not needed in scripts
    "cookie",
    "cookie2", // managed by VuGen cookie jar
    "te",
    "trailer", // HTTP/1.1 connection-level
    "via", // proxy-inserted, irrelevant to load test
    "dnt", // Do Not Track — browser privacy hint
    "accept-encoding", // VuGen handles gzip/deflate/br decompression automatically
    "priority", // HTTP/2 urgency hint — not applicable to VuGen protocol layer
    // Conditional / cache headers — not needed in scripted replay
    "x-forwarded-for",
    "if-none-match",
    "if-modified-since",
    "if-unmodified-since",
    "if-match",
    "cache-control",
    "pragma",
    // Browser client hints / fetch metadata — browser-generated, meaningless in load test
    "sec-ch-ua",
    "sec-ch-ua-mobile",
    "sec-ch-ua-platform",
    "sec-fetch-dest",
    "sec-fetch-mode",
    "sec-fetch-site",
    "sec-fetch-user",
    // DPoP headers - replaced dynamically per-request
    "dpop",
    "dpop-pf",
  ]);
  // Convert "accept-language" → "Accept-Language" — split on hyphen, capitalise first char, rejoin
  function hdrTitleCase(n) {
    return n
      .split("-")
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
      .join("-");
  }
  // Count header name+value occurrences across scripted entries (non-filtered, non-marker, non-redirect)
  const visEntries = entries.filter(
    (e, i) => !e.filtered && !e.isMarker && !acAutoFollowSet.has(i) && !acPageRes.absorbed.has(i),
  );
  const hdrFreq = {}; // k → Map<value, count-of-entries-with-that-value>
  const hdrKeyFreq = {}; // k → count-of-entries-that-have-this-header (any value)
  for (const ev of visEntries) {
    const seenKeys = new Set();
    for (const h of ev.reqHdrs || []) {
      const k = h.name.toLowerCase();
      if (SKIP_HDR_AC.has(k) || k.startsWith(":")) continue;
      if (!hdrFreq[k]) hdrFreq[k] = new Map();
      hdrFreq[k].set(h.value, (hdrFreq[k].get(h.value) || 0) + 1);
      if (!seenKeys.has(k)) {
        seenKeys.add(k);
        hdrKeyFreq[k] = (hdrKeyFreq[k] || 0) + 1;
      }
    }
  }
  // Set once per Vuser in vuser_init (web_add_auto_header): headers EVERY step sent with the same value, so each
  // request — page resources included — gets exactly what the browser sent; any other header goes on the steps that
  // sent it. The browser's user agent and language: one value on the steps that recorded them is enough (entries
  // DevTools served from its cache are saved without them). Never once per Vuser: sign-in and CSRF tokens (fetched
  // during the iteration), cookies, DPoP proofs, Origin and CORS pre-flight headers. (Same rule as the Recorder.)
  const NEVER_GLOBAL = /^(authorization|proxy-authorization|cookie2?|dpop(-pf)?|origin|access-control-request-(method|headers))$|csrf|xsrf/i;
  const autoHdrs = {};
  for (const [k, valMap] of Object.entries(hdrFreq)) {
    if (NEVER_GLOBAL.test(k) || valMap.size !== 1) continue;
    if ((hdrKeyFreq[k] || 0) === visEntries.length || k === "user-agent" || k === "accept-language")
      autoHdrs[k] = [...valMap.keys()][0];
  }
  // Remove headers managed by correlations — those need per-request dynamic substitution
  for (const corr of correlations) {
    for (const u of corr.usages) {
      if (u.location === "header")
        delete autoHdrs[(u.key || "").toLowerCase()];
    }
  }
  // Remove headers that are Unresolved candidates — must emit TODO, never a static global header
  if (S.candidates) {
    for (const cand of S.candidates) {
      for (const cu of cand.usages) {
        if (cu.location === "header")
          delete autoHdrs[(cu.key || "").toLowerCase()];
      }
    }
  }
  // the browser's user agent goes to Runtime Settings (default.cfg), as VuGen records it; the rest to vuser_init
  S.recordedUA = autoHdrs["user-agent"] || null;
  S._stInitHdrs = Object.assign({}, autoHdrs);

  // Build helper functions for generate-type correlations.
  // Each function generates a fresh token value and adds the header for ONE request only.
  // Called before each request that needs the header — requests that don't need it are unaffected.
  const genCorrsAC = correlations.filter(
    (c) => c.extractorType === "generate",
  );
  let helperFns = "";
  for (const c of genCorrsAC) {
    const hdrKey = c.usages.find((u) => u.location === "header")?.key;
    if (!hdrKey) continue;
    helperFns += `void gen_${c.name}()\n{\n`;
    helperFns += webHttpCorrCode(c, "\t");
    helperFns += `\tweb_add_header("${hdrTitleCase(hdrKey)}", "{${c.name}}");\n`;
    helperFns += `}\n\n`;
  }
  // Build host variable map for header value substitution
  const acHostVarMap = _stPlanHosts(entries);

  // Page step's resources: the ones in its HTML download automatically (Mode=HTML);
  // the rest (script files, files loaded by CSS/JavaScript) are listed under EXTRARES on the same step,
  // exactly as VuGen's own HTML-mode recording does.
  function pageResComment(idx) {
    const g = acPageRes.byPage.get(idx);
    if (!g) return "";
    const skip = g.skipped.length ? `; ${g.skipped.length} failed or repeated not scripted` : "";
    if (!g.isPage) return `\t// Resources loaded during this step (no page load in this transaction): ${g.extra.length} listed under EXTRARES${skip}\n`;
    if (!g.htmlKnown) return `\t// Page HTML was not recorded: its ${g.extra.length} resource(s) are listed under EXTRARES${skip}\n`;
    return `\t// Page resources: ${g.inHtml.length} images/stylesheets in the page HTML download automatically (Mode=HTML)` +
      (g.extra.length ? `; ${g.extra.length} other (scripts, CSS/JS-loaded files) ${g.extra.length===1?"is":"are"} listed under EXTRARES` : "") +
      (g.skipped.length ? `; ${g.skipped.length} failed or repeated not scripted` : "") + `\n`;
  }
  function extraResC(idx) {
    const g = acPageRes.byPage.get(idx);
    if (!g || !g.extra.length) return "";
    let s = "\t\tEXTRARES,\n";
    for (const ri of g.extra) {
      const r = entries[ri];
      const rRef = r.hdrsMap["referer"] || "";
      s += `\t\t"Url=${subHdrValC(r.url, acHostVarMap)}",` + (rRef && rRef !== g.pageUrl ? ` "Referer=${subHdrValC(rRef, acHostVarMap)}",` : "") + ` ENDITEM,\n`;
    }
    return s;
  }

  // DPoP (RFC 9449): one fresh proof right before each request that sends one — its own jti and time, the URL and
  // method the script sends, and "ath" (hash of the access token) only when the request presents a token.
  // (Proofs made in a batch at the start of a transaction were not written at all without transaction markers —
  // the literal "{_dpop_proof_1}" was sent — and their ath carried the parameter's name, not the token.)
  // The proof URL is built from the URL as the script sends it, so correlated parts and server names match.
  function dpopProofCalls(e, cUrl, reqUsages) {
    let s = "";
    const authU = (reqUsages || []).find((u) => u.location === "header" && /^authorization$/i.test(u.key || ""));
    const authH = (e.reqHdrs || []).find((h) => /^authorization$/i.test(h.name));
    const authM = authH && /^(?:bearer|dpop)\s+(.+)$/i.exec(authH.value || "");
    const tokenJs = authU ? `LR.getParam('${authU.name}')` : authM ? `'${authM[1].replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'` : "";
    for (const dh of (e.reqHdrs || []).filter((h) => /^dpop(-pf)?$/i.test(h.name))) {
      const dk = dh.name.toLowerCase();
      const resultParam = dk === "dpop-pf" ? "_dpop_pf_proof" : "_dpop_proof";
      let htuC = cUrl.split("?")[0].split("#")[0];
      if (dk === "dpop-pf") {
        try {
          const pl = JSON.parse(atob(dh.value.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
          if (pl.htu) htuC = subHdrValC(String(pl.htu), acHostVarMap);
        } catch {}
      }
      const athArg = dk === "dpop" && tokenJs ? ", " + tokenJs : "";
      // lre_dpop(out, url with {params}, method, token): loads lre-utils.js and starts the key when this iteration's
      // engine has not got them yet (shared/vugen-codegen.js, Docs/technical/LRE-HELPERS-DESIGN.md). The token is the
      // parameter the request presents ({name}) or the recorded one; none for DPoP-PF and for the token request.
      const tokenArg = dk === "dpop" ? (authU ? "{" + authU.name + "}" : authM ? authM[1] : "") : "";
      const helperLine = VugenCodegen.lreDpopCall(resultParam, htuC, e.method, tokenArg, "\t");
      if (helperLine !== null) s += helperLine;
      else {
        // an argument with a backslash cannot be passed to a helper (lr_eval_string drops it): the call as it was written before
        s += "\tlre_ensure(1);\n";
        s += `\tweb_js_run(\n\t\t"Code=generateDpopProof(${escJs(_cUrlToJs(htuC) + ", '" + e.method + "'" + athArg)});",\n\t\t"ResultParam=${resultParam}",\n\t\tLAST);\n`;
      }
    }
    return s;
  }

  let o =
    (correlations.some((c) => _noExtractor(c)) ? PERFX_RAND_C : "") +
    helperFns +
    "Action()\n{\n\n";
  const _uuidDoneC = new Set();
  const _jwtDoneC = new Set();
  // Set once per Vuser in vuser_init (genVuserInit): servers, the SSL setting, headers every step sends
  {
    const _hpNames = Object.values(acHostVarMap);
    const _initHdrCount = Object.keys(autoHdrs).filter((k) => k !== "user-agent").length;
    if (_hpNames.length || _initHdrCount) o += `\t// Set in vuser_init: ${_hpNames.length ? "the servers (" + _hpNames.slice(0, 2).map((n) => "{" + n + "}").join(", ") + (_hpNames.length > 2 ? ", …" : "") + "), " : ""}the SSL setting${_initHdrCount ? " and the headers every request sends" : ""}\n\n`;
  }
  // Authentication
  const AUTH_LABELS_C = {
    kerberos: "Kerberos",
    ntlm: "NTLM",
    negotiate: "Negotiate (Kerberos/NTLM)",
    basic: "Basic",
    digest: "Digest",
  };
  if (S.auth && AUTH_LABELS_C[S.auth.type]) {
    const lbl = AUTH_LABELS_C[S.auth.type];
    o += `\t// ${lbl} Authentication\n`;
    if (S.auth.type === "kerberos" || S.auth.type === "negotiate") {
      o += `\t// Runtime Settings: Internet Protocol -> Preferences -> Authentication\n`;
      o += `\t//   [x] Enable Integrated Authentication\n`;
      o += `\t//   [x] Use canonical name in SPN\n`;
    } else if (S.auth.type === "ntlm") {
      o += `\t// Runtime Settings: Internet Protocol -> Preferences -> Authentication\n`;
      o += `\t//   [x] Enable Integrated Authentication\n`;
    }
    // host:port on a port other than 80 / 443, the host name alone on those — what VuGen and DevWeb match (BUG-130)
    const ntlmHost = S.auth.hostKey || S.auth.host || "server";
    const ntlmParam = acHostVarMap[ntlmHost];
    o += `\tweb_set_user("{username}", "{password}", "${ntlmParam ? "{" + ntlmParam + "}" : ntlmHost}");\n\n`;
  }

  // "Simulate a new user on each iteration" (Runtime Settings, on by default) also empties the JavaScript engine, so
  // lre-utils.js is gone at the start of every iteration (BUG-092, found by replaying with VuGen). The lre_dpop /
  // lre_pkce helpers (globals.h) load it again when they find it missing and start the DPoP key: a new key in each
  // iteration, or the one in dpop_jwk when the script supplies one — as the block that was written here did.
  // PKCE (RFC 7636) — a fresh code_verifier and code_challenge at the start of each iteration ({pkce_verifier}, {pkce_challenge}).
  if (S.hasPkce) {
    o += "\t// PKCE — generate fresh code_verifier and code_challenge for this iteration\n";
    o += VugenCodegen.lrePkceCall("\t") + "\n";
  }

  let snap = 1;
  const hasMarkers = entries.some((e) => e.isMarker);
  // think time between transactions, not after the last one
  let lastEnd = -1;
  entries.forEach((x, i) => { if (x.isMarker && x.markerType === "end") lastEnd = i; });

  // Fallback single transaction when no markers present
  if (!hasMarkers)
    o += '\tlr_start_transaction("' + _scId() + '_01_Transaction");\n\n';

  // Track DYNJSON correlations whose web_js_run escape call has already been emitted.
  const _dynJsonEscEmitted = new Set();
  // Pickers already written in this Action() (a list's pick, a rebuilt list's standalone value): each runs once and
  // stores its _selected value; later uses reuse it.
  const _randSelEmitted = new Set();

  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];

    // Handle transaction markers
    if (e.isMarker) {
      const acIdx = S.txns.findIndex((t) => t.name === e.txnName);
      const acSeq = String(acIdx + 1).padStart(2, "0");
      const acSc = `${_scId()}_${acSeq}_${e.txnName.replace(/^[Tt]\d+[_-]/, "").toUpperCase()}`;
      if (e.markerType === "start") {
        o += `\tlr_start_transaction("${acSc}");\n\n`;
      } else {
        o += `\tlr_end_transaction("${acSc}", LR_AUTO);\n\n`;
        if (idx !== lastEnd) { const _tt = _thinkAfter(entries, idx); if (_tt != null) o += `\tlr_think_time(${_tt});\n\n`; }
      }
      continue;
    }

    if (e.filtered) continue;
    if (!shouldIncludeEntry(e, S.bgDecisions)) continue;
    if (acPageRes.absorbed.has(idx)) continue; // downloaded as part of its page step

    // Skip auto-follow redirect entries (300-303/307) and 401 challenge entries — VuGen handles these automatically.
    // web_reg_save_param extractors have been re-anchored to the triggering entry.
    if (acAutoFollowSet.has(idx)) {
      o += `\t// HTTP ${e.status} → VuGen auto-follows redirect to ${e.url} (omitted)\n`;
      continue;
    }

    // Count auto-follows triggered by this entry and add a note
    {
      let _j = idx + 1,
        _fc = 0;
      while (_j < entries.length && acAutoFollowSet.has(_j)) {
        _fc++;
        _j++;
      }
      if (_fc > 0)
        o += `\t// Note: VuGen auto-follows ${_fc} request(s) — web_reg_save_param scans all responses in chain (IgnoreRedirections=No default)\n`;
    }
    o += pageResComment(idx);
    for (const c of correlations) {
      if (!_isList(c) || !c.list || _randSelEmitted.has("list:" + c.name)) continue;
      if (!(c.usages || []).some((u) => u.reqIdx === idx)) continue;
      const _pk = _listPicker(c, "vugen");
      if (_pk) { _randSelEmitted.add("list:" + c.name); o += _pk; }
    }
    o += _uuidSets(correlations, idx, "vugen", "\t", _uuidDoneC);
    o += _jwtSets(correlations, idx, "\t", _jwtDoneC);

    const n = name(e.url);
    const ct = e.ct || "text/html";
    let ref = e.hdrsMap["referer"] || "";
    // Substitute correlated path params and REST segment IDs in Referer header
    for (const c of correlations) {
      const pu = c.usages.find(
        (u) => u.location === "url_path" || u.location === "url_path_seg",
      );
      if (pu && pu.originalValue && ref.includes(pu.originalValue))
        ref = ref.replace(pu.originalValue, `{${c.name}}`);
    }
    const sn = `t${snap++}.inf`;
    // Mode=HTML for pages the browser opened (VuGen parses them for their images and stylesheets) and for steps
    // with EXTRARES; Mode=HTTP for calls made by the page's JavaScript — the browser never parsed those answers
    const mode = _isNavigation(e) || acPageRes.byPage.has(idx) ? "HTML" : "HTTP";
    const reqUsages = corrUsages.get(idx) || [];

    // Prepare extractors for THIS request's response.
    // Emitted inside each branch AFTER all web_js_run calls per VuGen ordering rule:
    //   web_js_run → web_reg_save_param* → web_add_header → request
    const acSrcCorrs = (corrSourcesRemap.get(idx) || []).filter(
      (c) => !isSuppressibleCookieCorr(c),
    );

    // Build URL with correlation and param substitutions
    let urlOut = e.url;
    // URL path substitutions: matrix params (;jsessionid=xxx) AND REST path segment IDs
    const pathUsages = reqUsages.filter(
      (u) => u.location === "url_path" || u.location === "url_path_seg",
    );
    for (const u of pathUsages) {
      const rawVal = u.tokenValue || u.originalValue;
      if (rawVal) urlOut = urlOut.replace(rawVal, `{${u.name}}`);
    }
    // Query param correlation substitutions
    const queryUsages = reqUsages.filter((u) => u.location === "query");
    for (const u of queryUsages) {
      const _qPh = `{${u.name}}`;
      urlOut = urlOut
        .replace(encodeURIComponent(u.originalValue), _qPh)
        .replace(u.originalValue, _qPh);
    }
    // Param query substitutions in URL (e.g. ?q={SearchQuery})
    if (S.params && S.params.length > 0) {
      for (const param of S.params) {
        for (const pu of param.usages) {
          if (pu.reqIdx !== idx || pu.location !== "query") continue;
          const raw = param.value;
          const variants = [
            encodeURIComponent(raw),
            raw,
            String(raw).replace(/ /g, "+"),
          ];
          for (const sv of variants) {
            if (sv && urlOut.includes(sv)) {
              urlOut = urlOut.replace(sv, `{${param.csvKey}}`);
              break;
            }
          }
        }
      }
    }
    // Server parameters — every server becomes its {name} parameter (shared/host-params.js)
    urlOut = subHdrValC(urlOut, acHostVarMap);
    if (ref) ref = subHdrValC(ref, acHostVarMap);
    if (S.hasDpop) o += dpopProofCalls(e, urlOut, reqUsages);

    // Build header injections for this request.
    // Buffered into hdrOut — flushed to o AFTER any pre-request web_js_run calls so that
    // web_add_header always immediately precedes the actual HTTP request in the output.
    let hdrOut = "";
    const hdrUsages = reqUsages.filter((u) => u.location === "header");
    for (const u of hdrUsages) {
      if (u.extractorType === "generate") {
        hdrOut += `\tgen_${u.name}();\n`;
        continue;
      }
      const replVal = u.prefix ? `${u.prefix}{${u.name}}` : `{${u.name}}`;
      hdrOut += `\tweb_add_header("${hdrTitleCase(u.key)}", "${replVal}");\n`;
    }
    // DPoP headers — the proof made just above for this request
    if (S.hasDpop) {
      for (const dh of (e.reqHdrs || []).filter((h) => /^dpop(-pf)?$/i.test(h.name))) {
        const dk = dh.name.toLowerCase();
        hdrOut += `\tweb_add_header("${hdrTitleCase(dk)}", "{${dk === "dpop-pf" ? "_dpop_pf_proof" : "_dpop_proof"}}");\n`;
      }
    }
    const corrHdrKeys = new Set(
      hdrUsages.map((u) => u.key.toLowerCase()),
    );
    for (const h of e.reqHdrs || []) {
      const k = h.name.toLowerCase();
      if (SKIP_HDR_AC.has(k) || k.startsWith(":")) continue;
      if (autoHdrs[k] === h.value) continue; // set once in vuser_init with this exact value
      if (k === "user-agent" && h.value === S.recordedUA) continue; // in Runtime Settings (default.cfg)
      if (k === "accept" && h.value === "*/*") continue;
      if (
        k === "authorization" &&
        /^(negotiate|ntlm)\s/i.test(h.value)
      )
        continue;
      if (corrHdrKeys.has(k)) continue;
      let candHint = null;
      if (S.candidates) {
        for (const cand of S.candidates) {
          if (
            cand.usages.some(
              (cu) =>
                cu.location === "header" &&
                (cu.key || "").toLowerCase() === k,
            )
          ) {
            candHint = sanitizeCandHint(cand.hint);
            break;
          }
        }
      }
      if (candHint) {
        const _cSchemeMatch = h.value && /^(Bearer|Token|Digest)\s/i.exec(h.value);
        const _cPrefix = _cSchemeMatch ? _cSchemeMatch[0] : "";
        hdrOut += `\t// TODO: corr — add web_reg_save_param BEFORE the request that returns "${hdrTitleCase(k)}".\n`;
        hdrOut += `\t// Example: web_reg_save_param("${candHint}", "LB=\\"access_token\\":\\"", "RB=\\"", "Search=Body", "Ord=1", LAST);\n`;
        hdrOut += `\tweb_add_header("${hdrTitleCase(k)}", "${_cPrefix}{${candHint}}");\n`;
      } else {
        let hdrVal = h.value;
        let hdrDynamic = false;
        for (const corr of correlations) {
          if (corr.extractorType === "generate") continue;
          for (const u of corr.usages) {
            const raw = u.tokenValue || u.originalValue;
            if (raw && hdrVal.includes(raw)) {
              const _dhPh = `{${_listRef(corr, u, "vugen")}}`;
              hdrVal = hdrVal.split(raw).join(_dhPh);
              hdrDynamic = true;
            }
          }
        }
        hdrOut += `\tweb_add_header("${hdrTitleCase(k)}", "${escJs(subHdrValC(hdrDynamic ? hdrVal : h.value, acHostVarMap))}");\n`;
      }
    }

    if (e.method === "GET" || e.method === "HEAD") {
      // Emit pickers for array_reconstruct correlations with body_json_standalone usages (a list's pick: _listPicker).
      // Picker must run once per Action() before first use; for GET the value is in URL/headers.
      for (const c of correlations) {
        if (c.extractorType === "array_reconstruct") {
          const _anchorVarG = c.extractorConfig && c.extractorConfig.countVar;
          if (!_anchorVarG) continue;
          const _hasStandaloneG = c.usages.some(u => u.reqIdx === idx && u.location === 'body_json_standalone');
          if (!_hasStandaloneG) continue;
          const _pickerKeyG = '_arr_standalone_' + _anchorVarG;
          if (_randSelEmitted.has(_pickerKeyG)) continue;
          _randSelEmitted.add(_pickerKeyG);
          o += `\t/* Pick one random ${_anchorVarG} for standalone field replacement */\n`;
          o += `\tweb_js_run(\n`;
          o += `\t\t"Code=var _n=parseInt(LR.getParam('${_anchorVarG}_count'))||0;"\n`;
          o += `\t\t"LR.setParam('${_anchorVarG}_selected',_n>0?LR.getParam('${_anchorVarG}_'+(Math.floor(Math.random()*_n)+1)):'');",\n`;
          o += `\t\t"ResultParam=_rand_sel_result",\n`;
          o += `\t\tLAST);\n\n`;
        }
      }
      // web_reg_save_param* → web_add_header → web_url
      if (acSrcCorrs.length > 0) {
        o += `\t// --- Correlation extraction for request: ${n}\n`;
        for (const corr of acSrcCorrs) o += webHttpCorrCode(corr, "\t");
        o += "\n";
      }
      if (S.candidates && S.candidates.length > 0) {
        const eBase = e.url.split("?")[0];
        for (const cand of S.candidates) {
          const used = cand.usages.some((cu) => (cu.reqUrl ? cu.reqUrl.split("?")[0] : "") === eBase);
          if (used) {
            const safeHint = sanitizeCandHint(cand.hint);
            o += `\t// TODO: Correlate "${safeHint}" — source response body was not captured in HAR.\n`;
            o += `\t// Re-record with DevTools "Disable cache" enabled to trace extraction source.\n`;
            o += `\t// web_reg_save_param("${safeHint}", "LB=TODO_LEFT_BOUNDARY", "RB=TODO_RIGHT_BOUNDARY", LAST);\n\n`;
          }
        }
      }
      o += hdrOut; // flush headers immediately before web_url
      o += `\tweb_url("${n}",\n\t\t"URL=${urlOut}",\n\t\t"Resource=0",\n`;
      o += `\t\t"RecContentType=${ct}",\n\t\t"Referer=${ref}",\n`;
      o += `\t\t"Snapshot=${sn}",\n\t\t"Mode=${mode}",\n` + extraResC(idx) + `\t\tLAST);\n\n`;
    } else {
      let encType = "application/x-www-form-urlencoded";
      let rawBodyText = "";
      if (e.body) {
        encType = (e.body.mimeType || encType).split(";")[0].trim();
        rawBodyText = e.body.text || "";
      }
      // Detect content-type from request headers if body.mimeType not set
      const ctHdr = (e.hdrsMap["content-type"] || "")
        .split(";")[0]
        .trim();
      if (!e.body && ctHdr) encType = ctHdr;
      // NetLog source: POST body was not captured — emit TODO comment
      if (e._fromNetLog && !rawBodyText) {
        o += `\t// TODO: POST body not available in NetLog — add BodyBinary= with your recorded request body\n`;
      }
      // Multipart body detection
      if (encType === "multipart/form-data") {
        o += `\t// TODO: Multipart body detected. VuGen uses web_add_body_part() for multipart uploads.\n`;
        o += `\t// Consider splitting into parts using web_add_body_part() or record directly in VuGen.\n`;
      }
      // Large unsubstituted .NET hidden fields warning
      if (
        rawBodyText &&
        rawBodyText.length > 1500 &&
        /__VIEWSTATE|__EVENTVALIDATION|__RequestVerificationToken/.test(
          rawBodyText,
        )
      ) {
        // Check if any of these were NOT substituted (still have raw value)
        const hasRawLarge =
          /__VIEWSTATE=%2F|__VIEWSTATE=\/|__VIEWSTATE=[A-Za-z0-9+/]{100,}/.test(
            rawBodyText,
          );
        if (hasRawLarge) {
          o += `\t// TODO: Large .NET hidden field(s) detected. Re-record with two HARs in Script Studio for auto-correlation.\n`;
        }
      }
      // Array reconstruction for VuGen: inject web_js_run builder + sentinel in body
      const _acArrReconstr = correlations.filter(
        (c) => c.extractorType === 'array_reconstruct' &&
               c.usages.some((u) => u.reqIdx === idx && u.location === 'body_array'),
      );
      const _acArrSentinelMap = new Map(); // sentinel → LR param name
      if (_acArrReconstr.length > 0) {
        // Replace array keys in raw body with sentinels
        if (encType === 'application/json' || encType === 'text/json') {
          try {
            const _bObj = JSON.parse(rawBodyText);
            let _modified = false;
            for (const c of _acArrReconstr) {
              for (const u of c.usages) {
                if (u.reqIdx !== idx || u.location !== 'body_array') continue;
                const arrKey = u.key || (c.extractorConfig && c.extractorConfig.targetArrayKey);
                if (!arrKey) continue;
                const sentinel = '@@ARRAY_RECONSTR_' + arrKey + '@@';
                const paramName = arrKey + '_json';
                // Try top-level first, then deep-search for nested array keys
                const _replaced2 = Object.prototype.hasOwnProperty.call(_bObj, arrKey) && Array.isArray(_bObj[arrKey])
                  ? (_bObj[arrKey] = sentinel, true)
                  : _deepReplaceArrayKey(_bObj, arrKey, sentinel);
                if (_replaced2) {
                  _acArrSentinelMap.set(sentinel, paramName);
                  _modified = true;
                }
              }
            }
            if (_modified) rawBodyText = JSON.stringify(_bObj);
          } catch {}
        }
        // Emit web_js_run builder for each array reconstruct correlation
        for (const c of _acArrReconstr) {
          const cfg = c.extractorConfig || {};
          const arrKey = cfg.targetArrayKey || c.name;
          const paramName = arrKey + '_json';
          const countVar = cfg.countVar || ((cfg.columns && cfg.columns[0] && cfg.columns[0].varName) || 'items');
          // Assign a temp var (_cv0, _cv1, ...) to each real (non-placeholder) correlated column.
          // LR.getParam returns the empty string or the literal string "null" when SelectAll
          // finds no value at a JSON path for a given item — null-guard converts both to "".
          const _realCols = (cfg.columns || []).filter(col => !col._placeholder);
          const _tvNames = _realCols.map((_, ci) => `_cv${ci}`);
          const _tvDecl = _tvNames.length > 0 ? ';var ' + _tvNames.join(';var ') : '';
          o += `\t/* Build ${arrKey} JSON array from correlated parameters */\n`;
          o += `\tweb_js_run(\n`;
          o += `\t\t"Code="\n`;
          o += `\t\t"var _n=parseInt(LR.getParam('${countVar}_count'))||0;"\n`;
          o += `\t\t"var _r=[];var _i;var _obj${_tvDecl};"\n`;
          o += `\t\t"for(_i=1;_i<=_n;_i++){"\n`;
          o += `\t\t"_obj=new Object();"\n`;
          let _tvIdx = 0;
          for (const col of (cfg.columns || [])) {
            const keyIsIdent = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(col.targetKey);
            if (col._placeholder) {
              if (keyIsIdent) {
                o += `\t\t"_obj.${col.targetKey}='';/* TODO: add ${col.varName} correlation */"\n`;
              } else {
                o += `\t\t"_obj[\\"${col.targetKey}\\"]=\\"\\";/* TODO: add ${col.varName} correlation */"\n`;
              }
            } else {
              const tv = _tvNames[_tvIdx++];
              // Fetch, null-guard (empty string or literal "null" → ""), then assign
              o += `\t\t"${tv}=LR.getParam('${col.varName}_'+_i);"\n`;
              o += `\t\t"if(!${tv}||${tv}=='null'){${tv}=''}"\n`;
              if (keyIsIdent) {
                o += `\t\t"_obj.${col.targetKey}=${tv};"\n`;
              } else {
                o += `\t\t"_obj[\\"${col.targetKey}\\"]=${tv};"\n`;
              }
            }
          }
          for (const sf of (cfg.staticFields || [])) {
            const keyIsIdent = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(sf.targetKey);
            if (keyIsIdent) {
              o += `\t\t"_obj.${sf.targetKey}=\\"${sf.value.replace(/"/g, '\\"')}\\";"\n`;
            } else {
              o += `\t\t"_obj[\\"${sf.targetKey}\\"]=\\"${sf.value.replace(/"/g, '\\"')}\\";"\n`;
            }
          }
          o += `\t\t"_r.push(_obj);"\n`;
          o += `\t\t"}"\n`;
          o += `\t\t"LR.setParam('${paramName}',JSON.stringify(_r));",\n`;
          o += `\t\t"ResultParam=_arr_build_result",\n`;
          o += `\t\tLAST);\n\n`;
        }
      }

      // Pickers for array_reconstruct correlations that have body_json_standalone usages here — those standalone
      // anchor values get replaced with {anchorVar_selected} (a list's pick: _listPicker).
      // Placed after array_reconstruct web_js_run, before extractors (VuGen ordering rule).
      for (const c of correlations) {
        if (c.extractorType === "array_reconstruct") {
          const _anchorVar = c.extractorConfig && c.extractorConfig.countVar;
          if (!_anchorVar) continue;
          const _hasStandalone = c.usages.some(u => u.reqIdx === idx && u.location === 'body_json_standalone');
          if (!_hasStandalone) continue;
          const _pickerKey = '_arr_standalone_' + _anchorVar;
          if (_randSelEmitted.has(_pickerKey)) continue;
          _randSelEmitted.add(_pickerKey);
          o += `\t/* Pick one random ${_anchorVar} for standalone field replacement */\n`;
          o += `\tweb_js_run(\n`;
          o += `\t\t"Code=var _n=parseInt(LR.getParam('${_anchorVar}_count'))||0;"\n`;
          o += `\t\t"LR.setParam('${_anchorVar}_selected',_n>0?LR.getParam('${_anchorVar}_'+(Math.floor(Math.random()*_n)+1)):'');",\n`;
          o += `\t\t"ResultParam=_rand_sel_result",\n`;
          o += `\t\tLAST);\n\n`;
        }
      }

      // DYNJSON pre-scan: detect JSON-in-JSON correlation values and emit web_js_run BEFORE extractors.
      // The body substitution loop below still replaces _cjv→{name_esc}; the web_js_run won't
      // re-emit because _dynJsonEscEmitted is already set here.
      if (rawBodyText) {
        const _prescanBodyEsc = escBodyBinary(rawBodyText);
        for (const u of reqUsages) {
          if (u.location !== "body_json" && u.location !== "body_form" && u.location !== "body_xml") continue;
          const rawVal = u.tokenValue || u.originalValue;
          if (!rawVal) continue;
          const _cjv = _cEscJsonVariant(rawVal);
          if (_cjv && _prescanBodyEsc.includes(_cjv) && !_dynJsonEscEmitted.has(u.name)) {
            _dynJsonEscEmitted.add(u.name);
            o += `\t/* JSON-escape ${u.name} before embedding in JSON body string value */\n`;
            o += `\tweb_js_run(\n`;
            o += `\t\t"Code=LR.setParam('${u.name}_esc', JSON.stringify(LR.getParam('${u.name}')).slice(1,-1));",\n`;
            o += `\t\t"ResultParam=_esc_result",\n`;
            o += `\t\tLAST);\n\n`;
          }
        }
      }
      // Emit extractors AFTER web_js_run calls — VuGen rule: web_js_run → web_reg_save_param → headers → request
      if (acSrcCorrs.length > 0) {
        o += `\t// --- Correlation extraction for request: ${n}\n`;
        for (const corr of acSrcCorrs) o += webHttpCorrCode(corr, "\t");
        o += "\n";
      }
      if (S.candidates && S.candidates.length > 0) {
        const eBase = e.url.split("?")[0];
        for (const cand of S.candidates) {
          const used = cand.usages.some((cu) => (cu.reqUrl ? cu.reqUrl.split("?")[0] : "") === eBase);
          if (used) {
            const safeHint = sanitizeCandHint(cand.hint);
            o += `\t// TODO: Correlate "${safeHint}" — source response body was not captured in HAR.\n`;
            o += `\t// Re-record with DevTools "Disable cache" enabled to trace extraction source.\n`;
            o += `\t// web_reg_save_param("${safeHint}", "LB=TODO_LEFT_BOUNDARY", "RB=TODO_RIGHT_BOUNDARY", LAST);\n\n`;
          }
        }
      }

      const bodyUsages = reqUsages.filter(
        (u) =>
          u.location === "body_json" ||
          u.location === "body_form" ||
          u.location === "body_xml",
      );

      if (
        e.method === "POST" &&
        encType === "application/x-www-form-urlencoded" &&
        rawBodyText &&
        rawBodyText.indexOf("=") >= 0
      ) {
        // ── web_submit_data with ITEMDATA (standard HTML form POST) ──────────
        // Parse URL-encoded body into decoded {k,v} pairs — VuGen re-encodes automatically
        const formFields = rawBodyText.split("&").map((pair) => {
          const eq = pair.indexOf("=");
          try {
            return {
              k: decodeURIComponent(
                (eq >= 0 ? pair.substring(0, eq) : pair).replace(
                  /\+/g,
                  " ",
                ),
              ),
              v:
                eq >= 0
                  ? decodeURIComponent(
                      pair.substring(eq + 1).replace(/\+/g, " "),
                    )
                  : "",
            };
          } catch {
            return {
              k: eq >= 0 ? pair.substring(0, eq) : pair,
              v: eq >= 0 ? pair.substring(eq + 1) : "",
            };
          }
        });
        // Apply substitutions per-field on decoded values
        const subFields = formFields.map(({ k, v }) => {
          let sv = v;
          // 1. Correlation substitutions
          for (const u of bodyUsages) {
            const rv = String(u.tokenValue || u.originalValue || "");
            if (!rv) continue;
            let dec;
            try {
              dec = decodeURIComponent(rv.replace(/\+/g, " "));
            } catch {
              dec = rv;
            }
            if (sv.includes(rv)) sv = sv.split(rv).join(`{${u.name}}`);
            else if (dec && dec !== rv && sv.includes(dec))
              sv = sv.split(dec).join(`{${u.name}}`);
          }
          // 2. Candidate substitutions
          if (S.candidates && S.candidates.length > 0) {
            for (const cand of S.candidates) {
              for (const cu of cand.usages) {
                if (
                  cu.reqIdx !== idx ||
                  (cu.location !== "body_form" &&
                    cu.location !== "body_xml")
                )
                  continue;
                const rv = String(cand.fullValue || cand.value || "");
                if (!rv) continue;
                let dec;
                try {
                  dec = decodeURIComponent(rv.replace(/\+/g, " "));
                } catch {
                  dec = rv;
                }
                const safeHint = sanitizeCandHint(cand.hint);
                if (sv.includes(rv))
                  sv = sv.split(rv).join(`{${safeHint}}`);
                else if (dec && dec !== rv && sv.includes(dec))
                  sv = sv.split(dec).join(`{${safeHint}}`);
              }
            }
          }
          // 3. Parameter substitutions
          if (S.params && S.params.length > 0) {
            for (const param of S.params) {
              for (const pu of param.usages) {
                if (
                  pu.reqIdx !== idx ||
                  (pu.location !== "body_form" &&
                    pu.location !== "body_xml")
                )
                  continue;
                const rv = String(param.value || "");
                if (!rv) continue;
                let dec;
                try {
                  dec = decodeURIComponent(rv.replace(/\+/g, " "));
                } catch {
                  dec = rv;
                }
                if (sv.includes(rv))
                  sv = sv.split(rv).join(`{${param.csvKey}}`);
                else if (dec && dec !== rv && sv.includes(dec))
                  sv = sv.split(dec).join(`{${param.csvKey}}`);
              }
            }
          }
          // 4. Hostname substitution — replace https://hostname with {ServerHost} etc.
          sv = subHdrValC(sv, acHostVarMap);
          return { k: escJs(k), v: escJs(sv) };
        });
        o += hdrOut; // form POST — no web_js_run before this branch, flush headers now
        o += `\tweb_submit_data("${n}",\n`;
        o += `\t\t"Action=${urlOut}",\n`;
        o += `\t\t"Method=POST",\n`;
        o += `\t\t"RecContentType=${ct}",\n`;
        o += `\t\t"Referer=${ref}",\n`;
        o += `\t\t"Snapshot=${sn}",\n`;
        o += `\t\t"Mode=HTML",\n`;
        o += `\t\tITEMDATA,\n`;
        for (const { k, v } of subFields)
          o += `\t\t"Name=${k}","Value=${v}",ENDITEM,\n`;
        o += extraResC(idx) + `\t\tLAST);\n\n`;
      } else {
        // ── web_custom_request (JSON, XML, multipart, PUT, DELETE, PATCH) ───
        // Always use BodyBinary= to match VuGen native recording behavior.
        // Body= causes VuGen attribute parser errors with JSON braces, colons, and other special chars.
        const isBinary = true;
        let body = "";
        // Track correlations whose extracted value is a JSON string and must be re-escaped
        // before being embedded inside another JSON body string value (DYNJSON case).
        const _dynJsonEscNeeded = new Set();
        if (rawBodyText) {
          // Escape body for C string embedding (binary-safe or plain)
          body = isBinary
            ? escBodyBinary(rawBodyText)
            : rawBodyText
                .replace(/\\/g, "\\\\")
                .replace(/"/g, '\\"')
                .replace(/\r?\n/g, "\\n")
                .replace(/\t/g, "\\t");
          for (const u of bodyUsages) {
            const rawVal = u.tokenValue || u.originalValue;
            const variants = [
              rawVal,
              encodeURIComponent(rawVal),
              decodeURIComponent(rawVal || ""),
              String(rawVal).replace(/ /g, "+"),
            ];
            let _replaced = false;
            const _bCorrPh = `{${u.name}}`;
            for (const sv of variants) {
              if (sv && body.includes(sv)) {
                body = body.replace(sv, _bCorrPh);
                _replaced = true;
                break;
              }
            }
            // 5th variant: C-escape of JSON-escaped form (JSON-in-JSON scenario)
            // Use {name_esc} — a web_js_run will JSON-escape the raw value before this request.
            if (!_replaced) {
              const _cjv = _cEscJsonVariant(rawVal);
              if (_cjv && body.includes(_cjv)) {
                body = body.replace(_cjv, `{${u.name}_esc}`);
                _dynJsonEscNeeded.add(u.name);
              }
            }
          }
          if (S.candidates && S.candidates.length > 0) {
            const eBase = e.url.split("?")[0];
            for (const cand of S.candidates) {
              for (const cu of cand.usages) {
                const cuBase = cu.reqUrl ? cu.reqUrl.split("?")[0] : "";
                if (cuBase !== eBase) continue;
                if (
                  cu.location !== "body_form" &&
                  cu.location !== "body_json" &&
                  cu.location !== "body_xml"
                )
                  continue;
                const rawVal = cand.fullValue || cand.value;
                const variants = [
                  rawVal,
                  encodeURIComponent(rawVal),
                  decodeURIComponent(rawVal || ""),
                  String(rawVal).replace(/ /g, "+"),
                ];
                const safeHint = sanitizeCandHint(cand.hint);
                let _cReplaced = false;
                for (const sv of variants) {
                  if (sv && body.includes(sv)) {
                    body = body.replace(sv, `{${safeHint}}`);
                    _cReplaced = true;
                    break;
                  }
                }
                if (!_cReplaced) {
                  const _cjv = _cEscJsonVariant(rawVal);
                  if (_cjv && body.includes(_cjv)) {
                    body = body.replace(_cjv, `{${safeHint}}`);
                  }
                }
              }
            }
          }
          if (S.params && S.params.length > 0) {
            for (const param of S.params) {
              for (const pu of param.usages) {
                if (pu.reqIdx !== idx) continue;
                if (
                  pu.location !== "body_form" &&
                  pu.location !== "body_json" &&
                  pu.location !== "body_xml"
                )
                  continue;
                // For VuGen, use the dat-file-safe form: if the param value was stored
                // as JSON-escaped (because it contains " and is only used in JSON bodies),
                // the search term must match the C-escaped version of that escaped value.
                const _paramAllJson = param.usages.every(
                  u => u.location === 'body_json' || u.location === 'body_xml'
                );
                const rawValBase = (_paramAllJson && param.value.includes('"'))
                  ? (JSON.stringify(param.value).slice(1, -1))  // JSON-escaped form (stored in dat)
                  : param.value;
                const rawVal = rawValBase
                  .replace(/\\/g, "\\\\")
                  .replace(/"/g, '\\"')
                  .replace(/\r?\n/g, "\\n");
                const variants = [
                  rawVal,
                  encodeURIComponent(rawVal),
                  decodeURIComponent(rawVal || ""),
                  String(rawVal).replace(/ /g, "+"),
                ];
                for (const sv of variants) {
                  if (sv && body.includes(sv)) {
                    body = body.replace(sv, `{${param.csvKey}}`);
                    break;
                  }
                }
              }
            }
          }
          // Array reconstruction: replace sentinels with {paramName} (no surrounding quotes).
          // escBodyBinary has already run, converting " → \" in the body string, so the
          // sentinel's surrounding JSON string quotes appear as \" not " — match accordingly.
          if (_acArrSentinelMap.size > 0) {
            for (const [sentinel, paramName] of _acArrSentinelMap) {
              body = body.split('\\"' + sentinel + '\\"').join('{' + paramName + '}');
            }
          }
          // Standalone anchor replacements: anchor values that appear outside the target array
          // (e.g. "systemID":"STF..." at body top) → replace with {anchorVar_selected}.
          // The anchor is already extracted by the array_reconstruct SelectAll — no new extractor.
          for (const c of correlations) {
            if (c.extractorType !== 'array_reconstruct') continue;
            const _anchorVarSt = c.extractorConfig && c.extractorConfig.countVar;
            if (!_anchorVarSt) continue;
            const _stUsages = c.usages.filter(u => u.reqIdx === idx && u.location === 'body_json_standalone');
            for (const _stu of _stUsages) {
              const _rawTok = _stu.tokenValue || _stu.originalValue;
              if (!_rawTok) continue;
              // The tokenValue is a plain string; after escBodyBinary it appears as
              // its C-escaped version inside \"...\". Build the escaped form to search:
              const _escapedTok = escBodyBinary(_rawTok);
              if (_escapedTok && body.includes(_escapedTok)) {
                body = body.split(_escapedTok).join(`{${_anchorVarSt}_selected}`);
              }
            }
          }
        }
        // DYNJSON: JSON-escape each correlation value that is embedded inside a JSON string value.
        // web_reg_save_param_json extracts the parsed value (real " chars); we must re-escape it
        // at runtime before inserting it into a JSON body, otherwise the surrounding JSON breaks.
        // Each correlation only needs one escape call per Action() — tracked in _dynJsonEscEmitted.
        for (const _djCorrName of _dynJsonEscNeeded) {
          if (_dynJsonEscEmitted.has(_djCorrName)) continue;
          _dynJsonEscEmitted.add(_djCorrName);
          o += `\t/* JSON-escape ${_djCorrName} before embedding in JSON body string value */\n`;
          o += `\tweb_js_run(\n`;
          o += `\t\t"Code=LR.setParam('${_djCorrName}_esc', JSON.stringify(LR.getParam('${_djCorrName}')).slice(1,-1));",\n`;
          o += `\t\t"ResultParam=_esc_result",\n`;
          o += `\t\tLAST);\n\n`;
        }
        // Servers in the body become their parameter too ({App_Server}), as in URLs and headers — after every other
        // substitution, so a correlation or parameter value that holds a server address is still found first. In the
        // C-escaped body a JSON-escaped slash is \\/ : turned into \/ for the server patterns and back again.
        if (body && acHostVarMap) {
          const _hb = _subHosts(body.replace(/\\\\\//g, "\\/"), acHostVarMap);
          if (_hb.changed) body = _hb.text.replace(/\\\//g, "\\\\/").replace(/\x00HDRH_([^\x00]+)\x00/g, "{$1}");
        }
        o += hdrOut; // flush headers AFTER all web_js_run calls, immediately before the HTTP request
        o += `\tweb_custom_request("${n}",\n\t\t"URL=${urlOut}",\n\t\t"Method=${e.method}",\n`;
        o += `\t\t"Resource=0",\n\t\t"RecContentType=${ct}",\n`;
        o += `\t\t"Referer=${ref}",\n\t\t"Snapshot=${sn}",\n\t\t"Mode=${mode}",\n`;
        o += `\t\t"EncType=${encType}",\n`;
        if (body) {
          // Split long bodies over several C strings, never inside an escape sequence (_cChunks, BUG-091):
          // splitting mid-escape produced "\" + quote (the string never ended) or "\xC""3…" (a wrong byte)
          const bodyAttr = isBinary ? "BodyBinary" : "Body";
          const CHUNK = 200;
          if (body.length <= CHUNK) {
            o += `\t\t"${bodyAttr}=${body}",\n`;
          } else {
            const chunks = _cChunks(body, CHUNK);
            // Output: attr= on first chunk, comma only on last chunk, no comma on middle chunks
            o += `\t\t"${bodyAttr}=${chunks[0]}"\n`;
            for (let i = 1; i < chunks.length; i++) {
              o +=
                i === chunks.length - 1
                  ? `\t\t"${chunks[i]}",\n`
                  : `\t\t"${chunks[i]}"\n`;
            }
          }
        }
        o += extraResC(idx) + `\t\tLAST);\n\n`;
      }
    }
  }

  if (!hasMarkers)
    o += '\tlr_end_transaction("' + _scId() + '_01_Transaction", LR_AUTO);\n\n';
  o += "\treturn 0;\n}\n";
  S._stActionC = o; // genVuserInit() sets only the servers this Action uses
  return o;
}

var _LRE_SETUP_COMMENT =
  "/* SETUP REQUIRED (once): lre-utils.dat is the JWT/DPoP crypto library, shipped as .dat so antivirus scanners let it through.\n" +
  "   1. Rename it to lre-utils.js.\n" +
  "   2. In VuGen: Script > Script Properties > Extra Files - remove lre-utils.dat, add lre-utils.js. */\n\n";

function genVuserInit() {
  // Build setup block for once-only background-detected requests
  const _setupEntriesVi = getSetupEntries(S.entries1 || [], S.bgDecisions);
  let _viSetup = '';
  if (_setupEntriesVi.length > 0) {
    _viSetup += '\t/* --- Setup requests (background-detected, run once per VUser) --- */\n';
    for (let _i = 0; _i < _setupEntriesVi.length; _i++) {
      const _se = _setupEntriesVi[_i];
      const _sn = `setup_${String(_i + 1).padStart(2, '0')}`;
      _viSetup += `\tweb_custom_request("${_sn}",\n`;
      _viSetup += `\t\t"URL=${subHdrValC(escJs(_se.url || ''), (S.hostParams && S.hostParams.map) || {})}",\n`;
      _viSetup += `\t\t"Method=${(_se.method || 'GET').toUpperCase()}",\n`;
      _viSetup += `\t\tLAST);\n\n`;
    }
  }

  // Set once per Vuser — kept for every iteration ("Simulate a new user" returns to the state at the end of
  // vuser_init): the servers, the SSL setting and the headers every step sent with the same value (genActionC).
  const _hp = S.hostParams;
  const _ih = Object.keys(S._stInitHdrs || {}).filter((k) => k !== "user-agent" && !(k === "accept" && S._stInitHdrs[k] === "*/*"));
  const _ihLines = _ih.map((k) => `\tweb_add_auto_header("${k.split("-").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join("-")}", "${escJs(subHdrValC(S._stInitHdrs[k], _hp ? _hp.map : {}))}");\n`).join("");
  // Only the servers the script really uses (Action.c is generated first; plus these headers and the setup requests)
  const _usedHosts = _hp && _hp.keys && _hp.keys.length ? HostParams.usedKeys(_hp, (S._stActionC || "") + _ihLines + _viSetup) : [];
  const _hasHosts = _usedHosts.length > 0;
  let _viInit = "";
  if (_hasHosts) {
    _viInit += "\t// Servers — change a value here to run against another environment, or add an attribute with the same\n";
    _viInit += "\t// name in Runtime Settings > Additional attributes (it wins over the value here)\n";
    for (const k of _usedHosts) _viInit += `\tset_server("${_hp.map[k]}", "${k}");${k === _hp.main ? "\t// main application" : ""}\n`;
    _viInit += "\n";
  }
  _viInit += '\tweb_set_sockets_option("SSL_VERSION", "AUTO");\n\n';
  _viInit += _jwtKeyFiles();
  if (_ih.length) {
    _viInit += "\t// Headers every request of the recording sent with the same value (the user agent is in Runtime Settings)\n";
    _viInit += _ihLines;
    _viInit += "\n";
  }
  // set_server(): defined above vuser_init() when the script uses servers
  const _setServerFn = _hasHosts
    ? "// Server value: the Runtime Settings attribute with this name when there is one, else the recorded value\n" +
      "void set_server(char *name, char *recorded)\n{\n" +
      "\tchar *value = lr_get_attrib_string(name);\n" +
      "\tlr_save_string(value != NULL && value[0] != '\\0' ? value : recorded, name);\n}\n\n"
    : "";

  if (S.hasDpop || S.hasPkce || _signsJwt()) {
    // the lre_ helpers (globals.h) load lre-utils.js in the iteration that uses it, so nothing is loaded here
    return (
      (S.lreEngine === "native" ? "" : _LRE_SETUP_COMMENT) +
      _setServerFn +
      "vuser_init()\n{\n\n" +
      _viInit +
      _viSetup +
      "\treturn 0;\n}\n\n"
    );
  }
  return _setServerFn + "vuser_init()\n{\n\n" + _viInit + _viSetup + "\treturn 0;\n}\n\n";
}
function genVuserEnd() {
  return "vuser_end()\n{\n\treturn 0;\n}\n";
}
/** lre_helpers.h: the lre_ helpers the generated code calls and nothing else ('' when it calls none; shared/vugen-codegen.js). */
function genLreHelpersH(code) {
  // S.lreEngine 'auto' = sign with the product's own OpenSSL library, the built-in path as the fallback; unset = the built-in text only
  return VugenCodegen.lreHelpersFor(code, { engine: S.lreEngine });
}
function genGlobalsH() {
  // VuGen parameters set by web_reg_save_param are runtime-managed — no char* declarations needed.
  // the lre_ helpers the script calls (DPoP, PKCE) are in lre_helpers.h, which holds only those (genLreHelpersH)
  const lre = S.scripts && S.scripts.lreh ? `#include "lre_helpers.h"\n\n` : "";
  return `#ifndef _GLOBALS_H\n#define _GLOBALS_H\n\n//--------------------------------------------------------------------\n// Include Files\n#include "lrun.h"\n#include "web_api.h"\n#include "lrw_custom_body.h"\n\n//--------------------------------------------------------------------\n// Global Variables\n\n${lre}#endif // _GLOBALS_H\n`;
}

// ═══════════════════════════════════════════════════════════════════════════
// USR + METADATA
// ═══════════════════════════════════════════════════════════════════════════
function genUsrFile(scriptName) {
  const txnNames =
    S.txns.length > 0 ? S.txns.map((t) => t.name) : ["T01_Transaction"];
  const orderLine = `[TransactionsOrder]\nOrder="${txnNames.join("__*delimiter*__")}"\n`;
  const txnLines =
    "[Transactions]\n" + txnNames.map((n) => `${n}=`).join("\n") + "\n";
  const hasParams = S.params && S.params.length > 0;
  return `[General]
Type=Multi
DefaultCfg=default.cfg
ParameterFile=${hasParams ? "ParameterFile.prm" : ""}
GlobalParameterFile=
NewFunctionHeader=1
RunType=cci
ActionLogicExt=action_logic
LastActiveAction=Action
MajorVersion=26
MinorVersion=3
ActiveTypes=QTWeb
GenerateTypes=QTWeb
AdditionalTypes=QTWeb
DevelopTool=Vugen
LastModifyVer=26.3.0.0
DFERebrandFlag=Done
ParamLeftBrace={
ParamRightBrace=}
ScriptLanguage=C
LastCodeGenerationVer=26.3.0.0
DisableRegenerate=0
Encoding=ANSI
Description=
ScriptLocale=en-US
[Actions]
vuser_init=vuser_init.c
Action=Action.c
vuser_end=vuser_end.c
[RunLogicFiles]
Default Profile=default.usp
[VuserProfiles]
Profiles=Default Profile
[CfgFiles]
Default Profile=default.cfg
[ExtraFiles]
globals.h=
${S.scripts && S.scripts.lreh ? "lre_helpers.h=\n" : ""}[Modified Actions]
vuser_init=0
Action=1
vuser_end=0
[Recorded Actions]
vuser_init=0
Action=1
vuser_end=0
[Replayed Actions]
vuser_init=0
Action=0
vuser_end=0
[Interpreters]
vuser_init=cci
Action=cci
vuser_end=cci
${orderLine}[StateManagement]
LastReplayStatus=0
[ActiveReplay]
LastReplayedRunName=
ActiveRunName=
${txnLines}${(S.hasDpop || S.hasPkce || _signsJwt()) && S.lreEngine !== "native" ? "\n[ManuallyExtraFiles]\nlre-utils.dat=\n" : ""}`;
}

function genScriptUploadMetadata(scriptName) {
  const hasParams = S.params && S.params.length > 0;
  const paramEntries = hasParams
    ? `    <FileEntry Name="ParameterFile.prm" Filter="4" />\n` +
      Object.keys(genParamDataFiles()).map((f) => `    <FileEntry Name="${f}.dat" Filter="4" />\n`).join("")
    : "";
  return `<?xml version="1.0" encoding="utf-8"?>
<VugenScriptMetadata>
  <ScriptName>${scriptName}</ScriptName>
  <Protocol>Web - HTTP/HTML</Protocol>
  <ActionFiles>
    <FileEntry Name="vuser_init.c" Filter="2" />
    <FileEntry Name="Action.c" Filter="2" />
    <FileEntry Name="vuser_end.c" Filter="2" />
  </ActionFiles>
  <GeneralFiles>
    <FileEntry Name="${scriptName}.usr" Filter="4" />
    <FileEntry Name="default.cfg" Filter="4" />
    <FileEntry Name="default.usp" Filter="4" />
    <FileEntry Name="globals.h" Filter="2" />
${S.scripts && S.scripts.lreh ? '    <FileEntry Name="lre_helpers.h" Filter="2" />\n' : ""}${paramEntries}    <FileEntry Name="Bookmarks.xml" Filter="1" />
    <FileEntry Name="Breakpoints.xml" Filter="1" />
    <FileEntry Name="custom_body_variables.txt" Filter="1" />
    <FileEntry Name="lrw_custom_body.h" Filter="1" />
    <FileEntry Name="ScriptUploadMetadata.xml" Filter="1" />
  ${(S.hasDpop || S.hasPkce || _signsJwt()) && S.lreEngine !== "native" ? '\t<FileEntry Name="lre-utils.dat" Filter="2" />\n' : ""}</GeneralFiles>
</VugenScriptMetadata>`;
}

function genDevWebUsrFile(scriptName) {
  const txnNames =
    S.txns && S.txns.length > 0 ? S.txns.map((t) => t.name) : [];
  const orderVal = txnNames.join("__*delimiter*__");
  const hasCorrJs = !!(S.scripts && S.scripts.corrjs);
  const manualExtras = [
    hasCorrJs   ? 'correlations.js='  : '',
    S.hasDpop   ? 'dpop-helper.js='   : '',
  ].filter(Boolean).join('\n');
  return `[General]
Type=DevWeb
DefaultCfg=default.cfg
MajorVersion=26
MinorVersion=3
ParameterFile=
GlobalParameterFile=
RunType=DevWeb
NewFunctionHeader=1
ActionLogicExt=action_logic
LastActiveAction=Main
ScriptLanguage=JavaScript
Encoding=UTF8
DevelopTool=Vugen
LastModifyVer=26.3.0.0
ActiveTypes=DevWeb
AdditionalTypes=DevWeb
GenerateTypes=DevWeb
ParamLeftBrace={
ParamRightBrace=}
LastCodeGenerationVer=
DisableRegenerate=0
Description=
ScriptLocale=en-US
[ExtraFiles]
parameters.yml=
rts.yml=
[Actions]
Main=main.js
[Recorded Actions]
Main=0
[Interpreters]
Main=DevWeb
[RunLogicFiles]
Default Profile=default.usp
[Modified Actions]
Main=0
[Replayed Actions]
Main=0
[TransactionsOrder]
Order=${orderVal}
[StateManagement]
LastReplayStatus=0
[ActiveReplay]
LastReplayedRunName=
ActiveRunName=
${manualExtras ? '\n[ManuallyExtraFiles]\n' + manualExtras + '\n' : ''}`;
}

function genDevWebScriptUploadMetadata(scriptName) {
  return `<?xml version="1.0" encoding="utf-8"?>
<VugenScriptMetadata>
  <ScriptName>${scriptName}</ScriptName>
  <Protocol>DevWeb</Protocol>
  <ActionFiles>
    <FileEntry Name="main.js" Filter="2" />
  </ActionFiles>
  <GeneralFiles>
    <FileEntry Name="${scriptName}.usr" Filter="4" />
    <FileEntry Name="default.cfg" Filter="4" />
    <FileEntry Name="default.usp" Filter="4" />
    <FileEntry Name="parameters.yml" Filter="2" />
    <FileEntry Name="rts.yml" Filter="2" />
    <FileEntry Name="Action.c" Filter="1" />
    <FileEntry Name="Bookmarks.xml" Filter="1" />
    <FileEntry Name="Breakpoints.xml" Filter="1" />
    <FileEntry Name="DevWebSdk.d.ts" Filter="1" />
    <FileEntry Name="tsconfig.json" Filter="1" />
    <FileEntry Name="UserTasks.xml" Filter="1" />
    <FileEntry Name="vuser_end.c" Filter="1" />
    <FileEntry Name="vuser_init.c" Filter="1" />
    <FileEntry Name="ScriptUploadMetadata.xml" Filter="1" />
  ${(S.scripts && S.scripts.corrjs) ? '\t<FileEntry Name="correlations.js" Filter="2" />\n  ' : ""}${S.hasDpop ? '\t<FileEntry Name="dpop-helper.js" Filter="2" />\n  ' : ""}</GeneralFiles>
</VugenScriptMetadata>`;
}


// ═══════════════════════════════════════════════════════════════════════════
// AUTHENTICATION DETECTION
// ═══════════════════════════════════════════════════════════════════════════
function detectAuth(entries) {
  function urlParts(url) {
    try {
      const u = new URL(url);
      const port = u.port || (u.protocol === "https:" ? "443" : "80");
      return {
        host: u.hostname,
        port,
        hostport: u.hostname + ":" + port,
        hostKey: HostParams.hostKey(url),
      };
    } catch {
      return { host: "", port: "443", hostport: "" };
    }
  }
  const PRIO = {
    kerberos: 7,
    ntlm: 6,
    negotiate: 5,
    digest: 4,
    basic: 3,
    bearer: 2,
    saml: 1,
  };
  let best = null;
  function set(type, parts, extra) {
    if (!best || (PRIO[type] || 0) > (PRIO[best.type] || 0))
      best = { type, ...parts, ...(extra || {}) };
  }
  // Windows sign-in is decided by evidence only, never by what a host is called (an internal domain name
  // says nothing about how the site signs in).
  // Evidence 1: a Negotiate / NTLM challenge in a response (anywhere in the header, e.g. "Basic realm=x, Negotiate")
  //   or in the request's Authorization header (below).
  // Evidence 2: the browser's own answer — a page asked for sign-in (401, no scheme visible: DevTools can leave
  //   the header out of a saved HAR) and the same address then worked (< 400); the first request sent no Authorization.
  const challenged = {}; // host + path of a 401 that named no scheme and was sent without Authorization → its parts
  for (const e of entries) {
    if (e.isMarker) continue;
    const parts = urlParts(e.url);
    // Check WWW-Authenticate in response headers
    const wwwAuth = (e.respHdrsMap || {})["www-authenticate"] || "";
    const sentAuth = (e.hdrsMap || {})["authorization"] || "";
    const addr = parts.hostKey + (e.url.split("?")[0].replace(/^[a-z]+:\/\/[^/]+/i, "") || "/");
    if (e.status === 401 && !wwwAuth && !sentAuth) challenged[addr] = parts;
    else if (e.status > 0 && e.status < 400 && challenged[addr]) {
      set("negotiate", challenged[addr], { evidence: "401 answered" });
      delete challenged[addr];
    }
    if (/\bnegotiate\b/i.test(wwwAuth)) set("negotiate", parts);
    else if (/\bntlm\b/i.test(wwwAuth)) set("ntlm", parts);
    else if (/^digest\b/i.test(wwwAuth)) {
      const realm =
        (wwwAuth.match(/realm="([^"]+)"/i) || [])[1] || parts.hostport;
      set("digest", parts, { realm });
    } else if (/^basic\b/i.test(wwwAuth)) {
      const realm =
        (wwwAuth.match(/realm="([^"]+)"/i) || [])[1] || parts.hostport;
      set("basic", parts, { realm });
    }
    // Check Authorization in request headers
    const authHdr = (e.hdrsMap || {})["authorization"] || "";
    if (/^negotiate /i.test(authHdr)) {
      let type = "negotiate";
      try {
        const tok = authHdr.split(" ")[1] || "";
        const dec = atob(tok.substring(0, 16));
        type = dec.includes("NTLMSSP") ? "ntlm" : "kerberos";
      } catch {}
      set(type, parts);
    } else if (/^ntlm /i.test(authHdr)) {
      set("ntlm", parts);
    } else if (/^basic /i.test(authHdr)) {
      let username = "";
      try {
        username = atob(authHdr.split(" ")[1] || "").split(":")[0];
      } catch {}
      set("basic", parts, { realm: parts.hostport, username });
    } else if (/^digest /i.test(authHdr)) {
      const realm =
        (authHdr.match(/realm="([^"]+)"/i) || [])[1] || parts.hostport;
      const username =
        (authHdr.match(/username="([^"]+)"/i) || [])[1] || "";
      set("digest", parts, { realm, username });
    } else if (/^bearer /i.test(authHdr)) {
      set("bearer", parts);
    }
    // Check SAML in POST body
    const postText = (e.body && e.body.text) || "";
    if (
      postText.includes("SAMLResponse") ||
      postText.includes("SAMLRequest")
    )
      set("saml", parts);
  }
  return best;
}

// ── Windows sign-in chosen by the user (Script settings), for a recording that cannot show it ──
const WIN_SIGN_IN = ["kerberos", "negotiate", "ntlm"];

// "server[:port]" or an address → the parts detectAuth gives; null when it cannot be a server
function signInParts(server) {
  const s = String(server || "").trim();
  if (!s || /[\s"'\\{}<>]/.test(s)) return null;
  try {
    const url = /^https?:\/\//i.test(s) ? s : "https://" + s;
    const u = new URL(url);
    const port = u.port || (u.protocol === "https:" ? "443" : "80");
    return { host: u.hostname, port, hostport: u.hostname + ":" + port, hostKey: HostParams.hostKey(url) };
  } catch {
    return null;
  }
}

// The server web_set_user names when the user does not give one: the first sign-in redirect, else the first 401,
// else the first request of the recording
function signInServer(entries) {
  const reqs = (entries || []).filter((e) => !e.isMarker);
  const e =
    reqs.find((x) => x.status >= 300 && x.status < 400 && /\/oauth2?\/|\/oidc\/|\/as\/authori[sz]|\/sso\/|\/saml\/|\/adfs\/|\/realms\/|authorization\.oauth|response_type=/i.test(x.url)) ||
    reqs.find((x) => x.status === 401) ||
    reqs[0];
  return e ? signInParts(e.url.split("?")[0]) : null;
}

// What the script is made with: choice = null (Auto: what the recording proves), { type: "none" } or
// { type: "kerberos" | "ntlm", host? }
function applySignIn(detected, choice, entries) {
  if (!choice) return detected;
  const windows = !!(detected && WIN_SIGN_IN.includes(detected.type));
  if (choice.type === "none") return windows ? null : detected;
  const parts = signInParts(choice.host) || (windows ? detected : signInServer(entries));
  if (!parts) return detected;
  return {
    type: choice.type, chosen: true, host: parts.host, port: parts.port, hostport: parts.hostport,
    realm: parts.hostport, hostKey: parts.hostKey,
  };
}

// An OAuth sign-in that went from the authorize request to its code by redirects alone: no page was shown and
// nothing was posted. That is how Windows sign-in looks in a recording (so does an earlier session), so it is a
// question for the user, never a decision. Host names are not read.
function silentSignIn(entries) {
  const reqs = (entries || []).filter((e) => !e.isMarker);
  const abs = (to, from) => { try { return new URL(to, from).href.split("#")[0]; } catch { return ""; } };
  const posted = new Set(); // servers something was posted to: a sign-in form, so a later silent code is its session
  for (let i = 0; i < reqs.length; i++) {
    const first = reqs[i];
    const key = (signInParts(first.url.split("?")[0]) || {}).hostKey;
    if (first.method === "POST") posted.add(key);
    if (first.method !== "GET" || posted.has(key) || !/[?&]response_type=[^&]*code/i.test(first.url) || /[?&]prompt=none/i.test(first.url)) continue;
    let cur = first, at = i;
    for (let hop = 0; hop < 8 && cur.status >= 300 && cur.status < 400; hop++) {
      const loc = (cur.respHdrsMap || {})["location"] || "";
      if (!loc) break;
      if (/[?#&]code=/.test(loc)) return signInParts(first.url.split("?")[0]);
      const next = abs(loc, cur.url);
      at = reqs.findIndex((e, j) => j > at && e.url.split("#")[0] === next);
      if (at < 0) break;
      cur = reqs[at];
    }
  }
  return null;
}

function genDefaultCfg(auth) {
  const overrides = {};
  // The recorded browser's user agent, as VuGen records it (Runtime Settings > Browser Emulation)
  if (S.recordedUA && !/[\r\n]/.test(S.recordedUA)) {
    overrides["UseCustomAgent"] = "1";
    overrides["CustomUserAgent"] = S.recordedUA;
  }
  // Enable VuGen JavaScript engine whenever web_js_run will be emitted:
  // DPoP proof generation, PKCE, array reconstruction, and JSON-in-JSON body escaping.
  const _needsJs = S.hasDpop || S.hasPkce || _signsJwt() ||
    (S.correlations && S.correlations.some(
      c => c.extractorType === 'array_reconstruct' ||
        (c.list && (c.list.pick === 'random' || c.list.pick === 'rotate'))   // a list's pick (_listPicker)
    ));
  if (_needsJs) overrides["EnableJsForTransport"] = "1";
  if (auth && ["kerberos", "negotiate", "ntlm"].includes(auth.type)) {
    if (auth.type === "kerberos" || auth.type === "negotiate") {
      overrides["IntegratedAuthentication"] = "1";
      overrides["SPNCNameLookup"] = "1";
    } else {
      overrides["IntegratedAuthentication"] = "1";
      overrides["UseNativeNTLM"] = "1";
      // never OverrideNTLMCreds=1: with UseNativeNTLM=1 VuGen signs in as the Windows account, not web_set_user (BUG-131)
    }
  }
  if (!Object.keys(overrides).length) return WEB_DEFAULT_CFG;
  return WEB_DEFAULT_CFG.split("\n")
    .map((line) => {
      const eq = line.indexOf("=");
      if (eq < 0) return line;
      const key = line.substring(0, eq);
      return key in overrides ? key + "=" + overrides[key] : line;
    })
    .join("\n");
}

// A sign-in request (401) that named no scheme and that nothing answered: it might be Windows sign-in whose header
// the browser left out of the HAR. Only a note for the user — never switches Windows sign-in on, never reads host names.
function authHint(entries, currentAuth) {
  if (currentAuth && ["kerberos", "ntlm", "negotiate"].includes(currentAuth.type)) return null;
  for (const e of entries || []) {
    if (e.isMarker || e.filtered || e.status !== 401) continue;
    if ((e.respHdrsMap || {})["www-authenticate"] || (e.hdrsMap || {})["authorization"]) continue;
    try {
      const u = new URL(e.url);
      return { host: u.hostname, url: u.origin + u.pathname };
    } catch {}
  }
  return null;
}

function genRtsYml(auth) {
  if (!auth || !["kerberos", "negotiate", "ntlm"].includes(auth.type))
    return DEVWEB_RTS_YML;
  return DEVWEB_RTS_YML.replace(
    "enableIntegratedAuthentication: false",
    "enableIntegratedAuthentication: true",
  );
}

function detectServerHost(entries) {
  const counts = {};
  for (const e of entries) {
    try {
      const u = new URL(e.url);
      if (!u.hostname) continue;
      const stdPort = u.protocol === "https:" ? "443" : "80";
      const portPart = u.port && u.port !== stdPort ? ":" + u.port : "";
      const host = u.hostname + portPart;
      const prefix = u.protocol + "//" + host;
      if (!counts[prefix])
        counts[prefix] = { host, proto: u.protocol, prefix, count: 0 };
      counts[prefix].count++;
    } catch {}
  }
  const sorted = Object.values(counts).sort((a, b) => b.count - a.count);
  if (!sorted.length) return null;
  const total = sorted.reduce((s, e) => s + e.count, 0);
  const top = sorted[0];
  if (top.count / total < 0.35 && sorted.length > 1) return null;
  return top;
}

