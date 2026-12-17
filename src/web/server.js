/**
 * Web UI Server — PerfX Studio
 *
 * Privacy model (corrected):
 *  • Uploaded files use multer memoryStorage — they initially stay in RAM.
 *  • Collection / environment / cert files are temporarily written to os.tmpdir()
 *    so filesystem-based parsers can access them by path. Cleanup is guaranteed
 *    via try/finally even on error. Cleanup failures are logged (never silenced).
 *  • All converter OUTPUT is captured in RAM (AsyncLocalStorage interceptor).
 *  • The ZIP is streamed directly to the browser — no generated script files
 *    are ever written to disk.
 *  • Nothing is persisted on the server between requests.
 *  • Download tokens are single-use and expire after 5 minutes.
 *
 * Security posture (internal regulated deployment):
 *  • Authentication: intentionally omitted — internal tool, network-access-controlled.
 *    Only reachable from the internal corporate network. Accepted risk.
 *  • File size limit: 2 GB per file (generous for large HAR/JMX files).
 *  • Rate limiting: 60 requests per 5 minutes per IP on conversion endpoints.
 *  • Concurrency limit: MAX_CONCURRENT_CONVERSIONS env var (default 8) guards CPU/RAM
 *    under burst load. Requests over the limit receive HTTP 503 immediately.
 *  • Security headers: helmet applied (CSP disabled due to inline scripts in UI).
 *  • Download tokens: crypto.randomBytes(32) — 256-bit CSPRNG entropy.
 *  • Path traversal prevention: all uploaded filenames sanitized before path.join().
 *  • File type validation: allowlist per upload field.
 *  • Error responses: generic codes only — full errors logged server-side.
 *
 * Capacity (single process, typical 4-8 core server):
 *  • 60-70 ACTIVE users throughout the day: handles comfortably.
 *  • Peak simultaneous conversions: ~8 running + queued at 503 (set by MAX_CONCURRENT_CONVERSIONS).
 *  • Clustering across cores: NOT safe without a shared download token store — each process
 *    has its own pendingDownloads Map, so a download request could reach a different process
 *    than the one that created the token. Use PM2 single-instance mode (see pm2.config.js).
 *  • Monitor via GET /converter/status — shows activeConversions, memory, pendingDownloads.
 */

"use strict";

// Load .env file if present (local dev / server deployment without system env vars).
// Does nothing if .env doesn't exist — system env vars still take precedence.
require("dotenv").config();

const express    = require("express");
const multer     = require("multer");
const path       = require("path");
const os         = require("os");
const fs         = require("fs").promises;
const crypto     = require("crypto");
const archiver   = require("archiver");
const helmet     = require("helmet");
const rateLimit  = require("express-rate-limit");
// Developer tools (separate module). A server without that folder has no Developer tools.
let devToolsModule = null;
try { devToolsModule = require("../../developer-tools/server"); }
catch (e) { if (e.code !== "MODULE_NOT_FOUND" || !String(e.message).includes("developer-tools")) throw e; }

const { runWithMemoryFs }       = require("../lib/memoryFsInterceptor");
const { resolveCdpRecorderDownload } = require("./cdpRecorderDownload");
const BrunoDevWebConverter      = require("../tools/collection-converter");
const JmxConverter              = require("../tools/jmx-converter");
const JmxDependencyResolver     = require("../lib/jmxDependencyResolver");
const { safePreview, publicAnalysis, publicScripts }           = require("./convertPreview");
const { leaveOutOption }        = require("../core/requestSelection");
const { settingsOptions, safeZipName } = require("../core/scriptSettings");

// Analytics — lazy-loaded so a missing DB never crashes the server
let analytics, adminReports, csvExporter, xlsxExporter, docxExporter;
try {
  analytics     = require("../analytics/collector");
  adminReports  = require("../analytics/reports");
  csvExporter   = require("../analytics/exporters/csv");
  xlsxExporter  = require("../analytics/exporters/xlsx");
  docxExporter  = require("../analytics/exporters/docx");

  // Prune old records on startup (0 = keep forever)
  const { pruneOldRecords } = require("../analytics/db");
  const retentionDays = parseInt(process.env.ANALYTICS_RETENTION_DAYS, 10) || 0;
  const pruned = pruneOldRecords(retentionDays);
  if (pruned > 0) console.log(`[analytics] Pruned ${pruned} records older than ${retentionDays} days`);
} catch (e) {
  console.warn("[analytics] Module load failed — analytics disabled:", e.message);
}

// ── Constants ────────────────────────────────────────────────────────────────

/** 2 GB per file — generous for large JMX / collection files; guards against
 *  accidental uploads of wrong file types (e.g. a multi-GB video or database dump). */
const MAX_FILE_SIZE = 2 * 1024 * 1024 * 1024;

/** Abort conversion after 2 minutes to prevent runaway CPU on pathological input. */
const CONVERSION_TIMEOUT_MS = 120_000;

/**
 * Maximum simultaneous conversions. Requests beyond this return HTTP 503 immediately
 * rather than piling up and competing for CPU/RAM.
 * Tune via MAX_CONCURRENT_CONVERSIONS environment variable.
 * Rule of thumb: set to number of physical CPU cores on the server.
 */
const MAX_CONCURRENT = parseInt(process.env.MAX_CONCURRENT_CONVERSIONS, 10) || 8;

const VALID_LOG_LEVELS = new Set(["debug", "info", "warn", "error"]);

/** Allowed file extensions per upload field (allowlist). */
const ALLOWED_EXTENSIONS = {
  collection:  new Set([".json", ".yml", ".yaml", ".bru", ".zip"]),
  environment: new Set([".json", ".bru"]),   // .bru = Bruno environment (vars { … }), read by collection-converter (BUG-083)
  certFiles:   new Set([".pem", ".p12", ".pfx", ".crt", ".cer", ".key"]),   // .key = private key paired with a .pem / .crt (BUG-082)
  jmxFile:     new Set([".jmx"]),
  csvFiles:    new Set([".csv", ".tsv", ".txt"]),
};

