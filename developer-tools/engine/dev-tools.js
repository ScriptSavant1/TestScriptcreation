/* Developer tools — the work behind the five pages (JWT decoder, JSON formatter, XML formatter, URL encoder, Base64).
 * UMD: window.DevKit on the page, require() in the unit tests (developer-tools/tests/devTools.test.js). Pure text in, text out:
 * nothing is read from or written to storage, and nothing is sent anywhere.
 * JSON and XML are re-spaced from the text as written, so numbers, escapes and names come out exactly as they went in
 * (parsing and writing again would round a long id such as 12345678901234567890).
 * The extractor and body code is Script Studio's own (webHttpCorrCode, devwebExtractorDecl, escBodyBinary), handed in. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DevKit = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ── JSON ──
  var NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  var STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;
  var WORD = /true|false|null/y;

  function at(re, text, i) { re.lastIndex = i; var m = re.exec(text); return m ? m[0] : null; }

  function where(text, i) {
    var before = text.slice(0, i).split("\n");
    return { line: before.length, column: before[before.length - 1].length + 1 };
  }

  // the text as a list of tokens, checked on the way → { ok, tokens } | { ok: false, line, column, message }
  function jsonTokens(text) {
    var s = String(text == null ? "" : text).replace(/^﻿/, "");
    var out = [], stack = [], i = 0, n = s.length;
    var want = "value";   // value | firstValue | key | firstKey | colon | next | end
    function bad(msg) { var w = where(s, i); return { ok: false, line: w.line, column: w.column, message: msg }; }
    function done() { want = stack.length ? "next" : "end"; }
    for (;;) {
      while (i < n && (s[i] === " " || s[i] === "\n" || s[i] === "\r" || s[i] === "\t")) i++;
      if (i >= n) break;
      var c = s[i], tok;
      if (want === "end") return bad("text after the end of the value");
      if (want === "colon") {
        if (c !== ":") return bad("expected a colon after the property name");
        out.push(":"); i++; want = "value"; continue;
      }
      if (want === "next") {
        var close = stack[stack.length - 1] === "{" ? "}" : "]";
        if (c === ",") { out.push(","); i++; want = close === "}" ? "key" : "value"; continue; }
        if (c !== close) return bad("expected a comma or " + close);
        out.push(c); i++; stack.pop(); done(); continue;
      }
      if (want === "key" || want === "firstKey") {
        if (c === "}" && want === "firstKey") { out.push(c); i++; stack.pop(); done(); continue; }
        tok = c === '"' ? at(STRING, s, i) : null;
        if (!tok) return bad(c === '"' ? "a property name that is not closed or has a character that must be escaped" : "expected a property name in quotes");
        out.push(tok); i += tok.length; want = "colon"; continue;
      }
      // a value
      if (c === "]" && want === "firstValue") { out.push(c); i++; stack.pop(); done(); continue; }
      if (c === "{" || c === "[") { out.push(c); stack.push(c); i++; want = c === "{" ? "firstKey" : "firstValue"; continue; }
      if (c === '"') {
        tok = at(STRING, s, i);
        if (!tok) return bad("a text that is not closed or has a character that must be escaped");
      } else tok = at(NUMBER, s, i) || at(WORD, s, i);
      if (!tok) return bad("expected a value");
      out.push(tok); i += tok.length; done();
    }
    if (want !== "end") return bad(out.length ? "the text ends before the JSON is complete" : "there is nothing to read");
    return { ok: true, tokens: out };
  }

  function jsonCheck(text) {
    var r = jsonTokens(text);
    return r.ok ? { ok: true } : r;
  }

  function mustRead(text) {
    var r = jsonTokens(text);
    if (!r.ok) { var e = new Error("Line " + r.line + ", column " + r.column + ": " + r.message); e.line = r.line; e.column = r.column; throw e; }
    return r.tokens;
  }

  function jsonMinify(text) { return mustRead(text).join(""); }

  function jsonFormat(text, step) {
    var t = mustRead(text), pad = new Array((step || 4) + 1).join(" "), out = "", depth = 0;
    function line() { return "\n" + new Array(depth + 1).join(pad); }
    for (var i = 0; i < t.length; i++) {
      var k = t[i];
      if (k === "{" || k === "[") {
        if (t[i + 1] === "}" || t[i + 1] === "]") { out += k + t[++i]; continue; }
        depth++; out += k + line();
      } else if (k === "}" || k === "]") { depth--; out += line() + k; }
      else if (k === ",") out += "," + line();
      else if (k === ":") out += ": ";
      else out += k;
    }
    return out;
  }

  // would this JSON change if it were written as JavaScript source? (a number JavaScript rounds, a __proto__ name)
  function unsafeForJs(text) {
    return mustRead(text).some(function (t) {
      if (t === '"__proto__"') return true;
      if (!/^-?\d/.test(t)) return false;
      var digits = t.replace(/^-/, "").replace(/[eE].*$/, "").replace(".", "").replace(/^0+/, "").replace(/0+$/, "");
      return digits.length > 15 || !isFinite(Number(t));
    });
  }

  // the JSON as the body of a request, for each script format (escBodyBinary = Script Studio's own)
  function bodyWeb(text, escBodyBinary) { return '"BodyBinary=' + escBodyBinary(jsonMinify(text)) + '",'; }
  function bodyDevWeb(text) {
    if (unsafeForJs(text)) return "body: " + JSON.stringify(jsonMinify(text)) + ",";   // sent as the text, so nothing is rounded
    return "body: " + jsonFormat(text, 4) + ",";
  }

  // ── Base64 and bytes ──
  function bytesOf(b64) {
    var bin = atob(b64), a = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return a;
  }
  // → { ok, text, binary, size } | { ok: false, message }
  function b64Decode(text) {
    var s = String(text == null ? "" : text).replace(/\s+/g, "");
    if (!s) return { ok: false, message: "there is nothing to decode" };
    var std = s.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (!/^[A-Za-z0-9+/]+$/.test(std) || std.length % 4 === 1 || /=.*[^=]/.test(s)) return { ok: false, message: "this is not Base64 text" };
    var a = bytesOf(std + "===".slice(0, (4 - (std.length % 4)) % 4));
    try { return { ok: true, binary: false, size: a.length, text: new TextDecoder("utf-8", { fatal: true }).decode(a) }; }
    catch (e) {
      // not text: the bytes themselves, in hexadecimal
      var hex = [];
      for (var i = 0; i < a.length; i++) hex.push((a[i] < 16 ? "0" : "") + a[i].toString(16));
      return { ok: true, binary: true, size: a.length, text: hex.join(" ") };
    }
  }
  function b64Encode(text, urlSafe) {
    var a = new TextEncoder().encode(String(text == null ? "" : text)), bin = "";
    for (var i = 0; i < a.length; i += 0x8000) bin += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
    var out = btoa(bin);
    return urlSafe ? out.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : out;
  }
  // a Basic sign-in header ("Authorization: Basic …" or "Basic …") → { user, password } | null
  function basicAuth(text) {
    var m = /^\s*(?:(?:proxy-)?authorization\s*:\s*)?basic\s+([A-Za-z0-9+/_=-]+)\s*$/i.exec(String(text || ""));
    if (!m) return null;
    var d = b64Decode(m[1]);
    if (!d.ok || d.binary) return null;
    var c = d.text.indexOf(":");
    return c < 0 ? null : { user: d.text.slice(0, c), password: d.text.slice(c + 1) };
  }

  // ── JWT ──
  function span(ms) {
    var s = Math.floor(Math.abs(ms) / 1000);
    var units = [[86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]];
    for (var i = 0; i < units.length; i++) {
      if (s >= units[i][0] || units[i][0] === 1) { var v = Math.floor(s / units[i][0]); return v + " " + units[i][1] + (v === 1 ? "" : "s"); }
    }
  }
  function jwtJson(part, name) {
    var d = b64Decode(part);
    if (!d.ok || d.binary || jsonTokens(d.text).ok !== true) throw new Error("the " + name + " is not Base64 JSON");
    return { text: jsonFormat(d.text, 2), value: JSON.parse(d.text) };
  }
  // nowMs is handed in so the tests do not depend on the clock. The signature is never checked.
  function decodeJwt(text, nowMs) {
    var s = String(text || "").trim().replace(/^(?:(?:proxy-)?authorization\s*:\s*)?bearer\s+/i, "").replace(/\s+/g, "");
    var p = s.split(".");
    if (p.length === 5) return { ok: false, message: "this is an encrypted token (JWE): its content cannot be read without the key" };
    if (p.length !== 3 || !p[0] || !p[1]) return { ok: false, message: "a JWT has three parts separated by dots" };
    var h, b;
    try { h = jwtJson(p[0], "header"); b = jwtJson(p[1], "payload"); } catch (e) { return { ok: false, message: e.message }; }
    var claim = function (k) { var v = b.value && b.value[k]; return typeof v === "number" && isFinite(v) && Math.abs(v) < 1e11 ? v * 1000 : null; };
    var times = { iat: claim("iat"), nbf: claim("nbf"), exp: claim("exp") };
    var state = "noexp", note = "No expiry time";
    if (times.exp != null) {
      if (times.exp <= nowMs) { state = "expired"; note = "Expired " + span(nowMs - times.exp) + " ago"; }
      else { state = "valid"; note = "Expires in " + span(times.exp - nowMs); }
    }
    if (times.nbf != null && times.nbf > nowMs && state !== "expired") { state = "notyet"; note = "Not valid for another " + span(times.nbf - nowMs); }
    return { ok: true, header: h.text, payload: b.text, signature: p[2], alg: h.value && typeof h.value.alg === "string" ? h.value.alg : "", times: times, state: state, note: note };
  }

  // ── URL ──
  function urlDecode(text) {
    var s = String(text == null ? "" : text);
    try { return { ok: true, text: decodeURIComponent(s) }; }
    catch (e) {
      var m = /%(?![0-9a-fA-F]{2})/.exec(s);
      return { ok: false, message: m ? "a % at position " + (m.index + 1) + " is not followed by two hexadecimal digits" : "the encoded bytes are not UTF-8 text" };
    }
  }
  function urlEncode(text) {
    // a lone surrogate cannot be encoded: it is replaced, as the browser does when it sends it
    return encodeURIComponent(String(text == null ? "" : text).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1�"));
  }
  // the query string (of a URL, or by itself) as names and decoded values. Never new URL(): it rewrites {{variables}}.
  function queryTable(text) {
    var s = String(text || "").trim();
    var q = s.indexOf("?");
    if (q >= 0) s = s.slice(q + 1);
    else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || s.indexOf("=") < 0) return [];
    var h = s.indexOf("#");
    if (h >= 0) s = s.slice(0, h);
    var read = function (v) { var d = urlDecode(v.replace(/\+/g, " ")); return d.ok ? d.text : v; };
    return s.split("&").filter(Boolean).map(function (pair) {
      var e = pair.indexOf("=");
      return e < 0 ? { name: read(pair), value: "" } : { name: read(pair.slice(0, e)), value: read(pair.slice(e + 1)) };
    });
  }

  // ── XML ──
  var XML_TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>\[]*(?:\[[\s\S]*?\]\s*)?>|<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/gi;
  // → a tree of the text as written; throws when the tags do not match
  function xmlTree(text) {
    var s = String(text == null ? "" : text).replace(/^﻿/, "").trim();
    if (!s || s[0] !== "<") throw new Error("XML starts with <");
    var root = { kids: [] }, stack = [root], m, end = 0;
    XML_TOKEN.lastIndex = 0;
    while ((m = XML_TOKEN.exec(s))) {
      if (m.index !== end) break;
      end = XML_TOKEN.lastIndex;
      var t = m[0], top = stack[stack.length - 1];
      if (t[0] !== "<") top.kids.push({ type: "text", raw: t });
      else if (t[1] === "!" || t[1] === "?") top.kids.push({ type: t.indexOf("<![CDATA[") === 0 ? "cdata" : "other", raw: t });
      else if (t[1] === "/") {
        var name = t.slice(2, -1).trim();
        if (stack.length === 1 || top.name !== name) throw new Error("the closing tag </" + name + "> does not match " + (top.name ? "<" + top.name + ">" : "any open tag"));
        top.close = t; top.end = end; stack.pop();
      } else {
        var n = /^<([^\s/>]+)/.exec(t);
        if (!n) throw new Error("a tag without a name");
        var node = { type: "element", name: n[1], open: t, kids: [], start: m.index, end: end };
        top.kids.push(node);
        if (!/\/>$/.test(t)) stack.push(node);
      }
    }
    if (end !== s.length) throw new Error("a tag is not closed near position " + (end + 1));
    if (stack.length > 1) throw new Error("<" + stack[stack.length - 1].name + "> is not closed");
    var tops = root.kids.filter(function (k) { return k.type === "element"; }).length;
    var loose = root.kids.some(function (k) { return k.type === "text" && k.raw.trim(); });
    if (tops !== 1 || loose) throw new Error("XML has one root element");
    return { kids: root.kids, source: s };
  }
  // pretty: step > 0; one line: step = 0. Text is never changed: an element with text and elements mixed, or with
  // xml:space="preserve", is written as it was.
  function xmlWrite(text, step) {
    var tree = xmlTree(text), pad = new Array(step + 1).join(" "), lines = [];
    function ind(d) { return new Array(d + 1).join(pad); }
    function write(node, d) {
      if (node.type !== "element") { if (node.type !== "text" || node.raw.trim()) lines.push(ind(d) + node.raw.trim()); return; }
      if (!node.close) { lines.push(ind(d) + node.open); return; }
      var elements = node.kids.some(function (k) { return k.type !== "text"; });
      var words = node.kids.some(function (k) { return (k.type === "text" && k.raw.trim()) || k.type === "cdata"; });
      var keep = /\sxml:space\s*=\s*(["'])preserve\1/.test(node.open) || (words && node.kids.length > 1);
      if (keep) { lines.push(ind(d) + tree.source.slice(node.start, node.end)); return; }
      if (!elements || words) { lines.push(ind(d) + node.open + node.kids.map(function (k) { return k.raw; }).join("") + node.close); return; }
      lines.push(ind(d) + node.open);
      node.kids.forEach(function (k) { write(k, d + 1); });
      lines.push(ind(d) + node.close);
    }
    tree.kids.forEach(function (k) { write(k, 0); });
    return lines.join(step ? "\n" : "");
  }
  function xmlFormat(text, step) { return xmlWrite(text, step || 4); }
  function xmlMinify(text) { return xmlWrite(text, 0); }

  // ── what was pasted ──
  function detect(text) {
    var s = String(text || "").trim();
    if (!s) return "";
    if (/^(?:(?:proxy-)?authorization\s*:\s*)?(?:bearer\s+)?eyJ[\w-]+\.[\w-]+\.[\w-]*$/i.test(s)) return "jwt";
    if (basicAuth(s)) return "b64";
    if (s[0] === "{" || s[0] === "[") return "json";
    if (s[0] === "<") return "xml";
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/\s/.test(s)) return "url";
    if (/%[0-9a-fA-F]{2}/.test(s) && !/\s/.test(s)) return "url";
    if (s.length >= 16 && /^[A-Za-z0-9+/_-]+={0,2}$/.test(s) && s.replace(/=+$/, "").length % 4 !== 1 && /\d/.test(s) && /[a-z]/.test(s) && /[A-Z]/.test(s)) return "b64";
    return "";
  }

  // ── the extractor for a path, in both script formats ──
  // the parameter name: the last name in the path ("$.items[0].sku" → sku, "/order/@id" → id)
  function pathName(path) {
    var words = String(path || "").replace(/\[[^\]'"]*\]/g, "").match(/[A-Za-z_][A-Za-z0-9_-]*/g);
    var n = words ? words[words.length - 1].replace(/[^A-Za-z0-9_]/g, "_") : "";
    return /^[A-Za-z]/.test(n) ? n : "value";
  }
  // kind: "jsonpath" | "xpath"; gen = { webHttpCorrCode, devwebExtractorDecl } of Script Studio
  function extractor(kind, path, gen) {
    var corr = { name: pathName(path), extractorType: kind, extractorConfig: { path: String(path) } };
    // Studio indents the call by one tab (it sits inside Action()); a snippet starts at the margin
    var web = gen.webHttpCorrCode(corr, "\t").replace(/^\t/gm, "").replace(/\s+$/, "");
    return { name: corr.name, web: web, devweb: gen.devwebExtractorDecl(corr) };
  }

  return {
    jsonCheck: jsonCheck, jsonFormat: jsonFormat, jsonMinify: jsonMinify, unsafeForJs: unsafeForJs, bodyWeb: bodyWeb, bodyDevWeb: bodyDevWeb,
    b64Decode: b64Decode, b64Encode: b64Encode, basicAuth: basicAuth, decodeJwt: decodeJwt, span: span,
    urlDecode: urlDecode, urlEncode: urlEncode, queryTable: queryTable,
    xmlFormat: xmlFormat, xmlMinify: xmlMinify, detect: detect, pathName: pathName, extractor: extractor,
  };
});
