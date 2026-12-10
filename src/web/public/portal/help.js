/* Help & guides (portal v4) — behaviour added around the existing Help functions in
 * views/partials/help.ejs (haccToggle, haccJump, hTocToggle, hTocSetCur):
 *  - Help opens on its HOME: a map of every topic (cards built from the sections themselves: icon, title, subtitle, reading
 *    time), "Continue reading" for the last section read (localStorage "perfx-help-section")
 *  - reading mode: ONE section at a time, shown open at the top with its group above it and Previous / Next
 *    below; "Help & guides" in the crumb and "All topics" in the sidebar list go back to the home
 *  - a section made of pages (Script Studio: <div class="help-page" data-page data-title>) shows one page at a time with
 *    a list of its pages and Back / Next; searching shows every page
 *  - a contents list in the portal sidebar (built from the "On this page" menu), marking the shown section
 *  - search: lists every section (and FAQ answer) that contains every word, opened, with the words marked;
 *    clearing the search returns to the section being read
 *  - a jump (sidebar list, "On this page", any Help link, Previous / Next) shows that section
 *  - "/" focuses the search box while Help is open; Escape in the box clears it
 *  - the search bar stays at the top; its height is measured (--help-sticky-h) so a jump never lands under it */
(function () {
  "use strict";
  const help = document.getElementById("portal-help");
  if (!help) return;
  const $ = (s, r) => (r || help).querySelector(s);
  const $$ = (s, r) => [...(r || help).querySelectorAll(s)];
  const $$all = (s) => [...document.querySelectorAll(s)];
  const items = $$(".help-acc-item");
  const side = document.getElementById("sb-help-nav");   // the section list lives in the portal sidebar
  const idOf = (b) => ((b.getAttribute("onclick") || "").match(/haccJump\('([\w-]+)'\)/) || [])[1];
  // the "On this page" links take their section's colour, like the sidebar list
  $$(".htoc-link").forEach((b) => { const it = document.getElementById(idOf(b)); if (it) b.style.setProperty("--c-tool", it.style.getPropertyValue("--c-tool")); });

  // ── contents list, grouped like the "On this page" menu ──
  if (side) {
    // the sidebar shows three groups, as the home does: the one-tool "Utilities" joins Tools, "Capabilities" joins Reference
    const SHOWN = { Utilities: "Tools", Capabilities: "Reference" }, merged = [];
    $$(".htoc-group").forEach((g) => {
      const name = (g.querySelector(".htoc-group-label") || {}).textContent || "", label = SHOWN[name] || name, last = merged[merged.length - 1];
      if (last && last.label === label) last.groups.push(g); else merged.push({ label, groups: [g] });
    });
    const html = merged.map(({ label, groups }) => {
      const links = groups.flatMap((g) => [...g.querySelectorAll(".htoc-link")]).map((b) => {
        const id = idOf(b);
        const icon = (b.querySelector(".htoc-link-icon") || {}).innerHTML || "";
        const text = b.textContent.trim();
        const tool = (document.getElementById(id) || help).style.getPropertyValue("--c-tool");
        return id ? `<button type="button" class="help-side-link" data-id="${id}" style="--c-tool:${tool}"><span class="help-side-ico" aria-hidden="true">${icon}</span><span class="help-side-txt">${text}</span></button>` : "";
      }).join("");
      return `<div class="help-side-group"><div class="help-side-label">${label}</div>${links}</div>`;
    }).join("");
    side.innerHTML = '<div class="help-side-group"><button type="button" class="help-side-link help-side-home" data-id="home"><span class="help-side-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg></span><span class="help-side-txt">All topics</span></button></div>' + html;
    side.addEventListener("click", (e) => {
      const b = e.target.closest(".help-side-link");
      if (!b) return;
      if (help.style.display === "none" && window.PerfxShell) window.PerfxShell.go("help", { instant: true });
      if (b.dataset.id === "home") { if (q && q.value) { q.value = ""; run(); } showHome(); document.documentElement.classList.remove("sb-open"); return; }
      window.haccJump(b.dataset.id);
      document.documentElement.classList.remove("sb-open");   // narrow screens: close the drawer
    });
  }
  let lockUntil = 0;   // after a jump, keep its section highlighted until the user scrolls on
  function setActive(id) {
    $$all(".help-side-link").forEach((b) => {
      b.classList.toggle("on", b.dataset.id === id);
      if (b.dataset.id === id) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
    // the "On this page" button names the same section
    const curName = document.getElementById("htoc-cur"), link = side && side.querySelector(`[data-id="${id}"]`);
    if (curName && link) curName.textContent = link.textContent.trim();
    $$(".htoc-link").forEach((b) => b.classList.toggle("on", idOf(b) === id));
    // keep the current section visible in the sidebar list (short laptop screens), clear of the edge fade
    const cur = side && side.querySelector(".help-side-link.on");
    const navBox = cur && !side.hidden && cur.closest(".sb-nav");
    if (navBox) {   // scroll only the sidebar list (scrollIntoView would interrupt the page's own smooth scroll)
      const r = cur.getBoundingClientRect(), n = navBox.getBoundingClientRect(), m = 34;
      if (r.top < n.top + m) navBox.scrollTop -= (n.top + m - r.top);
      else if (r.bottom > n.bottom - m) navBox.scrollTop += (r.bottom - n.bottom + m);
    }
  }

  // ── jumps (sidebar list, "On this page", Help links, Previous / Next): show that section, at the top.
  //    A search in progress is cleared first, so the reader lands on the section on its own. ──
  const origJump = window.haccJump, origSetCur = window.hTocSetCur;
  if (typeof origJump === "function") {
    window.haccJump = function (id) {
      if (q && q.value) { q.value = ""; run(); }
      if (typeof window.hTocClose === "function") window.hTocClose();
      help.classList.add("help-instant");
      show(id);
      setTimeout(() => help.classList.remove("help-instant"), 300);
    };
  }
  if (typeof origSetCur === "function") {
    window.hTocSetCur = function (id) {
      const r = origSetCur.apply(this, arguments);
      const el = document.getElementById("htoc-cur"), item = document.getElementById(id);
      // sections missing from the menu's name list still show their own title
      if (el && item && !el.textContent.trim()) el.textContent = (item.querySelector(".help-acc-title") || {}).textContent || "";
      setActive(id);
      return r;
    };
  }
  // where you are: the last section whose header has passed the bottom of the search bar
  // (or the first one, at the top of the page) — works on any window height
  let spyQueued = false;
  function spy() {
    spyQueued = false;
    if (help.style.display === "none" || Date.now() < lockUntil) return;
    if (!help.classList.contains("help-searching")) { if (atHome) setActive("home"); else if (current) setActive(current); return; }   // reading mode: the shown section (or the home)
    const shown = items.filter((i) => !i.hidden);
    if (!shown.length) return;
    // a section counts as current once its header is in the top part of the reading area
    const barEl = $(".help-search-bar"), line = (barEl ? barEl.getBoundingClientRect().bottom : 0) + Math.min(120, innerHeight * 0.2);
    let best = shown[0];
    if (scrollY > 4) shown.forEach((i) => { if (i.getBoundingClientRect().top <= line) best = i; });
    setActive(best.id);
  }
  addEventListener("scroll", () => { if (!spyQueued) { spyQueued = true; requestAnimationFrame(spy); } }, { passive: true });
  // the reader takes over (wheel, keys, touch): the post-jump lock ends at once
  ["wheel", "keydown", "touchstart"].forEach((t) => addEventListener(t, () => { lockUntil = 0; }, { passive: true }));
  // and when Help is opened (the portal shows it by changing its style)
  if ("MutationObserver" in window) new MutationObserver(() => requestAnimationFrame(spy)).observe(help, { attributes: true, attributeFilter: ["style"] });
  // ── reading mode: one section at a time (the last one read, remembered — Quick Start the first time).
  //    A jump, the sidebar list, "On this page" and Previous / Next choose the section; it is shown open at the
  //    top of the page, with the group it belongs to above it. Searching lists every matching section instead. ──
  help.classList.add("help-reader");
  const KEY = "perfx-help-section";
  let current = (() => { try { return localStorage.getItem(KEY); } catch (_) { return null; } })();
  if (!items.some((i) => i.id === current)) current = items[0] && items[0].id;
  const groupOf = (it) => { for (let el = it.previousElementSibling; el; el = el.previousElementSibling) if (el.matches(".help-group-h")) return el.textContent.trim(); return ""; };
  const titleOf = (it) => ((it && it.querySelector(".help-acc-title")) || {}).textContent || "";
  const crumb = document.createElement("div"); crumb.className = "help-crumb";
  let atHome = false;
  crumb.addEventListener("click", (e) => { if (e.target.closest(".help-crumb-home")) showHome(); });
  const pager = document.createElement("nav"); pager.className = "help-pager"; pager.setAttribute("aria-label", "Previous and next section");
  function show(id, keepScroll, firstPage) {
    const it = document.getElementById(id);
    if (!it || !items.includes(it)) return;
    current = id; atHome = false; help.classList.remove("help-home"); if (side) side.classList.remove("is-home");   // the list of topics shows inside a guide
    try { localStorage.setItem(KEY, id); } catch (_) { /* storage blocked */ }
    items.forEach((i) => { i.classList.toggle("cur", i === it); });
    it.classList.add("open");
    crumb.innerHTML = '<button type="button" class="help-crumb-home">Help &amp; guides</button> <span aria-hidden="true">\u203A</span> ';
    crumb.append(groupOf(it));
    it.before(crumb);
    const k = items.indexOf(it), prev = items[k - 1], next = items[k + 1];
    pager.innerHTML = "";
    const btn = (to, cls, label) => {
      const b = document.createElement("button"); b.type = "button"; b.className = cls;
      b.innerHTML = "<small></small><b></b>"; b.querySelector("small").textContent = label; b.querySelector("b").textContent = titleOf(to);
      b.addEventListener("click", () => { window.haccJump(to.id); const h = to.querySelector(".help-acc-hdr"); if (h) h.focus({ preventScroll: true }); });
      pager.appendChild(b);
    };
    if (prev) btn(prev, "prev", "← Previous");
    if (next) btn(next, "next", "Next →");
    it.after(pager);
    inSection(it);
    pages(it, firstPage);
    setActive(id);
    if (typeof origSetCur === "function") origSetCur(id);
    if (!keepScroll) scrollTo(0, 0);
  }
  // ── the home: a map of every topic, built from the sections (no text of its own besides the labels) ──
  const map = $("#help-map");
  const GROUPS = [["Start here", "two minutes to the first script", ["hacc-quickstart", "hacc-overview"]],
    ["The tools", "one guide for each", ["hacc-converter", "hacc-jmeter", "hacc-studio", "hacc-explorer", "hacc-workload", "hacc-analyser", "hacc-devtools"]],
    ["Reference", "look things up", []]];
  const words = (el) => (el.textContent.match(/\S+/g) || []).length;
  const minutes = (it) => Math.max(1, Math.round(words(it) / 200));
  const iconOf = (id) => { const l = $$(".htoc-link").find((b) => idOf(b) === id); return l ? (l.querySelector(".htoc-link-icon") || {}).innerHTML || "" : ""; };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function buildMap() {
    if (!map) return;
    const listed = new Set(GROUPS.flatMap((g) => g[2]));
    GROUPS[2][2] = items.map((i) => i.id).filter((id) => !listed.has(id));
    const card = (it) => {
      const pg = it.querySelectorAll(".help-acc-inner > .help-page").length;
      const time = pg ? pg + " pages \u00B7 " + minutes(it) + " min in all" : minutes(it) + " min read";
      return '<button type="button" class="help-map-card" data-id="' + it.id + '" style="--c-tool:' + esc(it.style.getPropertyValue("--c-tool")) + '"><span class="help-map-ico" aria-hidden="true">' + iconOf(it.id) + '</span><span><b>' + esc(titleOf(it)) + '</b><span class="help-map-d">' + esc(((it.querySelector(".help-acc-sub") || {}).textContent || "").trim()) + '</span><span class="help-map-t">' + time + '</span></span></button>';
    };
    const groups = GROUPS.map(([label, sub, ids], k) => {
      const cards = ids.map((id) => document.getElementById(id)).filter((it) => it && items.includes(it));
      return cards.length ? '<div class="help-map-grp' + (k === 0 ? " is-start" : "") + '"><h2 class="help-map-h">' + label + ' <small>' + sub + '</small></h2><div class="help-map-cards">' + cards.map(card).join("") + '</div></div>' : "";
    }).join("");
    map.innerHTML = '<p class="help-map-hint">' + items.length + ' topics \u00B7 pick one below, or search all of them <span class="help-map-cont"></span></p>' + groups;
    map.addEventListener("click", (e) => {
      const c = e.target.closest("[data-id]"); if (c) window.haccJump(c.dataset.id);
    });
  }
  function showHome() {
    atHome = true; help.classList.add("help-home"); if (side) side.classList.add("is-home");   // the map says it all: the sidebar keeps only "All topics"
    items.forEach((i) => i.classList.remove("cur"));
    crumb.remove(); pager.remove(); insec.remove(); insecHeads = [];
    const cont = $(".help-map-cont", map || help), saved = (() => { try { return localStorage.getItem(KEY); } catch (_) { return null; } })(), it = saved && document.getElementById(saved);
    if (cont) cont.innerHTML = it && items.includes(it) ? '\u00B7 <button type="button" class="help-map-go" data-id="' + it.id + '">Continue reading: ' + esc(titleOf(it)) + '</button>' : "";
    setActive("home");
    scrollTo(0, 0);
  }
  window.helpHome = showHome;
  // ── a section made of pages (Script Studio): a list of its pages beside the text, one page at a time, Back / Next ──
  function pages(it, first) {
    const inner = it.querySelector(".help-acc-inner"), pgs = inner ? [...inner.querySelectorAll(".help-page")] : [];
    if (pgs.length < 2) return;
    if (!inner.querySelector(":scope > .help-paged")) {
      const wrap = document.createElement("div"); wrap.className = "help-paged";
      const nav = document.createElement("nav"); nav.className = "help-tabs"; nav.setAttribute("aria-label", "Pages of this guide");
      nav.innerHTML = '<b class="help-tabs-h">In this guide</b>' + pgs.map((g) => '<button type="button" data-page="' + g.dataset.page + '">' + esc(g.dataset.title) + '</button>').join("");
      nav.addEventListener("click", (e) => { const b = e.target.closest("button[data-page]"); if (b) { openPage(it, b.dataset.page); scrollTo(0, 0); } });
      const body = document.createElement("div"); body.className = "help-pages";
      pgs.forEach((g, k) => {
        const pn = document.createElement("div"); pn.className = "help-pn";
        const mk = (to, cls, label) => { const b = document.createElement("button"); b.type = "button"; b.className = "help-pn-" + cls; b.dataset.to = to.dataset.page; b.textContent = label + to.dataset.title + (cls === "next" ? " \u2192" : ""); return b; };
        if (pgs[k - 1]) pn.appendChild(mk(pgs[k - 1], "prev", "\u2190 ")); else pn.appendChild(document.createElement("span"));
        if (pgs[k + 1]) pn.appendChild(mk(pgs[k + 1], "next", "Next: "));
        g.appendChild(pn);
        body.appendChild(g);
      });
      body.addEventListener("click", (e) => { const b = e.target.closest(".help-pn button"); if (b) { openPage(it, b.dataset.to); scrollTo(0, 0); } });
      wrap.append(nav, body); inner.appendChild(wrap);
    }
    openPage(it, first || pgs[0].dataset.page);
  }
  function openPage(it, name) {
    const g = [...it.querySelectorAll(".help-page")];
    if (!g.some((x) => x.dataset.page === name)) name = g[0] && g[0].dataset.page;
    g.forEach((x) => x.classList.toggle("cur", x.dataset.page === name));
    it.querySelectorAll(".help-tabs .help-tabs-sub").forEach((x) => x.remove());
    it.querySelectorAll(".help-tabs button[data-page]").forEach((btn) => {
      const on = btn.dataset.page === name;
      btn.toggleAttribute("aria-current", on);
      if (!on) return;
      // a long page lists its own headings under its name: a click goes to that heading
      const heads = [...it.querySelectorAll('.help-page[data-page="' + name + '"] > .help-h3')];
      if (heads.length < 3) return;
      const sub = document.createElement("div"); sub.className = "help-tabs-sub";
      heads.forEach((h) => {
        const x = document.createElement("button"); x.type = "button"; x.textContent = h.textContent.trim();
        x.addEventListener("click", () => h.scrollIntoView({ behavior: "smooth", block: "start" }));
        sub.appendChild(x);
      });
      btn.after(sub);
    });
  }
  window.helpPage = (id, page) => { window.haccJump(id); const it = document.getElementById(id); if (it) openPage(it, page); };
  const searching = () => !!(q && q.value.trim().split(/\s+/).some((w) => w.length > 1));
  // "In this section": the section's own headings, beside its text on wide screens (help.css shows it from 1400 px of
  // section width), the one being read marked; a click goes to that heading. Built for sections with 3+ headings.
  const insec = document.createElement("nav"); insec.className = "help-insec"; insec.setAttribute("aria-label", "In this section");
  let insecHeads = [];
  function inSection(it) {
    insec.remove(); insecHeads = [...it.querySelectorAll(".help-acc-inner > .help-h3")];
    if (insecHeads.length < 3) return;
    insec.innerHTML = '<b class="help-insec-h">In this section</b>';
    insecHeads.forEach((h, i) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = h.textContent.trim();
      b.addEventListener("click", () => { lockUntil = 0; h.scrollIntoView({ behavior: "smooth", block: "start" }); markHead(i); });
      insec.appendChild(b);
    });
    it.querySelector(".help-acc-inner").prepend(insec);
    markHead(0); requestAnimationFrame(placeInsec);
  }
  function markHead(i) { [...insec.querySelectorAll("button")].forEach((b, k) => b.toggleAttribute("aria-current", k === i)); }
  // the section clips its content (rounded corners), so the list is placed by hand: beside the text at the section's
  // right edge, from the section's top, kept in view while it scrolls, never past its end
  function placeInsec() {
    if (!insec.isConnected || !insec.getClientRects().length) return;
    const inner = insec.parentElement.getBoundingClientRect(), css = getComputedStyle(document.documentElement);
    const under = (parseFloat(css.getPropertyValue("--tb-h")) || 60) + (parseFloat(css.getPropertyValue("--help-sticky-h")) || 60) + 16;
    const h = insec.offsetHeight, top = Math.min(Math.max(under, inner.top + 18), inner.bottom - h - 18);
    insec.style.left = Math.round(inner.right - insec.offsetWidth - 24) + "px";
    insec.style.top = Math.round(top) + "px";
    insec.style.visibility = inner.bottom - 18 < under + 40 || inner.top > innerHeight - 60 ? "hidden" : "";
  }
  addEventListener("resize", placeInsec);
  addEventListener("scroll", () => {
    if (!insecHeads.length || !insec.isConnected) return;
    placeInsec();
    const line = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--help-sticky-h")) || 60) + 120;
    let k = 0; insecHeads.forEach((h, i) => { if (h.getBoundingClientRect().top <= line) k = i; });
    markHead(k);
  }, { passive: true });
  // the FAQ: topics that show only their questions (every question stays, search finds them all)
  const faq = document.getElementById("hacc-faq");
  if (faq) {
    const NAMES = { general: "General", studio: "Script Studio", converters: "Converters", recording: "Recording", security: "Sign-in and security", results: "Results" };
    const its = [...faq.querySelectorAll(".help-faq-item[data-topic]")], count = (t) => its.filter((x) => x.dataset.topic === t).length;
    const topicsBar = document.createElement("div"); topicsBar.className = "help-faq-topics"; topicsBar.setAttribute("role", "group"); topicsBar.setAttribute("aria-label", "Questions about");
    topicsBar.innerHTML = [["", "All", its.length]].concat(Object.keys(NAMES).filter(count).map((t) => [t, NAMES[t], count(t)]))
      .map(([t, n, c]) => '<button type="button" data-topic="' + t + '" aria-pressed="' + (t === "") + '">' + n + " <span>" + c + "</span></button>").join("");
    const first = faq.querySelector(".help-faq-item");
    if (first) first.before(topicsBar);
    topicsBar.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-topic]"); if (!b) return;
      const t = b.dataset.topic;
      topicsBar.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      its.forEach((x) => x.toggleAttribute("data-off", !!t && x.dataset.topic !== t));
    });
  }
  // a header click on the open section does nothing (it is a page, not a fold); on another section it opens it
  const origToggle = window.haccToggle;
  if (typeof origToggle === "function") {
    window.haccToggle = function (id) {
      if (searching()) return origToggle.apply(this, arguments);
      if (id !== current) show(id);
    };
  }
  // every time Help is opened, the current section is shown (a jump that follows replaces it)
  let wasShown = help.style.display !== "none";
  const onOpen = () => {
    const shown = help.style.display !== "none";
    if (shown && !wasShown && !searching()) showHome();
    wasShown = shown;
  };
  if ("MutationObserver" in window) new MutationObserver(onOpen).observe(help, { attributes: true, attributeFilter: ["style"] });
  buildMap();
  show(current, true);
  showHome();
  spy();

  // ── the search bar: its height feeds the jump offset; a line under it once it sticks ──
  const bar = $(".help-search-bar"), root = document.documentElement;
  if (bar) {
    const measure = () => { if (bar.offsetHeight) root.style.setProperty("--help-sticky-h", bar.offsetHeight + "px"); };
    if ("ResizeObserver" in window) new ResizeObserver(measure).observe(bar);
    measure();
    const onScroll = () => {
      const tb = parseFloat(getComputedStyle(bar).top) || 0;
      bar.classList.toggle("stuck", scrollY > 0 && bar.getBoundingClientRect().top <= tb + 0.5);
    };
    addEventListener("scroll", onScroll, { passive: true }); onScroll();
  }

  // ── open / closed state for screen readers (the inline functions only toggle classes) ──
  function syncExpanded() {
    items.forEach((i) => { const h = $(".help-acc-hdr", i); if (h) h.setAttribute("aria-expanded", String(i.classList.contains("open"))); });
    $$(".help-faq-item").forEach((f) => { const b = $(".help-faq-btn", f); if (b) b.setAttribute("aria-expanded", String(f.classList.contains("open"))); });
  }
  if ("MutationObserver" in window) new MutationObserver(syncExpanded).observe(help, { subtree: true, attributes: true, attributeFilter: ["class"] });
  syncExpanded();

  // Escape closes the "On this page" menu (inline code) — give focus back to its button
  const tocBtn = document.getElementById("htoc-btn"), tocPanel = document.getElementById("htoc-panel");
  // the menu opens under its button but always inside the window (the bar can wrap the button to the right)
  const origToc = window.hTocToggle;
  if (typeof origToc === "function" && tocPanel) {
    window.hTocToggle = function () {
      const r = origToc.apply(this, arguments);
      tocPanel.style.left = ""; tocPanel.style.maxHeight = "";
      if (tocPanel.classList.contains("open")) {
        const p = tocPanel.getBoundingClientRect(), over = p.right - (document.documentElement.clientWidth - 16);
        if (over > 0 && !matchMedia("(max-width: 600px)").matches) tocPanel.style.left = Math.min(0, -over) + "px";
        // short windows: the list scrolls inside the panel instead of running past the bottom
        tocPanel.style.maxHeight = Math.max(160, innerHeight - tocPanel.getBoundingClientRect().top - 16) + "px";
      }
      return r;
    };
  }
  // Tab / Shift+Tab moving out of the menu (or off its button) closes it
  const tocOut = (e) => {
    const to = e.relatedTarget;
    if (to && !tocPanel.contains(to) && to !== tocBtn && tocPanel.classList.contains("open") && typeof window.hTocClose === "function") window.hTocClose();
  };
  if (tocPanel) { tocPanel.addEventListener("focusout", tocOut); if (tocBtn) tocBtn.addEventListener("focusout", tocOut); }

  // wide tables on small screens: the scroll box takes keyboard focus only while it actually scrolls
  if ("ResizeObserver" in window) $$(".help-table-wrap").forEach((w) => new ResizeObserver(() => {
    if (!w.clientWidth) return;
    if (w.scrollWidth > w.clientWidth + 1) { w.tabIndex = 0; w.setAttribute("role", "region"); w.setAttribute("aria-label", "Table — scroll sideways to see all columns"); }
    else { w.removeAttribute("tabindex"); w.removeAttribute("role"); w.removeAttribute("aria-label"); }
  }).observe(w));
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && tocPanel && tocPanel.classList.contains("open") && tocBtn) setTimeout(() => tocBtn.focus(), 0);
  }, true);

  // the Quick Start paths: a button opens the tool
  $$(".help-path-go").forEach((b) => b.addEventListener("click", () => { if (window.PerfxShell) window.PerfxShell.go(b.dataset.goTool); }));

  // ── Expand all / Collapse all ──
  const exp = $("#help-expand-all"), col = $("#help-collapse-all");
  if (exp) exp.addEventListener("click", () => items.forEach((i) => { if (!i.hidden) i.classList.add("open"); }));
  if (col) col.addEventListener("click", () => items.forEach((i) => i.classList.remove("open")));

  // ── search ──
  const q = $("#help-q"), count = $("#help-q-count"), none = $("#help-noresult");
  let saved = null, savedFaq = null, savedY = 0, timer = null;
  function unmark() {
    $$("mark.help-hl").forEach((m) => { const t = document.createTextNode(m.textContent); m.replaceWith(t); });
    items.forEach((i) => i.normalize());
  }
  function mark(root, words) {
    const re = new RegExp("(" + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi");
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeValue.trim() && !n.parentElement.closest("script, style, mark, svg") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((n) => {
      if (!re.test(n.nodeValue)) return; re.lastIndex = 0;
      const frag = document.createDocumentFragment(); let last = 0, m;
      while ((m = re.exec(n.nodeValue))) {
        frag.append(n.nodeValue.slice(last, m.index));
        const mk = document.createElement("mark"); mk.className = "help-hl"; mk.textContent = m[0]; frag.append(mk);
        last = re.lastIndex;
      }
      frag.append(n.nodeValue.slice(last)); n.replaceWith(frag);
    });
  }
  function run() {
    const words = q.value.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    // no open / close animation while the results change, so every scroll below lands on the final layout
    help.classList.add("help-instant"); clearTimeout(run.t); run.t = setTimeout(() => help.classList.remove("help-instant"), 400);
    unmark();
    help.classList.toggle("help-searching", words.length > 0);
    if (!words.length) {
      items.forEach((i) => { i.hidden = false; });
      $$(".help-faq-item").forEach((f) => { f.hidden = false; });
      $$(".help-group-h").forEach((h) => { h.hidden = false; });
      if (saved) {   // back to how the page was before the search
        items.forEach((i) => i.classList.toggle("open", saved.has(i.id)));
        $$(".help-faq-item").forEach((f, k) => f.classList.toggle("open", savedFaq.has(k)));
        saved = savedFaq = null;
      }
      if (atHome) showHome(); else if (current) show(current);   // back to the home, or the section that was being read
      requestAnimationFrame(spy);
      $$all(".help-side-link, #htoc-panel .htoc-link").forEach((b) => b.classList.remove("dim"));
      count.textContent = ""; none.hidden = true;
      return;
    }
    if (!saved) {
      saved = new Set(items.filter((i) => i.classList.contains("open")).map((i) => i.id));
      savedFaq = new Set($$(".help-faq-item").map((f, k) => (f.classList.contains("open") ? k : -1)).filter((k) => k >= 0));
      savedY = scrollY;
    }
    let n = 0;
    items.forEach((i) => {
      const hit = words.every((w) => i.textContent.toLowerCase().includes(w));
      i.hidden = !hit; i.classList.toggle("open", hit);
      if (hit) {
        n++;
        // FAQ: show only the questions that match, opened
        const faqs = $$(".help-faq-item", i);
        if (faqs.length) faqs.forEach((f) => { const h = words.every((w) => f.textContent.toLowerCase().includes(w)); f.hidden = !h && faqs.some((x) => words.every((w) => x.textContent.toLowerCase().includes(w))); f.classList.toggle("open", h); });
        mark(i, words);
      }
      const link = side && side.querySelector(`[data-id="${i.id}"]`);
      if (link) link.classList.toggle("dim", !hit);
      const tl = document.querySelector(`#htoc-panel .htoc-link[onclick*="'${i.id}'"]`);
      if (tl) tl.classList.toggle("dim", !hit);
    });
    count.textContent = n ? `${n} section${n === 1 ? "" : "s"}` : "";
    none.hidden = n > 0;
    // a group heading shows only while one of its sections does
    $$(".help-group-h").forEach((h) => {
      let any = false;
      for (let el = h.nextElementSibling; el && !el.matches(".help-group-h"); el = el.nextElementSibling) if (el.matches(".help-acc-item") && !el.hidden) any = true;
      h.hidden = !any;
    });
    // show the results from the first one, wherever the page was scrolled to
    const first = items.find((i) => !i.hidden);
    if (first) {
      const barEl = $(".help-search-bar"), top = first.getBoundingClientRect().top, line = barEl ? barEl.getBoundingClientRect().bottom : 0;
      if (top < line || top > innerHeight * 0.6) first.scrollIntoView({ block: "start" });
    }
    requestAnimationFrame(spy);
  }
  if (q) {
    q.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 140); });
    q.addEventListener("keydown", (e) => { if (e.key === "Escape" && q.value) { e.stopPropagation(); q.value = ""; run(); } });
  }
  // a narrow search box: a short placeholder that fits
  if (q && q.dataset.short && "ResizeObserver" in window) {
    const long = q.placeholder;
    new ResizeObserver(() => { if (q.clientWidth) q.placeholder = q.clientWidth < 400 ? q.dataset.short : long; }).observe(q);
  }
  const clr = $("#help-q-clear");
  if (clr) clr.addEventListener("click", () => { q.value = ""; run(); q.focus(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (help.style.display === "none" || e.target.closest("input, textarea, select, [contenteditable]")) return;
    e.preventDefault(); q.focus();
  });
})();