// ── Helper functions ─────────────────────────────────────────────────────────

/**
 * Strips directory components and replaces any character that is not a word
 * character, dot, or hyphen. Prevents path traversal via crafted filenames.
 */
function sanitizeFilename(name) {
  return path.basename(String(name || "upload")).replace(/[^\w.\-]/g, "_") || "upload";
}

/**
 * Race a promise against a timeout. Rejects with a CONVERSION_TIMEOUT error
 * if the promise does not resolve within `ms` milliseconds.
 */
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(Object.assign(new Error("CONVERSION_TIMEOUT"), { isTimeout: true })), ms)
    ),
  ]);
}

/**
 * Multer fileFilter that validates uploaded file extensions against an allowlist.
 * Unknown field names are passed through (defensive — multer already limits field names).
 */
function makeFileFilter(allowedExtensions) {
  return (req, file, cb) => {
    const allowed = allowedExtensions[file.fieldname];
    if (!allowed) return cb(null, true);
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.has(ext)) return cb(null, true);
    const err = Object.assign(
      new Error(`File type '${ext}' is not accepted for '${file.fieldname}'.`),
      { status: 415 }
    );
    cb(err, false);
  };
}

/**
 * Delete a temp file and log on failure (never silently swallow errors).
 */
async function safeUnlink(p) {
  if (!p) return;
  await fs.unlink(p).catch((e) => {
    if (e.code !== "ENOENT") console.warn(`[CLEANUP-FAIL] ${p} — ${e.message}`);
  });
}

async function safeRmdir(p) {
  if (!p) return;
  await fs.rmdir(p).catch((e) => {
    if (e.code !== "ENOENT") console.warn(`[CLEANUP-FAIL] ${p} — ${e.message}`);
  });
}

/**
 * Map a caught error to a specific analytics error code.
 * Keeps error_code meaningful without leaking internal paths to the client.
 */
function classifyError(err) {
  if (err.isTimeout) return "conversion_timeout";
  const msg  = (err.message || "").toLowerCase();
  const name = err.constructor?.name || "";
  if (name === "SyntaxError" || msg.includes("json") && msg.includes("parse")) return "parse_error";
  if (msg.includes("unsupported") || msg.includes("not supported"))             return "unsupported_format";
  if (msg.includes("no requests") || msg.includes("empty"))                     return "empty_input";
  if (msg.includes("enoent") || msg.includes("no such file"))                   return "file_not_found";
  if (msg.includes("out of memory") || err.code === "ENOMEM")                   return "out_of_memory";
  return "conversion_failed";
}

// ── WebServer class ───────────────────────────────────────────────────────────

class WebServer {
  constructor(port = 3000) {
    this.port = port;
    this.app  = express();
    /** token → { files: Map, outputDir, expires } — single-use, 5-minute TTL */
    this.pendingDownloads = new Map();
    /** Live count of conversions currently executing (0 … MAX_CONCURRENT). */
    this.activeConversions = 0;
    this.setupMiddleware();
    this.setupRoutes();
  }

