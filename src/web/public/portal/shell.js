/**
 * PerfX Studio — portal shell (sidebar + top bar + routing).
 *
 * Wraps the portal's existing page switchers (switchPortalTab, openConverterTab, switchTab,
 * haccJump in index.ejs) so every tool keeps working unchanged, and adds:
 *  - the address bar is never changed: every page lives at the same address (…/converter),
 *    as before the redesign (works the same under IIS)
 *  - a collapsible sidebar (remembered per browser), an off-canvas drawer below 900 px
 *  - the top bar title for the current page, and a "How it works" link to its Help section
 *  - one CDP Recorder check shared by the sidebar and the Home page (event "perfx:recorder")
 */
(function () {
  "use strict";

  const PAGES = {
    home:    { hash: "#/home",            tab: "home",      group: "PerfX Studio",   name: "Home",                    c: "--c-home",    help: "hacc-quickstart" },
    postman: { hash: "#/convert/postman", tab: "converter", sub: "bruno", group: "Create scripts", name: "Postman / Bruno converter", c: "--c-convert", help: "hacc-converter" },
    jmeter:  { hash: "#/convert/jmeter",  tab: "converter", sub: "jmx",   group: "Create scripts", name: "JMeter converter",          c: "--c-jmeter",  help: "hacc-jmeter" },
    explore: { hash: "#/explore",         tab: "explorer",  group: "Create scripts", name: "HAR Explorer",            c: "--c-explore", help: "hacc-explorer" },
    studio:  { hash: "#/studio",          tab: "studio",    group: "Create scripts", name: "Script Studio",           c: "--c-studio",  help: "hacc-studio" },
    workload: { hash: "#/workload",       tab: "workload",  group: "Plan & analyse", name: "Workload Modeller",       c: "--c-work",    help: "hacc-workload" },
    results: { hash: "#/results",         tab: "analyser",  group: "Plan & analyse", name: "Results Analyser",        c: "--c-results", help: "hacc-analyser" },
    help:    { hash: "#/help",            tab: "help",      group: "PerfX Studio",   name: "Help & guides",           c: "--c-help",    help: null },
  };
  // the Recorder is part of Script Studio now: old names, links and Help anchors lead there
  const ALIAS = { record: "studio" };
  const HASH_ALIAS = { "#/record": "#/studio", "#/help/recorder": "#/help/studio" };
  const html = document.documentElement;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* storage blocked */ } } };

  let current = "home";
  let applying = false; // true while the shell itself drives the old switchers

  /** Which page is showing, from the old portal state (tab + converter sub-tab). */
  function pageOf(tab) {
    if (tab === "converter") {
      const jmx = $("#panel-jmx");
      return jmx && jmx.style.display !== "none" ? "jmeter" : "postman";
    }
    return Object.keys(PAGES).find((k) => PAGES[k].tab === tab) || "home";
  }

  /** Reflect the current page in the sidebar, the top bar and the document title. */
  function reflect(page) {
    current = page;
    const p = PAGES[page];
    $$(".sb-item[data-page]").forEach((a) => {
      if (a.dataset.page === page) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    const ico = $("#tb-ico"), src = $(`.sb-item[data-page="${page}"] .sb-ico`);
    if (ico && src) { ico.innerHTML = src.innerHTML; ico.style.setProperty("--c", `var(${p.c})`); }
    $("#tb-crumb").textContent = p.group;
    $("#tb-name").textContent = p.name;
    const helpBtn = $("#tb-help");
    if (helpBtn) helpBtn.hidden = !p.help;
    document.title = page === "home" ? "PerfX Studio — Performance Script Generation" : `${p.name} — PerfX Studio`;
    html.classList.remove("sb-open");
    html.classList.toggle("page-help", page === "help");
    syncHelpNav();
    keepInView($(`.sb-item[data-page="${page}"]`));
  }

  /** Scroll only the sidebar so an item is visible (short windows). */
  function keepInView(el) {
    const nav = $(".sb-nav");
    if (!el || !nav || nav.scrollHeight <= nav.clientHeight) return;
    const r = el.getBoundingClientRect(), n = nav.getBoundingClientRect();
    if (r.top < n.top) nav.scrollTop -= n.top - r.top + 8;
    else if (r.bottom > n.bottom) nav.scrollTop += r.bottom - n.bottom + 8;
  }

  /** The Help section list under "Help & guides": visible on the Help page unless folded away. */
  function syncHelpNav() {
    const nav = $("#sb-help-nav"), item = $('.sb-item[data-page="help"]');
    if (!nav || !item) return;
    const show = current === "help" && store.get("perfx-help-nav") !== "folded";
    nav.hidden = !show;
    // the item only expands / folds while Help is open
    if (current === "help") item.setAttribute("aria-expanded", String(show)); else item.removeAttribute("aria-expanded");
    item.classList.toggle("sb-has-sub", current === "help");
    html.classList.toggle("help-nav-folded", current === "help" && !show);
    navFade();
  }

  /** A soft fade at the sidebar's top / bottom edge while there is more to scroll to. */
  function navFade() {
    const nav = $(".sb-nav");
    if (!nav) return;
    nav.classList.toggle("fade-top", nav.scrollTop > 2);
    nav.classList.toggle("fade-bottom", nav.scrollTop + nav.clientHeight < nav.scrollHeight - 2);
  }

  /** Open a page through the portal's own switchers (with a view transition where supported). */
  function go(page, opts) {
    opts = opts || {};
    page = ALIAS[page] || page;
    const p = PAGES[page];
    if (!p) return;
    const run = () => {
      applying = true;
      try {
        if (p.tab === "converter" && typeof window.openConverterTab === "function") window.openConverterTab(p.sub);
        else window.switchPortalTab(p.tab);
        if (page === "help" && opts.section && typeof window.haccJump === "function") setTimeout(() => window.haccJump(opts.section), 60);
      } finally { applying = false; }
      reflect(page);
      autoFold(page === "studio" && studioOpen());
    };
    if (document.startViewTransition && !opts.instant && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // a second click during the animation skips the first one — that is expected, not an error
      const t = document.startViewTransition(run);
      [t.ready, t.finished, t.updateCallbackDone].forEach((pr) => pr && pr.catch(() => {}));
    } else run();
  }

  /** "#/help/studio" → { page: "help", section: "hacc-studio" } */
  function parseHash(h) {
    h = HASH_ALIAS[h] || h;
    const m = /^#\/help\/([\w-]+)$/.exec(h || "");
    if (m) return { page: "help", section: "hacc-" + m[1] };
    const page = Object.keys(PAGES).find((k) => PAGES[k].hash === h);
    return { page: page || "home" };
  }

  // keep the shell in step when the old code switches pages itself (tool cards, "Back", Clear …)
  function wrap(name, after) {
    const orig = window[name];
    if (typeof orig !== "function") return;
    window[name] = function () {
      const r = orig.apply(this, arguments);
      if (!applying) after.apply(this, arguments);
      return r;
    };
  }
  wrap("switchPortalTab", (tab) => reflect(pageOf(tab)));
  wrap("switchTab", (sub) => { if (current === "postman" || current === "jmeter") reflect(sub === "jmx" ? "jmeter" : "postman"); });

  // ── sidebar: navigation, collapse, drawer ──
  $$(".sb-item[data-page]").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    // already on Help: the click folds / unfolds its section list instead
    if (a.dataset.page === "help" && current === "help") {
      store.set("perfx-help-nav", store.get("perfx-help-nav") === "folded" ? "open" : "folded");
      syncHelpNav(); return;
    }
    go(a.dataset.page);
  }));
  $(".sb-brand").addEventListener("click", (e) => { e.preventDefault(); go("home"); });
  const setFold = (on) => {
    html.classList.toggle("sb-collapsed", on);
    $(".sb-collapse").setAttribute("aria-expanded", String(!on));
    $(".sb-collapse .sb-label").textContent = on ? "Expand menu" : "Collapse menu";
  };
  $(".sb-collapse").addEventListener("click", () => {
    const on = !html.classList.contains("sb-collapsed");
    setFold(on); autoFolded = false;
    store.set("perfx-sidebar", on ? "collapsed" : "open");
    hideTip();
  });
  // A laptop (under 1600 px), Script Studio with a recording open: the menu folds to its icons by itself, so the work has
  // the room — never when the user has chosen open or folded themself (their click is remembered), and it opens again
  // when they leave Studio or close the recording. Not remembered. (Owner's choice, 2026-11-27.)
  let autoFolded = false;
  function autoFold(want) {
    const fit = want && current === "studio" && innerWidth < 1600;
    if (fit && !autoFolded && !store.get("perfx-sidebar") && !html.classList.contains("sb-collapsed")) { setFold(true); autoFolded = true; }
    else if (!fit && autoFolded) { setFold(false); autoFolded = false; }
  }
  addEventListener("resize", () => autoFold(studioOpen()), { passive: true });
  const studioOpen = () => { try { const d = $("#iframe-studio").contentDocument; return !!(d && d.body && d.body.classList.contains("ss-view-ws")); } catch (e) { return false; } };
  $(".sb-collapse").setAttribute("aria-expanded", String(!html.classList.contains("sb-collapsed")));
  $(".sb-collapse .sb-label").textContent = html.classList.contains("sb-collapsed") ? "Expand menu" : "Collapse menu";
  $("#tb-menu").addEventListener("click", () => html.classList.toggle("sb-open"));
  // the window grew past the drawer width: no drawer left open behind the sidebar
  const wide = matchMedia("(min-width: 901px)");
  const onWide = () => { if (wide.matches) html.classList.remove("sb-open"); navFade(); };
  if (wide.addEventListener) wide.addEventListener("change", onWide);
  $(".sb-nav").addEventListener("scroll", navFade, { passive: true });
  addEventListener("resize", navFade, { passive: true });
  $(".sb-scrim").addEventListener("click", () => html.classList.remove("sb-open"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") html.classList.remove("sb-open");
    // Ctrl/⌘ + B toggles the sidebar, as in most editors
    if ((e.ctrlKey || e.metaKey) && (e.key === "b" || e.key === "B") && !e.target.closest("input, textarea, [contenteditable]")) { e.preventDefault(); $(".sb-collapse").click(); }
  });

  // tooltip for the collapsed rail
  const tip = document.createElement("div");
  tip.className = "sb-tip"; tip.setAttribute("role", "tooltip");
  document.body.appendChild(tip);
  // collapsed: the name and the one-line description; open menu: the description only, after a short pause
  let tipTimer = 0;
  function showTip(el) {
    clearTimeout(tipTimer);
    if (innerWidth <= 900) return;
    const open = !html.classList.contains("sb-collapsed");
    if (open) { if (!el.querySelector(".sb-sub")) return; tipTimer = setTimeout(() => placeTip(el, true), 450); return; }
    placeTip(el, false);
  }
  function placeTip(el, subOnly) {
    const label = el.querySelector(".sb-label"), sub = el.querySelector(".sb-sub");
    tip.innerHTML = "";
    if (subOnly) { tip.append(sub ? sub.textContent : ""); }
    else tip.append(label ? label.textContent : "");
    if (!subOnly && sub && sub.textContent) { const s = document.createElement("small"); s.textContent = sub.textContent; tip.append(s); }
    const r = el.getBoundingClientRect();
    tip.style.left = r.right + 10 + "px"; tip.style.top = r.top + r.height / 2 + "px";
    tip.classList.add("show");
  }
  function hideTip() { clearTimeout(tipTimer); tip.classList.remove("show"); }
  $$(".sb .sb-item").forEach((el) => {
    el.addEventListener("mouseenter", () => showTip(el)); el.addEventListener("mouseleave", hideTip);
    // keyboard focus only: a clicked item keeps the focus, and its tooltip stayed over the page (a file dropped next)
    el.addEventListener("focus", () => { if (el.matches(":focus-visible")) showTip(el); }); el.addEventListener("blur", hideTip);
    el.addEventListener("click", hideTip);
  });

  // ── top bar ──
  $("#tb-help").addEventListener("click", () => { const p = PAGES[current]; if (p.help) go("help", { section: p.help }); });
  $("#tb-theme").addEventListener("click", () => { if (typeof window.toggleTheme === "function") window.toggleTheme(); });

  // ── start on Home. An old "#/record"-style link still opens its page once; the address is then
  //    put back to the plain one, so the address bar always shows only …/converter ──
  if (/^#\//.test(location.hash)) {
    const r = parseHash(location.hash);
    history.replaceState(null, "", location.pathname + location.search);
    go(r.page, { section: r.section, instant: true });
  } else reflect("home");
  // a tool page opened on its own redirected here (portal/frame-guard.js): open that tool
  {
    let want = null;
    try { want = sessionStorage.getItem("perfx-open"); sessionStorage.removeItem("perfx-open"); } catch (_) { /* storage blocked */ }
    if (want && PAGES[ALIAS[want] || want]) go(want, { instant: true });
  }
  // the same for a "#/…" link opened while the portal is already open
  window.addEventListener("hashchange", () => {
    if (!/^#\//.test(location.hash)) return;
    const r = parseHash(location.hash);
    history.replaceState(null, "", location.pathname + location.search);
    go(r.page, { section: r.section, instant: true });
  });

  // other scripts (the Home page) navigate through the shell
  window.PerfxShell = { go, pages: PAGES, autoFold: (on) => autoFold(!!on) };

  // ── CDP Recorder: is one running on this machine? (best effort, silent when not) ──
  const REC = "http://localhost:8787";
  const recorder = { running: false, recording: false, active: 0, background: 0, url: REC };
  window.PerfxRecorder = recorder;
  if (window.AbortSignal && AbortSignal.timeout) {
    fetch(REC + "/api/status", { signal: AbortSignal.timeout(1500) })
      .then((r) => { if (!r.ok) throw new Error("not ok"); return r.json(); })
      .then((s) => {
        Object.assign(recorder, { running: true, recording: !!s.recording, active: s.active || 0, background: s.background || 0 });
        const badge = $("#sb-rec-badge");
        if (badge) { badge.hidden = false; badge.textContent = s.recording ? "REC" : "Running"; badge.classList.toggle("is-rec", !!s.recording); badge.title = s.recording ? "The CDP Recorder is recording" : "The CDP Recorder is running on this computer"; }
        document.dispatchEvent(new CustomEvent("perfx:recorder", { detail: recorder }));
      })
      .catch(() => { /* nothing running locally — normal */ });
  }
})();
