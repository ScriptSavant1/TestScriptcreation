/* Workload Modeller in four steps, as in Script Studio: The test · Scripts · Load generators · Result — one task per
   screen. The sections, their fields and their code are unchanged (app.js, page.js); this file only chooses which
   section is shown, draws the plan in one line in the title row and the step counts, the start (no scripts yet), the
   More menu of the scripts toolbar and its pop-ups. Loaded last. window.WM = { step(n), current() } (tests, hand-offs). */
"use strict";
(function () {
  const body = document.body;
  let step = 0;   // 0 = the start
  // real scripts: the page begins with one untouched sample script (app.js) — the start is shown until there is another
  const real = () => state.groups.filter((g) => !g.sample).length;
  const NEXT = { 1: "Next: Scripts", 2: "Next: Load generators", 3: "Next: Result" };

  function setStep(n, focus) {
    step = n;
    body.classList.add("wm-stepped");
    [0, 1, 2, 3, 4].forEach((k) => body.classList.toggle("wm-step-" + k, k === n));
    $("#wm-start").hidden = n !== 0; $("#wm-steps").hidden = n === 0; $("#wm-sum").hidden = n === 0;
    document.querySelectorAll("#wm-steps [data-step]").forEach((b) => { if (+b.dataset.step === n) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
    $("#st-back").hidden = n <= 1; $("#st-next").hidden = !NEXT[n]; $("#st-next-t").textContent = NEXT[n] || "";
    closeMenu();
    if (n) window.scrollTo({ top: 0 });
    if (n === 2 && typeof tvWidth === "function") tvWidth();
    if (n === 4 && typeof setupWidth === "function") setupWidth();
    if (focus) { const b = $(`#wm-steps [data-step="${n}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  // the plan in one line, and the counts on the steps (after every calculation)
  const chip = (cls, t) => `<span class="wm-state ${cls}">${esc(t)}</span>`;
  function stepsUi(r) {
    if (!r) return;
    const n = real(), needs = r.groups.filter((g) => g.status === "needs-input").length;
    if (step === 0 && n) setStep(1);   // scripts added on the start: The test first, then Next: Scripts
    const rc = $("#rail-c"), status = rc ? chip(rc.classList.contains("bad") ? "bad" : rc.classList.contains("warn") ? "warn" : "ok", rc.textContent) : "";
    const fig = (v, l, opt) => `<span class="wm-fig${opt ? " wm-opt" : ""}"><b>${v}</b><small>${l}</small></span>`;
    $("#wm-sum").innerHTML = '<i aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/></svg></i>' +
      (r.ready ? fig(fmt(r.peakVusers), "Vusers") + fig(fmt(r.totals.tps, r.totals.tps < 100 ? 1 : 0), "TPS at full load") + fig(r.lgTotal == null ? "?" : fmt(r.lgTotal), "load generators", true) + fig(E.hms(r.duration), "test length", true)
        : `<span class="wm-none">${n ? "The plan appears when every script has what it needs" : "Add your scripts to see the plan"}</span>`) + status;
    $("#wm-sum").setAttribute("aria-label", "The plan: " + $("#wm-sum").textContent.replace(/\s+/g, " ").trim() + " — open Result");
    $("#st-n2").textContent = n ? (needs ? `${n} · ${needs} to fill in` : String(n)) : "";
    $("#st-n2").className = "wm-cnt" + (needs ? " warn" : "");
    $("#st-n3").textContent = r.ready && r.lgTotal != null ? String(r.lgTotal) : "";
    $("#st-n4").textContent = r.ready ? "" : "not ready";
    $("#btn-common").hidden = state.groups.length < 2;
    needDraw(r);
  }
  // every calculation ends here too (calc is app.js's; the wrapper keeps its own work unchanged)
  const calc0 = calc;
  // eslint-disable-next-line no-global-assign
  calc = function () { const out = calc0.apply(this, arguments); stepsUi(last); return out; };

  // the machines this plan needs, beside the pools (step 3) — the same as Details › Load generators
  function needDraw(r) {
    const el = $("#lg-need-b"); if (!el) return;
    if (!r.ready || !r.machines || !r.machines.length) { el.innerHTML = `<p class="wm-muted">${r.ready ? "No load generator needed yet." : "The machines show here when the plan is complete — see Result."}</p>`; return; }
    const pct = (f) => Math.round(f * TEAM.limitPct);
    el.innerHTML = `<p class="wm-muted">${r.lgTotal} machine${r.lgTotal === 1 ? "" : "s"} · each kept under ${TEAM.limitPct}% CPU and memory</p><div class="wm-need-l">` + r.machines.map((m) =>
      `<div class="wm-need-m"><b>${esc(m.name)}</b><span>${m.items.length ? m.items.map((x) => `${esc(x.name)} ${fmt(x.vusers)}`).join(" · ") : "given Vusers when the test runs"}</span>` +
      `<small>CPU ${pct(m.cpu)}% · memory ${pct(m.mem)}%<span class="wm-need-bar" aria-hidden="true"><i style="width:${Math.min(100, Math.round(m.cpu * 100))}%"></i></span></small></div>`).join("") + "</div>";
  }

  // steps, Back / Next, the plan in one line (opens Result)
  $("#wm-steps").addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (b) setStep(+b.dataset.step); });
  $("#st-back").addEventListener("click", () => setStep(Math.max(1, step - 1), true));
  $("#st-next").addEventListener("click", () => setStep(Math.min(4, step + 1), true));
  $("#wm-sum").addEventListener("click", () => setStep(4, true));

  // the start: drop or choose scripts, an example, or the test first
  const pick = () => $("#in-fill").click(), sd = $("#start-drop"), st = $("#wm-start");
  sd.addEventListener("click", pick);
  sd.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  st.addEventListener("dragover", (e) => { e.preventDefault(); sd.classList.add("drop-over"); });
  st.addEventListener("dragleave", (e) => { if (!st.contains(e.relatedTarget)) sd.classList.remove("drop-over"); });
  st.addEventListener("drop", (e) => { e.preventDefault(); sd.classList.remove("drop-over"); fill(e.dataTransfer.files); });
  $("#start-example").addEventListener("click", () => $("#btn-example").click());
  $("#start-test").addEventListener("click", () => setStep(1, true));
  // Start over: back to the start (page.js clears; this runs after it)
  $("#btn-reset-all").addEventListener("click", () => setStep(0));

  // More: a menu of the scripts toolbar
  const menu = $("#wm-more"), more = $("#btn-more");
  function closeMenu() { if (!menu.hidden) { menu.hidden = true; more.setAttribute("aria-expanded", "false"); } }
  more.addEventListener("click", () => { const open = menu.hidden; menu.hidden = !open; more.setAttribute("aria-expanded", String(open)); if (open) { const f = menu.querySelector("button:not([hidden])"); if (f) f.focus(); } });
  menu.addEventListener("click", (e) => { if (e.target.closest("button")) closeMenu(); });
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("button")].filter((b) => !b.hidden), i = items.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); closeMenu(); more.focus(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]; if (n) n.focus(); }
  });
  $("#btn-add-m").addEventListener("click", () => $("#btn-add").click());

  // the pop-ups of the toolbar: Defaults for every script, What each box means (Overwrite and Paste keep page.js's own)
  let opener = null;
  function popOpen(id, from) {
    const p = $(id); opener = from || null; p.hidden = false;
    const f = p.querySelector("input, select, textarea, summary, button"); if (f) f.focus({ preventScroll: true });
  }
  function popClose(p) { if (!p || p.hidden) return; p.hidden = true; if (opener && opener.offsetParent) opener.focus({ preventScroll: true }); else more.focus({ preventScroll: true }); opener = null; }
  $("#btn-common").addEventListener("click", () => popOpen("#common-pop", more));
  $("#btn-notes").addEventListener("click", () => { $("#script-notes").open = true; popOpen("#notes-pop", more); });
  document.querySelectorAll("#common-pop, #notes-pop").forEach((p) => {
    p.addEventListener("click", (e) => { if (e.target.closest("[data-popclose]")) popClose(p); });
    p.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); popClose(p); } });
  });
  // a press outside closes the menu and any of these pop-ups (Overwrite / Paste through their own Close)
  document.addEventListener("pointerdown", (e) => {
    if (!menu.hidden && !e.target.closest(".wm-menuwrap")) closeMenu();
    const open = [...document.querySelectorAll(".wm-popup:not([hidden])")];
    open.forEach((p) => {
      if (p.contains(e.target) || e.target.closest(".wm-menuwrap") || e.target.closest("#toast")) return;
      if (p.id === "bulk") $("#b-x").click(); else if (p.id === "paste") $("#p-x").click(); else popClose(p);
    });
  });

  // a hand-off from another tool (Plan the load) or a file: Scripts
  const add0 = window.WorkloadModeller && window.WorkloadModeller.addScripts;
  // from the start: The test (as a drop there); while working: Scripts, where the new scripts are
  if (add0) window.WorkloadModeller.addScripts = (files) => { const from = step, p = add0(files); Promise.resolve(p).then(() => { if (real()) setStep(from === 0 ? 1 : 2); }); return p; };

  // one screen per step: no columns to hide, no sections to fold
  // the columns' folded state (remembered, or set by old code) never applies in steps
  body.classList.add("wm-stepped");
  if (typeof setLayout === "function") { const setLayout0 = setLayout; let inside = false; setLayout = (mode, focusEl) => { if (inside) return; inside = true; try { setLayout0("", focusEl, false); } finally { inside = false; } }; setLayout(""); }
  // a section alone on its step is never folded (Result, Checks, Details and Fine tuning keep the fold the user left)
  document.querySelectorAll('[data-fold="test"], [data-fold="scripts"], [data-fold="lg"]').forEach((sec) => { if (sec.classList.contains("is-folded")) foldSection(sec, false); });

  // the step bar sits under the title row, whatever its height (it wraps on a narrow window)
  const top = $(".wm-top"), topH = () => document.documentElement.style.setProperty("--wm-top-h", Math.round(top.getBoundingClientRect().height) + "px");
  if (typeof ResizeObserver === "function") new ResizeObserver(topH).observe(top); topH();

  window.WM = { step: (n) => setStep(n), current: () => step };
  setStep(real() ? 2 : 0);
  stepsUi(last);
})();