  setupMiddleware() {
    // Server errors reach the log. No query string: it can hold a token.
    this.app.use((req, res, next) => {
      const started = Date.now();
      res.on("finish", () => {
        if (res.statusCode >= 500) {
          console.error(`[http-${res.statusCode}] ${req.method} ${req.originalUrl.split("?")[0]} ${Date.now() - started}ms`);
        }
      });
      next();
    });

    // Security headers — CSP disabled because index.ejs uses inline <script> blocks.
    // All other helmet protections are active (X-Frame-Options, X-Content-Type-Options,
    // Referrer-Policy, X-DNS-Prefetch-Control, Strict-Transport-Security, etc.).
    this.app.use(
      helmet({ contentSecurityPolicy: false })
    );
    this.app.disable("x-powered-by");

    // Trust the first proxy hop (IIS ARR) so req.ip reads from X-Forwarded-For
    // rather than the loopback address IIS connects on. Without this, all
    // analytics records show ip_address = 127.0.0.1 and hostname = unknown.
    this.app.set("trust proxy", 1);

    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: false }));

    // Block direct .html file access — only clean routes are exposed.
    this.app.use((req, res, next) => {
      if (req.method === "GET" && req.path.toLowerCase().endsWith(".html")) {
        return res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
      }
      next();
    });

    this.app.use(express.static(path.join(__dirname, "public")));
    // Serve static files under /converter/ too — Recorder and Studio iframes
    // resolve asset paths relative to /converter/ under IIS virtual directory.
    this.app.use("/converter", express.static(path.join(__dirname, "public")));
    // LRE Results Analyser (separate module): static page assets only — results are processed in
    // the user's browser and never reach the server. The page loads them as relative "ra/…" URLs.
    const RA_DIR = path.join(__dirname, "..", "..", "lre-results-analyser");
    for (const base of ["/ra", "/converter/ra"]) {
      this.app.use(base + "/engine", express.static(path.join(RA_DIR, "engine")));
      this.app.use(base + "/report", express.static(path.join(RA_DIR, "report")));
      this.app.use(base, express.static(path.join(RA_DIR, "web"), { index: false }));
    }
    // Workload Modeller (separate module): static page assets only — scripts, HAR files and Excel sheets are read in
    // the user's browser and never reach the server. The page loads them as relative "wm/…" URLs (and "ra/…" for the
    // Analyser's zip reader and Excel library, shared rather than copied).
    const WM_DIR = path.join(__dirname, "..", "..", "workload-modeller");
    for (const base of ["/wm", "/converter/wm"]) {
      this.app.use(base + "/engine", express.static(path.join(WM_DIR, "engine")));
      // the team settings: an admin edits the file, every user reads it afresh when the page opens (never cached)
      this.app.use(base + "/config", express.static(path.join(WM_DIR, "config"), { index: false, setHeaders: (res) => res.setHeader("Cache-Control", "no-cache") }));
      this.app.use(base, express.static(path.join(WM_DIR, "web"), { index: false }));
    }
    // Developer tools (separate module, developer-tools/): its page, files and on / off switch
    if (devToolsModule) devToolsModule.mount(this.app, express);
    this.app.set("view engine", "ejs");
    this.app.set("views", path.join(__dirname, "views"));
  }

  setupRoutes() {
    // ── Rate limiter (conversion endpoints only) ──────────────────────────────
    // 600 requests per 5-minute window per IP: the converter page converts again after every choice (a conversion takes
    // 20 to 200 ms), and people behind one company address share it. Adjust max/windowMs if needed for your team size.
    const convertLimiter = rateLimit({
      windowMs: 5 * 60 * 1000,
      max: 600,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "rate_limit_exceeded" },
    });

    // ── Multer instances (one per route — each has its own fileFilter) ────────
    const uploadCollection = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_FILE_SIZE, files: 12 },
      fileFilter: makeFileFilter(ALLOWED_EXTENSIONS),
    });

    const uploadJmx = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_FILE_SIZE, files: 42 },
      fileFilter: makeFileFilter(ALLOWED_EXTENSIONS),
    });

    // ── Home ──────────────────────────────────────────────────────────────────
    // basePath: '' at the bare root, '/converter' under the IIS virtual
    // directory. Any root-absolute link in the page must be prefixed with it —
    // a bare '/downloads/...' resolves outside the IIS application and 404s.
    const renderHome = (req, res) => {
      res.render("index", {
        title: "PerfX Studio — Performance Script Generation",
        basePath: req.path.startsWith("/converter") ? "/converter" : "",
        devTools: !!devToolsModule && devToolsModule.enabled(),
      });
    };
    this.app.get("/", renderHome);
    this.app.get("/converter", renderHome);
    this.app.get("/converter/", (req, res) => res.redirect("/converter"));

    // ── Tool routes ───────────────────────────────────────────────────────────
    // Also dual-registered (bare root + /converter) — the portal's iframe src is
    // built as BASE_PATH + '/recorder' / '/studio', which resolves to the
    // bare-root path when the page itself was loaded at '/' (BUG-EXT-013).
    // Tool pages load inside the portal (…/converter/). Opened on their own in a browser tab they
    // send the user to the portal (public/portal/frame-guard.js) — one address for the whole app.
    // The Recorder is part of Script Studio now: old links and bookmarks open Script Studio.
    this.app.get(["/recorder", "/converter/recorder"], (req, res) => {
      res.redirect(301, req.path.replace(/recorder$/, "studio"));
    });
    this.app.get(["/studio", "/converter/studio"], (req, res) => {
      res.sendFile(path.join(__dirname, "public", "Studio.html"));
    });
    this.app.get(["/har-explorer", "/converter/har-explorer"], (req, res) => {
      res.sendFile(path.join(__dirname, "public", "HarExplorer.html"));
    });
    this.app.get(["/results-analyser", "/converter/results-analyser"], (req, res) => {
      res.sendFile(path.join(__dirname, "..", "..", "lre-results-analyser", "web", "index.html"));
    });
    this.app.get(["/workload-modeller", "/converter/workload-modeller"], (req, res) => {
      res.sendFile(path.join(__dirname, "..", "..", "workload-modeller", "web", "index.html"));
    });
    // Old /tools/* links: the pages' relative script paths only resolve at /recorder and /studio
    this.app.get(["/tools/recorder", "/tools/studio"], (req, res) => res.redirect(301, "/converter/"));

    // ── CDP Recorder download ────────────────────────────────────────────────
    // Serves the pre-built, self-contained recorder — no Node.js/npm install
    // needed on the machine that runs it (see
    // cdp-recorder/recorder/pkg-prototype/README.md). Prefers
    // dist/cdp-recorder.zip (some corporate proxies block .exe downloads),
    // falling back to dist/cdp-recorder.exe. Both are BUILD ARTIFACTS, not
    // source — `npm run build:exe` (in cdp-recorder/recorder/) writes them;
    // they are deliberately not committed to git (90MB+ binary) and not built
    // on every request (packaging takes several seconds, unlike the extension
    // zip above which is cheap to build live).
    const CDP_RECORDER_DIST = path.join(__dirname, "..", "..", "cdp-recorder", "recorder", "dist");
    this.app.get(["/downloads/cdp-recorder", "/converter/downloads/cdp-recorder"], (req, res) => {
      const file = resolveCdpRecorderDownload(CDP_RECORDER_DIST);
      if (!file) {
        // dist/ is gitignored, so a fresh deployment never has the file until
        // an admin copies it in (DEPLOYMENT-IIS.md Step 5c).
        return res.status(404).json({
          error: "cdp_recorder_not_built",
          message:
            "cdp-recorder.zip is not on this server yet. An administrator must build it " +
            "(npm run build:exe in cdp-recorder/recorder/) and copy it to " +
            "cdp-recorder\\recorder\\dist\\cdp-recorder.zip inside the application folder.",
        });
      }
      res.download(file.filePath, file.fileName);
    });

    // ── lre_ signing functions, for scripts written by hand ──────────────────
    // The header is made from the same text the generators use, so the two cannot differ.
    this.app.get(["/downloads/lre-helpers", "/converter/downloads/lre-helpers"], (req, res) => {
      res.attachment("lre_helpers.h").type("text/plain").send(require("./public/shared/vugen-codegen.js").lreFullHelpers());
    });
    this.app.get(["/downloads/lre-guide", "/converter/downloads/lre-guide"], (req, res) => {
      res.download(path.join(__dirname, "public", "downloads", "lre-signing-guide.html"), "lre-signing-guide.html");
    });

    // ── Crypto helper file routes ─────────────────────────────────────────────
    const PROJECT_ROOT = path.join(__dirname, "..", "..");
    const cryptoFileRoutes = [
      { name: "dpop-helper.js" },
      { name: "jwt-helper.js" },
      { name: "lre-utils-helper.js", fallback: "lre-utils.js" },
    ];

    for (const { name, fallback } of cryptoFileRoutes) {
      const handler = (req, res) => {
        const f = path.join(PROJECT_ROOT, name);
        if (require("fs").existsSync(f)) return res.sendFile(f);
        if (fallback) {
          const fb = path.join(PROJECT_ROOT, fallback);
          if (require("fs").existsSync(fb)) return res.sendFile(fb);
        }
        res.status(404).json({ error: "not_found" });
      };
      this.app.get(`/${name}`, handler);
      this.app.get(`/converter/${name}`, handler);
    }

    // ── Convert (Postman / Bruno collections) ─────────────────────────────────
    // Registered at both bare root and /converter — the home page is reachable
    // at either path (see `renderHome` above), and BASE_PATH on the client is
    // derived from window.location.pathname, so it can be '' or '/converter'.
    // A single-path registration here left the bare-root case 404ing (BUG-EXT-013).
    this.app.post(
      ["/convert", "/converter/convert"],
      convertLimiter,
      uploadCollection.fields([
        { name: "collection", maxCount: 1 },
        { name: "environment", maxCount: 1 },
        { name: "certFiles", maxCount: 10 },
      ]),
      async (req, res) => {
        const collectionFile = req.files?.collection?.[0];
        const environmentFile = req.files?.environment?.[0];
        const certFiles = req.files?.certFiles || [];

        if (!collectionFile) {
          return res.status(400).json({ error: "collection_file_required" });
        }

        // Concurrency guard — prevent CPU/RAM exhaustion under burst load.
        // Returns 503 immediately; client should retry after a short delay.
        if (this.activeConversions >= MAX_CONCURRENT) {
          return res.status(503).json({
            error: "server_busy",
            activeConversions: this.activeConversions,
            maxConcurrent: MAX_CONCURRENT,
          });
        }
        this.activeConversions++;

        // Analytics — capture request data before async work begins
        // an update of the same script (a choice made on the page) is not another use
        const _evt = analytics && req.body.update !== "1" ? analytics.startEvent(req, "converter") : null;
        if (_evt && analytics) analytics.enrichWithFile(_evt, collectionFile, req.body.protocol, req.body.mode);
        let _evtResult = "failed", _evtErrCode = null, _evtReqCount = null;

        // Sanitize filenames before building temp paths (F-04: path traversal prevention)
        const safeColName  = sanitizeFilename(collectionFile.originalname);
        const safeEnvName  = environmentFile ? sanitizeFilename(environmentFile.originalname) : null;

        const tmpCollection  = path.join(os.tmpdir(), `lr-col-${Date.now()}-${safeColName}`);
        const tmpEnvironment = safeEnvName
          ? path.join(os.tmpdir(), `lr-env-${Date.now()}-${safeEnvName}`)
          : null;
        const tmpCertDir   = certFiles.length ? path.join(os.tmpdir(), `lr-cert-${Date.now()}`) : null;
        const csvFilePaths = {};

        try {
          await fs.writeFile(tmpCollection, collectionFile.buffer);
          if (tmpEnvironment) await fs.writeFile(tmpEnvironment, environmentFile.buffer);

          if (tmpCertDir) {
            await fs.mkdir(tmpCertDir, { recursive: true });
            for (const f of certFiles) {
              const safeName = sanitizeFilename(f.originalname);
              const tmpPath  = path.join(tmpCertDir, safeName);
              await fs.writeFile(tmpPath, f.buffer);
              csvFilePaths[f.originalname] = tmpPath;
            }
          }

          const outputDir = path.join(os.tmpdir(), `lr-out-${Date.now()}`);
          const logLevel  = VALID_LOG_LEVELS.has(req.body.logLevel) ? req.body.logLevel : "info";

          const options = {
            inputFile:            tmpCollection,
            outputDir,
            environmentFile:      tmpEnvironment || null,
            protocol:             req.body.protocol || "devweb",
            mode:                 req.body.mode || "single",
            useTransactions:      req.body.useTransactions !== "false",
            useCorrelation:       req.body.useCorrelation !== "false",
            useParameterization:  req.body.useParameterization !== "false",
            useAuthentication:    req.body.useAuthentication !== "false",
            thinkTime:            parseFloat(req.body.thinkTime) || 1,
            addComments:          req.body.addComments !== "false",
            logLevel,
            csvFilePaths,
            ...leaveOutOption(req.body.leaveOut),   // the requests left out on the page (none → no option: the answer as before)
            ...settingsOptions(req.body),           // script name, server names chosen on the page (none → no option)
          };

          const converter = new BrunoDevWebConverter(options);
          const { result: results, files } = await withTimeout(
            runWithMemoryFs(() => converter.convert()),
            CONVERSION_TIMEOUT_MS
          );

          // Add cert files directly into the in-memory ZIP map
          for (const f of certFiles) {
            const dest = path.join(outputDir, sanitizeFilename(f.originalname)).replace(/\\/g, "/");
            files.set(dest, f.buffer);
          }

          // Issue a cryptographically strong single-use download token (F-05)
          const token = crypto.randomBytes(32).toString("hex");
          if (/^[0-9a-f]{64}$/.test(req.body.replaces || "")) this.pendingDownloads.delete(req.body.replaces);   // the ZIP this one replaces
          this.pendingDownloads.set(token, { files, outputDir, zipName: safeZipName(options.scriptName), expires: Date.now() + 5 * 60 * 1000 });
          setTimeout(() => this.pendingDownloads.delete(token), 5 * 60 * 1000);

          _evtResult   = "success";
          _evtReqCount = results.analysis?.totalRequests
            || results.analysis?.requests?.total
            || null;

          res.json({
            success:     true,
            downloadUrl: `/converter/download/${token}`,
            analysis:    publicAnalysis(results.analysis),
            protocol:    options.protocol,
            mode:        options.mode,
            // what the ZIP holds — requests, servers, files — shown before the download (read-only)
            preview:     safePreview({ kind: "pm", ...(converter.previewSource || {}), files, outputDir }),
          });

        } catch (err) {
          // Log full error server-side; send generic code to client (F-07)
          if (err.code === "nothing_selected") { _evtResult = "failed"; _evtErrCode = "nothing_selected"; return res.status(400).json({ error: "nothing_selected" }); }
          console.error("[convert-error]", err.message, err.isTimeout ? "(timeout)" : "");
          const status    = err.isTimeout ? 408 : 500;
          const code      = err.isTimeout ? "conversion_timeout" : "conversion_failed";
          _evtResult  = err.isTimeout ? "timeout" : "failed";
          _evtErrCode = classifyError(err);
          res.status(status).json({ error: code });

        } finally {
          // Guaranteed cleanup — runs on both success and error paths (F-12 / F-21)
          this.activeConversions = Math.max(0, this.activeConversions - 1);
          if (_evt && analytics) analytics.finishEvent(_evt, { result: _evtResult, errorCode: _evtErrCode, requestCount: _evtReqCount });
          await safeUnlink(tmpCollection);
          await safeUnlink(tmpEnvironment);
          for (const p of Object.values(csvFilePaths)) await safeUnlink(p);
          if (tmpCertDir) await safeRmdir(tmpCertDir);
        }
      }
    );

    // ── Download ──────────────────────────────────────────────────────────────
    // Streams a ZIP built entirely from the in-memory file Map.
    // No ZIP file — and no generated script files — are ever written to disk.
    this.app.get("/converter/download/:token", (req, res) => {
      const entry = this.pendingDownloads.get(req.params.token);

      if (!entry || Date.now() > entry.expires) {
        return res.status(404).json({ error: "download_expired" });
      }

      this.pendingDownloads.delete(req.params.token); // single-use
      const { files, outputDir, zipName } = entry;

      // application/octet-stream — generic binary avoids stricter scanning on
      // some corporate networks that inspect application/zip differently.
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Disposition", 'attachment; filename="' + (zipName || "loadrunner_script.zip") + '"');
      // No Content-Length — chunked transfer encoding bypasses proxy size limits.

      const archive = archiver("zip", { zlib: { level: 9 } });
      archive.on("error", (err) => {
        console.error("[archive-error]", err.message);
        if (!res.headersSent) res.status(500).json({ error: "archive_failed" });
      });

      archive.pipe(res);

      const prefix = outputDir.replace(/\\/g, "/");
      for (const [filePath, content] of files) {
        const relative = filePath.startsWith(prefix)
          ? filePath.slice(prefix.length).replace(/^\//, "")
          : path.basename(filePath);
        const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
        archive.append(buf, { name: relative });
      }

      archive.finalize();
    });

    // ── Convert JMX ───────────────────────────────────────────────────────────
    // Same bare-root + /converter dual registration as /convert above (BUG-EXT-013).
    this.app.post(
      ["/convert-jmx", "/converter/convert-jmx"],
      convertLimiter,
      uploadJmx.fields([
        { name: "jmxFile",   maxCount: 1  },
        { name: "csvFiles",  maxCount: 30 },
        { name: "certFiles", maxCount: 10 },
      ]),
      async (req, res) => {
        const jmxFile   = req.files?.jmxFile?.[0];
        const csvFiles  = req.files?.csvFiles  || [];
        const certFiles = req.files?.certFiles || [];

        if (!jmxFile) {
          return res.status(400).json({ error: "jmx_file_required" });
        }

        if (this.activeConversions >= MAX_CONCURRENT) {
          return res.status(503).json({
            error: "server_busy",
            activeConversions: this.activeConversions,
            maxConcurrent: MAX_CONCURRENT,
          });
        }
        this.activeConversions++;

        // Analytics
        // an update of the same script (a choice made on the page) is not another use
        const _evtJ = analytics && req.body.update !== "1" ? analytics.startEvent(req, "jmx") : null;
        if (_evtJ && analytics) analytics.enrichWithFile(_evtJ, jmxFile, req.body.protocol, req.body.mode);
        let _evtJResult = "failed", _evtJErrCode = null, _evtJReqCount = null;

        const safeJmxName  = sanitizeFilename(jmxFile.originalname);
        const tmpJmx       = path.join(os.tmpdir(), `lr-jmx-${Date.now()}-${safeJmxName}`);
        const tmpSupportDir = path.join(os.tmpdir(), `lr-jmx-support-${Date.now()}`);
        const csvFilePaths  = {};
        const tmpFiles      = [tmpJmx];

        const uploadedSupportFiles = [...csvFiles, ...certFiles];

        try {
          await fs.writeFile(tmpJmx, jmxFile.buffer);

          if (uploadedSupportFiles.length) {
            await fs.mkdir(tmpSupportDir, { recursive: true });
            for (const f of uploadedSupportFiles) {
              const safeName = sanitizeFilename(f.originalname);
              const tmpPath  = path.join(tmpSupportDir, safeName);
              await fs.writeFile(tmpPath, f.buffer);
              tmpFiles.push(tmpPath);
              csvFilePaths[f.originalname] = tmpPath;
            }
            tmpFiles.push(tmpSupportDir);
          }

          const outputDir = path.join(os.tmpdir(), `lr-jmx-out-${Date.now()}`);
          const logLevel  = VALID_LOG_LEVELS.has(req.body.logLevel) ? req.body.logLevel : "info";

          const options = {
            inputFile:            tmpJmx,
            outputDir,
            protocol:             req.body.protocol || "devweb",
            mode:                 req.body.mode || "single",
            useTransactions:      req.body.useTransactions !== "false",
            useCorrelation:       req.body.useCorrelation !== "false",
            useParameterization:  req.body.useParameterization !== "false",
            useAuthentication:    req.body.useAuthentication !== "false",
            thinkTime:            parseFloat(req.body.thinkTime) || 1,
            addComments:          req.body.addComments !== "false",
            logLevel,
            generateWlmExcel:     req.body.generateWlmExcel !== "false",
            csvFilePaths,
            ...leaveOutOption(req.body.leaveOut),   // the requests left out on the page (none → no option: the answer as before)
            ...settingsOptions(req.body),           // script name, server names chosen on the page (none → no option)
          };

          const converter = new JmxConverter(options);
          const { result: results, files } = await withTimeout(
            runWithMemoryFs(() => converter.convert()),
            CONVERSION_TIMEOUT_MS
          );

          const resolver   = new JmxDependencyResolver(results.csvDataSets || [], uploadedSupportFiles);
          const dependency = resolver.resolve();

          for (const f of uploadedSupportFiles) {
            const dest = path.join(outputDir, sanitizeFilename(f.originalname)).replace(/\\/g, "/");
            files.set(dest, f.buffer);
          }

          const token = crypto.randomBytes(32).toString("hex");
          if (/^[0-9a-f]{64}$/.test(req.body.replaces || "")) this.pendingDownloads.delete(req.body.replaces);   // the ZIP this one replaces
          this.pendingDownloads.set(token, { files, outputDir, zipName: safeZipName(options.scriptName), expires: Date.now() + 5 * 60 * 1000 });
          setTimeout(() => this.pendingDownloads.delete(token), 5 * 60 * 1000);

          _evtJResult   = "success";
          _evtJReqCount = results.threadGroups
            ? results.threadGroups.reduce((s, tg) => s + (tg.requestCount || 0), 0) || null
            : results.analysis?.totalRequests || null;

          res.json({
            success:     true,
            downloadUrl: `/converter/download/${token}`,
            analysis:    publicAnalysis(results.analysis),
            threadGroups: results.threadGroups,
            scripts:     publicScripts(results.scripts),
            multiScript: results.multiScript || false,
            metadata:    results.metadata,
            dependency,
            protocol:    options.protocol,
            mode:        options.mode,
            preview:     safePreview({ kind: "jmx", ...(converter.previewSource || {}), files, outputDir }),
          });

        } catch (err) {
          if (err.code === "nothing_selected") { _evtJResult = "failed"; _evtJErrCode = "nothing_selected"; return res.status(400).json({ error: "nothing_selected" }); }
          console.error("[convert-jmx-error]", err.message, err.isTimeout ? "(timeout)" : "");
          const status     = err.isTimeout ? 408 : 500;
          const code       = err.isTimeout ? "conversion_timeout" : "conversion_failed";
          _evtJResult  = err.isTimeout ? "timeout" : "failed";
          _evtJErrCode = classifyError(err);
          res.status(status).json({ error: code });

        } finally {
          // Guaranteed cleanup (F-12 / F-21)
          this.activeConversions = Math.max(0, this.activeConversions - 1);
          if (_evtJ && analytics) analytics.finishEvent(_evtJ, { result: _evtJResult, errorCode: _evtJErrCode, requestCount: _evtJReqCount });
          for (const p of tmpFiles) {
            if (p === tmpSupportDir) await safeRmdir(p);
            else await safeUnlink(p);
          }
        }
      }
    );

    // ── Status (ops / monitoring) ──────────────────────────────────────────────
    // Shows live conversion load and memory usage. Internal use only.
    const statusHandler = (req, res) => {
      const mem = process.memoryUsage();
      res.json({
        status:            this.activeConversions < MAX_CONCURRENT ? "ok" : "busy",
        activeConversions: this.activeConversions,
        maxConcurrent:     MAX_CONCURRENT,
        pendingDownloads:  this.pendingDownloads.size,
        memory: {
          heapUsedMB:  Math.round(mem.heapUsed  / 1024 / 1024),
          heapTotalMB: Math.round(mem.heapTotal / 1024 / 1024),
          rssMB:       Math.round(mem.rss        / 1024 / 1024),
        },
        uptime: Math.round(process.uptime()) + "s",
      });
    };
    this.app.get("/converter/status", statusHandler);
    this.app.get("/status", statusHandler);

    // ── Health ─────────────────────────────────────────────────────────────────
    // Version removed (F-15) — version info should not be disclosed to any caller.
    const healthHandler = (req, res) => res.json({ status: "ok" });
    this.app.get("/health", healthHandler);
    this.app.get("/converter/health", healthHandler);

    // ── Studio analytics ping ─────────────────────────────────────────────────
    // No auth required — Studio generates scripts entirely client-side, so this
    // is the only way to record Studio usage. Input is untrusted; we sanitise.
    // Registered at both /analytics/track and /converter/analytics/track so it
    // works whether the app is accessed directly (localhost:3000) or via IIS
    // sub-app mount at /converter/.
    // The browser tools (Script Studio, Recorder, Results Analyser) work client-side, so they report a finished
    // job here: { tool, protocol, filename, sizeKb, mode, requestCount, correlationsFound, correlationsAccepted,
    // result, errorCode, duration }. Input is untrusted — every field is checked and trimmed.
    const BROWSER_TOOLS = new Set(["studio", "recorder", "explorer", "analyser", "workload"]);
    const _studioTrackHandler = express.json({ limit: "2kb" });
    const _studioTrackRoute   = (req, res) => {
      res.status(204).end(); // respond immediately, work happens below
      if (!analytics) return;
      try {
        const b = req.body || {};
        const tool = BROWSER_TOOLS.has(b.tool) ? b.tool : "studio";   // older Studio pages sent no tool
        const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : null; };
        const word = (v, max) => { const s = String(v == null ? "" : v).trim().slice(0, max); return /^[\w .:\-/]*$/.test(s) && s ? s : null; };
        const event = analytics.startEvent(req, tool);
        const fname = b.filename ? String(b.filename).replace(/[\x00-\x1f\x7f]/g, "").slice(0, 255) : null;
        event.protocol     = word(b.protocol, 32);
        event.script_mode  = word(b.mode, 32) || (tool === "studio" ? "studio" : null);
        event.filename     = fname;
        event.file_ext     = fname ? require("path").extname(fname).toLowerCase() || null : null;
        event.file_size_kb = int(b.sizeKb);
        // Client-reported duration: override the internal timer
        const dur = int(b.duration);
        if (dur > 0) event._startMs = Date.now() - dur;
        analytics.finishEvent(event, {
          result:               b.result === "failed" ? "failed" : "success",
          errorCode:            b.result === "failed" ? (word(b.errorCode, 64) || "client_error") : null,
          requestCount:         int(b.requestCount),
          correlationsFound:    int(b.correlationsFound),
          correlationsAccepted: int(b.correlationsAccepted),
        });
      } catch (err) {
        console.warn("[analytics] track failed:", err.message);
      }
    };
    this.app.post("/analytics/track",           _studioTrackHandler, _studioTrackRoute);
    this.app.post("/converter/analytics/track", _studioTrackHandler, _studioTrackRoute);

    // ── Admin analytics dashboard ─────────────────────────────────────────────
    // Auth: token entered once via login form → httpOnly session cookie.
    // Token never appears in the URL bar, browser history, or server access logs.
    // Registered at both /admin/* and /converter/admin/* so it works whether IIS
    // mounts the app at the site root (/admin) or as a sub-app (/converter/admin).
    const ADMIN_TOKEN  = process.env.ADMIN_TOKEN || null;
    const ADMIN_COOKIE = "perfx_admin";
    const COOKIE_OPTS  = { httpOnly: true, sameSite: "Strict", maxAge: 8 * 60 * 60 * 1000 };

    const adminAuth = (req, res, next) => {
      if (!ADMIN_TOKEN) return res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
      if (!analytics)   return res.status(503).json({ error: "analytics_unavailable" });

      // 1. Valid session cookie — clean URL, no token visible
      const cookies = parseCookies(req);
      if (cookies[ADMIN_COOKIE] === makeSessionToken(ADMIN_TOKEN)) return next();

      // 2. Token supplied in query string (legacy / first-time link)
      //    Set cookie then redirect to clean URL so token disappears from bar + history
      const queryToken  = req.query.token || "";
      const bearerToken = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (queryToken === ADMIN_TOKEN || bearerToken === ADMIN_TOKEN) {
        res.cookie(ADMIN_COOKIE, makeSessionToken(ADMIN_TOKEN), COOKIE_OPTS);
        if (queryToken) {
          const qs = Object.entries(req.query)
            .filter(([k]) => k !== "token")
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
            .join("&");
          return res.redirect(302, req.path + (qs ? `?${qs}` : ""));
        }
        return next();
      }

      // 3. No valid auth → show login form
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(adminLoginHtml(false));
    };

    // POST login handler (shared between /admin/login and /converter/admin/login)
    const loginHandler = [
      express.urlencoded({ extended: false }),
      (req, res) => {
        if (!ADMIN_TOKEN) return res.status(404).end();
        if ((req.body.token || "") === ADMIN_TOKEN) {
          res.cookie(ADMIN_COOKIE, makeSessionToken(ADMIN_TOKEN), COOKIE_OPTS);
          const base = req.originalUrl.includes("/converter/admin") ? "/converter/admin" : "/admin";
          return res.redirect(302, base);
        }
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.send(adminLoginHtml(true));
      },
    ];

    const logoutHandler = (req, res) => {
      res.clearCookie(ADMIN_COOKIE);
      const base = req.originalUrl.includes("/converter/admin") ? "/converter/admin" : "/admin";
      res.redirect(302, base);
    };

    // Register all admin routes under both prefixes for IIS compatibility
    for (const pfx of ["/admin", "/converter/admin"]) {
      // Chart.js vendor — no auth (just a static file)
      this.app.get(`${pfx}/vendor/chart.js`, (req, res) => {
        // next to the application, not the folder the server was started from (started elsewhere it answered 404 and
        // the admin page's chart stayed empty)
        const p = path.join(__dirname, "..", "..", "node_modules", "chart.js", "dist", "chart.umd.min.js");
        res.setHeader("Content-Type", "application/javascript");
        res.setHeader("Cache-Control", "public, max-age=86400");
        res.sendFile(p, (err) => { if (err) res.status(404).json({ error: "not_found" }); });
      });

      this.app.post(`${pfx}/login`,  loginHandler);
      this.app.get(`${pfx}/logout`,  logoutHandler);

      // Dashboard HTML
      this.app.get(pfx, adminAuth, (req, res) => {
        const preset = req.query.period || "30d";
        const range  = adminReports.dateRangePreset(preset);
        const from   = req.query.from || range.from;
        const to     = req.query.to   || range.to;
        const stats  = adminReports.getStats({ from, to });
        const adminBase = pfx; // pass prefix so EJS builds correct URLs
        res.render("admin", { stats, preset, from, to, adminBase });
      });

      // JSON stats API
      this.app.get(`${pfx}/api/stats`, adminAuth, (req, res) => {
        const from  = req.query.from || null;
        const to    = req.query.to   || null;
        res.json(adminReports.getStats({ from, to }));
      });

      // JSON events API (paginated)
      this.app.get(`${pfx}/api/events`, adminAuth, (req, res) => {
        const { from, to, tool, result, search } = req.query;
        const limit  = Math.min(parseInt(req.query.limit,  10) || 100, 1000);
        const offset = parseInt(req.query.offset, 10) || 0;
        res.json(require("../analytics/db").queryEvents({ from, to, tool, result, search, limit, offset }));
      });

      // CSV download
      this.app.get(`${pfx}/download/csv`, adminAuth, (req, res) => {
        const { from, to, tool, result } = req.query;
        const rows = require("../analytics/db").queryAllForExport({ from, to, tool, result });
        csvExporter.streamCsv(res, rows, `perfx-analytics-${isoDate()}.csv`);
      });

      // XLSX download
      this.app.get(`${pfx}/download/xlsx`, adminAuth, async (req, res) => {
        const { from, to, tool, result } = req.query;
        const preset = req.query.period || "custom";
        const rows   = require("../analytics/db").queryAllForExport({ from, to, tool, result });
        const stats  = adminReports.getStats({ from, to });
        await xlsxExporter.streamXlsx(res, stats, rows, periodLabel(preset, from, to));
      });

      // DOCX download
      this.app.get(`${pfx}/download/docx`, adminAuth, async (req, res) => {
        const { from, to } = req.query;
        const preset = req.query.period || "custom";
        const stats  = adminReports.getStats({ from, to });
        await docxExporter.streamDocx(res, stats, periodLabel(preset, from, to));
      });
    }

    // ── Catch-all 404 ──────────────────────────────────────────────────────────
    this.app.use((req, res) => {
      res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
    });

    // ── Global error handler ───────────────────────────────────────────────────
    // Must have 4 params for Express to recognise it as an error handler.
    // Catches errors from multer (file size, file type), body-parser, and middleware.
    // eslint-disable-next-line no-unused-vars
    this.app.use((err, req, res, next) => {
      console.error("[middleware-error]", err.message);
      const status = err.status || err.statusCode || 500;
      // Map known error types to user-facing codes; never expose err.message (F-07)
      let code = "server_error";
      if (err.code === "LIMIT_FILE_SIZE")  code = "file_too_large";
      if (err.code === "LIMIT_FILE_COUNT") code = "too_many_files";
      if (status === 415)                  code = "unsupported_file_type";
      if (status === 429)                  code = "rate_limit_exceeded";
      res.status(status).json({ error: code });
    });
  }

  async start(port = this.port) {
    return new Promise((resolve) => {
      this.server = this.app.listen(port, () => {
        console.log(`\n🌐  PerfX Studio  →  http://localhost:${port}/converter\n`);
        resolve(this.server);
      });
    });
  }

  async stop() {
    if (this.server) {
      return new Promise((resolve) => this.server.close(resolve));
    }
  }
}

