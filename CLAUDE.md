# PerfX Studio (formerly Bruno DevWeb Converter) — CLAUDE.md
Read this first. Keep it up to date when files or rules change.

## Standing Rules (read once, apply always)

Also read and follow `DEVELOPMENT-RULES.md`, every session: impact analysis before non-trivial changes, unit tests for new or changed functions, which documents to update, secrets and generic wording, and the definition of done. It applies in addition to everything below.

## Session Startup Protocol (MANDATORY)
1. Read `memory/state.md` → current feature status
2. Read `BUGS.md` (repo root) → active bugs
3. Proceed with task
4. At end of session → update state.md, BUGS.md, any affected Docs/

## What This Tool Does
Converts HAR recordings, Bruno/Postman collections, and JMX files into:
- **DevWeb scripts** (JavaScript, LoadRunner Enterprise)
- **VuGen Web HTTP/HTML scripts** (C code, LoadRunner Professional)
- **VuGen Script Studio** — browser-based HAR analyzer at `/converter/studio`
  - Correlation Advisor (auto-detect + manual correlation)
  - Parameterization engine
  - Code generation for both protocols

## Critical File Map

### Server log
`src/lib/appLog.js` — started first by `app.js` (IIS): copies every console line to `logs/perfx-YYYY-MM-DD.log` with a synchronous write, plus start, exit and crashes (`uncaughtExceptionMonitor`); keeps 14 days; `PERFX_LOG_DIR` overrides the folder. `server.js` logs every 5xx response, never the query string. `web.config` is deployment-sensitive: do not change it.

