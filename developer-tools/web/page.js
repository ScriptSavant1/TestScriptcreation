/* Developer tools — the page: five tools, one on screen (the portal's menu chooses: window.DevTools.open(name)).
 * The work is ../engine/dev-tools.js (DevKit); extractor and body code are Script Studio's (studio-codegen.js), a JSON path is
 * read as Studio reads it (StudioEdit.jget / jnodes), an XPath in the local-name() form VuGen gets (VugenCodegen.vugenXpath).
 * Privacy: what is pasted lives only in this page's memory — never in storage, never sent. The one thing kept in the
 * browser is the script format chosen (perfx-dev-fmt). */
(function () {
  "use strict";
  var K = window.DevKit;
  var $ = function (id) { return document.getElementById(id); };
  var BIG = 300000;                    // characters drawn before "Show all" (as the request details)
  var MAX_FILE = 10 * 1024 * 1024;
  var GEN = { webHttpCorrCode: window.webHttpCorrCode, devwebExtractorDecl: window.devwebExtractorDecl };

  var TOOLS = {
    jwt: { name: "JWT decoder", modes: [], empty: "Paste a token (eyJ…) on the left" },
    json: { name: "JSON formatter", modes: [["format", "Format"], ["minify", "Minify"], ["path", "Path tester"], ["body", "Request body"]], empty: "Paste JSON on the left" },
    xml: { name: "XML formatter", modes: [["format", "Format"], ["minify", "Minify"], ["path", "XPath tester"]], empty: "Paste XML on the left" },
    url: { name: "URL encoder", modes: [["decode", "Decode"], ["encode", "Encode"], ["query", "Query table"]], empty: "Paste a URL or encoded text on the left" },
    b64: { name: "Base64", modes: [["decode", "Decode"], ["encode", "Encode"]], empty: "Paste Base64 or plain text on the left" },
  };
  var SAMPLES = {
    json: '{"orderId":"A-10442","status":"open","access_token":"9f3c1e7a52b8","items":[{"sku":"KB-201","qty":2,"price":24.5},{"sku":"MS-118","qty":1,"price":12}],"customer":{"id":5531,"region":"EU"}}',
    xml: '<?xml version="1.0" encoding="UTF-8"?><order xmlns="http://example.com/orders"><id>A-10442</id><status>open</status><items><item sku="KB-201" qty="2"/><item sku="MS-118" qty="1"/></items></order>',
    url: "https%3A%2F%2Fshop.example.com%2Fsearch%3Fq%3Dwireless%2520mouse%26page%3D2",
    urlencode: "https://shop.example.com/search?q=wireless mouse&page=2",
    urlquery: "https://shop.example.com/search?q=wireless%20mouse&page=2&sort=price&csrf=9f3c1e7a52b8",
    b64: "UGVyZm9ybWFuY2UgdGVzdCBvZiB0aGUgb3JkZXIgam91cm5leQ==",
    b64encode: "Performance test of the order journey",
  };
  // a made-up token that expires in an hour; its signature is not real
  function sampleJwt() {
    var now = Math.floor(Date.now() / 1000), part = function (o) { return K.b64Encode(JSON.stringify(o), true); };
    return part({ alg: "RS256", typ: "JWT", kid: "demo-key" }) + "." + part({ iss: "https://login.example.com", sub: "user-104", scope: "orders.read", iat: now, exp: now + 3600 }) + "." + K.b64Encode("not-a-real-signature", true);
  }

  var state = {};
  Object.keys(TOOLS).forEach(function (k) {
    var m = TOOLS[k].modes[0];
    state[k] = { input: "", mode: m ? m[0] : "", path: k === "json" ? "" : "/order/id", pick: null, safe: false, full: false, showPassword: false };
  });
  var tool = "jwt";
  var result = null;      // what Copy takes: { text, label } of the screen as drawn
  var FMT_KEY = "perfx-dev-fmt", fmt = "web";   // the script format shown: "web" (VuGen Web HTTP/HTML) | "devweb"
  try { if (localStorage.getItem(FMT_KEY) === "devweb") fmt = "devweb"; } catch (e) { /* private window */ }

  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function n(v) { return v.toLocaleString("en-GB"); }
  // names and texts of formatted JSON coloured (the text itself is not changed)
  function colour(json) {
    return esc(json).replace(/(&quot;(?:\\.|(?!&quot;)[^\\])*&quot;)(\s*:)?/g, function (m, str, colon) { return colon ? '<span class="k">' + str + "</span>" + colon : '<span class="s">' + str + "</span>"; });
  }
  // a result in a code box; very large: only the beginning, with Show all
  function codeBox(text, json, fill) {
    var cut = !state[tool].full && text.length > BIG, shown = cut ? text.slice(0, BIG) : text;
    return '<pre class="dt-code' + (fill ? " fill" : "") + '">' + (json && shown.length <= BIG ? colour(shown) : esc(shown)) + "</pre>" +
      (cut ? '<div class="dt-row"><span class="dt-hint">The first ' + n(BIG) + " of " + n(text.length) + ' characters are shown. Copy takes everything.</span><button type="button" class="ds-btn ds-btn-sm" data-act="full">Show all</button></div>' : "");
  }
  function small(text) { return text.length > BIG ? text.slice(0, BIG) + "…" : text; }
  // the script code, one format at a time (the switch) → { html, copy }
  function codeArea(web, devweb, where, use) {
    var isWeb = fmt === "web", text = isWeb ? web : devweb;
    return {
      html: '<div class="dt-block"><div class="dt-row"><div class="ds-seg" role="group" aria-label="Script format">' +
        '<button type="button" data-fmt="web" aria-pressed="' + isWeb + '">VuGen Web HTTP/HTML</button><button type="button" data-fmt="devweb" aria-pressed="' + !isWeb + '">DevWeb</button></div></div>' +
        '<p class="dt-hint">' + where[isWeb ? 0 : 1] + '</p><pre class="dt-code" data-code>' + esc(small(text)) + "</pre>" +
        (use ? '<p class="dt-hint">' + esc(use[isWeb ? 0 : 1]) + "</p>" : "") + "</div>",
      copy: { label: "Copy code", text: text },
    };
  }
  var READS = ["Action.c — put it just before the request whose response it reads.", "main.js — put it in extractors: [ … ] of that new load.WebRequest."];
  var SENDS = ["Action.c — goes inside web_custom_request( … ).", "main.js — goes inside new load.WebRequest({ … })."];
  function problem(title, why) { return '<div class="ds-note bad dt-note" role="alert"><span><b>' + esc(title) + "</b> " + esc(why) + "</span></div>"; }
  function table(head, rows) {
    return '<table class="dt-table"><thead><tr><th scope="col">' + head[0] + '</th><th scope="col">' + head[1] + "</th></tr></thead><tbody>" +
      rows.map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>"; }).join("") + "</tbody></table>";
  }

  // ── each tool: input → { html, status, kind ("ok" | "warn" | "bad"), copy: { label, text } | null, failed } ──
  var RUN = {
    jwt: function (s) {
      var r = K.decodeJwt(s.input, Date.now());
      if (!r.ok) return { html: problem("Not a readable JWT.", r.message), status: "Not a readable JWT", kind: "bad", failed: true, copy: null };
      var when = function (t) { return t == null ? "not set" : new Date(t).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium" }); };
      var chip = r.state === "expired" ? "bad" : r.state === "valid" ? "ok" : "warn";
      var html = '<div class="dt-row"><span class="ds-chip ' + chip + '">' + esc(r.note) + "</span>" + (r.alg ? '<span class="ds-chip">' + esc(r.alg) + "</span>" : "") + "</div>" +
        '<div class="dt-times"><div><small>Issued</small>' + when(r.times.iat) + "</div><div><small>Not before</small>" + when(r.times.nbf) + "</div><div><small>Expires</small>" + when(r.times.exp) + "</div></div>" +
        '<h3 class="dt-h3">Header</h3><pre class="dt-code">' + colour(small(r.header)) + "</pre>" +
        '<h3 class="dt-h3">Payload</h3><pre class="dt-code">' + colour(small(r.payload)) + "</pre>" +
        '<h3 class="dt-h3">Signature <span class="ds-chip warn">Not checked</span></h3><pre class="dt-code">' + (r.signature ? esc(small(r.signature)) : "none") + "</pre>" +
        (r.times.exp != null ? '<p class="ds-note dt-note">This token expires, so a recorded copy stops working: correlate it from the sign-in response, or make it again in the script.</p>' : "");
      var words = { expired: "Readable, but expired", notyet: "Readable, not valid yet", valid: "Readable JWT", noexp: "Readable JWT" };
      return { html: html, status: words[r.state], kind: r.state === "valid" || r.state === "noexp" ? "ok" : "warn", copy: { label: "Copy payload", text: r.payload } };
    },
    json: function (s) {
      var c = K.jsonCheck(s.input);
      var label = { format: "Copy JSON", minify: "Copy JSON" }[s.mode];
      if (!c.ok) return { html: problem("Not valid JSON.", "Line " + c.line + ", column " + c.column + ": " + c.message + "."), status: "Mistake on line " + c.line, kind: "bad", failed: true, copy: label ? { label: label, text: null } : null };
      var out = { status: "Valid JSON", kind: "ok", copy: null };
      if (s.mode === "format" || s.mode === "minify") {
        var text = s.mode === "format" ? K.jsonFormat(s.input) : K.jsonMinify(s.input);
        out.html = codeBox(text, s.mode === "format", true);
        out.copy = { label: label, text: text };
      } else if (s.mode === "body") {
        var body = codeArea(K.bodyWeb(s.input, window.escBodyBinary), K.bodyDevWeb(s.input), SENDS);
        out.html = body.html; out.copy = body.copy;
      } else {
        var found = jsonTester(s);
        out.html = found.html; out.copy = found.copy;
      }
      return out;
    },
    xml: function (s) {
      var label = { format: "Copy XML", minify: "Copy XML" }[s.mode], doc, text, why = "";
      try { text = s.mode === "minify" ? K.xmlMinify(s.input) : K.xmlFormat(s.input); } catch (e) { why = e.message; }
      if (!why) {
        doc = new DOMParser().parseFromString(s.input.trim(), "application/xml");
        var err = doc.getElementsByTagName("parsererror")[0];
        if (err) why = (/error on line \d+ at column \d+: [^\n]+/i.exec(err.textContent) || [err.textContent.slice(0, 200)])[0];
      }
      if (why) return { html: problem("Not well-formed XML.", why), status: "Not well-formed XML", kind: "bad", failed: true, copy: label ? { label: label, text: null } : null };
      var out = { status: "Well-formed XML", kind: "ok", copy: null };
      if (s.mode !== "path") { out.html = codeBox(text, false, true); out.copy = { label: label, text: text }; }
      else { var found = xpathTester(s, doc); out.html = found.html; out.copy = found.copy; }
      return out;
    },
    url: function (s) {
      if (s.mode === "encode") { var e = K.urlEncode(s.input); return { html: codeBox(e, false, false), status: "Encoded", kind: "ok", copy: { label: "Copy text", text: e } }; }
      if (s.mode === "query") {
        var rows = K.queryTable(s.input);
        if (!rows.length) return { html: '<p class="dt-hint">There is no query string here: it is the part after the ? of a URL.</p>', status: "No query parameters", kind: "warn", copy: { label: "Copy table", text: null } };
        return {
          html: table(["Name", "Value (decoded)"], rows.map(function (r) { return [r.name, r.value]; })), status: rows.length + (rows.length === 1 ? " query parameter" : " query parameters"), kind: "ok",
          copy: { label: "Copy table", text: rows.map(function (r) { return r.name + "\t" + r.value; }).join("\n") },
        };
      }
      var d = K.urlDecode(s.input);
      if (!d.ok) return { html: problem("Cannot be decoded.", d.message + "."), status: "Cannot be decoded", kind: "bad", failed: true, copy: { label: "Copy text", text: null } };
      return { html: codeBox(d.text, false, false), status: "Decoded", kind: "ok", copy: { label: "Copy text", text: d.text } };
    },
    b64: function (s) {
      if (s.mode === "encode") { var e = K.b64Encode(s.input, s.safe); return { html: codeBox(e, false, false), status: s.safe ? "Encoded, URL-safe" : "Encoded", kind: "ok", copy: { label: "Copy text", text: e } }; }
      var who = K.basicAuth(s.input);
      if (who) {
        return {
          html: table(["Part", "Value"], [["User", who.user], ["Password", s.showPassword ? who.password : "••••••••"]]) +
            '<div class="dt-row"><button type="button" class="ds-btn ds-btn-sm" data-act="password">' + (s.showPassword ? "Hide password" : "Show password") + "</button></div>" +
            '<p class="ds-note dt-note">Base64 is not encryption: anyone who sees this header can read the password.</p>',
          status: "Basic sign-in header", kind: "ok", copy: { label: "Copy user name", text: who.user },
        };
      }
      var d = K.b64Decode(s.input);
      if (!d.ok) return { html: problem("Cannot be decoded.", d.message + "."), status: "Not Base64", kind: "bad", failed: true, copy: { label: "Copy text", text: null } };
      return {
        html: (d.binary ? '<p class="dt-hint">These ' + n(d.size) + " bytes are not text. They are shown in hexadecimal.</p>" : "") + codeBox(d.text, false, false),
        status: d.binary ? "Valid Base64, not text" : "Valid Base64", kind: "ok", copy: { label: "Copy text", text: d.text },
      };
    },
  };

  // ── the testers: the value a path reaches, then the extractor for it ──
  function valueBox(count, note, text) {
    if (!count) return '<h3 class="dt-h3">Value <span class="ds-chip warn">No match</span></h3>';
    return '<h3 class="dt-h3">' + (count === 1 || note !== ", all are saved" ? "Value" : "Values") + ' <span class="ds-chip ok">' + n(count) + (count === 1 ? " match" : " matches" + note) + '</span></h3><pre class="dt-code' + (count > 1 && note === ", all are saved" ? " dt-values" : "") + '">' + esc(small(text)) + "</pre>";
  }
  function extractorArea(kind, path, selectAll, use) {
    var code = K.extractor(kind, path, GEN, selectAll);
    return codeArea(code.web, code.devweb, READS, use && use(code.name));
  }
  // what was clicked: which field of a list of objects, this one or all of them
  function pickRows(p) {
    var out = "";
    if (!p) return out;
    var seg = function (label, buttons) { return '<div class="dt-pick"><b>' + label + '</b><div class="ds-seg" role="group" aria-label="' + label + '">' + buttons + "</div></div>"; };
    if (p.kind === "fields") out += seg("Field", p.fields.map(function (f, i) { return '<button type="button" data-field="' + i + '" aria-pressed="' + (f === p.chosen) + '">' + esc(f) + "</button>"; }).join(""));
    if (p.choice) {
      out += seg("Take", '<button type="button" data-take="one" aria-pressed="' + !p.all + '">' + (p.kind === "fields" ? "The first" : "This one") + "</button>" +
        '<button type="button" data-take="all" aria-pressed="' + p.all + '">All in the list (' + n(p.count) + ")</button>");
    }
    return out;
  }
  function jsonTester(s) {
    var p = s.pick, rows = pickRows(p), path = s.path.trim();
    if (p && p.kind === "fields" && !p.chosen) {
      var name = p.path.length ? "The list " + p.path[p.path.length - 1] : "The list";
      return { html: rows + '<p class="dt-hint">' + esc(name) + " holds " + n(p.count) + (p.count === 1 ? " item" : " items") + ". Choose the field you need from each.</p>", copy: null };
    }
    if (!path) {
      if (p) return { html: rows + '<p class="dt-hint">A path cannot hold this name.</p>', copy: null };
      return { html: '<div class="dt-empty"><b>Click a name or a value on the left</b>Its path appears here, with the value and the script code. You can also type a path above.</div>', copy: null };
    }
    var doc = JSON.parse(s.input.replace(/^\uFEFF/, "")), many = /\[\*\]|\.\*/.test(path), value, count = 0;
    var r = many ? window.StudioEdit.jnodes(doc, path) : window.StudioEdit.jget(doc, path);
    if (r.unknown) value = '<p class="dt-hint">This tester does not follow this path (.., filters and functions are not read here). The code is written for it all the same.</p>';
    else if (r.none) value = valueBox(0);
    else {
      var values = many ? r.nodes.map(function (v) { return v !== null && typeof v === "object" ? JSON.stringify(v) : String(v); }) : [r.value];
      count = values.length;
      value = valueBox(count, ", all are saved", values.join("\n"));
    }
    var code = extractorArea("jsonpath", path, many, many && function (v) {
      return [
        "The script then has {" + v + "_1}" + (count === 1 ? "" : " … {" + v + "_" + (count || "N") + "}") + ", and the number found in {" + v + "_count}.",
        "The values are a list on the response: response.extractors." + v + "[0]" + (count === 1 ? "" : " … [" + (count ? count - 1 : "N") + "]") + ", where response is what sendSync() returned.",
      ];
    });
    return { html: rows + value + code.html, copy: code.copy };
  }
  function xpathTester(s, doc) {
    var path = s.path.trim();
    if (!path) return { html: '<p class="dt-hint">Type a path above to see its value and the extractor.</p>', copy: null };
    var r, count = 0, text = "";
    try { r = doc.evaluate(window.VugenCodegen.vugenXpath(path), doc, null, XPathResult.ANY_TYPE, null); }
    catch (e) { return { html: problem("Not an XPath.", "The browser cannot read this expression."), copy: null }; }
    if (r.resultType === XPathResult.NUMBER_TYPE) { count = 1; text = String(r.numberValue); }
    else if (r.resultType === XPathResult.STRING_TYPE) { count = 1; text = r.stringValue; }
    else if (r.resultType === XPathResult.BOOLEAN_TYPE) { count = 1; text = String(r.booleanValue); }
    else {
      var first = r.iterateNext();
      if (first) text = first.textContent;
      for (var node = first; node; node = r.iterateNext()) count++;
    }
    var code = extractorArea("xpath", path, false);
    return { html: valueBox(count, ", the first is saved", text) + code.html, copy: code.copy };
  }

  // ── click in the JSON to get the path ──
  var read = { text: null, nodes: null };
  function clicked(box) {
    var s = state[tool];
    if (tool !== "json" || s.mode !== "path") return;
    if (box.selectionStart !== box.selectionEnd) return;   // text selected (to copy it): not a click on a value
    // the box's own text: its places are what the click gives (a file's line ends differ)
    var text = box.value, p = null;
    try {
      if (read.text !== text) { read.nodes = K.jsonCheck(text).ok ? K.jsonNodes(text) : null; read.text = text; }
      p = read.nodes && K.jsonPick(read.nodes, box.selectionStart);
    } catch (e) { p = null; }
    if (!p) return;
    clearTimeout(timer);
    p.all = false;
    if (p.kind === "fields") { p.chosen = null; p.choice = false; s.path = ""; }
    else {
      if (p.choice) { var every = window.StudioEdit.jnodes(JSON.parse(text.replace(/^\uFEFF/, "")), K.jsonPathOf(K.jsonPathAll(p.path)) || ""); p.count = every.nodes ? every.nodes.length : 0; }
      s.path = K.jsonPathOf(p.path) || "";
      if (!s.path) p.choice = false;
    }
    s.pick = p;
    $("dt-path").value = s.path;
    draw();
    $("dt-out").scrollTop = 0;
  }
  function chooseField(i) {
    var s = state[tool], p = s.pick;
    p.chosen = p.fields[i];
    p.choice = true;
    p.full = p.path.concat([0, p.chosen]);
    var every = window.StudioEdit.jnodes(JSON.parse(s.input.replace(/^\uFEFF/, "")), K.jsonPathOf(K.jsonPathAll(p.full)));
    p.count = every.nodes ? every.nodes.length : 0;
    take(true);
  }
  function take(all) {
    var s = state[tool], p = s.pick, path = p.kind === "fields" ? p.full : p.path;
    p.all = all;
    s.path = K.jsonPathOf(all ? K.jsonPathAll(path) : path) || "";
    $("dt-path").value = s.path;
    draw();
  }
  function mark() {
    var s = state[tool], box = $("dt-in"), back = $("dt-back"), v = box.value;
    var m = tool === "json" && s.mode === "path" && s.pick && v.length <= BIG && s.pick.mark;
    if (!m) { back.textContent = ""; return; }
    back.style.width = box.clientWidth + "px";
    back.innerHTML = esc(v.slice(0, m[0])) + "<mark>" + esc(v.slice(m[0], m[1])) + "</mark>" + esc(v.slice(m[1])) + "\n";
    back.scrollTop = box.scrollTop;
  }

  // ── drawing ──
  function size(v) {
    if (!v) return "Empty";
    var lines = v.split("\n").length;
    return n(v.length) + (v.length === 1 ? " character · " : " characters · ") + n(lines) + (lines === 1 ? " line" : " lines");
  }
  function head() {
    var t = TOOLS[tool], s = state[tool];
    $("dt-title").textContent = t.name;
    document.title = t.name + " — PerfX Studio";
    var modes = $("dt-modes");
    modes.hidden = !t.modes.length;
    modes.innerHTML = t.modes.map(function (m) { return '<button type="button" data-mode="' + m[0] + '" aria-pressed="' + (m[0] === s.mode) + '">' + m[1] + "</button>"; }).join("");
    $("dt-safe-l").hidden = !(tool === "b64" && s.mode === "encode");
    $("dt-safe").checked = s.safe;
    var path = s.mode === "path";
    $("dt-path-l").hidden = !path;
    if (path) {
      $("dt-path").value = s.path;
      $("dt-path").setAttribute("aria-label", tool === "json" ? "JSON path" : "XPath");
      $("dt-path-hint").textContent = tool === "json" ? "Click in the JSON on the left, or type a path such as $.items[0].sku" : "XPath, for example /order/id or //item/@sku";
    }
  }
  function draw() {
    var s = state[tool];
    var r;
    $("dt-size").textContent = size(s.input);
    $("dt-clear").disabled = !s.input;
    if (!s.input.trim()) r = { html: '<div class="dt-empty"><b>' + TOOLS[tool].empty + "</b>The result appears here as you paste.</div>", status: "Nothing pasted yet", kind: "", copy: null };
    else {
      try { r = RUN[tool](s); }
      catch (e) { r = { html: problem("This could not be read.", e && e.message ? e.message : "It may be too large or too deeply nested."), status: "Could not be read", kind: "bad", copy: null, failed: true }; }
      // the wrong kind of text for this tool: say what it looks like and offer that tool, with the text
      var kind = K.detect(s.input);
      var wrong = kind && kind !== tool && (r.failed || ((tool === "url" || tool === "b64") && s.mode === "decode" && (kind === "jwt" || kind === "json" || kind === "xml")));
      if (wrong) {
        var what = { jwt: "a JWT", json: "JSON", xml: "XML", url: "a URL", b64: "Base64" }[kind];
        r.html = '<div class="ds-note warn dt-note dt-row"><span><b>This looks like ' + what + '.</b></span><button type="button" class="ds-btn ds-btn-sm" data-act="other" data-tool="' + kind + '">Open in ' + TOOLS[kind].name + "</button></div>" + r.html;
      }
    }
    result = r;
    $("dt-out").innerHTML = r.html;
    // the one main button, saying what it takes
    var copy = $("dt-copy"), shown = r.copy || { label: "Copy", text: null };
    copy.textContent = shown.label; copy.disabled = !shown.text;
    $("dt-status").textContent = r.status;
    $("dt-status").setAttribute("data-kind", r.kind);
    mark();
  }
  var timer = 0;
  function later() {
    clearTimeout(timer);
    var big = state[tool].input.length > 100000;
    $("dt-size").textContent = size(state[tool].input);
    timer = setTimeout(draw, big ? 350 : 80);
  }

  function setInput(text) {
    var s = state[tool];
    s.input = text; s.full = false; s.showPassword = false; s.pick = null;
    $("dt-in").value = text;
    draw();
  }
  function open(name, text) {
    if (!TOOLS[name]) return;
    clearTimeout(timer);
    tool = name;
    if (text != null) { state[name].input = text; state[name].full = false; state[name].showPassword = false; state[name].pick = null; }
    $("dt-in").value = state[name].input;
    head(); draw();
  }

  function copyText(text, button) {
    var label = button.textContent;
    var done = function (ok) { button.textContent = ok ? "Copied" : "Copying is not allowed here"; setTimeout(function () { if (button.isConnected && /^Copied|^Copying/.test(button.textContent)) button.textContent = label; }, 1500); };
    var old = function () {
      // a page served over plain http has no clipboard API
      var a = document.createElement("textarea");
      a.value = text; a.setAttribute("readonly", ""); a.style.cssText = "position:fixed;opacity:0";
      document.body.appendChild(a); a.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { /* not allowed */ }
      a.remove(); button.focus(); done(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { done(true); }, old);
    else old();
  }

  function readFile(file) {
    if (!file) return;
    var fail = function (why) { $("dt-status").textContent = why; $("dt-status").setAttribute("data-kind", "bad"); };
    if (file.size > MAX_FILE) { fail("The file is larger than 10 MB."); return; }
    var into = tool, reader = new FileReader();
    reader.onload = function () {
      state[into].input = String(reader.result); state[into].full = false; state[into].showPassword = false; state[into].pick = null;
      if (into === tool) { $("dt-in").value = state[into].input; draw(); }
    };
    reader.onerror = function () { fail("The file could not be read."); };
    reader.readAsText(file);
  }

  // ── what a click or a key does ──
  $("dt-in").addEventListener("input", function () { var s = state[tool]; s.input = this.value; s.full = false; s.showPassword = false; s.pick = null; mark(); later(); });
  $("dt-in").addEventListener("click", function () { clicked(this); });
  $("dt-in").addEventListener("scroll", function () { $("dt-back").scrollTop = this.scrollTop; });
  if (window.ResizeObserver) new ResizeObserver(mark).observe($("dt-in"));
  $("dt-path").addEventListener("input", function () { state[tool].path = this.value; state[tool].pick = null; mark(); later(); });
  $("dt-safe").addEventListener("change", function () { state[tool].safe = this.checked; draw(); });
  $("dt-modes").addEventListener("click", function (e) {
    var b = e.target.closest("[data-mode]");
    if (!b) return;
    state[tool].mode = b.dataset.mode; state[tool].full = false;
    head(); draw();
    var again = $("dt-modes").querySelector('[data-mode="' + b.dataset.mode + '"]');
    if (again) again.focus();
  });
  $("dt-sample").addEventListener("click", function () {
    var m = state[tool].mode;
    setInput(tool === "jwt" ? sampleJwt() : SAMPLES[tool + m] || SAMPLES[tool]);
    if (tool === "json" || tool === "xml") { state[tool].path = tool === "json" ? "" : "/order/id"; head(); draw(); }
  });
  $("dt-clear").addEventListener("click", function () { setInput(""); $("dt-in").focus(); });
  $("dt-open").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("dt-file").click(); } });
  $("dt-file").addEventListener("change", function () { readFile(this.files[0]); this.value = ""; });
  $("dt-copy").addEventListener("click", function () { if (result && result.copy && result.copy.text != null) copyText(result.copy.text, this); });
  // a button that draws the result again keeps the keyboard focus
  function refocus(selector) { var b = $("dt-out").querySelector(selector); if (b) b.focus(); }
  $("dt-out").addEventListener("click", function (e) {
    var f = e.target.closest("[data-fmt]");
    if (f) {
      fmt = f.dataset.fmt;
      try { localStorage.setItem(FMT_KEY, fmt); } catch (err) { /* private window */ }
      draw(); refocus('[data-fmt="' + fmt + '"]'); return;
    }
    var t = e.target.closest("[data-take]");
    if (t) { var which = t.dataset.take; take(which === "all"); refocus('[data-take="' + which + '"]'); return; }
    var field = e.target.closest("[data-field]");
    if (field) { var i = +field.dataset.field; chooseField(i); refocus('[data-field="' + i + '"]'); return; }
    var a = e.target.closest("[data-act]");
    if (!a) return;
    if (a.dataset.act === "full") { state[tool].full = true; draw(); }
    else if (a.dataset.act === "password") { state[tool].showPassword = !state[tool].showPassword; draw(); $("dt-out").querySelector('[data-act="password"]').focus(); }
    else if (a.dataset.act === "other") {
      var to = a.dataset.tool, text = state[tool].input;
      open(to, text);
      // the portal's menu and title follow
      try { if (window.parent !== window && window.parent.PerfxShell) window.parent.PerfxShell.go("dev-" + to, { instant: true }); } catch (err) { /* on its own */ }
    }
  });
  // a file dropped anywhere goes into the tool on screen (dropped text goes where it is dropped, as usual)
  var pane = $("dt-inpane");
  var hasFile = function (e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, "Files") >= 0; };
  document.addEventListener("dragover", function (e) { if (hasFile(e)) { e.preventDefault(); pane.classList.add("over"); } });
  document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) pane.classList.remove("over"); });
  document.addEventListener("drop", function (e) { pane.classList.remove("over"); if (hasFile(e)) { e.preventDefault(); readFile(e.dataTransfer.files[0]); } });
  // Ctrl+K opens the portal's quick search from inside this page too (portal/palette.js hooks the frame)

  window.lrePortalInit = window.lreSetTheme = function (t) { document.documentElement.setAttribute("data-theme", t === "light" ? "light" : "dark"); };
  window.DevTools = { open: open, current: function () { return tool; } };
  open(tool);
})();