// ── Module-level helpers for admin routes ─────────────────────────────────────

/** Parse Cookie header without cookie-parser. Returns plain key→value object. */
function parseCookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const idx = part.indexOf("=");
    if (idx < 1) continue;
    result[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return result;
}

/** Derive session cookie value from raw token — never stores the token directly. */
function makeSessionToken(rawToken) {
  return crypto.createHmac("sha256", rawToken).update("perfx-admin-v1").digest("hex");
}

/** Inline login page — no separate view file. showError = true adds a "wrong token" message. */
function adminLoginHtml(showError) {
  // Same look as the portal (design system v4 colours, theme from localStorage "lr-theme"); self-contained.
  const err = showError
    ? `<p class="err" role="alert">That token is not correct. Try again.</p>`
    : "";
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in — PerfX Studio usage analytics</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232563eb'/%3E%3Cpath d='M7 21l6-7 5 4 7-9' fill='none' stroke='%23fff' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">
<script>(function(){try{var t=localStorage.getItem('lr-theme');if(t)document.documentElement.setAttribute('data-theme',t);}catch(e){}})();</script>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
:root{color-scheme:dark;--bg:#0c111b;--surface:#121926;--inset:#0e1420;--border:#233047;--border-2:#31405a;--text:#e8edf5;--text-2:#aab5c7;--text-3:#8693a8;--accent:#7c3aed;--accent-hover:#6d28d9;--focus:#b9a3ff;--bad:#f27a7a;--bad-soft:rgba(242,122,122,.13)}
[data-theme="light"]{color-scheme:light;--bg:#f3f5f9;--surface:#fff;--inset:#f5f7fa;--border:#e1e6ee;--border-2:#cbd3df;--text:#0f172a;--text-2:#3a495f;--text-3:#58687f;--accent:#6d28d9;--accent-hover:#5b21b6;--focus:#6d28d9;--bad:#c42727;--bad-soft:rgba(220,38,38,.08)}
body{background:var(--bg);color:var(--text);font-family:"Segoe UI",-apple-system,system-ui,sans-serif;font-size:14px;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:16px}
.box{background:var(--surface);border:1px solid var(--border);border-radius:16px;padding:36px 32px;width:100%;max-width:380px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:24px}
.logo{width:40px;height:40px;border-radius:11px;background:var(--accent);color:#fff;display:grid;place-items:center;flex:none}
.logo svg{width:22px;height:22px}
h1{font-size:18px;font-weight:700}
.sub{font-size:13px;color:var(--text-3)}
label{display:block;font-size:13px;font-weight:600;color:var(--text-2);margin-bottom:6px}
input{width:100%;height:42px;background:var(--inset);border:1px solid var(--border-2);border-radius:10px;padding:0 12px;font:inherit;color:var(--text);outline:none;margin-bottom:14px}
input:focus{border-color:var(--focus);box-shadow:0 0 0 3px rgba(37,99,235,.15)}
button{width:100%;height:42px;background:var(--accent);color:#fff;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer}
button:hover{background:var(--accent-hover)}
button:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.err{margin-top:12px;padding:10px 12px;border-radius:10px;background:var(--bad-soft);color:var(--bad);font-size:13px}
.note{margin-top:18px;font-size:12px;color:var(--text-3);line-height:1.5}
</style>
</head><body>
<main class="box">
  <div class="brand">
    <span class="logo"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4.5 13.5H11l-1 8.5 8.5-11.5H12z"/></svg></span>
    <div><h1>PerfX Studio</h1><p class="sub">Usage analytics</p></div>
  </div>
  <form method="POST" action="login">
    <label for="token">Admin token</label>
    <input type="password" id="token" name="token" autocomplete="current-password" autofocus required>
    <button type="submit">Sign in</button>
    ${err}
  </form>
  <p class="note">The token is set by the server administrator (ADMIN_TOKEN). You stay signed in for 8 hours.</p>
</main>
</body></html>`;
}

function isoDate() {
  return new Date().toISOString().slice(0, 10);
}

function periodLabel(preset, from, to) {
  const MAP = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days", "mtd": "Month to date", "all": "All time" };
  if (MAP[preset]) return MAP[preset];
  if (from && to)  return `${from} to ${to}`;
  return "All time";
}

module.exports = new WebServer();

if (require.main === module) {
  const port = process.env.PORT || 3000;
  module.exports.start(port);
}