### VuGen Script Studio (primary feature, most active)
| File | Size | Purpose |
|------|------|---------|
| `src/web/public/VuGen-Script-Studio.html` | HTML | All HTML/modals for Studio |
| `src/web/public/shared/vugen-codegen.js` | JS | Shared VuGen codegen (UMD, works browser+Node) — loaded first. Also the `lre_` C helpers for JWT / DPoP / PKCE (`LRE_HELPERS_C`, `lreDpopCall`, `lreJwtCall`, `lreClaimsCalls`, `lrePkceCall`; not yet used by a generator — design `Docs/redesign/lre-helpers-design.md`, proof `tests/unit/lreHelpersC.test.js`) |
| `src/analyzers/javaJwtClaims.js` | Claims of a JWT built by a Groovy / Java script (JMeter JSR223): Nimbus, Auth0, JJWT, a claims map → the claim map (`iss`, `sub`, `aud` / `_audTemplate`, `scope`, `extraClaims`, `literalClaims`, `kid`, `typ`, `expOffset`, `secret`, `output`, `exactClaims`); used by `customScriptParser.extractJwtClaimMap` only when its older steps found no claim; `tests/unit/javaJwtClaims.test.js` |
| `src/web/public/shared/request-filter.js` | JS | One rule set for which recorded requests go into the script (UMD `RequestFilter`): `TYPES` (8 type buttons), `typeKey`, `leftOut` (reason: report, websocket, nonhttp, prefetch, domain, options, ads, type), `prefetchDuplicates`. Used by the HAR reading engine (`recorder-core.js`), Studio `applyFilters` and the HAR Explorer (page + worker) — BUG-142; `tests/unit/requestFilter.test.js` |
| `src/web/public/shared/page-resources.js` | JS | Groups static resources under their page step (VuGen EXTRARES / DevWeb resources[]) (UMD) |
| `src/web/public/VuGen-Script-Studio-constants.js` | JS | Shared constants |
| `src/web/public/VuGen-Script-Studio-correlation.js` | JS | Correlation state management; `detectMarkers()` also runs `repairOrphanEnds()` (END bookmark without START → START inserted, the Recorder's rule — BUG-113) |
| `src/web/public/studio-codegen.js` | JS (large) | Shared codegen helpers (DevWeb + VuGen body substitution) |
| `src/web/public/studio-advisor.js` | JS | Correlation Advisor detection engine |
| `src/web/public/studio-ui.js` | JS (large) | Advisor UI, modals, card rendering |
| `src/web/public/studio-app.js` | JS | **Live orchestrator** — app logic + DevWeb/VuGen C codegen wiring |
| `src/web/public/analytics-device.js` | JS | Client-side fingerprint tracking (deferred load) |
| `src/web/public/VuGen-Script-Studio.css` | CSS | All styles |

**Phase history:** `VuGen-Script-Studio-app.js` was the Phase 3c monolithic file
(~5200 lines). In Phase 4B it was split into `studio-app.js` (orchestrator),
`studio-codegen.js` (codegen), and `studio-ui.js` (UI). The HTML was updated to
load the split files. The monolithic file is **DELETED**.
Do NOT recreate it — all its functions exist in the three split files above.

### Portal shell (sidebar + Home) — redesign in progress
| File | Purpose |
|------|---------|
| `src/web/views/partials/shell.ejs` | Collapsible sidebar + top bar markup (included by index.ejs with the icon map `I`) |
| `src/web/views/partials/home.ejs` | Home v7 (simple) — the question "What would you like to do?" in a soft band, four task cards `.hm-card` (Create a script → Script Studio + "Look inside a HAR file first" → HAR Explorer; Convert a file → Postman / Bruno, JMeter; Plan the load; Analyse results), the developer tools as one line of chips `.hm-dev` (only while on), a footer line (privacy note, Quick start / Documentation / FAQ). Every tool is one click from Home; the explanations live in Help (clients found the older Homes heavy). Proof: `regression-tests/tools/portal/walk.js` (Home section), `audit/review.js --only=home` |
| `src/web/public/portal/shell.js` | Page switching WITHOUT touching the address bar (always …/converter/; old #/x links open once and are cleaned), wraps switchPortalTab / openConverterTab / switchTab, collapse (button `.sb-collapse` at the top in `.sb-top`, beside the brand; localStorage `perfx-sidebar`), drawer, rail tooltips, CDP Recorder probe (`window.PerfxRecorder`, event `perfx:recorder`) |
| `src/web/public/portal/home.js` | Home buttons (`data-go`, `data-help`, `data-scroll`), PORTAL_CONFIG flags (`data-tab`) — nothing else |
| `src/web/public/portal/{shell,home}.css` | Styles; tool colours `--c-convert/-jmeter/-record/-studio/-results/-help` |
| `src/web/public/portal/palette.js` | Quick search (Ctrl+K / ⌘K, top-bar Search): tools, Help sections + text, FAQ questions, actions (incl. "Start recording" → Script Studio, `SS.view("home")` + `PerfxRecordLive.open()` in its iframe; a title equal to the typed words ranks first); read from the page; also hooks Ctrl+K inside the tool iframes |
| `src/web/public/portal/drop-anywhere.js` | `PerfxDrop.attach({ when, label, route })` — a page-wide drop hands files to the page's own file inputs (used by converter-app.js, studio-page.js); drops on a box that handles them itself are left alone |
| `src/web/public/portal/plan-load.js` | `PerfxPlanLoad.available(win)` / `send(files, win)`: Plan the load in Workload Modeller — opens the portal page `workload` and calls its `window.WorkloadModeller.addScripts(files)`; used by the converters (`converter-app.js`) and Script Studio (`studio-page.js` `planLoad`: `dlZip(fmt, { collect })` — the ZIP built, not downloaded; buttons `#ss-wm`, `#ss-done-wm`, shown only inside the portal) |
| `src/web/public/portal/track.js` | `PerfxTrack.send({...})` — usage ping of the browser tools (Script Studio for recordings made with Start recording, HAR Explorer, Results Analyser) to …/analytics/track; Script Studio pings from studio-app.js |

Usage statistics: tools `recorder`, `explorer`, `studio`, `converter`, `jmx`, `workload`, `analyser` (each list: server.js BROWSER_TOOLS, analytics/reports.js, exporters/{xlsx,docx}.js, views/admin.ejs). Machine = reverse DNS of `req.ip`, else the IP (anonymous IIS authentication — no user names).
Remembered options (localStorage): `perfx-cv-prefs` (converter-app.js), `perfx-studio-fmt` (studio-page.js), `perfx-dev-fmt` (developer-tools/web/page.js) — restored through the pages' own setters.
Rule: the old switchers in index.ejs stay the source of truth; the shell only wraps them. Tool panels (Converter, Studio, Analyser, Help) are redesigned one at a time — keep every piece of Help text.

### Script Studio load order
`src/web/public/Studio.html` (the live page, see below) and the classic `VuGen-Script-Studio.html` (reference for the parity tests) load the Studio scripts in this order:
1. `shared/vugen-codegen.js`
2. `shared/request-filter.js` (also loaded by the HAR Explorer — which requests go into the script, BUG-142)
3. `VuGen-Script-Studio-constants.js`
4. `VuGen-Script-Studio-correlation.js`
5. `shared/page-resources.js` (attaches static resources to their page step, BUG-056)
6. `shared/host-params.js`
7. `studio-codegen.js`
8. `studio-advisor.js`
9. `studio-ui.js`
10. `studio-app.js` ← live orchestrator
11. `analytics-device.js` (deferred)

Then `Studio.html` loads its own page scripts: `portal/track.js`, `portal/drop-anywhere.js`, `portal/record-live.js`, `portal/studio-txn.js`,
`portal/plan-load.js`, `portal/studio-page.js`, `portal/studio-workspace.js`, `portal/studio-testdata.js`, `portal/studio-corr.js`, `portal/studio-editor.js`, `portal/studio-history.js`.

All share global state object `S` (defined in `studio-app.js`).

### Recording and the HAR reading engine (the Recorder tool is part of Script Studio — step 6 of Docs/redesign/plan.md)
| File | Purpose |
|------|---------|
| `src/web/public/portal/record-live.js`, `record-live.css` | "Start recording" (mounted by Script Studio at the end of `portal/studio-page.js`: card `#ss-rec`; saved file → `loadFile(file, 1 or 2)`, `SS.recordSecond` for the second recording; "Not set up yet?" → `onHow` opens the How to record guide): `PerfxRecordLive.mount({host, chips, isIdle, before, after, onSaved, onHow, subtitle})` draws the window (`#lv-dlg`) and the live view (`#rl-live`, classes `rl-*`), `PerfxRecordLive.open()`. Drives the CDP Recorder on localhost:8787 — `perfx-recorder:` link when it is not running (or older than 0.2.1), `POST /api/ask` (Allow on its toolbar) when it runs without this page — BUG-119, `POST /api/session`, polls `/api/status` + `/api/live`, transactions (one box: `fullName` numbers a typed name with `nextNum()` — after the highest number used, shown in `#lv-prefix`; optional planned steps `#lv-plan`, pref `plan`, an empty Enter starts the next; status `transactions` = the finished ones, `activeTransaction` = the running one), Stop → `/api/download` → `onSaved(new File(...))` (the dropped-file path). Prefs localStorage `perfx-rec-live`. `LATEST` = the CDP Recorder version the pages expect (keep equal to `cdp-recorder/recorder/src/version.ts`) |
| `src/web/public/portal/recorder-core.js` | The HAR reading engine's transactions and filters (detectMarkers, _recInjectPagerefMarkers, _makeRecMarker, classifyHarEntry, refresh, `applyFilters`, `recLeftOut(e, flags)` (reason code per request → `e.leftOut`), `recTypeKey(e)`, `recFilterFlags()`, `_repairOrphanEnds()`), with `VuGen-Recorder-state.js` (S, STATIC_CT, NOISY …) and `VuGen-Recorder-parsers.js` (processHAR). Used by the HAR Explorer (`portal/har-explorer-model.js`); Script Studio follows the same rules through `shared/request-filter.js` (`tests/unit/harExplorerModel.test.js`, `requestFilter.test.js`; on recordings `regression-tests/tools/audit/hx-parity.js`) |
| `src/web/public/shared/host-params.js` | Server parameters (UMD `HostParams`, loaded by both Studio pages and required by both converters): `plan(entries, scripted, renames, reserved)` → `{main, keys, map, list}` — every server of the scripted requests (+ non-cookie header values), main = first page load, names by role (`App_Server`, `Api_Server`, `Auth_Server`, `Static_Server`, known services `KNOWN`, else `<Org>_Server`; `defaultNames(keys, {paths})`); `validName`, `hostKey`. The generators read `S.hostParams` (set in `buildScripts`): VuGen `set_server` in vuser_init, DevWeb `const`, `_subHosts` (studio-codegen.js) substitutes `https://`, `https:\/\/` and `https%3A%2F%2F` forms — in URLs, headers, form values and bodies (BUG-146) (`tests/unit/hostParams.test.js`, `studioServerParams.test.js`) |

The Recorder page and its generators were removed (one generator: Studio's — `tests/unit/studioServerParams.test.js` holds what the Recorder's generator tests checked). `/recorder` and `/converter/recorder` redirect (301) to Studio;
the shell maps `record` → `studio`, `#/record` → `#/studio`, `#/help/recorder` → `#/help/studio`; `switchPortalTab('recorder')` opens Studio.
Usage statistics keep the key `recorder`: Studio pings it once per recording made with Start recording (`mode: "cdp"`); opening a recording pings `studio`.
The classic page `VuGen-Script-Studio.html` has no route (one address for the whole app); it stays on disk only as the
reference for the parity tests. The address bar must only ever show …/converter/.

### Help & guides (portal v3 redesign)
| File | Purpose |
|------|---------|
| `src/web/views/partials/help.ejs` | Help markup + its inline functions (haccToggle, haccJump, hTocToggle, hTocSetCur, hfaqToggle) — keep every word; 14 sections hacc-* |
| `src/web/public/portal/help.js` | Search ("/" shortcut), section list built into the portal sidebar (`#sb-help-nav` in shell.ejs; fold = click Help again, localStorage `perfx-help-nav`) + where-you-are by scroll position, sticky bar height → `--help-sticky-h`; reading mode: ONE section at a time (class `help-reader`, current section `.cur`, Previous / Next, last section in localStorage `perfx-help-section`), search lists all matches (`help-searching`); "In this section" (`.help-insec`, `inSection` / `placeInsec`: the section's `.help-h3` headings, 3+, placed by hand — the section clips — from 1400 px of section width); FAQ topics (`.help-faq-topics`, each `.help-faq-item[data-topic]` in help.ejs, `data-off` hides). Proof: `regression-tests/tools/portal/behave.js` (old portal vs new) + `walk.js` |
| `src/web/public/portal/help.css` | Styles, scoped to `body.has-shell #portal-help` |

Rule: `tests/unit/helpPageParity.test.js` must pass; check text parity with the Help capture
(`regression-tests/tools/help/capture.js` + `diff.js`, word-level diff against the previous Help).

### Converter page (Postman / Bruno and JMeter)
| File | Purpose |
|------|---------|
| `src/web/views/partials/converter.ejs` | The two panels (`#panel-bruno`, `#panel-jmx`), the file inputs (`#fi-col`, `#fi-env`, `#fi-bru-cert`, `#fi-jmx`, `#fi-csv`, `#fi-cert`, and Add files `#fi-all-pm`, `#fi-all-jmx` — kept outside what is redrawn) and the one window `#cx-dlg` |
| `src/web/public/portal/converter-app.js` | UMD `ConverterApp`: the whole page. Start = the shared top band (`bandHtml`, ds.css `.ds-band-panel`), one list of files `fileList(kind, inDlg)` (start page and the Files window): **Add files** = `#fi-all-pm` / `#fi-all-jmx` (a drop anywhere goes there too) → `addAll`: each file read for what is inside it (`readAs` → use + what it was read as, `t.info`), placed by `placeAdded` (one collection / environment / test plan, a second one → `t.files.off` with the reason; certificates ≤ 10, CSV ≤ 30), **Use as** menu `data-use` → `useAs`, remove `data-rmf` (ids `fid`); a kind not added yet keeps its row `.cx-slot` (`data-box` + Choose file on its own input → `addFiles`, as before); in the Files window the collection keeps Change; the form sent is unchanged (`t.files.off` never sent) + Convert (`#cx-go-pm` / `-jmx`); then one screen: title = script name (click to rename), Files, state (`.cx-state`), Undo / Redo, Plan the load, Download + Ready to download?; format · scripts · think time · Settings; Domains (`domainNames`, rename `.cx-ren`) / Requests · Values (`valueGroups`, folds `ui.vfold`) / Script (`codeRange` marks the request's lines by its transaction `tx`) · Request (`details`). Every choice (`t.c`: fmt mode tt ll wlm adv out name names varNames values) → `change` (Undo stack) → `later` → `convert(kind, true)`: the plain fields as ever (`plainFields`) + `choiceFields` + `update=1` (not counted as a use) + `replaces` (the ZIP token the server drops). `settle` takes back what the server refused. `zip(kind)` reads the single-use link once and keeps the File (Download, Plan the load); makes it again when it ran out. A failed update: status `bad`, last script and choices stay. Each tool has its own state `T.pm` / `T.jmx`. `drawWs` redraws only the parts whose HTML changed, `drawCode` keeps the coloured code (420 requests: 5 ms). Prefs: localStorage `perfx-cv-prefs` (the old keys), layout `perfx-cv-ui`. Pure helpers: `tests/unit/converterApp.test.js` |
| `src/web/public/portal/converter.css` | `cx-*`; container `cx` (the page's own width): three columns, below 1000 px Domains above Requests, below 760 px one column; low windows (`max-height: 760px`) tighter |
| `src/core/scriptSettings.js` | Script settings from the page: `settingsOptions(body)` (server.js — `scriptName` made safe, `serverNames` valid names only; none → no option), `applyScriptName(collection, name)` (both converters, right after parsing — every generator reads `collection.info.name`; JMeter also `metadata.name` for the workbook), `applyVarNames({requests, collection, environmentVars, threadGroupVars, taken}, names)` (a domain's variable under the name chosen on the page: everywhere it is sent, in the scripts that read it, where its value is; after `applyValues`, so both are kept under the names in the file; never one a script sets, a CSV column, a name in use — `tests/unit/converterVarNames.test.js`), `applyServerNames(hostVarMap, names, extra)` (both generators' `buildHostVarMap`, after the defaults; a name that cannot be used keeps the default; swaps allowed), `noteGenerated` (server names, correlations, each request's transaction, values the script makes, for the page), `safeZipName` (the download's name when a script name is given, else `loadrunner_script.zip`), `readValues` / `applyValues(collection, environmentVars, values)` (both converters, right after the environment is read: the collection's / test plan's own variable when it has one, else the environment; none → unchanged). `tests/unit/scriptSettings.test.js` |
| `src/core/requestSelection.js` | The requests left out on the page: `leaveOutOption(field)` (server.js — no option when none, so the answer is unchanged), `readLeaveOut`, `keepSelected(list, leaveOut)` (by number, 1-based in parser order; all out → error `nothing_selected`, 400). Both converters call it right after `parser.parse()`; JMeter multi filters each thread group by the kept objects. `tests/unit/requestSelection.test.js` |
| `src/web/convertPreview.js` | Server side: `buildPreview({kind, requests, leftOut, collection, environmentVars, files, outputDir, servers, correlations, given, made, renamed, tx})` → requests (`out`, `sets`, `uses`, `hostVars`, `tx`, `details` = headers, body / form, scripts, auth — secrets written out are hidden, size-limited), hosts (`param` = the script's own parameter, `vars` = the variables of its address), files, variables (`orig` = the name in the file of a renamed one; sources set / environment / collection / data / builtin / empty / missing). `publicAnalysis` / `publicScripts` keep server folders out of the answers. `safePreview` never throws. The converter harness must start after the server answers |

Rule: `tests/unit/converterPageParity.test.js` must pass; `regression-tests/tools/converter/walk.js` (every control, as a user) and the golden
harness `harness.js` + `compare.js` (the form fields sent, the answers, every ZIP) before and after a change. /convert is limited to 600 per 5 min per
address; the harness sends a different `X-Forwarded-For` per run.

### Script Studio page (one workspace, redesign step 2 — plan: Docs/redesign/plan.md) — served at /studio
| File | Purpose |
|------|---------|
| `src/web/public/Studio.html` | Start screen (`#ph-upload`: the shared band `#ss-band`, two cards `.ss-big` — Record in a browser, Open a recording (the whole card is `#dz1`) —, links that open the dialogs `#ss-how` and `#ss-guide` (the Recorder page's guide, both ways and the bookmarks, tab pref `method`)) and workspace (`#ph-res`): title row `#ss-filebar` (name = title `#ss-name-btn` / `#ss-name-f`, `#ss-from` counts and sign-in, Open another, `#ss-state`, note button `#ss-note` → `#ss-notices`, Undo / Redo, Plan the load, Download + Ready to download?) and tool row `#ss-tools` (steps `#ss-steps` with counts, Next / Back, `#ss-fmt`, think time `#ss-think-pop`, Filters `#ss-fbar`; pop-ups `.ss-pp` opened by `[data-pop]`), Domains · Requests · right panel with Script (`#ss-t-script`: file list `#ss-code-sel`, Find in this file `#ss-code-q`); steps 2 and 3 show the right panel alone at full width (Correlate `#ss-t-corr` = three sections `.ss-sec[data-sec=values|script|second]` (`#ss-corr` with the table and the Cards `#adv-panel` inside, `#corr-panel`, `#ss-diff`), bars `.ss-sec-h` / `.ss-sec-b` always in sight, the one `.is-open` fills the height — `SSC.section(name)`, counts `secs()` in studio-corr.js; from 761 px up it scrolls inside; the editor `#ss-ed` fills the height; texts behind `[data-about]`), step 4 is `#ss-done`: the Ready list and, beside it, the script files with their code (`#ss-done-ftabs`, `#ss-done-pre`, `#ss-done-copy`; studio-page.js `doneFiles` reads `S.scripts` by the `#code-tabs` keys); `#ph-proc` is an overlay while a file is read. Loads the classic Studio scripts UNCHANGED, in the same order; keeps every element id they use (`#ss-engine` holds the ones with no place on the page, the format's engine buttons among them — never shown). The second recording (`#dz2`) is in Correlate, section Second recording. Dialogs: `#ss-txn-dlg` (new / rename transaction), `#ss-bg-dlg` (holds `#bgReviewPanel`), `#ss-ask`; menu `#ss-ready` |
| `src/web/public/portal/studio.css` | Classic tokens → portal palette, the purple brand (as the Workload Modeller), the engine-drawn panels, and the start / workspace layout (panels sized by the screen; under 1100 px they stack) |
| `src/web/public/portal/studio-page.js` | `window.SS`. A file is read as soon as it is opened (wraps `markLoaded`; no Analyse button). `analyze()` is wrapped: one reading at a time; a call during one asks for one more reading after it; every caller gets a promise that settles when the page is idle (HAR Explorer hand-off, harness). Views follow the engine phases (`body.ss-view-home` / `ss-view-ws` / `ss-reading`). Steps: `SS.step(n)` (body `ss-step-1..4`, `ss-step-wide` for 2 and 3); `SS.tab(name)` opens the tab's step (script 1, corr 2, data 3), so every old tab link still works; a new recording (`markLoaded` slot 1) starts at step 1 (and clears `S.scriptName`); top rows: Script name → `S.scriptName` (dlZip: ZIP + .usr name; default = the recording's file name, `scriptNameFromFile` / `studioScriptName` in studio-app.js, else WebHttpScript_Correlated / DevWebScript_Correlated; `tests/unit/studioScriptName.test.js`) and think time → `S.thinkTime = {mode: fixed|recorded|none, sec}` (pref `think`; generators `_thinkCfg` / `_thinkAfter` in studio-codegen.js, default fixed 3 = the old output; `tests/unit/studioThinkTime.test.js`); step 4 lists `readyItems()` and the code-tab files. File bar, format switch (regenerates, no new reading), Download ZIP + "Ready to download?" (never blocks), notices, tabs, background-requests dialog (opened when the engine stops for it; closing keeps the defaults), dialog focus / keyboard for engine-drawn controls, script colouring, prefs `perfx-studio-ui`, format `perfx-studio-fmt`, Start recording mount (`SS.recordSecond` for the second recording), drop anywhere, `SS.inScript(e)` / `SS.setup(e)` (what is in the script = the generators' own `shouldIncludeEntry` / `getSetupEntries`, so left-out background requests are not counted), `SS.popOpen` / `popClose`, Find in this file (CSS highlights: the code text is never touched), `SS.busy()` (reading, or a background answer being applied), `window.PerfxStudio.state()` = Studio's `S` (a const — NOT `window.S`; BUG-112) |
| `src/web/public/portal/studio-workspace.js` | `window.SSW`: filter bar (type chips with counts through the engine's `studioToggleRt` / `studioInitFilters`; Leave out `S.leaveOut = {ads, options}`; Background), Domains (in the script / left out, server parameter + Rename, a warning before leaving out a needed domain), Requests (one virtual list grouped by transaction, left-out requests behind one line per group, Show left-out, fold, address filter, tick + New transaction, Rename / Ungroup with Undo), panels hidden to rails and resized; request details `#ss-det` (`RequestDetails`): a click on a request (not while ticking) or Enter opens it, below the file bar; previous / next and the list's arrow keys move it; Esc, the backdrop `#ss-det-scrim` or a press in the portal around the page closes; Hide secrets (pref `mask`); a large centred pop-up at every width (up to 1440 px), moved by its bar (stays put for the next request; a double-click puts it back below the file bar); on screens 2400 px and wider **Dock** (`#ss-det-dock`, pref `dock`) makes it a fourth panel (`body.ss-dock`) — it no longer docks by itself; the classic pop-ups (`.adv-modal-overlay`) sit above it (z-index 850); the raw HAR entry is found by request id (NetLog: built from the parsed request). Its own tab **Dynamic values** (`RequestDetails.html` option `extra`): `advGetRequestFields` for that request; the source is the field's trace or else the Advisor card's for the same value; Add → `riAddCorrFromTrace`, Paste & Detect → `riOpenPasteForField` (the Inspector's functions, `_riFields` set first). The Advisor tab's `#adv-inspector` is hidden on this page (kept for the engine and the harness). Every change goes through the engine state, then `analyze()` again; it asks first when applied correlations would be lost (Owner, 2026-11-25: a click opens the window, the ticks are for a new transaction, Next / Back stay — do not change them.) What is in the script is asked from `SS.inScript`; a background request stays listed with its tag. `mark()` marks its code: `codeMap` pairs the requests in the script with the code blocks in order (the most pairs with the same path), a CSS background on `#code-body` (`--hl-y`, `--hl-h`) — the code text is not touched. |
| `src/web/public/portal/studio-history.js` | UMD `StudioHistory` (`create`, `reading` — `tests/unit/studioHistory.test.js`) + `window.SSH`: Undo / Redo for every change. `SSH.look()` is called at the end of `refresh()`; when nothing runs and the state's key changed, the state before goes on the list (max 50; reset per recording). Put back: the reading's choices (types, domains, leave-out, transactions, background answer) → `analyze()`, then the kept correlation lists (`structuredClone`) and the test data (`SS.testData`), then one regeneration; `SS.corrSeen` keeps the auto-tick rule of step 2. Undo must give the script before, character for character: `regression-tests/tools/studio/walk.js` (every control); `behave.js` compares the old and the new page action by action (a part that stopped or compared nothing is a fault) — run it for every change of the page |
| `src/web/public/portal/request-details.js`, `request-details.css` | UMD `RequestDetails`: ONE request-details view for the HAR Explorer and Script Studio — summary line, Copy URL / Copy as cURL (`copy`), tabs Headers · Payload · Response · Preview (sandboxed, CSP blocks every outside request) · Cookies · Timing, Hide secrets, "Show all" over 300 000 characters (`html(o)`). Moved unchanged from har-explorer.js (proof: the Explorer's details HTML for every tab of 996 request views identical). The "left out" note is `.hx-left` (`.hx-why` is the Explorer's start-page panel). `tests/unit/requestDetails.test.js` |
| `src/web/public/portal/find-value.js`, `find-value.css` | UMD `FindValue`: the answer of Find a value, shared by the HAR Explorer and Script Studio — `VERDICT` (kind → style, title, text(inv, num)), `html(inv, {num, link, studio, corr})`, `tabFor(h)`. Moved unchanged from har-explorer.js (proof: 126 Explorer answers identical). Studio (studio-workspace.js `openFind`, `SSW.openFind`): the same worker (`portal/har-explorer-worker.js`, `load` + `studioList` from `S.advisorCandidates` with `by: "studio"`), file number n ↔ Studio id through `maps()`, "Correlate this" → `advisorAddManual` + `_explorer` + `advisorApplyAndRegen` (Add and apply); the worker reloads only when the reading or the Advisor's findings change. `tests/unit/findValue.test.js` |
| `src/web/public/portal/studio-corr.js` | `window.SSC`: step 2's table (`#ss-corr` in `#ss-t-corr`) over `S.advisorCandidates` — tick = `advisorAccept`, Skip = `advisorSkip`, name = `advisorSetName`, Add n to the script = `advisorApplyAndRegen` (never writes engine state itself; guarded by studioPageParity.test.js); High values ticked when the step opens (once per candidate list); `SS.leaveCorr` asks before leaving with ticked values (`SS.ask` option `{no, otherwise}`); Can't find a value? menu → `SSW.openFind` / `openPasteCorrelate` / `#ss-diff`; Table / Cards (pref `corrView`; Cards = the engine's `#adv-panel`); Options on list rows opens the editor. Loaded after studio-testdata.js. Also: the engines' correlations listed (hooks `studioBeforeRead` / `studioAfterAdvisor` → `advisorMirrorEngine`; tag "Found by Studio" / "Made while it runs"), footer **Test** `#ss-cr-test` → dialog `#ss-test-dlg` (`SS.corrTest`, `StudioEdit.check` / `checkText`, read only), Take out (`advisorRemoveFromScript` / Undo `advisorRestoreToScript`, studio-ui.js; `advisorApplyOne` puts an edited one back at `_outAt`), renewals = rows with the same name + source field + applied state drawn as one group row (`.ss-cr-grp`, members `.is-member`), Names menu `#ss-cr-names-m` (pref `corrNames`: field / p; engine names kept in a page WeakMap, renamed through `advisorSetName`), Also suggest other repeated values `#ss-cr-more` → `advisorSuggestMore(testDataValues)` (studio-advisor.js; candidates `_more`, Medium, pending; usage scan `_advFindUsages` shared with `advisorAddManual`; `tests/unit/studioCorrMore.test.js`) |
| `src/web/public/portal/studio-editor.js` | UMD `StudioEdit` (`check` / `checkText` — Test against the recording: reads, places, matches, second recording via `sameReq`; `jget`, `readWith`, `headersWith`, `fromSelection` — `tests/unit/studioEditor.test.js`) + `window.SSE` (`open(id)`, `close`, `isOpen`, `redraw`): step 2's editor `#ss-ed` (built by the script inside `#ss-t-corr`, class `ss-cr-editing` hides the table). Choice kept as `cand._edit = {extractorType, extractorConfig, sourceIdx}` — honoured first by `advisorToCorrelation` (studio-advisor.js; not for `_arrayReconstruct`). Kinds: Auto / JSON path / Boundaries / Regex / XPath / Header / List (add mode: `StudioEdit.listFrom` — JSON path with [*], boundaries with every match, a `<select>`'s own range; a selected section → `sectionList`; values `jsonAll` / `boundAll`; added with `advisorAddList`, studio-advisor.js). A list's use (`cand._pick` all / random / rotate / nth + `_nth`, `_range`) → `corr.list` (advisorToCorrelation; every list, the Advisor's too) → studio-codegen `_listRef` (`{name_K}` / `name[K-1]` / `name_selected`) and `_listPicker` (VuGen web_js_run before the first use, `{name_turn}` counts iterations, `EnableJsForTransport`; DevWeb after the list is stored). Several values: Values to add (tray) + Add all (then `SSC.show("script", ids)`). A correlation in the script: Edit (`startEdit` = `advisorRemoveFromScript`, Save = `advisorApplyOne`, Cancel / Discard = `advisorRestoreToScript` at its old place `_outAt`); a click on a Correlation details item opens it. All proved on both engines: `regression-tests/tools/engines/studioextract.js`. Test = `readWith` with `_advFirstMatch`; selection → `fromSelection` with `findJsonPath` / `_advSafeBoundaries`; code = `webHttpCorrCode` / `devwebExtractorDecl` on `advisorToCorrelation(c)`. Accept = `advisorAccept`; applied rows read-only; list rows: "How the list is used" instead of the kinds — every value / one at random (`advisorSetListPick`, studio-ui.js → `cand._pick`, honoured by `advisorToCorrelation` as `corr.list`; also allowed in the script, as the Rnd switch, which keeps `_pick` in step), a rebuilt list's fields, loop anchor (`advisorSetArrayAnchor`) and Fill the missing paths (`advisorFillArrayPaths`); the list's values marked (`StudioEdit.listValues`); Accept allowed. Response Body / Headers tabs (a header value opens on Headers); a JSON body Formatted by default (`#ss-ed-fmt`, pref `edFmt`; marks and selections map to the body as sent, `rawAt`), never cut above the value, Show all past 200 000 characters. Panels: `#ss-ed-rs` resizes (drag, arrow keys, double-click resets; pref `edW`), `[data-ed-hide]` / rails `[data-ed-show]` (pref `edHide`, never both); Test `#ss-ed-run` → the Test dialog `#ss-test-dlg` (`runTest`: the reads, a list's values — `range` from the list being made or `_range` —, every place with the value it sent; a list being made tests the values its uses really sent; what a list sends per iteration — `StudioEdit.picksOf(values, pick, nth, iters)`, `picksHtml`, Pick again); every `dialog.ss-dlg` opens centred (`margin: auto` over the classic reset), moves by its `.ss-dlg-h` and closes on a click outside it (studio-page.js); the keyboard scrolls a column when the focus is outside both (`edLast`); a list's use choices compact (the chosen one shows its text); Correlation details items get Edit / Remove (`decorate`, `.ss-ci-act`). Add manual correlation = `SSE.add()` (the table button; the classic dialog stays for Cards): source list filtered to requests whose response has a value sent back later (`StudioEdit.valuesOf` / `sentIndex` / `laterValues`), marked values clicked or text selected, value = what the extractor reads, uses `_advFindUsages`, Add = `advisorAddManual` + `_edit` + `advisorApplyOne` (studio-ui.js, shared with Paste & Detect: this value only) + regenerate. Loaded after studio-corr.js |
| `src/web/public/portal/studio-testdata.js` | UMD `TestData` (`apply`, `usagesOf`, `nameError`) + the Test data tab: edits by the parameter's first name (`by[orig] = {name, removed, take, update, file, rows}`, `added[]`), applied by `studioAfterParams` (called by `analyze()` after all parameters are known) and again on each change (`regenerateFromAdvisor({quiet:true})`). Generators (studio-codegen.js): `p.take` / `p.update` / `p.file` / `p.rows` → `.prm` (SelectNextRow, GenerateNewVal, Table), `parameters.yml` (nextRow, nextValue, fileName), `genParamDataFiles()` (one file per group, shared `collection_data` first; `genCollectionDataCsv` = the shared one); dlZip writes each file; `.usr` metadata lists them. Defaults = the files as before. Excel via `ra/vendor/exceljs.min.js` (loaded on first use). `tests/unit/studioTestData.test.js` |
| `src/web/public/portal/brand.css` | The purple brand of the Create-scripts tools (Script Studio, HAR Explorer): the `--ds-*` accent tokens for both themes plus `--br-head` / `--br-zebra` / `--br-sel`; loaded right after `portal/ds.css` |
| (Round 3, 2026-11-27) | Title row order: `.ss-title`, `#ss-state`, grow, `#ss-note`, undo / redo, `.ss-vline`, `#ss-set` (the settings button is `#ss-think-btn`: `#ss-set-fmt` + `#ss-think-now`; its pop-up `#ss-think-pop.ss-set-pop` holds `#ss-fmt` and the think time), Open another, `#ss-hx`, `#ss-wm`, Download. Step row: steps, Back / Next (margin-left auto). Domains rename in place: studio-workspace.js `renameInPlace` (engine `openHostRename` + `confirmHostRename`, its window never drawn). Request pop-up: Copy URL / cURL in `.ss-det-bar` (`copyReq`), the shared view's pair hidden. Correlate: `#corr-panel.ss-sec-gone` (kept for the engine and the harness), `SSC.section("script")` = the In the script filter; `#ss-sec-w2` in the Values found bar |
| (Calmer look, 2026-11-27) | Filters button `#ss-filters` in the Requests header (`.ss-req-act`), its pop-up `#ss-fbar.ss-pp-fixed` after the tool row (a pane clips; `placeFixed` in studio-page.js puts it under the button); a transaction header's "n left out" = `[data-act=out]` (toggles `W.openOut[gi]`; the `.ss-outrow` line only without headers); Rename / Ungroup shown on hover / focus-within; `#ss-dl` outlined, Next soft via CSS `:has()`; Correlate with no candidate (Table view): studio-corr.js `none()` MOVES `#ss-cr-manual`, `#ss-cr-cant`, `#ss-cr-more` into `#ss-cr-none` and back; editor `#ss-ed-pick` + kinds hidden when all disabled; Domains `.ss-dom-all`. Editor kinds: a disabled way is hidden (the chosen one always shows); none can be chosen (read only) → the row goes, `.ss-ed-how` says it in words. Round 2: Cards view retired (`#ss-cr-view` hidden, `view()` always Table, `#adv-panel` kept for the engine); `none(mode)` "none" | "done" (every value reviewed: moves `#ss-cr-test` + `#ss-cr-more`); shell.js `autoFold` (Studio workspace under 1600 px, never over the user's stored choice; `PerfxShell.autoFold`, called from studio-page.js `view`); `SS.showNote`; studio-ui.js `_corrNoteLine` / `advisorOpenNote`; notes split on " | " and shown as points. Proof: review.js weight checks + `cutoff`, `studioPageParity.test.js` "calmer look", `regression-tests/tools/studio/journey.js --old=<url>` (travel-booking fixture, both formats) |
| (Leave out one request) | Request details `#ss-det-leave`: Leave out / Put back → `S.leaveOutIds` (Set of request ids, reset per file) → `applyFilters` gives reason `user` after the shared rules (`tests/unit/studioLeaveOut.test.js`). The Background requests answer is kept per file (`SS.bgChoice` / `SS.bgFor`, studio-page.js `afterAnalysis`): later readings apply it without asking (BUG-147) |
| `src/web/public/portal/studio-txn.js` | UMD `StudioTxn`: the user's transactions as operations by request id (create / rename / ungroup), replayed by `studioAfterMarkers` (called by `analyze()` after `detectMarkers`); markers shaped as the engine's own; `S.txns` in journey order. `tests/unit/studioTxn.test.js` |
| `src/web/public/portal/frame-guard.js` | One address: a tool page (`<html data-portal-tool=record|explore|studio|workload|results>`) opened on its own goes to …/converter/ and the shell opens that tool (sessionStorage `perfx-open`); skipped for automated test browsers (`navigator.webdriver`) |

Rule: `tests/unit/studioPageParity.test.js` must pass; check output parity with the golden harness
(`regression-tests/tools/studio/harness.js` + `compare.js`): script and ZIP files identical — compare runs made with `--jobs=1` (with several browsers at once two runs of the same code differ: timing); the harness drives the page
through its global functions, so a step captured right after opening a file shows the reading (`ph-proc`).
Usage ping `studio`: once per opened recording (`S._usageSent`, reset by `loadFile` slot 1), not per reading; when a newer reading is queued the ping waits for it (the counts are those of the last reading).
The server blocks direct `.html` URLs on purpose — pages are reached through routes only.

### HAR Explorer (Create scripts, after Script Studio — plan: Docs/archive/plans/HAR-EXPLORER-PLAN.md, illustrated guide: Docs/user/HAR-EXPLORER-GUIDE.html)
| File | Purpose |
|------|---------|
| `src/web/public/HarExplorer.html` | The page (`data-portal-tool="explore"`), route `/har-explorer` + `/converter/har-explorer`; portal tab `explorer`, shell page `explore`, colour `--c-explore`, theme key `hx-theme` |
| `src/web/public/portal/har-explorer-model.js` | `hxBuild(har)` → `{groups, items, source}`: the HAR reading engine — the page loads `VuGen-Recorder-state.js`, `VuGen-Recorder-parsers.js`, `portal/recorder-core.js` UNCHANGED, calls `processHAR()` + `_repairOrphanEnds()` (its drawing steps are no-ops here). `tests/unit/harExplorerModel.test.js` checks groups / left-out = the engine's |
| `src/web/public/portal/har-explorer-worker.js` | Find a value, in a Web Worker (importScripts `shared/request-filter.js`, then the Studio engine UNCHANGED: constants, correlation, studio-advisor — they cannot share the page with the HAR reading engine, same global names). Messages: `load {text, out}` → `ready` (own suggestions), `find {id, value}` → `found`; the Studio copy stays while the file is open and answers `fields {n}` → `fields` (the Dynamic values tab: `advGetRequestFields`, source by request number) (verdict kinds: correlate, cookie, redirect, outonly, unused, input, generated, missing, none; trail; forms for highlighting); a SECOND copy gets `studio {text}` → Studio's findings → page forwards `studioList` → `ready` with Studio's first. Referer / Origin and left-out requests are not uses. Also loads `shared/vugen-codegen.js` + `studio-codegen.js`: `correlation()` builds `{name, extractorType, extractorConfig}` (jsonpath / html / cookie / boundary_header / boundary — boundaries widened until the FIRST match is the value — `_advFirstMatch` / `_advSafeBoundaries` in studio-advisor.js, shared with Paste & Detect) and the code via Studio's `webHttpCorrCode` / `devwebExtractorDecl`; `uses` in Studio's usage form. `tests/unit/harExplorerFind.test.js` (incl. agreement + round trip through Studio) |
| `src/web/public/portal/har-explorer.{js,css}` | Details through `portal/request-details.js` (the address with `<wbr>` after / ? & = — `breaks()`; `watchFrameFocus` marks the sandboxed preview `.hx-frame.is-focus` while the keyboard is inside it); Hide secrets `#hx-maskbtn` is added by `addDetHide` into the buttons row `.hx-dsum .r`; Find a value before a value = `.hx-fstart` (three ways to begin); the request list is the container `hxlist` (≤ 700 px no timeline, ≤ 560 px no size); docked domain names wrap; rails `.hx-rail` filled (`--br-head`). Proof: `regression-tests/tools/explorer/behave.js` (old vs new) + `walk.js`; the request list hides to a rail (`#hx-hide` / `#hx-rail`, a click on its header bar too; pref `noList`). Start page, workspace (file bar = band as in Studio, filters — address, Domains (`initDomains`: host per request by splitting the address, `M.hostOn`; `#hx-dom-pop` is docked as a left panel `#hx-dompane` at 1250 px and wider (`dockDomains`, class `docked`, never closes), else a popover that closes on pointerdown outside); wide screens: `relayout()` sets the panel columns, Domains / list / details fold to rails (`#hx-dom-rail`, `#hx-rail`, `#hx-det-rail`; prefs `noDom`, `noList`, `noDet`), the details' hide button is re-added after each redraw (`addDetHide`); Find a value is a fixed sheet (`#hx-det.hx-find-sheet`, backdrop `.hx-find-scrim`, `syncFindSheet`, `closeFind`); filter fold `#hx-ffold` (pref `foldFilters` — not `#hx-fold`, that is Collapse all), types All / None, eye `#hx-outbtn` and `#hx-maskbtn` drive the hidden `#hx-out` / `#hx-mask` tick boxes, types —, request list — only the rows on screen are drawn — and details: Headers, Payload, Response, Preview, Cookies, Timing; Hide secrets, Copy URL / cURL), theme hooks, prefs localStorage `hx-ui` (listW, showOut). All 6 steps of the plan done; Help section `hacc-explorer`; usage ping `tool: "explorer"` (portal/track.js) per opened file |

Script Studio → Explorer: file bar `#ss-hx` **Open in HAR Explorer** (studio-page.js `openInExplorer`; shown in the portal with a HAR open, `hxButton`) → `window.HarExplorer.open(file, {studio: SS.fileId})` (har-explorer.js; `SS.file1` / `SS.fileId` = the file and number of each opening, a `loadFile` wrapper in studio-page.js; `HarExplorer.state()`). Back: same opening still in Studio → the values are added to that work (`addAll`, no reload, no question); another recording open → dialog `#hx-ask` (`ask()`, Replace / Cancel, Esc and a click outside = no) — BUG-185; Studio empty → as before. Proof: `regression-tests/tools/explorer/roundtrip.js`.
Hand-off "Continue in Script Studio" (har-explorer.js): `clearAll` → `setFmt` → `loadFile` → `analyze()` → (after the background review, if any) — requests named by Studio's request id (`parseHar` id, never shifts; resolved to the current `S.entries1` index — Studio inserts markers: CDP pages, BUG-113 repair) → `advisorAddManual` per value with `cand._explorer = {extractorType, extractorConfig}` + the Explorer's uses → `advisorApplyAndRegen()`. `studio-advisor.js advisorToCorrelation` honours `_explorer` (else unchanged); `studio-ui.js` labels it "From HAR Explorer".
Rule: reuse, never copy — transactions / left-out from `portal/recorder-core.js`, suggestions and boundaries from `studio-advisor.js` (Advisor agreement test planned).
Parity check on recordings: `regression-tests/tools/audit/hx-parity.js <files>` (each file through the Script Studio screen and the Explorer screen, every request's transaction + left-out compared); screen walk-through `hx-ui.js` in the same folder.

### CDP Recorder (browser recording — replaces the retired PerfX extension)
| File | Purpose |
|------|---------|
| `cdp-recorder/recorder/src/recorder.ts` | Session orchestrator — browser process + CDP connection, start/stop/transactions |
| `cdp-recorder/recorder/src/cdp-capture.ts` | CDP Network capture via `Target.setAutoAttach` (new tabs/popups paused before they run) |
| `cdp-recorder/recorder/src/har-builder.js` | HAR 1.2 assembler with `_perfx_*` fields, pendingBodyFetches (unit-tested by `tests/unit/harBuilder.test.js`) |
| `cdp-recorder/recorder/src/bg-detector.js` | Background-traffic classifier (CoV frequency analysis + known path patterns + burst grouping) |
| `cdp-recorder/recorder/src/url-normalizer.js` | URL normalisation for bg-detector (cache-busters, UUIDs, numeric ids) |
| `cdp-recorder/recorder/src/server.ts` | Local control server (127.0.0.1:8787): toolbar page + API; who may call — toolbar, local programs, portal origins from the link; other pages get the bare status (BUG-114). Portal API: `/api/session`, `/api/live`, `/api/windows` (after a page-started recording is saved: windows close after 10 s; keep / close), `/api/allow`. Toolbar (`control-page.html`): questions are in-toolbar cards (no prompt/confirm — BUG-117). A recorder started by hand: an unknown page `POST /api/ask` → toolbar Allow / Don't allow (`createAskQueue` in portal-mode.js; `/api/ask/answer` toolbar only) → remembered in `%LOCALAPPDATA%\PerfX\cdp-recorder\allowed-pages.json` (`loadAllowedPages` / `saveAllowedPages` in portal-link.ts) — BUG-119; the toolbar polls `/api/status?toolbar=1` (`toolbarOpen()`, never two toolbars) |
| `cdp-recorder/recorder/src/app.ts` | Start-up shared by `src/main.ts` and `pkg-prototype/entry.ts`: classic (double-click) or portal mode (`--portal <perfx-recorder: link>`: waits for the PerfX Studio page, saves to Downloads, closes itself once a saved recording's windows closed (0.3.2, `doneIfLink`); started by hand: 1 h idle exit; an older running recorder that is not recording is asked to quit (`olderThan`, portal-mode.js); `cleanOldProfiles` (browser-launcher.ts) removes old temp profiles at start; the link runs via `conhost --headless` when available (`linkCommand(exe, conhost)`); a link while one runs only hands its page over) |
| `cdp-recorder/recorder/src/page-bar.js`, `page-bar-cdp.ts` | The floating bar (0.3.0) inside every recorded page (new tabs, pop-ups): `page-bar.js` = the bar (`barClient`, DOM calls only, constructed style sheet in a closed shadow root — made again by `styleRoot()` when the bar is moved into another page (a pop-up starts as an empty page; BUG-179), popover in the top layer, moved inside an open modal `<dialog>`; no End — Enter / Mark ends the running transaction and starts the next; details, rename, Undo, Stop and save; drag anywhere by the grip or any non-control part (no redraw while dragging: the 0.7 s state redraw dropped every person-speed drag before 0.3.2) — stays where it is let go, `prefs.x` / `y` = its top-left as a share of the window (0.3.1; `barPrefsOf` keeps them, a double-click on the grip or the dock button clears them) —, minimise, Alt+Shift+H; one bar on screen — the window used last, a new window takes it) + plain helpers (`planChips`, `barPrefsOf`, `saveAsText` — `tests/unit/cdpPageBar.test.js`); `page-bar-cdp.ts` = `setupBar` for each paused page target (Runtime.enable, Page.enable, a binding only in the isolated world `perfx-recorder-bar`, addScriptToEvaluateOnNewDocument — sent WITHOUT waiting, so resume is not delayed), answers by Runtime.evaluate with `setBarState` (server.ts), actions through `setBarActions` (the same `startTx` as `/api/tx/start`). No network request: never in the HAR. Place in `%LOCALAPPDATA%\PerfX\cdp-recorder\floating-bar.json` (`loadBarPrefs` / `saveBarPrefs` in portal-link.ts). Off: session `bar: false` (record-live.js option `#lv-bar`, pref `bar`), `--no-bar`, `CDP_RECORDER_NO_BAR=1`. Manual test `tests-manual/floating-bar.mjs` (ports 8796 / 9336) |
| `cdp-recorder/recorder/src/portal-link.ts`, `portal-mode.js` | HKCU `perfx-recorder` link registration (every packaged start), Downloads folder; pure helpers (`tests/unit/cdpPortalMode.test.js`), incl. the transaction names (`txName`, `nextTxNumber`, `planSteps`, `nextPlanned` — the same rules as record-live.js `fullName` / `nextNum`: keep the two in step). Server (0.2.3): `/api/tx/rename {from, to}` (`renamedTx`), `/api/tx/undo` (har-builder `undoLastMark`), status `pageTitle` (cdp-capture `refreshPageTitle`, every 2 s while recording), session `scriptId` (`scriptIdOf`; file name prefix, `log._perfx_scriptId` → Studio `_scId()` in transaction names). Manual test `tests-manual/portal-extras.mjs` (port 8794). Server (0.2.2): `/api/tx/start` with `auto: true` numbers the name (an empty one takes the next planned step), a running transaction ends first (`endActive`, BUG-145; the old warning is cleared before it, so an empty transaction's warning stays — BUG-180), status `nextTx`, session `plan`. Manual tests: `tests-manual/portal-session.mjs`, `packaged-link.mjs`, `private-window-probe.mjs`, `repro-multi-tx.mjs` (port 8799), `packaged-classic.mjs` (8795) |

**Distribution**: `GET /downloads/cdp-recorder` (server.js) serves the pre-built `dist/cdp-recorder.zip`/`.exe`; home page banner "Get CDP Recorder".
HAR pages[]/pageref → synthetic isMarker entries injected by `_injectPagerefMarkers` in both Studio and the HAR reading engine's detectMarkers().
The PerfX Chrome/Edge extension (`perfx-recorder-extension/`) was removed from the repo and its history — do not recreate it.

### Workload Modeller (separate module — plan: workload-modeller/docs/IMPLEMENTATION-PLAN.md)
| File | Purpose |
|------|---------|
| `workload-modeller/engine/workload-engine.js` | UMD `WorkloadEngine.model(input)` — every formula (TPS = Vusers × T ÷ pacing; auto pacing with headroom; ramp; schedule simulation; load generators with CPU and memory added up apart; checks with `gid` + `field`); `packPool` assigns scripts to machines → `res.machines` (LG1 …) and each group's `lgs` |
| `workload-modeller/engine/settings.js`, `workload-modeller/config/workload-settings.json` | Team settings: the JSON file (machine types + Vusers per machine, LG limits, schedule defaults, protocol assumptions, `testTypes`: load / soak full-load minutes, stress `shape` hold | steps + `levelPct` + `holdMin` — applied by app.js when a test type is chosen) is edited on the server, served at `wm/config/` with no-cache, checked by `WorkloadSettings.read` (wrong values keep the built-in ones and are named on the page); `DEFAULTS` must equal the shipped file (`tests/settings.test.js`) |
| `workload-modeller/engine/script-reader.js` | UMD `ScriptReader.readFiles(files)` — script ZIPs (VuGen C, DevWeb) and HAR (transactions = the START / END bookmarks, `harMarker` — the same rule as recorder-core.js `detectMarkers`, keep in step —, else pages, else 1.5 s pauses; response time = the time the requests ran, `bursts`, a quiet gap over 1.5 s is think time — BUG-153): transactions per iteration (init / end listed, nested listed), think time (`lr_think_time`, `load.thinkTime`) apart from fixed waits (`sleep`, `load.sleep` — never changed by the think-time settings; engine `waitPerIter`), values as numbers or constants (`constants`), the think-time limit (`thinkLimit` from rts.yml / default.cfg; the engine cuts each of `thinkList`), requests; needs the Analyser's `web/zip.js` (BUG-149) |
| `workload-modeller/web/index.html` | Page (`data-portal-tool="workload"`), route `/workload-modeller` + `/converter/…`; loads `portal/ds.css`, `wm/app.css`, the engine, `ra/zip.js`, the reader, `wm/app.js` → `wm/excel.js` → `wm/page.js` (classic scripts sharing globals, in this order), `portal/track.js` |
| `workload-modeller/web/app.js` | Transactions per iteration: `txHelp(g)` ("n in the script · see them all", `[data-txlist]`) → `openTxList(id)`: `<dialog id="wm-tx-dlg" class="wm-dlg">` from `g.txList` (every transaction in order; HAR steps `{name, requests, time}` — script-reader.js) or `g.txNames`, not counted `g.txOut` {init, end, nested} (page.js, from the reader), Copy names; closes on Esc / Close / a click outside. State `state.groups`, inputs (test, cards, Table view, load generators — machine types `LG_TYPES` from the team settings file (`config/workload-settings.json` — edit the file, not the code, when the machines change)), results (summary, tiles, chart, phases, checks, details); `formulas(sc)` = "All the formulas" — keep in step with the engine and `docs/USER-GUIDE.md` §6 |
| `workload-modeller/web/excel.js` | Results workbook + scripts sheet (download / read back); ExcelJS from `ra/vendor/exceljs.min.js` on first use (`loadExcel`); usage ping `used(mode)` |
| `workload-modeller/web/steps.js` | Four steps as Script Studio (`window.WM.step(n)` / `current()`; body `wm-stepped` + `wm-step-0..4`, 0 = the start `#wm-start` while no real script — the untouched sample does not count): which section is shown, the plan in one line `#wm-sum` and the step counts (`calc` wrapped → `stepsUi(last)`), Back / Next, the machines beside the pools `#lg-need`, the More menu `#wm-more` (the toolbar buttons moved into it, ids kept) and its pop-ups `#common-pop`, `#notes-pop` (`#bulk` / `#paste` keep page.js's own open / close; all `.wm-popup` close on a press outside). A table row's full card = `#card-dlg` (app.js `openCard`, `cardDraw`, `cardAction` shared with Cards view; inside `#scripts-list`, so its fields use the same input handler). The column strips and Expand / Collapse all are hidden in steps (code kept; `setLayout` wrapped so no column state comes back, body is `wm-stepped` from the markup); section folding stays where a step has more than one section (result, checks, details; test + tune in Detailed) — a section alone on its step is unfolded at load |
| `workload-modeller/web/page.js` | `window.WorkloadModeller.addScripts(files)` (the converters' Plan the load — the same as Fill from scripts); Simple / Detailed, theme (`wm-theme`, `lrePortalInit` / `lreSetTheme`), folding, Find / filter, Overwrite all scripts, Paste from Excel (`matchScript`: never a guess), Defaults, Fill from scripts, Undo (`clearWith`, `toast(msg, canUndo)`) |
| `workload-modeller/tests/*.test.js` | Engine, review fixes, script reader (Jest) |

Server: `/workload-modeller` page + static `/wm`, `/wm/engine` (also under `/converter`). Portal tab / shell page `workload`, colour `--c-work`, Help `hacc-workload`.
Test types (app.js): cards with a drawing (`testShape`, `shapeSvg`; container class `.wm-ttypes` — `.wm-tt` is the scripts table, BUG-181), `#tt-about` = `renderAbout` / `testInfo` (why, load, how long, what to look at, when; pref `wm-about`); stress held = `levels: [level]` + `stepHoldMin` (`stressShape`, `#sc-shape`, `#sc-level`) — the engine is unchanged (one level = one start, one hold). Spike levels `sc.spikeBase` / `spikePeak` (`#sc-spike-base` / `-peak`, `spikeInput`, `spikeLevels`; team `testTypes.spike`). Script cards: `gh("…")` marks a field's general help (`small.wm-gh`), shown in the first open card (`markHelps`, class `wm-help-card`) or while its field has the focus. page.js `workingNow`: body `wm-working` hides the band and folds the Scripts notes (pref `wm-notes` wins; saved only by a click on its summary — BUG-187). Table view that does not fit beside the results folds them by itself (`resAuto` in app.js `tvWidth`, `setLayout(mode, focus, remember=false)`), opened by the user they stay; Cards opens them again. Compact table: `#tv` is the container `wmtv`; below 1460 px (the full table needs about 1440) headings wrap, row lists / boxes narrower, pacing boxes under the list, "Think time at replay" (column 8) only in the row's card — app.css end; walk.js checks no sideways scroll and every choice readable at 1366 / 1536. Results column `.wm-sticky` scrolls on its own from 1101 px.
Rule: every edit goes through `setKey` + `calc` (cards and table share `state.groups`); nothing is sent to the server except the usage ping (feature + count).
Proof for any page change: `regression-tests/tools/workload/behave.js` (old page served by `serve.js` from `git archive`, against the new; every difference listed — a part that stopped or compared nothing is a fault) and `walk.js`.

### Developer tools (separate module, `developer-tools/` — see its README)
| File | Purpose |
|------|---------|
| `developer-tools/config/dev-tools.json` | The on / off switch `{ "enabled": true }`, read on every request (no restart); unreadable → on, with a warning |
| `developer-tools/server.js` | `enabled()`, `mount()`: `/dev-tools` page + `/dt` files, 404 while off; `server.js` loads it if the folder is there and passes `devTools` to index.ejs |
| `developer-tools/engine/dev-tools.js` | UMD `DevKit`: JSON (token based: literals kept), XML, JWT, Base64, URL, `detect`, `extractor` (Studio's `webHttpCorrCode` / `devwebExtractorDecl`; 4th argument selectAll), request body (`escBodyBinary`), click-to-path (`jsonNodes`, `jsonPick`, `jsonPathOf` — null = `[*]`, `jsonPathAll` = innermost list) |
| `developer-tools/web/` | One page (`data-portal-tool="devtools"`), five tools, `window.DevTools.open(name)`; loads `studio-codegen.js`, `shared/vugen-codegen.js`, `portal/studio-editor.js` (`StudioEdit.jget` / `jnodes`). Click in the JSON (Path tester) → path (`clicked`, offsets from the box's own text), mark drawn by a hidden copy behind the box (`#dt-back`); one script format at a time (pref `perfx-dev-fmt`), one Copy code button. Nothing pasted goes to storage or the server |
| Portal parts | shell.ejs group `#sb-dev-head` / `#sb-dev-rail` / `#sb-dev`, shell.js pages `dev-jwt` … `dev-b64` (pref `perfx-dev-nav`), Home strip `.hm-dev`, Help `hacc-devtools`, panel `portal-devtools` — each only while on. No usage ping |

Proof: `developer-tools/tests/` and `regression-tests/tools/devtools/walk.js`.

### LRE Results Analyser (separate module — phases 0–5 built)
| File | Purpose |
|------|---------|
| `lre-results-analyser/README.md` | How to use (portal + CLI), methods, layout, validation steps |
| `lre-results-analyser/docs/IMPLEMENTATION-PLAN.md` | Phases 0–6, outputs, architecture (browser-side, nothing uploaded) |
| `lre-results-analyser/engine/*.js` | UMD engine (`LreRA.*`): parsers, eve decoder (transactions = sub-types 12586944/12586945/12619721, RT = end−start s; 762 = data points), txnames (internal id → name via sum_data graph), collector/hist, dat, insights, analyse (`analyse()`, `applySettings()`, `redact()`) |
| `lre-results-analyser/report/*.js` | Shared by page + CLI: format, charts (ECharts options), xlsx, docx, html |
| `lre-results-analyser/web/` | Page (`index.html`, `app.js`, `app.css`), `worker.js`, `zip.js` (ZIP64 streaming), `vendor/`. Header: one **Export** menu (`#btn-more` / `#menu-more`, every `[data-export]`; "Preparing…" on `#btn-more-l`). Transactions: SLA box beside the name only while `state.slaEdit` (**Set SLAs**, `#tx-sla-edit`) or once an SLA is set; Result / Apdex once one is set. Insights: tab count "n high", `[data-sev]` filters (`state.insFilter`). Charts: `#chart-jump` row; two columns from 1600 px. Proof for any page change: `regression-tests/tools/analyser/behave.js` (old vs new) + `audit/review.js --only=analyser` |
| `lre-results-analyser/cli/analyse.js` | CLI: `<folder|zip> [--xlsx] [--docx] [--html] [--out] [--sla] [--window] [--redact]` |
| `lre-results-analyser/tools/make-demo-run.js` | Synthetic demo run generator (no client data) |
| `lre-results-analyser/tests/` | Jest, synthetic data only — never add real results (internal host names) |

Server: `/results-analyser` page + static `/ra`, `/ra/engine`, `/ra/report` (also under `/converter`). Portal tab `analyser` (iframe).
Model rule: the model is plain JSON; the stats store is a NON-enumerable `model.store` (stays in the worker).

### Converters (less active)
| File | Purpose |
|------|---------|
| `src/generators/devweb/scriptGenerator.js` | DevWeb script generation from Bruno/Postman/JMX (`advancedScriptGenerator.js` is a shim) |
| `src/generators/vugen/scriptGenerator.js` | VuGen C script generation from Bruno/Postman/JMX (`webHttpScriptGenerator.js` is a shim) |
| `src/web/public/shared/vugen-codegen.js` | Shared VuGen codegen (UMD, works browser+Node) |

### VuGen version — project files every tool writes (both protocols)
| File | Purpose |
|------|---------|
| `vugen-reference/<version>/DevWeb/`, `/qtweb/` | VuGen's own templates, copied UNCHANGED from `<VuGen install>\template\` (never recorded scripts: they hold browser data) |
| `vugen-reference/version.json` | `current` (e.g. 26.3) and `usrVersion` (26.3.0.0) — the version all four tools write into `.usr` |
| `vugen-reference/compare.js` | `node vugen-reference/compare.js <old> <new>` lists added / removed / changed settings per file; its helpers are used by the test |
| `tests/unit/vugenReference.test.js` | Every tool (DevWeb + VuGen converters, Script Studio) against the reference: every template setting present in rts.yml / default.cfg / default.usp / .usr (values are the tool's choice; deliberate gaps in `DECIDED`), `.usr` version, tsconfig compiler options, and every DevWebSdk.d.ts copy equal to the reference |

Where the version-dependent text lives (change all together; the test fails otherwise):
rts.yml — `src/generators/devweb/filesGenerator.js` (`generateRtsYml`) and `VuGen-Script-Studio-constants.js` (`DEVWEB_RTS_YML`).
`.usr` — both converter `filesGenerator.js`, `studio-codegen.js` (`genUsrFile`, `genDevWebUsrFile`).
DevWebSdk.d.ts — ONE copy, `src/web/public/DevWebSdk.d.ts`: the converters copy it (`copySdk` in the DevWeb `filesGenerator.js`), Script Studio fetches it from the server next to its page (a warning toast when it cannot be loaded). Never add another copy.
DevWeb 26.3 (DevWeb.exe run directly) refuses an rts.yml without `network.ipVersion` — BUG-129.

### Generated script layout — same rules in Script Studio and both converters
- The request whose body sends the primary JWT also reads `expires_in` from its response: VuGen `web_reg_save_param_json("_jwt_expires_in", NotFound=Warning)` + `lre_jwt_expiry()`, DevWeb `returnBody` + a try / JSON.parse; `_jwt_expires_at` = now + expires_in, at most 9 minutes, else the 9 minutes of lre-utils.js / the script (`requestSendsPrimaryJwt` in both generators; `tests/unit/converterJwtExpiry.test.js`). Script Studio has no JWT signing.
- globals.h stays small (compiled once per Vuser with the actions): the `lre_` helpers the script calls are in `lre_helpers.h` (`lreUsed` / `lreHelpersFor` in `shared/vugen-codegen.js`; listed in `.usr` and the upload metadata; written only when a helper is called), included once from globals.h; `gen_uuid` / `gen_csrf_token` / `gen_hex64` only when called (`tests/unit/lreHelperParts.test.js`).
- vuser_init: `read_setting("name")` (converter: a default.cfg setting becomes the parameter of that name), `set_server(name, value)` for the servers the script USES (Runtime Settings attribute with that name wins),
  `web_set_sockets_option("SSL_VERSION","AUTO")`, `web_add_auto_header` for headers on EVERY request with ONE value.
  Never global: authorization, proxy-authorization, cookie, dpop(-pf), origin, access-control-request-*, *csrf*/*xsrf*.
  `web_set_user` is in Action in all tools (converter NTLM / Kerberos too; collection-level auth is inherited).
  Its host (and DevWeb `setUserCredentials`' host) is the server key `HostParams.hostKey`: `host:port` only on a port other than
  80 / 443 (VuGen and DevWeb 26.3 match nothing else; DevWeb never matches `host:443`) — BUG-130. VuGen NTLM: never
  `OverrideNTLMCreds=1` (with `UseNativeNTLM=1` the engine signs in as its Windows account — BUG-131); `WebRecorderVersion`
  must be in `default.cfg` (without it VuGen answers NTLM with Basic — BUG-132). The user for VuGen NTLM is `DOMAIN\user`.
  Only servers the finished script writes are declared (`HostParams.usedKeys`; Studio reads `S._stActionC`).
- Action: a pointer comment; the `lre_dpop` / `lre_pkce` / `lre_jwt` / `lre_jwt_claims` helpers (globals.h, written from `shared/vugen-codegen.js` by Script Studio and the converter) load `lre-utils.js` again when the iteration's engine lacks it (VuGen empties its JS
  engine every new-user iteration — BUG-092) and start the DPoP key, so neither Action nor vuser_init has a loading block; the primary JWT is renewed by `_jwt_expires_at` (nine minutes), a per-request JWT is signed on every call (`lre_jwt_every_call` / `lre_jwt_claims_every_call`); one DPoP proof right before each request (htu = URL as sent;
  `ath` only when the request presents a token), think time between steps but not after the last,
  `Mode=HTTP` except page loads, 4-space indentation. DevWeb: `const App_Server = load.config.user.args["App_Server"] || 'host';`
  (user argument wins — checked with DevWeb, module level is fine), lower-case header names, `load.thinkTime`.
- Left out in Studio (and the HAR Explorer): browser prefetch of a page later opened (`recPrefetchDuplicates`), analytics / ads by
  server (`NOISY`, the SAME list in `VuGen-Recorder-state.js` and `VuGen-Script-Studio-constants.js`) and by path
  (`NOISY_URL`: Google `/ads/`, `/pagead/`).
- Studio: server rename in "Parameterization details" (`openHostRename` / `confirmHostRename` in studio-ui.js,
  dialog `#host-modal-overlay` in Studio.html, registered in portal/studio-page.js) → `S.hostNames` → `regenerateFromAdvisor({quiet:true})`.
- XPath: converter correlations from `xml2Json(...)` are XPath; DevWeb gets plain names (`/a/b` — no `local-name()`
  support), VuGen gets `local-name()` (namespace-aware) via `_vugenXpath`. A script's explicit extractor kind wins over
  the name-guessed type in VuGen.
- Sign-in of a converter request: `src/core/requestAuth.js` (`requestAuth(request, collection)` → basic / apikey / digest / other; `applyQueryKeys` right after parsing; `signInHost`) — both generators use it; Basic: DevWeb `load.utils.base64Encode` in the header (`_code` marker of `formatOptionsObject`), VuGen `perfx_basic` in globals.h. DevWeb `queryString` values are decoded (the engine encodes them). `tests/unit/converterAuth.test.js`; on the engines: mockproxy.js `/auth/…` checks the sign-in. Bruno: `src/parsers/brunoFormat.js` (pure) turns `.bru` text, the JSON export and a folder of files into the Postman shape the generators read (brunoParser.js `parseBrunoData`, `parseZip`, `readBruFolder`; ZIPs through `src/core/zipReader.js`, limits on files and size) — `tests/unit/brunoFormats.test.js` holds one journey in each format: the scripts must be equal. Converters: path variables (`/orders/:id`) are filled by the parser (`fillPathVariables` in src/core/utils.js; Postman `url.variable`, Bruno params of type path; none given → `{{id}}`, so it is a value to give) — BUG-171, `tests/unit/converterPathVars.test.js`. Requests in the order of the collection / test plan (`this.requests`; never folder by folder — BUG-158), one transaction per request (DevWeb `requestTxMap` keyed by the request object — BUG-164); DevWeb adds the Content-Type Postman adds by itself (`_impliedContentType`, BUG-165; the rule itself is `impliedContentType` in src/core/utils.js, both generators); DevWeb writes a body object only under application/json, else `JSON.stringify` (`_bodyAsJsonText`, BUG-168); VuGen multipart = `generateWebSubmitData` (BUG-166); only JSON bodies are compacted (BUG-167); `tests/unit/converterBodies.test.js`; JMeter data files: `nameUploadedCsvFiles` / `copyUploadedCsvFiles` (jmx-converter, BUG-159). `tests/unit/converterOrderAndData.test.js`.
- Converter VuGen: auto headers live in `this._autoHeaderBlock` (written into vuser_init) — `generate()` scans it for
  undeclared `{params}` too; `tidyC` collapses blank-line runs.
- Proof: `regression-tests/tools/engines/` — `mockproxy.js` (TLS test proxy, HAR replay, DPoP verifier), `runvugen.js` /
  `rundevweb.js` (real engines), `wirediff.js`, `withkeys.js` (throwaway key + cert for the sample collections),
  `convwire.sh` / `studiowire.sh`, `lrehelpers.js` (the `lre_` helpers on the real VuGen engine, 16 checks on the wire), `lrebaseline.js` (JWT + DPoP scripts on the real VuGen engine with a chosen `lre-utils.js`, every assertion and proof verified; the same checks as `tests/unit/lreUtilsCharacterization.test.js`). Compare old vs new on the wire before changing generated code.

## Global State Object `S` (studio-app.js)
```
S.entries1        — full HAR entries array (ALL entries, including filtered)
S.correlations    — [{name, sourceIdx, extractorType, extractorConfig, usages[]}]
S.advisorCandidates — [{id, value, source, usages, status, ...}]
S.params          — parameterization entries
S.scripts         — generated script files map
S.auth            — detected auth config
S.hasDpop         — DPoP enabled flag
S.harPages        — Map<pageref, title> built from har.log.pages[] (extension HARs only; empty for bookmarklet HARs)
S.bgDecisions     — Map<requestId, 'once'|'periodic'|'all'> — background traffic classification from Phase 5
```

## CRITICAL Architecture Rules (NEVER BREAK THESE)

### 1. Index Rule
All `sourceIdx`, `reqIdx`, `entryIdx` in correlations/usages ALWAYS reference `S.entries1` (the FULL array including filtered entries). Never reindex after filtering.

### 2. Filtered Entry Rule
`e.filtered` and `e.isMarker` entries MUST be skipped in:
- All dropdowns
- All scans (body, header, query)
- All advisor detection loops
Never remove them from `S.entries1`.

### 3. URL Rule
NEVER use `new URL()` on URLs that may contain `{{variables}}` — it encodes braces to `%7B%7B`. Use manual string splitting (`url.split('?')`).

### 4. Event Storage Rule
Bruno/Postman events are stored in `req.tests[]` NOT `req.event[]`. Always use:
```javascript
const events = req.tests || req.event || [];
```

### 5. studio-advisor.js Independence Rule
`studio-advisor.js` has ZERO dependencies on other modules. It only reads `S.entries1` and `S.correlations`. Never import/call other modules from it.

### 6. Body Substitution Sentinels
Sentinels are only used in `studio-codegen.js` (client-side Studio). The server-side generators use `replaceParameters()` directly on `{{varName}}` syntax.

| Sentinel | Meaning | Generated expression |
|----------|---------|---------------------|
| `\x00DYNSTART_name\x00DYNEND` | Correlation value | `${load.global.name}` |
| `\x00DYNJSON_name\x00DYNEND` | Correlation value needing JSON re-escape | `${JSON.stringify(load.global.name\|\|'').slice(1,-1)}` |
| `\x00DYNRND_name\x00DYNEND` | Random element of an extracted array (a rebuilt list's standalone value) | `${load.global.name[Math.floor(Math.random()*load.global.name.length)]}` |
| `\x00PARAM_key\x00PARAMEND` | Parameter value | `${load.params.key}` |
| `\x00PARAMJSON_key\x00PARAMEND` | Parameter value needing JSON re-escape | `${JSON.stringify(load.params.key\|\|'').slice(1,-1)}` |
| `@@ARRAY_RECONSTR_key@@` | Array reconstruction | `${JSON.stringify(_key_arr)}` |
| `\x00SRVHOST_VarName\x00` | Host parameterization | `${VarName}` |

**Resolution order** in `genMainJS()` (order matters — ARRAY_RECONSTR mutates the body object first):
`@@ARRAY_RECONSTR@@` → `DYNSTART` → `DYNRND` → `DYNJSON` → `PARAM` → `PARAMJSON`

**Unresolved sentinels** produce silently broken output (NUL bytes in JS source or C string truncation at first NUL).

### 7. Extractor Types
| Type | DevWeb | VuGen C |
|------|--------|---------|
| `jsonpath` | `new load.JsonPathExtractor(name, path)` | `web_reg_save_param_json(...)` |
| `boundary` + `all` | Script Studio list (editor's List: the text of repeated tags): `occurrence: load.ExtractorOccurrenceType.All` (array) | `Ord=ALL` → `{name}_1..N` + `_count` |
| `regexp` + `all` | Script Studio list of an attribute (`<option\b[^>]*?\svalue="([^"]*)"` — any attributes first; `StudioEdit.attrPattern`, Advisor `_advSelectScan`): `RegexpExtractor` with `occurrence: All` | `web_reg_save_param_regexp` with `Ordinal=ALL` |
| `jsonpath+selectAll` | third arg `true` (boolean); runtime stores result as **JS array** at `load.global.name` (NOT `name_1`/`name_count`); a use with a place (`listIdx`) sends `load.global.name[K-1]` (`_listRef`, studio-codegen.js — BUG-150) | `SelectAll=Yes`; VuGen stores `{name}_1..N` + `{name}_count`; a use with a place sends `{name_K}` |
| `boundary` | `new load.BoundaryExtractor(name, {leftBoundary, rightBoundary, scope: load.ExtractorScope.Body})` | `web_reg_save_param(LB=..., RB=...)` |
| `boundary_header` | `devwebHeaderExtractorDecl`: `new load.BoundaryExtractor(name, {leftBoundary, rightBoundary, scope: load.ExtractorScope.Headers})`, right boundary `""` when the stored one is a line ending (the engine reads each header with no line ending); a query value by `RegexpExtractor` (the engine sorts a followed `Location` query) — BUG-125 | `web_reg_save_param(LB/IC=..., RB=..., Search=Headers)` (`LB/IC` when the left boundary starts with a header name); a query value by `web_reg_save_param_regexp(..., SEARCH_FILTERS, "Scope=Headers", LAST)` — BUG-126, BUG-127 |
| `regexp` | `new load.RegExpExtractor(name, pattern)`; Script Studio (editor's Regex, `{pattern}`): `new load.RegexpExtractor(name, {expression, flags: ""})` — the first group | `web_reg_save_param_regexp(...)` (Studio: `Group=1`, `Ordinal=1`) |
| `xpath` | Script Studio (editor's XPath, `{path}`): `new load.XpathExtractor(name, path)` — plain names match in any namespace | `web_reg_save_param_xpath(...)` with `VugenCodegen.vugenXpath(path)` (`local-name()` steps; the converter's `_vugenXpath` calls the same rule) |
| `html` | `new load.BoundaryExtractor` with HTML-aware boundaries | `web_reg_save_param` with HTML boundary pair |
| list use (`corr.list`) | on `jsonpath+selectAll` / `boundary+all`: `pick` random / rotate → `load.global.name_selected`, picked after the list is stored; nth → `name[N-1]` (`_listRef`, `_listPicker`). The old `random_select` type is gone (REFACTOR-002) | random / rotate → `{name_selected}` from a `web_js_run` before the first use; nth → `{name_N}` |
| `array_reconstruct` | IIFE `.map()` over `load.global.anchorVar` (JS array) | `web_js_run` builder + `_count`/`_N` indexing |
| `uuid` | Script Studio (a value made in the browser, Generate a UUID → `cand._gen`): `load.global.name = load.utils.uuid();` before the first written request that sends that recorded value, never inside `Promise.all` (those requests stay out of concurrent groups) — `_uuidSets` in studio-codegen.js; no extractor (`_noExtractor`), `sourceIdx: -1`, `extractorConfig.value` = the recorded value (one correlation per value: renewed where recorded) | `perfx_uuid("name");` at the same place; `PERFX_RAND_C` (`perfx_r16`: two `rand()` calls mixed, `srand` once per Vuser from `time` and `lr_whoami`; `perfx_r32`; `perfx_uuid` v4) at the top of Action.c when a `uuid` or `generate` correlation is used — the `generate` tokens use them too (BUG-152). The converter writes the same helpers in globals.h (`gen_uuid` …, JSR223 `UUID.randomUUID()` → `gen_uuid("_uuid")`). Editor: kind `uuid` = **Generate (UUID)** for any value (`_gen`) |
| `cookie` | suppressed when ALL usages are in cookie headers; emitted as boundary extractor when mixed usage | suppressed when ALL usages are in cookie headers |

### 8. lre-utils.js / lre-utils.dat MUST be ES3 — `node --check` does NOT verify this
VuGen's `web_js_run` JS engine only accepts ES3-level syntax: no trailing commas in
object/array literals or function calls, no `let`/`const`/arrow functions/`Map`/`Set`/
template literals/`for...of`/destructuring. `node --check` (or any Node.js execution) is
**useless** as a compatibility gate for this specific file — Node's parser has accepted
every one of those constructs since ES5/ES2015 and will silently pass code that VuGen's
real engine rejects with a parse error at runtime (`SyntaxError`, sometimes reported as the
unrelated-looking `invalid label`).

This has broken production code twice from the exact same root cause (trailing commas):
BUG-040 (21 instances, in function-call args and array literals) and a follow-up (3 more
instances, this time in **object literals** — a category BUG-040's cleanup didn't check —
found only after a real user hit a VuGen runtime error running a DPoP script).

**Always run `tests/unit/lreUtilsEs3Compat.test.js`** (parses both files with `acorn` at
`ecmaVersion: 3`) after ANY edit to `lre-utils.js` — update `lre-utils.dat` identically
(`cp lre-utils.js lre-utils.dat`) and re-run the test to confirm both still parse. `git diff
lre-utils.js lre-utils.dat` should always be empty.

The library also holds a 63-point comb table for the ECDSA base point (`_COMB_HEX`): `node scripts/lre-comb-table.js --check` proves it is the right one; never edit it by hand. RSA signing uses the key's prime factors (CRT) when present, with a check and a fallback. Both are covered by `tests/unit/lreUtilsEcdsaTable.test.js`, `lreUtilsRsaCrt.test.js` and `lreUtilsCharacterization.test.js` (`LRE_UTILS_PATH=<file>` runs them on another copy), and on the real VuGen engine by `regression-tests/tools/engines/lrebaseline.js`.

## Body Generation: DevWeb vs VuGen

### DevWeb (JavaScript)
- Body emitted as template literal when dynamic: `` body: `{"key":"${load.global.token}"}` ``
- Body emitted as JS object when static (via `_renderJsVal`)
- Large bodies: inline JS object

### VuGen C
- Body emitted as C string inline `"Body=..."` or split across multiple string literals
- Body ALWAYS goes through `escBodyBinary()` — escapes `"→\"`, `\→\\`, `\n→\n`
- Parameters use `{paramName}` syntax substituted at runtime
- Correlations use `{corrName}` syntax

## Correlation Advisor: Key Functions
| File | Function | Purpose |
|------|----------|---------|
| studio-advisor.js | `advisorScan()` | Main entry — phases 1-4 |
| studio-advisor.js | `_advExtractResponseValues()` | Phase 1: walk all response bodies |
| studio-advisor.js | `_advCrossReference()` | Phase 2: find values in later requests |
| studio-advisor.js | `_advCsrfScan()` | Phase 2.5: detect CSRF tokens by field NAME (`_CSRF_FIELD_RE`, 14 patterns); backward-scans all preceding responses (including HTML); the extractor is a boundary read from that page (`_extract`, BUG-143) |
| studio-advisor.js | `_advHiddenFieldScan()` | Phase 2.6: form fields whose value the nearest earlier page sent in an HTML hidden input, under any name; generated-looking values only (BUG-141) |
| studio-advisor.js | `_advHtmlValueExtractor()` | Boundary for a value in an HTML / text response, read from the page (`name="x" value="` … `"`) and widened until its first match is the value; used by Phases 2.5 and 2.6 |
| studio-advisor.js | `_advSelectScan()` | Phase 2.7: a `<select>` (options written `<option value="`) with generated-looking options, one sent back later → one High list candidate (`_select`, `_extract` boundary + `all`, `_range`, uses with `tokenValue` / `listIdx`); single candidates for its values from that page are dropped |
| studio-advisor.js | `_advPatternScan()` | Phase 3: JWT/UUID pattern detection (JSON leaves, or a plain-text body; a form body is never one value — BUG-144) |
| studio-advisor.js | `_advUuidScan()` | Phase 3b: a UUID that is a whole request header value (not cookie, referer, origin, host, sign-in, DPoP) or a whole query value, not already a candidate; browser-made UUIDs then get every place they are sent (`_advFindUsages`) and the name of their first field. `advisorCanGenerate` / `advisorSetGenerate(id, on)` (studio-ui.js) → `cand._gen = {kind: "uuid"}` → `advisorToCorrelation` → type `uuid` (BUG-151) |
| studio-advisor.js | `_advMadeInBrowser()` | A value no earlier response has (body or headers, as written or URL-encoded; left-out responses count) and no source → `c._browser` (set in `advisorScan`); `advisorCanAccept(c)` (studio-ui.js) refuses it unless `_edit` / `_gen` — used by advisorAccept, Apply, the footer, the table and the editor (BUG-151) |
| studio-advisor.js | `_advBoundaryFromResponses()` | A value with no JSON path: boundaries from the response that has it (the card's source, else the nearest earlier one), first match = the value — used by `advisorToCorrelation` before the 8-character fallback (BUG-144) |
| studio-advisor.js | `_advMergeArrayCandidates()` | F1: merge array siblings → SelectAll; each use keeps its value + place (`tokenValue`, `listIdx` via `_advListPos`; values from another response: no place, not replaced) — BUG-150 |
| studio-advisor.js | `_advDetectArrayGroups()` | F2: detect array reconstruction |
| studio-advisor.js | `advisorToCorrelation()` | Convert candidate → S.correlations entry (`_edit` first, then `_engineCorr`: the engine's extractor, its own uses and settings) |
| studio-advisor.js | `advisorMirrorEngine(outKeys)` | The engines' own correlations as candidates already in the script (`_engineCorr`, `_engineKey` = `advisorEngineKey`, `_fixed` for PKCE / rebuilt arrays); outKeys taken out again (Skipped). `advisorEngineUntouched(c)` = still the engine's correlation. Page hooks in analyze(): `studioBeforeRead` (before the reset), `studioAfterAdvisor` (after the scan) — studio-corr.js |
| studio-advisor.js | `advisorAddManual()` | Manual correlation via field browser |
| studio-ui.js | `renderAdvisorPanel()` | Render candidate cards |
| studio-ui.js | `_advCardHtml()` | HTML for one candidate card: **Source** / **Replaced in** as "#id METHOD /path" (`_advReqLink`, `_advWhere`; a click → `advisorOpenRequest` → `SSW.openDetails`), "+n more" → `advisorShowUses` (dialog `#adv-uses-dlg`, every place) |
| studio-ui.js | `advisorAcceptAllHigh()` | "Accept all high (n)" in the footer (`#adv-btn-allhigh`, added by `_advUpdateFooter`) |
| studio-ui.js | `openAdvisorModal()` | Open Add Manual modal |
| studio-ui.js | `advisorApplyAndRegen()` | Accept candidates + regenerate |
| studio-ui.js | `submitPasteCorrelate()` | Paste & Detect → an Advisor card via `advisorAddManual` + `_paste` (exact extractor), applied at once; source `_pcFindSource`, safe boundary `_pcSafeOccurrences`; names via `_advSafeVarName` |

Route registration: `tests/unit/serverRoutes.test.js` starts the real app (free port, throwaway database and admin token) and checks every route at the bare root and under `/converter`, each with its own answer (never the catch-all 404); signed out, every admin data address gives the sign-in page. Add a row there for every new route.

## Session-End Checklist (run after EVERY code change session)
- [ ] Impact analysis was done for any non-trivial change (see `DEVELOPMENT-RULES.md`)
- [ ] `node --check` on all modified .js files
- [ ] Unit tests written/updated for new or changed functions
- [ ] Update `BUGS.md` at the repo root (mark fixed, add discovered)
- [ ] Update `memory/state.md`
- [ ] Update `Docs/CORRELATION-LOGIC-EXPLAINED.md` if correlation logic changed
- [ ] Commit and push only when the user asks
- [ ] No `console.error` or unhandled exceptions in modified code paths

## CSS / Design System
**`src/web/public/portal/ds.css` is the design system (v4)** — tokens `--ds-*` for both themes and shared
components `ds-btn`, `ds-card`, `ds-chip`, `ds-tile`, `ds-seg`, `ds-tabs`, `ds-panel`, `ds-table`, `ds-code`,
`ds-drop`, `ds-note`, the tool start `ds-start` > `ds-start-cards` (two cards, centred: the main action + `ds-what` "What it does" with `ds-what-lead`, `ds-steps-line`, `ds-what-sep`; under the short band `ds-band-short` — used by the converters, Workload Modeller, Results Analyser, HAR Explorer), and (v5) the tool header band `ds-band` (soft blue, edge to edge; `ds-band-title` icon tile + h1,
`ds-band-lead`, `ds-flow` three-step picture with `is-tool`, `ds-hand` handwritten caption; the page sets `--band-top` = its top
padding) — the Home page's look on every tool page. Every tool uses the panel layout `ds-band-panel` (tool name + `ds-band-tag`
tagline, short lead, the picture in a soft panel, the note in a tilted card; in the portal, converter.css / help.css narrow the
breakpoints with their container width because the window width includes the sidebar). Loaded first by index.ejs, Studio.html, HarExplorer.html and the Results Analyser page; the
portal's older tokens (`--bg`, `--text`, `--glass` …) are mapped onto it in shell.css. Purple brand on every tool: `portal/brand.css` applies to tool pages (`<html data-portal-tool>`: Script Studio, HAR Explorer, Results Analyser) and, inside the portal, to elements with class `ds-brand` (the Postman / Bruno + JMeter panel); the Workload Modeller has its own block at the end of `workload-modeller/web/app.css`. The portal page (index.ejs: Home, Help, the shell) and the admin pages take it whole (<html class="ds-brand-all">), so every page is purple. Where the rules below say blue, read: the page's brand accent. A ghost button (`ds-btn-ghost`) with words has an outline; an icon-only one (`ss-icon`, `icon-btn`, `icon`, `hx-hide`) has none. Rules: one brand blue for
actions (one primary button per area), tool colours only on icons, sentence case, pages use the full width
beside the sidebar (`--ds-page-max: 100%`), no emoji in the interface (SVG line icons).
The admin pages use it too: `src/web/views/admin.ejs` links `portal/ds.css` (prefix from `adminBase`); the sign-in page
(`adminLoginHtml()` in server.js) carries the same tokens inline. Admin reports: `src/analytics/exporters/{xlsx,docx}.js`.
Portal design rules (checked by the design audit — `regression-tests/tools/audit/audit.js`, every section, both themes; controls checked one by one — overlap, clipped text, names, keyboard focus, sideways scroll (the page, or a control only reachable by scrolling a panel sideways), a button with words that looks like text, a pop-up a click outside does not close, a table not laid out as a table or its rows on top of each other — by `regression-tests/tools/audit/review.js` at five widths, both themes; run its `--selftest` after changing it; a mockup goes through both with `audit/mock.js <mockup.html> --inventory=<file.md>`, plus main button in view, nothing touching, nothing cut off, every inventory item on a screen):
- One text font (system: Segoe UI on Windows) + one code font (Cascadia Code / Consolas); no web-font requests.
  One agreed exception: the Home picture caption uses Windows' handwriting font (Segoe Print — installed, not downloaded).
- Font weights 400 / 600 / 700 ONLY. Segoe UI has no 500/650/750/800/850 face — 750+ renders as Segoe UI Black (blocky).
  `b, strong { font-weight: 700 }` everywhere (the default "bolder" turns bold-in-bold into 900). Controls inherit the font.
- Text contrast ≥ 4.5:1 in both themes (muted text: dark #8191ab, light #56677f; light-theme blue #2563eb;
  white text only on deep colours — tool colour mixed ~58% with black).
- Shapes: cards / panels 16px, tiles 12px, buttons 10px (small 9px, large 12px).
The classic Studio stylesheet `VuGen-Script-Studio.css` has its own tokens in `:root`; `portal/studio.css` maps them onto the portal palette.
Key token groups there: `--bg-*`, `--text-*`, `--accent-*`, `--border-*`, `--radius-*`, `--shadow-*`
Component naming: `.adv-*` (advisor), `.corr-*` (correlations), `.param-*` (parameters), `.studio-*` (main studio).
Theme: `data-theme="dark|light"` on `<html>`; dark is the default.

## Auto-maintenance Conventions
- **`Docs/` is local-only** (in `.gitignore`, removed from GitHub history) — never `git add -f` it.
- **After bug fix**: move the row in `BUGS.md` (repo root) to "Fixed — not released yet" with the cause and fix; add an entry to `CHANGELOG.md`
- **After new feature**: Add one-liner to relevant section in `Docs/FUNCTIONAL-SPEC.md`; add an entry to `CHANGELOG.md`
- **After correlation change**: Update `Docs/CORRELATION-LOGIC-EXPLAINED.md`
- **Always**: Update `memory/state.md` with current feature status
- **CHANGELOG.md**: at the project root, newest first. New entries go under "Not released yet" in their area (Portal, Performance, Results Analyser, CDP Recorder, Script generation, Recorder and Script Studio, Server) as a `####` heading; at release time they move under the version. Never summarise away old entries. When it exceeds ~1 year of entries, move older versions to `CHANGELOG-ARCHIVE.md`.
- **BUGS.md**: sections Open bugs · Known limitations · Fixed — not released yet · Fixed in released versions (by version) · Performance · Refactors · Process improvements. When the fixed list grows very long, move old versions to `BUGS-ARCHIVE.md` (repo root).
- **Generic wording in every file**: never write company or client names, internal host names, user names, local folder paths, the GitHub account, repository name or URL, branch names, or commit IDs into documents, code comments, tests or commit messages — use `example.com` style names, and refer to a version number or describe the change. No `---` divider lines in documents.

## Known Governance Gaps (track, don't ignore)
- **`processField()` untested** — inner closure of `genParamSuggestions()` in `studio-codegen.js`; not directly accessible. Requires refactoring to export or testing via `genParamSuggestions()`. Lowest-priority remaining gap.
- **`/regression-tests/` has no pipeline cases yet** — `run-all.sh` is a skeleton with no expected outputs captured. Old-against-new comparison is done with `regression-tests/tools/` (see its README).
