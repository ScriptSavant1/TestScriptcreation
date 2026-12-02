/* HAR Explorer — page behaviour.
 *  - theme: own key "hx-theme"; inside the portal the portal's theme (lrePortalInit / lreSetTheme)
 *  - start page: choose or drop a .har file → read in the browser (nothing is uploaded) → hxBuild() (har-explorer-model.js:
 *    the Recorder's own reading, so transactions and left-out requests match the Recorder)
 *  - workspace: the request list (grouped by transaction; only the rows on screen are drawn, so very large recordings
 *    stay fast), filters, and the request details: Headers, Payload, Response, Preview, Cookies, Timing
 *  - remembered per browser (localStorage "hx-ui"): list width, "Show left-out requests" */
(function () {
  "use strict";
  var html = document.documentElement;
  var $ = function (s, r) { return (r || document).querySelector(s); };

  // ── theme ──
  function setTheme(t) {
    html.setAttribute("data-theme", t || "dark");
    try { localStorage.setItem("hx-theme", t || "dark"); } catch (e) { /* storage blocked */ }
  }
  window.lrePortalInit = function (theme) { html.classList.add("embedded"); setTheme(theme); };
  window.lreSetTheme = function (theme) { setTheme(theme); };
  $("#hx-theme").addEventListener("click", function () { setTheme(html.getAttribute("data-theme") === "dark" ? "light" : "dark"); });

  // ── per-browser preferences ──
  var prefs = {};
  try { prefs = JSON.parse(localStorage.getItem("hx-ui") || "{}") || {}; } catch (e) { prefs = {}; }
  function savePrefs() { try { localStorage.setItem("hx-ui", JSON.stringify(prefs)); } catch (e) { /* storage blocked */ } }

  // ── helpers ──
  var toastEl = $("#hx-toast"), toastTimer;
  function toast(msg) { toastEl.textContent = msg; toastEl.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove("on"); }, 3500); }
  // the request details view and its small helpers are shared with Script Studio (portal/request-details.js)
  var RD = window.RequestDetails;
  var esc = RD.esc, short = RD.short, size = RD.size, ms = RD.ms, methodClass = RD.methodClass;
  function split(url) { var m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(url || ""); return m ? { host: m[2], path: m[3] || "/" } : { host: "", path: url || "" }; }
  // ── state ──
  var M = null;   // { name, size, model, rows, sel, tab, closed, types, q, showOut, mask, full }

  // ── usage statistics (portal/track.js): one record per opened file — the figures only, never the recording ──
  function track(file, t0, result, extra) {
    if (!window.PerfxTrack) return;
    var p = { tool: "explorer", filename: file.name, sizeKb: Math.round(file.size / 1024), result: result, duration: Date.now() - t0 };
    Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; });
    window.PerfxTrack.send(p);
  }

  // ── loading ──
  var input = $("#hx-file"), pick = $("#hx-pick"), drop = $("#hx-drop");
  function take(file) {
    if (!file) return;
    var t0 = Date.now();
    if (!/\.(har|json)$/i.test(file.name)) { toast(file.name + " is not a .har file."); track(file, t0, "failed", { errorCode: "unsupported_file_type" }); return; }
    $("#hx-drop-busy").textContent = "Reading " + file.name + " …"; drop.classList.add("busy");
    var rd = new FileReader();
    rd.onerror = function () { drop.classList.remove("busy"); toast("The file could not be read."); };
    rd.onload = function () {
      setTimeout(function () {   // let "Reading …" show before the work starts
        var har;
        try { har = JSON.parse(rd.result); } catch (e) { drop.classList.remove("busy"); toast(file.name + " is not a valid HAR file (it is not JSON)."); track(file, t0, "failed", { errorCode: "parse_error" }); return; }
        if (!har || !har.log || !Array.isArray(har.log.entries)) { drop.classList.remove("busy"); toast(file.name + " is not a HAR file — it has no list of requests (log.entries)."); track(file, t0, "failed", { errorCode: "not_a_har" }); return; }
        try {
          open(file.name, file.size, har, rd.result); M.file = file; M.from = nextFrom; nextFrom = null;
          track(file, t0, "success", { requestCount: M.model.items.length, mode: M.model.source });
        } catch (e) { toast("The file could not be opened: " + e.message); track(file, t0, "failed", { errorCode: "unreadable_recording" }); }
        drop.classList.remove("busy");
      }, 30);
    };
    rd.readAsText(file);
  }
  input.addEventListener("change", function () { take(input.files[0]); input.value = ""; });
  pick.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  ["dragenter", "dragover"].forEach(function (t) { document.addEventListener(t, function (e) { if (!$("#hx-start").hidden) { e.preventDefault(); drop.classList.add("over"); } }); });
  document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) drop.classList.remove("over"); });
  document.addEventListener("drop", function (e) { if ($("#hx-start").hidden) return; e.preventDefault(); drop.classList.remove("over"); take(e.dataTransfer.files[0]); });

  function open(name, bytes, har, text) {
    var model = hxBuild(har);
    clearTimeout(toastTimer); toastEl.classList.remove("on");   // an earlier message is about another file
    M = { name: name, size: bytes, model: model, sel: null, tab: "headers", closed: {}, types: {}, q: "", showOut: !!prefs.showOut, mask: false, full: {},
      view: "req", find: "", inv: null, hits: null, sugg: null, studioCount: 0, byN: {}, dyn: {}, dynAsked: {}, studioReady: false,
      // "Correlate this": the script format (Script Studio's remembered choice, else DevWeb — Studio's default),
      // the name typed for the value on screen, and the correlations to hand to Studio
      fmt: (function () { try { return localStorage.getItem("perfx-studio-fmt") === "webhttp" ? "webhttp" : "devweb"; } catch (e) { return "devweb"; } })(),
      corrName: "", added: [] };
    addedButton();
    model.items.forEach(function (it) { M.byN[it.n] = it; });
    findButton();   // a new file opens on its requests, not on "Find a value"
    startWorker(text);
    HX_TYPES.forEach(function (t) { M.types[t[0]] = true; });
    initDomains();
    $("#hx-out").checked = M.showOut; $("#hx-mask").checked = false; $("#hx-q").value = "";
    // the file bar
    var inScript = model.items.filter(function (it) { return !it.out; }).length, tx = model.groups.filter(function (g) { return g.txn; }).length;
    $("#hx-fb-name").textContent = name;
    $("#hx-fb-sub").textContent = size(bytes) + " · " + (model.creator.name || "unknown tool") + (model.creator.version ? " " + model.creator.version : "");
    $("#hx-fb-src").textContent = { bookmarks: "Bookmark transactions (START / END)", cdp: "PerfX CDP Recorder transactions", pages: "Transactions from the page loads", none: "No transactions in this file" }[model.source];
    $("#hx-fb-src").title = { bookmarks: "Transactions from the START / END bookmarks in the recording — grouped as Script Studio groups them", cdp: "Recorded with the PerfX CDP Recorder — its transactions, as Script Studio shows them", pages: "The recording's page loads (pages in the HAR), as Script Studio uses them", none: "This recording has no bookmarks and no pages" }[model.source];
    $("#hx-fb-src").classList.toggle("none", model.source === "none");
    $("#hx-fb-n").innerHTML = "<b>" + inScript + "</b>&nbsp;of " + model.items.length + " requests in the script";
    $("#hx-fb-tx").innerHTML = "<b>" + tx + "</b>&nbsp;transaction" + (tx === 1 ? "" : "s");
    $("#hx-fb-dur").innerHTML = "<b>" + ms(model.end) + "</b>&nbsp;recorded";
    $("#hx-start").hidden = true; $(".hx-band").hidden = true; $("#hx-ws").hidden = false; html.classList.add("hx-has-file");
    M.sel = model.items.filter(visible)[0] || null;
    renderTypes(); build(); renderDetails();
    $("#hx-list").scrollTop = 0; $("#hx-list").focus({ preventScroll: true });
  }
  $("#hx-another").addEventListener("click", function () { reset(); });
  function reset() {
    if (worker) { worker.terminate(); worker = null; }
    if (studioWorker) { studioWorker.terminate(); studioWorker = null; }
    selBtn.hidden = true;
    M = null; $("#hx-ws").hidden = true; $("#hx-start").hidden = false; $(".hx-band").hidden = false; html.classList.remove("hx-has-file");
    $("#hx-rows").innerHTML = ""; $("#hx-det").innerHTML = "";
  }
  // another tool hands a recording over (Script Studio's Open in HAR Explorer): as if the file were chosen here.
  // opts.studio = the number of Studio's opening, so Continue in Script Studio knows it is the same work
  var nextFrom = null;
  window.HarExplorer = {
    open: function (file, opts) { if (M) reset(); nextFrom = opts || null; take(file); },
    state: function () { return M ? { file: M.file && M.file.name, from: M.from || null, added: M.added.length } : null; }
  };

  // ── filters ──
  function visible(it) {
    if (it.out && !M.showOut && !(M.hits && M.hits[it.n])) return false;   // a request where the looked-up value is stays visible
    if (!M.types[it.type]) return false;
    if (!M.hostOn[it.host]) return false;
    if (M.q && it.e.url.toLowerCase().indexOf(M.q) < 0) return false;
    return true;
  }
  function renderTypes() {
    $("#hx-types").innerHTML = HX_TYPES.map(function (t) {
      var all = M.model.items.filter(function (it) { return it.type === t[0]; }), hidden = M.showOut ? 0 : all.filter(function (it) { return it.out; }).length;
      var note = all.length && hidden === all.length ? " · left out" : hidden ? " · " + hidden + " left out" : "";
      return '<button type="button" class="hx-chip" data-type="' + t[0] + '" aria-pressed="' + !!M.types[t[0]] + '" title="' + all.length + " in the file" + (hidden ? ", " + hidden + " left out of the script" : "") + '">' + t[1] + " <i>" + all.length + note + "</i></button>";
    }).join("");
  }
  $("#hx-types").addEventListener("click", function (e) { var c = e.target.closest(".hx-chip"); if (!c) return; M.types[c.dataset.type] = !M.types[c.dataset.type]; renderTypes(); build(); });
  $("#hx-q").addEventListener("input", function (e) { M.q = e.target.value.trim().toLowerCase(); build(); });
  $("#hx-out").addEventListener("change", function (e) { M.showOut = e.target.checked; prefs.showOut = M.showOut; savePrefs(); renderTypes(); build(); });
  $("#hx-mask").addEventListener("change", function (e) { M.mask = e.target.checked; renderDetails(); });

  // ── As in the mockup: the filter bar folds ("Filters"), the types have All / None, "Show left-out" is the eye in the
  //    Requests header and "Hide secrets" is in the details header. The two tick boxes stay (hidden) and do the work. ──
  (function () {
    var tools = document.querySelector(".hx-tools");
    var ICON_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    tools.insertAdjacentHTML("afterbegin", '<button type="button" class="ds-btn ds-btn-sm ds-btn-ghost hx-ffold" id="hx-ffold" aria-expanded="true" title="Fold the filters to one line"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 3H2l8 9.46V19l4 2v-8.54z"/></svg>Filters</button>');
    $("#hx-types").insertAdjacentHTML("afterend", '<span class="hx-types-all"><button type="button" class="ds-btn ds-btn-xs ds-btn-ghost" id="hx-types-all" title="Show every type">All</button><button type="button" class="ds-btn ds-btn-xs ds-btn-ghost" id="hx-types-none" title="Show no type">None</button></span>');
    function setTypes(on) { if (!M) return; HX_TYPES.forEach(function (t) { M.types[t[0]] = on; }); renderTypes(); build(); }
    $("#hx-types-all").addEventListener("click", function () { setTypes(true); });
    $("#hx-types-none").addEventListener("click", function () { setTypes(false); });
    function fold(f) { tools.classList.toggle("folded", f); $("#hx-ffold").setAttribute("aria-expanded", String(!f)); prefs.foldFilters = f; savePrefs(); }
    $("#hx-ffold").addEventListener("click", function () { fold(!tools.classList.contains("folded")); });
    if (prefs.foldFilters) fold(true);
    $("#hx-findbtn").insertAdjacentHTML("beforebegin", '<button type="button" class="ds-btn ds-btn-sm ds-btn-ghost hx-outbtn" id="hx-outbtn" aria-pressed="false" title="Show left-out requests (faded)" aria-label="Show left-out requests">' + ICON_EYE + "</button>");
    var out = $("#hx-out");
    function syncOut() { $("#hx-outbtn").setAttribute("aria-pressed", String(out.checked)); }
    $("#hx-outbtn").addEventListener("click", function () { out.checked = !out.checked; out.dispatchEvent(new Event("change")); syncOut(); });
    out.addEventListener("change", syncOut);
    new MutationObserver(syncOut).observe(document.getElementById("hx-ws"), { attributes: true, attributeFilter: ["hidden"] });
    $("#hx-det").addEventListener("click", function (e) {
      if (!e.target.closest("#hx-maskbtn")) return;
      var m = $("#hx-mask"); m.checked = !m.checked; m.dispatchEvent(new Event("change"));
    });
  })();

  // ── domains: show or hide the requests of each server (with the address and type filters) ──
  // The host is read from the address by splitting, never with new URL() — addresses may hold {{variables}}.
  function hostOf(url) { var m = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#]+)/i.exec(url || ""); return m ? m[1].replace(/^[^@]*@/, "").toLowerCase() : "(no domain)"; }
  function initDomains() {
    var count = {};
    M.model.items.forEach(function (it) {
      it.host = hostOf(it.e.url);
      var c = count[it.host] || (count[it.host] = { host: it.host, n: 0, inScript: 0 });
      c.n++; if (!it.out) c.inScript++;
    });
    M.hosts = Object.keys(count).map(function (h) { return count[h]; }).sort(function (a, b) { return b.n - a.n || (a.host < b.host ? -1 : 1); });
    M.hostOn = {}; M.hosts.forEach(function (h) { M.hostOn[h.host] = true; });
    $("#hx-dom-q").value = ""; closeDomains();
    renderDomains();
  }
  function renderDomains() {
    var on = M.hosts.filter(function (h) { return M.hostOn[h.host]; }).length, all = M.hosts.length;
    $("#hx-dom-label").textContent = on === all ? "All domains" : on === 0 ? "No domains" : on === 1 ? M.hosts.filter(function (h) { return M.hostOn[h.host]; })[0].host : on + " of " + all + " domains";
    $("#hx-dom-n").textContent = on === all ? " " + all : "";
    $("#hx-dom-btn").setAttribute("aria-pressed", String(on < all));
    $("#hx-dom-sum").textContent = on + " of " + all + " shown";
    var q = $("#hx-dom-q").value.trim().toLowerCase();
    var list = M.hosts.filter(function (h) { return !q || h.host.indexOf(q) >= 0; });
    $("#hx-dom-list").innerHTML = list.length ? list.map(function (h) {
      var note = h.inScript === h.n ? "" : h.inScript ? " · " + (h.n - h.inScript) + " left out" : " · left out";
      return '<div class="hx-dom-row"><label><input type="checkbox" data-host="' + esc(h.host) + '"' + (M.hostOn[h.host] ? " checked" : "") + '><span class="h" title="' + esc(h.host) + '">' + esc(h.host) + '</span><span class="c">' + h.n + note + '</span></label>' +
        '<button type="button" class="hx-dom-only" data-only="' + esc(h.host) + '" title="Show only ' + esc(h.host) + '">Only</button></div>';
    }).join("") : '<p class="hx-dom-none">No domain contains "' + esc(q) + '".</p>';
  }
  function setDomains(fn) { M.hosts.forEach(function (h) { M.hostOn[h.host] = fn(h.host); }); renderDomains(); build(); }
  // Wide screens: the domain list is a panel on the left of the requests, always open (as in Script Studio and the
  // mockup); narrow screens keep it as a pop-up under the Domains button. The same element moves; nothing is drawn twice.
  var domPane = document.createElement("section");
  domPane.className = "ds-card hx-pane hx-dompane"; domPane.id = "hx-dompane"; domPane.setAttribute("aria-label", "Domains");
  domPane.innerHTML = '<div class="hx-ph"><h2>Domains</h2></div>';
  var ICON_HIDE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></svg>';
  domPane.innerHTML = '<button type="button" class="hx-rail" id="hx-dom-rail" title="Show the domains">' + ICON_HIDE + 'Domains</button>' +
    '<div class="hx-ph"><h2>Domains</h2><span class="hx-grow"></span><span class="hx-dom-head" id="hx-dom-head"></span>' +
    '<button type="button" class="ds-btn ds-btn-sm ds-btn-ghost hx-hide" id="hx-dom-hide" title="Hide the domains (the requests get the room)" aria-label="Hide the domains">' + ICON_HIDE + '</button></div>';
  // the details hide to a rail too (a separate grid item: the details pane is redrawn on every click)
  var detRail = document.createElement("button");
  detRail.type = "button"; detRail.className = "hx-rail hx-det-rail"; detRail.id = "hx-det-rail"; detRail.title = "Show the request details";
  detRail.innerHTML = ICON_HIDE + "Request details";
  $("#hx-panes").appendChild(detRail);
  var domWide = matchMedia("(min-width: 1250px)");
  // Panel columns on wide screens: Domains | Requests | divider | details — each but the divider can fold to a rail
  function relayout() {
    var panes = $("#hx-panes"), wide = domWide.matches;
    var noDom = wide && !!prefs.noDom, noDet = wide && !!prefs.noDet, noList = !!prefs.noList && !noDet;
    panes.classList.toggle("no-list", noList); panes.classList.toggle("no-dom", noDom); panes.classList.toggle("no-det", noDet);
    domPane.classList.toggle("is-rail", noDom);
    if (!wide) { panes.style.gridTemplateColumns = ""; return; }
    panes.style.gridTemplateColumns = [noDom ? "46px" : "270px", noList ? "46px" : noDet ? "minmax(0, 1fr)" : "minmax(360px, var(--hx-list-w, 42%))", "10px", noDet ? "46px" : "minmax(0, 1fr)"].join(" ");
  }
  function dockDomains() {
    var pop = $("#hx-dom-pop"), panes = $("#hx-panes"), on = domWide.matches;
    if (on && pop.parentNode !== domPane) { domPane.appendChild(pop); panes.insertBefore(domPane, panes.firstChild); }
    else if (!on && pop.parentNode === domPane) { $("#hx-dom").appendChild(pop); domPane.remove(); }
    // All on / All off in the panel's header, as in Script Studio (back under the search in the pop-up)
    var all = $("#hx-dom-all"), none = $("#hx-dom-none");
    if (on) { domPane.querySelector("#hx-dom-head").appendChild(all); domPane.querySelector("#hx-dom-head").appendChild(none); all.textContent = "All on"; none.textContent = "All off"; }
    else { var acts = pop.querySelector(".hx-dom-acts"); acts.insertBefore(none, acts.firstChild); acts.insertBefore(all, none); all.textContent = "All"; none.textContent = "None"; }
    panes.classList.toggle("dock-dom", on); pop.classList.toggle("docked", on);
    pop.hidden = !on; $("#hx-dom-btn").hidden = on; $("#hx-dom-btn").setAttribute("aria-expanded", String(on));
    relayout();
  }
  domPane.querySelector("#hx-dom-hide").addEventListener("click", function () { prefs.noDom = true; savePrefs(); relayout(); $("#hx-dom-rail").focus(); });
  domPane.querySelector("#hx-dom-rail").addEventListener("click", function () { prefs.noDom = false; savePrefs(); relayout(); });
  detRail.addEventListener("click", function () { prefs.noDet = false; savePrefs(); relayout(); });
  $("#hx-det").addEventListener("click", function (e) { if (e.target.closest("#hx-det-hide")) { prefs.noDet = true; savePrefs(); relayout(); detRail.focus(); } });
  if (domWide.addEventListener) domWide.addEventListener("change", dockDomains);
  dockDomains();
  // the address filter sits at the top of the request list, as in Script Studio and the mockup
  (function () {
    var srch = document.querySelector(".hx-tools > .hx-search"); if (!srch) return;
    var w = document.createElement("div"); w.className = "hx-req-search"; w.appendChild(srch);
    $("#hx-reqpane").insertBefore(w, $("#hx-reqpane .hx-cols"));
  })();
  function openDomains() { $("#hx-dom-pop").hidden = false; $("#hx-dom-btn").setAttribute("aria-expanded", "true"); renderDomains(); $("#hx-dom-q").focus(); }
  function closeDomains(focus) { if ($("#hx-dom-pop").classList.contains("docked")) return; $("#hx-dom-pop").hidden = true; $("#hx-dom-btn").setAttribute("aria-expanded", "false"); if (focus) $("#hx-dom-btn").focus(); }
  $("#hx-dom-btn").addEventListener("click", function () { if ($("#hx-dom-pop").hidden) openDomains(); else closeDomains(); });
  $("#hx-dom-q").addEventListener("input", renderDomains);
  $("#hx-dom-all").addEventListener("click", function () { setDomains(function () { return true; }); });
  $("#hx-dom-none").addEventListener("click", function () { setDomains(function () { return false; }); });
  $("#hx-dom-list").addEventListener("change", function (e) { var c = e.target.closest("[data-host]"); if (!c) return; M.hostOn[c.dataset.host] = c.checked; renderDomains(); build(); });
  $("#hx-dom-list").addEventListener("click", function (e) { var b = e.target.closest("[data-only]"); if (!b) return; var only = b.dataset.only; setDomains(function (h) { return h === only; }); });
  $("#hx-dom-pop").addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); closeDomains(true); } });
  // pressing outside closes the list — on pointerdown, before any click redraws what was clicked (a "click" target
  // can already be detached by then, and would look like it was outside)
  document.addEventListener("pointerdown", function (e) { if (!$("#hx-dom-pop").hidden && !e.target.closest("#hx-dom")) closeDomains(); });

  // ── the request list: rows (group headers, requests, "left out" lines), only those on screen are drawn ──
  var H = { grp: 40, req: 46, out: 36 };
  var rows = [], tops = [], total = 0;
  function build() {
    rows = []; tops = []; total = 0;
    var shownN = 0;
    M.model.groups.forEach(function (g, gi) {
      var vis = g.items.filter(visible), out = M.showOut ? [] : g.items.filter(function (it) { return it.out && !visible(it) && M.types[it.type] && M.hostOn[it.host] && (!M.q || it.e.url.toLowerCase().indexOf(M.q) >= 0); });
      if (!vis.length && !out.length) return;
      push({ kind: "grp", g: g, gi: gi, n: vis.length });
      if (M.closed[gi]) return;
      vis.forEach(function (it) { push({ kind: "req", it: it }); shownN++; });
      if (out.length) push({ kind: "out", g: g, items: out });
    });
    $("#hx-vlist").style.height = total + "px";
    $("#hx-count").textContent = shownN + " of " + M.model.items.length;
    $("#hx-empty").hidden = rows.length > 0;
    var allClosed = M.model.groups.every(function (g, gi) { return M.closed[gi]; });
    $("#hx-fold").textContent = allClosed ? "Expand all" : "Collapse all";
    draw(true);
  }
  function push(r) { tops.push(total); total += H[r.kind]; rows.push(r); }
  var drawn = { a: -1, b: -1 };
  function draw(force) {
    var list = $("#hx-list"), top = list.scrollTop, bottom = top + list.clientHeight;
    var lo = 0, hi = rows.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (tops[mid] <= top) lo = mid; else hi = mid - 1; }
    var a = Math.max(0, lo - 12), b = a;
    while (b < rows.length && tops[b] < bottom) b++;
    b = Math.min(rows.length, b + 12);
    if (!force && a === drawn.a && b === drawn.b) return;
    drawn = { a: a, b: b };
    var out = [];
    for (var i = a; i < b; i++) out.push(rowHtml(rows[i], tops[i], i));
    $("#hx-rows").innerHTML = out.join("");
  }
  function rowHtml(r, top, i) {
    var st = 'style="top:' + top + 'px"';
    if (r.kind === "grp") {
      var g = r.g, closed = !!M.closed[r.gi];
      var dur = g.items.length ? Math.max.apply(null, g.items.map(function (it) { return it.start + it.dur; })) - g.items[0].start : 0;
      return '<div class="hx-grp' + (g.txn ? "" : " none") + (closed ? " closed" : "") + '" ' + st + ' data-gi="' + r.gi + '" role="button" tabindex="-1" aria-expanded="' + !closed + '">' +
        '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg><span class="bar"></span>' +
        "<b>" + esc(g.txn ? g.name : "Not in a transaction") + '</b><span class="meta">' + r.n + " request" + (r.n === 1 ? "" : "s") + " · " + ms(dur) + "</span></div>";
    }
    if (r.kind === "out") {
      return '<div class="hx-outline" ' + st + ">+ " + r.items.length + " left out — " + esc(hxOutSummary(r.items)) + '<button type="button" data-showout>Show</button></div>';
    }
    var it = r.it, e = it.e, u = split(e.url), sel = M.sel === it && M.view === "req";
    var inv = M.inv, isSrc = inv && inv.src && inv.src.n === it.n, isUse = inv && !isSrc && (inv.src ? inv.later : inv.uses).some(function (x) { return x.n === it.n; });
    return '<div class="hx-req' + (sel ? " sel" : "") + (it.out ? " out" : "") + (isSrc ? " is-src" : isUse ? " is-use" : "") + '" ' + st + ' data-n="' + it.n + '" role="option" aria-selected="' + sel + '">' +
      (isSrc ? '<span class="hx-tag src">comes from</span>' : isUse ? '<span class="hx-tag use">sent</span>' : "") +
      '<span class="num">' + it.n + '</span><span class="hx-meth ' + methodClass(e.method) + '">' + esc(e.method) + "</span>" +
      '<span class="u"><span class="p" title="' + esc(e.url) + '">' + esc(u.path) + '</span><span class="h">' + esc(u.host) + " · " + hxTypeLabel(it.type) + (it.out ? ' · <em>left out</em>' : "") + "</span></span>" +
      '<span class="st s' + String(e.status).charAt(0) + '">' + (e.status || "—") + '</span><span class="sz">' + size(e.size) + '</span><span class="tm">' + ms(it.dur) + "</span>" +
      '<span class="wf"><i style="left:' + (it.start / M.model.end * 100) + "%;width:" + Math.max(0.6, it.dur / M.model.end * 100) + '%"></i></span></div>';
  }
  $("#hx-list").addEventListener("scroll", function () { draw(false); }, { passive: true });
  window.addEventListener("resize", function () { if (M) draw(true); });
  $("#hx-list").addEventListener("click", function (e) {
    var g = e.target.closest(".hx-grp"); if (g) { var gi = +g.dataset.gi; M.closed[gi] = !M.closed[gi]; build(); return; }
    if (e.target.closest("[data-showout]")) { $("#hx-out").checked = true; M.showOut = prefs.showOut = true; savePrefs(); renderTypes(); build(); return; }
    var r = e.target.closest(".hx-req"); if (r) select(+r.dataset.n);
  });
  $("#hx-list").addEventListener("keydown", function (e) {
    if (!M || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
    e.preventDefault();
    var reqs = []; rows.forEach(function (r, i) { if (r.kind === "req") reqs.push(i); });
    if (!reqs.length) return;
    var at = -1; reqs.forEach(function (ri, k) { if (rows[ri].it === M.sel) at = k; });
    var k = Math.min(reqs.length - 1, Math.max(0, at + (e.key === "ArrowDown" ? 1 : -1)));
    select(rows[reqs[k]].it.n, reqs[k]);
  });
  function select(n, rowIndex, tab) {
    M.sel = M.byN[n] || null; M.view = "req"; if (tab) M.tab = tab;
    if (rowIndex == null) rows.forEach(function (r, i) { if (r.kind === "req" && r.it.n === n) rowIndex = i; });
    if (rowIndex != null) {   // keep the row on screen
      var list = $("#hx-list"), t = tops[rowIndex];
      if (t < list.scrollTop) list.scrollTop = t; else if (t + H.req > list.scrollTop + list.clientHeight) list.scrollTop = t + H.req - list.clientHeight;
    }
    draw(true); renderDetails(); findButton();
    var mark = $("#hx-det .hx-hl"); if (mark) mark.scrollIntoView({ block: "center" });   // the looked-up value, on screen
  }
  $("#hx-fold").addEventListener("click", function () {
    var allClosed = M.model.groups.every(function (g, gi) { return M.closed[gi]; });
    M.closed = {}; if (!allClosed) M.model.groups.forEach(function (g, gi) { M.closed[gi] = true; });
    build();
  });

  // drag the divider between the list and the details (remembered)
  (function () {
    // the request list hides to a rail (remembered); one click on the rail brings it back
    var panes = $("#hx-panes");
    function listShown(on) {
      prefs.noList = !on; if (!on) prefs.noDet = false; savePrefs(); relayout();
      if (on) { if (M) draw(true); $("#hx-list").focus(); } else $("#hx-rail").focus();
    }
    relayout();
    $("#hx-hide").addEventListener("click", function () { listShown(false); });
    $("#hx-rail").addEventListener("click", function () { listShown(true); });
    $("#hx-reqpane .hx-ph").addEventListener("click", function (e) { if (e.target === e.currentTarget || e.target.tagName === "H2") listShown(false); });
    var sp = $("#hx-split"), ws = $("#hx-panes"), on = false;
    if (prefs.listW) ws.style.setProperty("--hx-list-w", prefs.listW + "%");
    sp.addEventListener("pointerdown", function (e) { on = true; sp.setPointerCapture(e.pointerId); });
    sp.addEventListener("pointermove", function (e) {
      if (!on) return;
      var r = ws.getBoundingClientRect(), p = Math.min(70, Math.max(28, (e.clientX - r.left) / r.width * 100));
      ws.style.setProperty("--hx-list-w", p + "%"); prefs.listW = Math.round(p);
    });
    sp.addEventListener("pointerup", function () { if (on) { on = false; savePrefs(); draw(true); } });
    sp.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      prefs.listW = Math.min(70, Math.max(28, (prefs.listW || 46) + (e.key === "ArrowLeft" ? -2 : 2)));
      ws.style.setProperty("--hx-list-w", prefs.listW + "%"); savePrefs();
    });
  })();

  // ── the looked-up value, marked wherever it appears (every form: as recorded, URL-encoded, JSON-escaped …) ──
  function hl(html) {
    if (!M.inv || !M.inv.forms) return html;
    M.inv.forms.forEach(function (s) {
      var f = esc(s); if (f.length < 3) return;
      html = html.split(f).join("\u0001" + f + "\u0002");
    });
    return html.replace(/\u0001/g, '<mark class="hx-hl">').replace(/\u0002/g, "</mark>");
  }

  // ── request details (portal/request-details.js) ──
  function renderDetails() { renderDetails0(); addDetHide(); }
  function renderDetails0() {
    if (M && M.view === "find") { renderFind(); return; }
    var d = $("#hx-det"), it = M && M.sel;
    if (!it) { d.innerHTML = '<p class="hx-none hx-pick">Click a request to see its headers, payload and response.</p>'; return; }
    d.innerHTML = RD.html({
      n: it.n, e: it.e, raw: it.raw, type: hxTypeLabel(it.type), dur: it.dur, start: it.start, out: it.out, why: it.out ? hxWhy(it) : "",
      tab: M.tab, mask: M.mask, full: M.full, hl: hl, extra: [dynTab(it)],
      top: M.inv ? '<p class="hx-back"><mark class="hx-hl">' + esc(short(M.inv.value, 48)) + '</mark> is marked in this request<button type="button" class="ds-btn ds-btn-sm" data-back>Back to Find a value</button></p>' : "",
    });
  }
  // the details' hide button (wide screens), put back after every redraw of the pane
  function addDetHide() {
    var d = $("#hx-det");
    syncFindSheet();
    if (M && M.view !== "find" && M.sel && !d.querySelector("#hx-maskbtn")) {
      // beside Copy URL and Copy as cURL (the address keeps the whole first line)
      var row = d.querySelector(".hx-dsum .r") || d;
      row.insertAdjacentHTML("beforeend", '<button type="button" class="ds-btn ds-btn-sm hx-maskbtn" id="hx-maskbtn" aria-pressed="' + !!M.mask + '" title="Mask passwords, tokens and cookies (for screenshots)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>Hide secrets</button>');
    }
    if (d.querySelector("#hx-det-hide")) return;
    var b = document.createElement("button");
    b.type = "button"; b.className = "ds-btn ds-btn-sm ds-btn-ghost hx-hide hx-det-hide"; b.id = "hx-det-hide";
    b.title = "Hide the request details (the requests get the room)"; b.setAttribute("aria-label", "Hide the request details");
    b.innerHTML = ICON_HIDE; d.appendChild(b);
  }
  // ── Dynamic values tab (as in Script Studio and the mockup): the values of this request that change, from Script
  //    Studio's own engine (worker message "fields"); a value opens Find a value, a source opens that request ──
  var DYN_LOC = { header: "header", query: "query string", body: "body", body_json: "JSON body", body_form: "form field", cookie: "cookie", path: "URL path" };
  function dynTab(it) {
    var r = M.dyn[it.n];
    if (!r && M.studioReady && studioWorker && !M.dynAsked[it.n]) { M.dynAsked[it.n] = true; studioWorker.postMessage({ type: "fields", n: it.n }); }
    var html;
    if (!r) html = '<p class="hx-none">' + (M.studioReady ? "Working out the dynamic values…" : studioWorker ? "Script Studio's analysis is still running — the dynamic values follow." : "The dynamic values are not available in this browser.") + "</p>";
    else if (r.out) html = '<p class="hx-none">This request is left out of the script, so nothing in it needs correlation.</p>';
    else if (r.none || !r.list.length) html = '<p class="hx-none">No value in this request looks dynamic or comes from an earlier response.</p>';
    else {
      var row = function (x) {
        var se = x.srcN && M.byN[x.srcN];
        return '<tr><td><b>' + esc(x.key) + "</b><small>" + esc(DYN_LOC[x.location] || x.location || "") + '</small></td><td><button type="button" class="hx-dyn-v" data-dynfind="' + esc(x.value) + '" title="Find where this value comes from and where it goes"><code>' + esc(short(x.value, 60)) + "</code></button></td><td>" +
          (se ? '<a href="#" data-go="' + x.srcN + '" data-tab="response">#' + x.srcN + " " + esc(se.e.method) + " " + esc(short(split(se.e.url).path, 48)) + "</a>" + (x.srcPath ? ' <span class="hx-dyn-p">' + esc(x.srcPath) + "</span>" : "") : '<span class="hx-dyn-none">source not found in the recording</span>') +
          "</td><td>" + (x.advisor ? '<span class="hx-dyn-adv" title="Script Studio&#39;s Correlation Advisor lists it">In the Advisor</span>' : "") + "</td></tr>";
      };
      var sec = function (title, rows, dot) { return rows.length ? '<details class="hx-sec hx-dyn-sec" open><summary><span class="hx-dyn-dot ' + dot + '"></span>' + title + ' <span class="c">' + rows.length + '</span></summary><table class="hx-dyn"><tbody>' + rows.map(row).join("") + "</tbody></table></details>" : ""; };
      html = sec("Traced to an earlier response — correlate these", r.list.filter(function (x) { return x.srcN; }), "g") +
        sec("Looks dynamic, source not found", r.list.filter(function (x) { return !x.srcN; }), "y") +
        '<p class="ds-note hx-hint"><span>Click a value to see where it comes from and where it goes (Find a value), then <b>Correlate this</b> to add it to Script Studio.</span></p>';
    }
    return { key: "dynamic", label: "Dynamic values", count: r && r.list ? r.list.length || "" : "", html: html };
  }
  $("#hx-det").addEventListener("click", function (e) {
    var b = e.target.closest("[data-dynfind]"); if (!b) return;
    e.preventDefault(); find(b.getAttribute("data-dynfind")); draw(true); findButton();
  });
  var ICON_COPY = RD.ICON_COPY;
  $("#hx-det").addEventListener("click", function (e) {
    if (e.target.closest("[data-back]")) { M.view = "find"; draw(true); renderFind(); findButton(); return; }
    var go = e.target.closest("[data-go]"); if (go) { e.preventDefault(); select(+go.dataset.go, null, go.dataset.tab); return; }
    var sg = e.target.closest("[data-sugg]"); if (sg) { find(sg.dataset.sugg); return; }
    if (e.target.closest("[data-clear]")) { find(""); return; }
    var t = e.target.closest(".hx-tab"); if (t) { M.tab = t.dataset.tab; M.full = {}; renderDetails(); return; }
    var f = e.target.closest("[data-full]"); if (f) { M.full[f.dataset.full] = true; renderDetails(); return; }
    var c = e.target.closest("[data-copy]"); if (!c || !M.sel) return;
    var txt = RD.copy(M.sel.raw, c.dataset.copy, M.mask, M.sel.e.url);
    var done = function () { toast(c.dataset.copy === "url" ? "Address copied" : "cURL command copied"); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, function () { toast("Copying is not allowed here."); });
    else toast("Copying is not allowed here.");
  });

  // ══════════════ FIND A VALUE ══════════════
  // The search runs in a background worker (portal/har-explorer-worker.js), which also runs Script Studio's own
  // analysis for the suggestions; the page draws the answer.
  var worker = null, studioWorker = null, findSeq = 0;
  function startWorker(text) {
    if (worker) worker.terminate();
    if (studioWorker) studioWorker.terminate();
    try { worker = new Worker("portal/har-explorer-worker.js"); } catch (e) { worker = null; return; }
    // Script Studio's own analysis runs in a second copy, so a very large recording never makes Find a value wait
    try {
      studioWorker = new Worker("portal/har-explorer-worker.js");
      // it stays while the file is open: it also answers the Dynamic values tab (message "fields")
      studioWorker.onmessage = function (ev) {
        var d = ev.data;
        if (d.type === "studio") { if (worker) worker.postMessage({ type: "studioList", list: d.list }); if (M) { M.studioReady = true; if (M.sel && M.view !== "find") renderDetails(); } }
        else if (d.type === "fields" && M) { M.dyn[d.n] = d.result; if (M.sel && M.sel.n === d.n && M.view !== "find") renderDetails(); }
      };
      studioWorker.onerror = function () { if (worker) worker.postMessage({ type: "studioList", list: [] }); studioWorker = null; };
      studioWorker.postMessage({ type: "studio", text: text });
    } catch (e) { studioWorker = null; }
    worker.onmessage = function (ev) {
      var d = ev.data;
      if (!M) return;
      if (d.type === "ready") { M.sugg = d.suggestions; M.studioCount = d.studioCount; M.studioDone = d.studioDone || !studioWorker; if (M.view === "find") renderFind(); }
      else if (d.type === "found" && d.id === findSeq) {
        M.inv = d.result; M.hits = null;
        if (M.inv) { M.hits = {}; M.inv.hitNs.forEach(function (n) { M.hits[n] = true; }); }
        build(); renderFind();
      } else if (d.type === "error") { toast("Find a value: " + d.message); }
    };
    worker.onerror = function () { toast("Find a value is not available in this browser."); worker = null; };
    worker.postMessage({ type: "load", text: text, out: M.model.items.filter(function (it) { return it.out; }).map(function (it) { return it.n; }) });
  }
  // ── "Correlate this": the extractor Script Studio would write, and the hand-over ──
  function codeFor(corr, name) {
    var code = M.fmt === "devweb" ? corr.devweb : corr.vugen.replace(/^\t/gm, "");
    if (!code) return "";
    // the name the user typed (the worker wrote the code with the suggested one)
    return name === corr.name ? code : code.split('"' + corr.name + '"').join('"' + name + '"').split("ParamName=" + corr.name + '"').join("ParamName=" + name + '"');
  }
  function corrName(inv) { var a = addedFor(inv.value); return a ? a.name : M.corrName || inv.corr.name; }
  function addedFor(value) { return M.added.filter(function (a) { return a.value === value; })[0] || null; }
  function corrPanel(inv) {
    var c = inv.corr;
    if (c.error) return '<div class="hx-corr"><div class="hx-corr-h"><h3>Correlate this</h3></div><p class="hx-corr-b ds-note warn">' + esc(c.error) + "</p></div>";
    var name = corrName(inv), added = addedFor(inv.value), src = M.byN[inv.src.n];
    var ref = function (n) { return M.fmt === "devweb" ? "${" + n + "}" : "{" + n + "}"; };
    return '<div class="hx-corr"><div class="hx-corr-h"><h3>Correlate this</h3>' +
      '<div class="ds-seg hx-fmt" role="group" aria-label="Script format"><button type="button" data-fmt="webhttp" aria-pressed="' + (M.fmt === "webhttp") + '">VuGen Web HTTP/HTML</button><button type="button" data-fmt="devweb" aria-pressed="' + (M.fmt === "devweb") + '">DevWeb</button></div></div>' +
      '<div class="hx-corr-b">' +
      '<label class="hx-cn"><span>Parameter name</span><input id="hx-cn" value="' + esc(name) + '" spellcheck="false" autocomplete="off"' + (added ? " disabled" : "") + "></label>" +
      '<p class="hx-corr-from">Captured from ' + esc(c.label) + " in " + trailLink(inv.src) + (M.fmt === "devweb" ? " — the extractor goes on that request" : " — registered just before that request") + ".</p>" +
      '<pre class="hx-code hx-corr-code" id="hx-corr-code">' + esc(codeFor(c, name)) + "</pre>" +
      '<p class="hx-corr-from">Then used in:</p><ul class="hx-corr-uses">' + inv.later.map(function (u) { return "<li>" + trailLink(u) + " — " + esc(u.where) + " → <code>" + esc(ref(name)) + "</code></li>"; }).join("") + "</ul>" +
      c.warn.map(function (w) { return '<p class="ds-note warn hx-corr-warn">' + esc(w) + "</p>"; }).join("") +
      '<div class="hx-corr-act">' + (added
        ? '<span class="hx-added">' + ICON_CHECK + "Added — Script Studio gets it when you continue there</span>" + '<button type="button" class="ds-btn ds-btn-sm" data-remove>Remove</button>'
        : '<button type="button" class="ds-btn ds-btn-primary" data-add>' + ICON_CHECK + "Add to Script Studio</button>") +
      '<button type="button" class="ds-btn" data-copycode>' + ICON_COPY + "Copy code</button></div>" +
      "</div></div>";
  }
  var ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  function addedButton() {
    var n = M ? M.added.length : 0, b = $("#hx-studio");
    // nothing added: Studio only opens with this file (you analyse there); with correlations it analyses and applies them
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>' +
      (n ? 'Continue in Script Studio <span class="hx-count-badge">' + n + " correlation" + (n === 1 ? "" : "s") + "</span>" : "Open in Script Studio");
    b.title = n ? "Script Studio opens this file, analyses it and applies the " + n + " correlation" + (n === 1 ? "" : "s") + " you added here"
      : "Script Studio opens this file — choose the filters there and click Analyse. (Add correlations with Find a value → Correlate this, and Studio applies them for you.)";
  }
  $("#hx-det").addEventListener("click", function (e) {
    if (!M || !M.inv || !M.inv.corr) return;
    var inv = M.inv;
    var f = e.target.closest("[data-fmt]"); if (f) { M.fmt = f.dataset.fmt; renderFind(); return; }
    if (e.target.closest("[data-add]")) {
      var name = String(($("#hx-cn") || {}).value || inv.corr.name).trim().replace(/[^A-Za-z0-9_]/g, "_");
      if (!/^[A-Za-z]/.test(name)) { toast("The parameter name must start with a letter."); return; }
      if (M.added.some(function (a) { return a.name === name; })) { toast("“" + name + "” is already used by another value — choose another name."); return; }
      M.added.push({ value: inv.value, name: name, extractorType: inv.corr.extractorType, extractorConfig: inv.corr.extractorConfig, studioId: inv.corr.studioId, n: inv.src.n, uses: inv.corr.uses || [] });
      M.corrName = ""; addedButton(); renderFind(); toast("“" + name + "” added — continue in Script Studio to build the script with it."); return;
    }
    if (e.target.closest("[data-remove]")) { M.added = M.added.filter(function (a) { return a.value !== inv.value; }); addedButton(); renderFind(); return; }
    if (e.target.closest("[data-copycode]")) {
      var txt = $("#hx-corr-code").textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { toast("Code copied"); }, function () { toast("Copying is not allowed here."); });
      else toast("Copying is not allowed here.");
    }
  });
  $("#hx-det").addEventListener("input", function (e) {
    if (e.target.id !== "hx-cn" || !M.inv || !M.inv.corr) return;
    M.corrName = e.target.value.trim().replace(/[^A-Za-z0-9_]/g, "_");
    var name = M.corrName || M.inv.corr.name;
    $("#hx-corr-code").textContent = codeFor(M.inv.corr, name);
    var ref = M.fmt === "devweb" ? "${" + name + "}" : "{" + name + "}";
    Array.prototype.forEach.call(document.querySelectorAll(".hx-corr-uses code"), function (c) { c.textContent = ref; });
  });

  // Continue in Script Studio: the same file, the format chosen here, and the correlations added here — accepted
  // (Studio's own advisorAddManual + advisorApplyAndRegen), marked "From HAR Explorer".
  //   the recording came from this Studio and Studio still has it open: the values are added to the work there (no reload)
  //   Studio has another recording open: asked first — replacing clears its work (BUG-185)
  //   Studio has nothing open: opened there, as before
  $("#hx-studio").addEventListener("click", function () {
    var shell = null;
    try { shell = window.parent !== window && window.parent.PerfxShell ? window.parent : null; } catch (e) { shell = null; }
    if (!shell || !M.file) { toast("Open the HAR Explorer from the portal to continue in Script Studio."); return; }
    var file = M.file, list = M.added.slice(), fmt = M.fmt, from = M.from;
    function frame() { var f = shell.document.getElementById("iframe-studio"); return f && f.contentWindow; }
    var w = frame(), open = null;
    try { open = w && w.PerfxStudio && w.PerfxStudio.state().har1 ? { name: w.PerfxStudio.state().har1Name, id: w.SS && w.SS.fileId } : null; } catch (e) { open = null; }
    var same = !!(open && from && from.studio && open.id === from.studio);
    if (open && !same) {
      ask("Replace the recording in Script Studio?", "Script Studio has " + open.name + " open. Continuing opens " + file.name + " there instead: the correlations, transactions and test data of " + open.name + " are cleared.", "Replace it", go);
      return;
    }
    go();
    function go() {
      shell.PerfxShell.go("studio");
      function st() { return w.PerfxStudio.state(); }   // Studio's S (a const there — published by studio-page.js)
      function later(test, then, max) {
        var t = 0; (function poll() { var ok = false; try { ok = test(); } catch (e) { ok = false; } if (ok) then(); else if (++t < (max || 150)) setTimeout(poll, 100); })();
      }
      function addAll() {
            // Studio's list has transaction markers in it (CDP pages, a repaired START): find each request by its id
            var at = function (id) { var es = st().entries1; for (var i = 0; i < es.length; i++) if (!es[i].isMarker && es[i].id === id) return i; return -1; };
            list.forEach(function (a) {
              var src = at(a.studioId); if (src < 0) return;
              var cand = w.advisorAddManual(src, "boundary", "", a.name, a.value);
              cand._explorer = { extractorType: a.extractorType, extractorConfig: a.extractorConfig };
              // the uses the Explorer found that Studio's own search did not (e.g. a URL-encoded form value)
              a.uses.forEach(function (u) {
                var ui = at(u.id); if (ui < 0) return;
                var known = cand.usages.some(function (k) { return k.entryIdx === ui && k.location === u.location && (k.jsonPath || null) === u.jsonPath; });
                if (!known) cand.usages.push({ entryIdx: ui, url: "", location: u.location, jsonPath: u.jsonPath });
              });
            });
            if (typeof w.renderAdvisorPanel === "function") w.renderAdvisorPanel();
            w.advisorApplyAndRegen();
            if (typeof w.showToast === "function") w.showToast(list.length + " correlation" + (list.length === 1 ? "" : "s") + " from the HAR Explorer added and applied.", "success");
      }
      // after a reading: a recording with background traffic stops at Studio's review first — add the correlations after it
      function whenRead(then) {
        later(function () {
          var bg = w.document.getElementById("bgReviewPanel");
          return w.document.getElementById("ph-res").classList.contains("active") && !(bg && bg.style.display !== "none" && bg.offsetParent !== null) && st().entries1 && st().entries1.length;
        }, then, 6000);
      }
      later(function () { w = frame(); return w && w.document.readyState === "complete" && typeof w.loadFile === "function" && w.PerfxStudio && w.document.getElementById("dz1"); }, function () {
        if (same) {   // the work open in Studio stays: only the values found here are added to it
          if (!list.length) { if (typeof w.showToast === "function") w.showToast("Back to " + file.name + " — nothing added in the HAR Explorer.", "info"); return; }
          Promise.resolve(w.analyze && w.SS && w.SS.busy && w.SS.busy() ? w.analyze() : null).then(function () { whenRead(addAll); });
          return;
        }
        try { if (typeof w.clearAll === "function") w.clearAll(); if (typeof w.goBack === "function") w.goBack(); } catch (e) { /* a fresh Studio */ }
        try { if (typeof w.setFmt === "function") w.setFmt(fmt); } catch (e) { /* Studio keeps its own format */ }
        w.loadFile(file, 1);
        if (!list.length) {
          if (typeof w.showToast === "function") w.showToast(file.name + " opened from the HAR Explorer.", "info");
          return;
        }
        later(function () { return st().har1; }, function () {
          Promise.resolve(w.analyze()).then(function () { whenRead(addAll); });
        }, 300);
      }, 300);
    }
  });

  // a question with two answers (dialog #hx-ask in HarExplorer.html); Esc, Cancel or a click outside it is "no"
  function ask(title, text, okLabel, then) {
    var d = $("#hx-ask"); $("#hx-ask-h").textContent = title; $("#hx-ask-t").textContent = text; $("#hx-ask-yes").textContent = okLabel;
    d.returnValue = "";
    d.onclose = function () { d.onclose = null; if (d.returnValue === "yes") then(); };
    d.showModal(); $("#hx-ask-no").focus();
  }
  $("#hx-ask").addEventListener("click", function (e) { if (e.target === this) this.close("no"); });   // a click on the backdrop

  function find(value) {
    M.find = (value || "").trim(); M.view = "find"; M.corrName = "";
    if (!M.find) { findSeq++; M.inv = null; M.hits = null; build(); renderFind(); return; }
    if (!worker) { toast("Find a value is not available in this browser."); return; }
    worker.postMessage({ type: "find", id: ++findSeq, value: M.find });
    renderFind(true);
  }
  function findButton() { $("#hx-findbtn").setAttribute("aria-pressed", String(!!M && M.view === "find")); }
  function closeFind() { if (!M.sel) M.sel = M.model.items.filter(visible)[0] || null; M.view = "req"; draw(true); renderDetails(); findButton(); }
  $("#hx-findbtn").addEventListener("click", function () {
    if (M.view === "find") { closeFind(); return; }
    M.view = "find";
    draw(true); renderDetails(); findButton();
  });
  // Find a value is a sheet over the workspace (as in the mockup and Script Studio's details): a blurred backdrop
  // behind it; the backdrop, its close button and Esc close it
  var findScrim = document.createElement("div");
  findScrim.className = "hx-find-scrim"; findScrim.hidden = true;
  document.body.appendChild(findScrim);
  findScrim.addEventListener("pointerdown", function (e) { e.preventDefault(); closeFind(); });
  function syncFindSheet() {
    var d = $("#hx-det"), on = !!M && M.view === "find";
    d.classList.toggle("hx-find-sheet", on); if (findScrim) findScrim.hidden = !on;
    // one main button in sight: while Find a value is open its own Add to Script Studio is the main one
    var sb = $("#hx-studio"); if (sb) sb.classList.toggle("ds-btn-primary", !on);
    var h = d.querySelector(".hx-fh");
    if (on && h && !h.querySelector("#hx-find-close")) h.insertAdjacentHTML("beforeend", '<button type="button" class="ds-btn ds-btn-sm ds-btn-ghost hx-find-close" id="hx-find-close" title="Close (Esc)" aria-label="Close Find a value"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>');
  }
  $("#hx-det").addEventListener("click", function (e) { if (e.target.closest("#hx-find-close")) closeFind(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && M && M.view === "find" && !e.defaultPrevented) closeFind(); });

  var FV = window.FindValue, tabFor = FV.tabFor;   // the answer of Find a value, shared with Script Studio
  function trailLink(h) {
    var it = M.byN[h.n], e = it ? it.e : { method: "", url: "" };
    return '<a href="#" data-go="' + h.n + '" data-tab="' + tabFor(h) + '">#' + h.n + " " + esc(e.method) + " " + esc(split(e.url).path) + "</a>";
  }
  function renderFind(busy) { renderFind0(busy); addDetHide(); }
  function renderFind0(busy) {
    var d = $("#hx-det"), inv = M.inv, v = M.find;
    var input = $("#hx-fq"), caret = input && document.activeElement === input ? input.selectionStart : null;
    var sugg = M.sugg === null ? '<p class="hx-sugg-wait">Looking for values that change…</p>'
      : M.sugg.length ? '<div class="hx-sugg" aria-label="Values the server sends that a later request sends back">' + M.sugg.map(function (s) {
          return '<button type="button" data-sugg="' + esc(s.value) + '" title="' + esc(s.value) + (s.by === "studio" ? " — Script Studio finds this one too" : " — Script Studio does not find this one by itself") + '"' + (s.value === v ? ' aria-pressed="true"' : "") + ">" +
            (s.by === "studio" ? '<span class="by">Studio</span>' : "") + "<b>" + esc(short(s.name, 24)) + "</b><code>" + esc(short(s.value, 22)) + "</code></button>";
        }).join("") + "</div>"
      : '<p class="hx-sugg-wait">No value in this recording comes back from the server and is sent again.</p>';
    if (M.sugg !== null && !M.studioDone) sugg += '<p class="hx-sugg-wait">Script Studio\'s own analysis is still running — its findings will be added here.</p>';
    var body = "";
    if (!v) body = '<div class="hx-fstart"><p class="hx-fstart-h">Three ways to begin</p><ol>' +
      '<li><b>Type or paste a value</b> above — a session id, a token, an order number.</li>' +
      '<li><b>Pick one the server sends</b> from the list above — <span class="by">Studio</span> marks the ones Script Studio finds by itself.</li>' +
      '<li><b>Select any value</b> in a request\'s Headers, Payload or Response.</li></ol>' +
      '<p class="hx-fstart-f">You get where it first came from, every request that sends it back, and the extractor for VuGen or DevWeb — then <b>Add to Script Studio</b>.</p></div>';
    else if (busy || !inv || inv.value !== v) body = '<p class="hx-none">Looking for ' + esc(short(v, 60)) + " …</p>";
    else {
      body = FV.html(inv, {
        num: function (h) { return h.n; }, link: trailLink, corr: inv.corr ? corrPanel(inv) : "",
        studio: function (i) { return '<p class="hx-studio">' + (i.studio ? "Script Studio correlates this one by itself." : "Script Studio does not find this one by itself — add it there with <b>Paste &amp; Detect</b> or <b>Add Manual</b>.") + "</p>"; },
      });
    }
    d.innerHTML = '<div class="hx-dh hx-fh"><h2>Find a value</h2>' +
      "<p>Where it first came from, every request that sends it back, and what to do in the script. URL-encoded, JSON-escaped, Base64 and HTML-entity forms are found too.</p>" +
      '<div class="hx-fin"><label class="hx-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>' +
      '<input id="hx-fq" type="search" value="' + esc(v) + '" placeholder="e.g. a session id, a token, an order number" aria-label="Value to find" autocomplete="off" spellcheck="false"></label>' +
      (v ? '<button type="button" class="ds-btn ds-btn-sm" data-clear>Clear</button>' : "") + "</div>" + sugg + "</div>" +
      '<div class="hx-db">' + body + "</div>";
    var inp = $("#hx-fq");
    if (caret != null) { inp.focus(); inp.setSelectionRange(caret, caret); }
    findButton();
  }
  var findTimer;
  $("#hx-det").addEventListener("input", function (e) {
    if (e.target.id !== "hx-fq") return;
    var v = e.target.value; clearTimeout(findTimer);
    findTimer = setTimeout(function () { find(v); }, 300);
  });
  $("#hx-det").addEventListener("keydown", function (e) { if (e.target.id === "hx-fq" && e.key === "Enter") { clearTimeout(findTimer); find(e.target.value); } });

  // select a value in a request → "Find where this value comes from"
  var selBtn = document.createElement("button");
  selBtn.type = "button"; selBtn.className = "hx-selbtn"; selBtn.hidden = true;
  selBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>Find where this value comes from';
  document.body.appendChild(selBtn);
  document.addEventListener("mouseup", function (e) {
    if (e.target === selBtn || selBtn.contains(e.target)) return;
    setTimeout(function () {
      var s = window.getSelection(), txt = s ? s.toString().trim() : "";
      var inDetails = M && M.view === "req" && s && s.rangeCount && $("#hx-det .hx-db") && $("#hx-det .hx-db").contains(s.anchorNode);
      if (!inDetails || txt.length < 3 || txt.length > 2000 || /\n/.test(txt)) { selBtn.hidden = true; return; }
      var rc = s.getRangeAt(0).getBoundingClientRect();
      selBtn.style.left = Math.min(window.innerWidth - 290, Math.max(8, rc.left)) + "px";
      selBtn.style.top = Math.max(8, rc.top - 40) + "px";
      selBtn.dataset.v = txt; selBtn.hidden = false;
    }, 0);
  });
  selBtn.addEventListener("click", function () { selBtn.hidden = true; window.getSelection().removeAllRanges(); find(selBtn.dataset.v); });
  document.addEventListener("scroll", function () { selBtn.hidden = true; }, true);
})();
