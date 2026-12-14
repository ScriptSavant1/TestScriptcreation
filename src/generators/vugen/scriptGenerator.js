/**
 * VuGen Web HTTP/HTML Script Generator
 * Generates classic LoadRunner C-based scripts from Bruno/Postman collections.
 *
 * Output files: Action.c, vuser_init.c, vuser_end.c, globals.h
 * Config files delegated to: WebHttpMandatoryFilesGenerator
 */

const { looksLikeJson, impliedContentType, escapeCString } = require("../../core/utils");
const { planCerts } = require("../../core/certFiles");
const { requestAuth, authOf, signInHost } = require("../../core/requestAuth");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const CorrelationDetector = require("../../analyzers/correlationDetector");
const ParameterizationEngine = require("../../analyzers/parameterizationEngine");
const AuthenticationHandler = require("../../analyzers/authenticationHandler");
const CustomScriptParser = require("../../analyzers/customScriptParser");
const WebHttpMandatoryFilesGenerator = require("./filesGenerator");
const _u = require("../../core/utils");
const _vc = require("../../core/variableClassifier");
const _vugen = require("../../core/vugenCodegen");
// the lre_ helpers (JWT, DPoP, PKCE): one C text and one set of call writers for the converter and Script Studio
const _lre = require("../../web/public/shared/vugen-codegen");
const HostParams = require("../../web/public/shared/host-params");
const ScriptSettings = require("../../core/scriptSettings");

class WebHttpScriptGenerator {
  constructor(requests, collection, options = {}) {
    this.requests = requests;
    this.collection = collection;
    this.options = {
      useTransactions: options.useTransactions !== false,
      useCorrelation: options.useCorrelation !== false,
      useParameterization: options.useParameterization !== false,
      useAuthentication: options.useAuthentication !== false,
      useCustomScripts: options.useCustomScripts !== false,
      thinkTime: options.thinkTime || 1,
      groupByFolder: options.groupByFolder !== false,
      addComments: options.addComments !== false,
      logLevel: options.logLevel || "info",
      ...options,
    };

    // Analyzers — same as AdvancedScriptGenerator, reused unchanged
    this.correlationDetector = new CorrelationDetector();
    this.paramEngine = new ParameterizationEngine();
    this.authHandler = new AuthenticationHandler();
    this.scriptParser = new CustomScriptParser();
    this.mandatoryFilesGen = new WebHttpMandatoryFilesGenerator({
      scriptName:
        this.collection.info?.name || this.collection.name || "VuGenScript",
    });

    // Analysis results
    this.correlations = [];
    this.parameters = new Map();
    this.customScripts = new Map();
    this.requestIdCounter = 0;

    // Variable classification
    this.variableMap = new Map();
    this.dynamicVarNames = new Set(); // Correlation targets — stored as LR params via reg functions
    this.paramVarNames = new Set(); // Static params from collection → {varName}
    this.scriptSetVarNames = new Set();
    // CSV column names from JMX CSVDataSet configs — always Tier 3 (EachIteration params)
    this.csvVarNames = new Map(); // varName → { fileName, colIndex, delimiter, recycle }

    // Large base64 data extraction (mirrors advancedScriptGenerator pattern for VuGen)
    // VuGen C uses BodyFilePath= instead of Body= for large data files.
    // BodyFilePath= reads the file at runtime and performs {param} substitution within it.
    this.extractedDataFiles = new Map(); // hash → { varName, fileName, content, size, usedBy[] }
    this.largeValueIndex = new Map(); // "requestName::__raw__|__json__" → hash
    this.BASE64_THRESHOLD = 500;

    // Transaction names collected during generateSequentialRequests() — passed to .usr file
    this.transactionNames = [];

    // Snapshot counter — increments for every web_url/web_custom_request in Action.c.
    // VuGen uses "Snapshot=tN.inf" to record/display the response for each request.
    // The counter is sequential across the entire script: t1, t2, t3, ...
    this.snapshotCounter = 0;

    // JWT detection — set in detectJwtUsage() after script scanning
    this.hasJwt = false;
    this.jwtClaimMap = null;
    this.jwtVarNames = []; // variable names the pre-request script stores the token into

    // Per-request JWT — requests with their OWN JWT pre-request script that produces a
    // DIFFERENT output variable than the primary JWT (e.g. a JWT used as a raw request body).
    // Map: requestName → { claimMap, outputvar }
    this.perRequestJwt = new Map();

    //DPoP detection — set in detectDpopUsage() after script scanning
    this.hasDpop = false;
    this.dpopVarNames = []; // variable names the pre-request script stores the proof into
    this.dpopKeyVar = null; // dpop_jwk variable name

    // NTLM/Kerberos detection — populated by detectNtlmKerberos() during analyze()
    this.hasNtlm = false;
    this.ntlmAuthType = null; // 'ntlm' | 'kerberos'
    this.ntlmHost = ""; // host for web_set_user(): host:port only on a port other than 80 / 443

    // mTLS cert detection — populated by detectMtlsCert() during analyze()
    // Each entry: { certFile, keyFile, format: 'PEM'|'PFX' }
    this.mtlsCertFiles = [];

    // Per-request dynamic variables (UUID/nonce/random generated fresh per request)
    this.perRequestVars = new Map(); // varName → { generationType, requestNames[] }

    // JSR223 script variables declared globally (before Action()) to satisfy C89 scoping rules.
    // varName → cType ('const char *' | 'char[64]')
    this.jsr223GlobalVars = new Map();

    this.hostVarMap = new Map(); // hostname → LR param name (ServerHost, ...)
    this.buildVariableMap();
  }

  /**
   * Detect proxy configuration from collection variables or environment.
   * Identical logic to advancedScriptGenerator.detectProxyConfig().
   * @returns {{ enabled:true, host:string, port:number, username:string, password:string }|null}
   */
  detectProxyConfig() {
    const urlVarNames = [
      "proxy",
      "proxyUrl",
      "proxy_url",
      "proxyURI",
      "proxy_uri",
      "http_proxy",
      "HTTP_PROXY",
      "https_proxy",
      "HTTPS_PROXY",
      "proxyServer",
      "proxy_server",
      "httpProxy",
      "httpsProxy",
    ];
    const hostVarNames = ["proxyHost", "proxy_host", "proxyHostname"];
    const portVarNames = ["proxyPort", "proxy_port"];
    const userVarNames = [
      "proxyUser",
      "proxy_user",
      "proxyUsername",
      "proxy_username",
      "proxyUserName",
    ];
    const passVarNames = [
      "proxyPassword",
      "proxy_password",
      "proxyPass",
      "proxy_pass",
    ];

    const get = (names) => {
      for (const n of names) {
        const v = this.variableMap.get(n);
        if (v && String(v).trim()) return String(v).trim();
      }
      return "";
    };

    for (const name of urlVarNames) {
      const raw = this.variableMap.get(name);
      if (!raw || !String(raw).trim()) continue;
      const val = String(raw).trim();
      try {
        const urlStr = val.startsWith("http") ? val : `http://${val}`;
        const u = new URL(urlStr);
        const host = u.hostname;
        const port = u.port ? parseInt(u.port) : 8080;
        const username =
          decodeURIComponent(u.username || "") || get(userVarNames);
        const password =
          decodeURIComponent(u.password || "") || get(passVarNames);
        if (host) {
          console.log(
            `  ✓ Proxy detected: ${host}:${port}${username ? " (authenticated)" : ""}`,
          );
          return { enabled: true, host, port, username, password };
        }
      } catch {
        if (val.includes(":")) {
          const [host, rawPort] = val.split(":");
          const port = parseInt(rawPort) || 8080;
          if (host && host.includes(".")) {
            console.log(`  ✓ Proxy detected: ${host}:${port}`);
            return {
              enabled: true,
              host,
              port,
              username: get(userVarNames),
              password: get(passVarNames),
            };
          }
        }
      }
    }

    const host = get(hostVarNames);
    if (host) {
      const port = parseInt(get(portVarNames)) || 8080;
      console.log(`  ✓ Proxy detected: ${host}:${port}`);
      return {
        enabled: true,
        host,
        port,
        username: get(userVarNames),
        password: get(passVarNames),
      };
    }

    return null;
  }

  /**
   * Detect NTLM or Kerberos authentication in any request (typically from JMX AuthManager).
   * Sets this.hasNtlm and this.ntlmAuthType when found.
   */
  detectNtlmKerberos() {
    // Resolve a credential value:
    // - If '{{AuthUsername}}', look up 'AuthUsername' in variableMap → return its value
    // - If a literal string (JMX), return it as-is
    const resolve = (val) => {
      if (!val) return "";
      const m = String(val).match(/^\{\{([^}]+)\}\}$/);
      return m ? this.variableMap.get(m[1]) || "" : String(val);
    };

    for (const req of this.requests) {
      // the request's own auth, else the collection's (Postman / Bruno inherit it)
      const reqAuth = req.auth && req.auth.type && req.auth.type !== "inherit" ? req.auth : this.collection?.auth || req.auth;
      const authType = (reqAuth?.type || "").toLowerCase();
      if (authType === "kerberos" || authType === "ntlm") {
        this.hasNtlm = true;
        this.ntlmAuthType = authType;

        // --- Host extraction ---
        // JMX AuthManager provides reqAuth.hostport (host:port on a port other than 80 / 443, else the host name)
        let host = reqAuth?.hostport || "";
        if (!host) {
          // Postman/Bruno: extract hostname from the request URL
          const urlStr =
            typeof req.url === "string" ? req.url : req.url?.raw || "";
          try {
            const u = new URL(urlStr.replace(/\{\{[^}]+\}\}/g, "placeholder"));
            // host:port on a port other than 80 / 443, the host name alone on those — what VuGen and DevWeb match (BUG-130)
            host = HostParams.hostKey(u.href);
          } catch {
            const m = urlStr.match(/^https?:\/\/[^/?#]+/i);
            host = m ? HostParams.hostKey(m[0]) : "";
          }
        }
        this.ntlmHost = host;

        // --- Credential extraction ---
        // JMX format: reqAuth.username/password/domain are direct literal values
        // Postman format: reqAuth[authType] is [{key, value}] where value = '{{AuthUsername}}'
        let rawUsername = reqAuth?.username || null;
        let rawPassword = reqAuth?.password || null;
        let rawDomain = reqAuth?.domain || null;
        const authArr = reqAuth?.[authType];
        if (Array.isArray(authArr)) {
          authArr.forEach((item) => {
            if (item.key === "username") rawUsername = item.value;
            if (item.key === "password") rawPassword = item.value;
            if (item.key === "domain") rawDomain = item.value;
          });
        }

        // Always store under standard keys username/password/domain.
        // Resolves {{AuthUsername}} → looks up actual value in variableMap.
        // This ensures ParameterFile.prm always uses 'username'/'password'/'domain'
        // regardless of what variable names the collection used.
        const usernameVal = resolve(rawUsername);
        const passwordVal = resolve(rawPassword);
        const domainVal = resolve(rawDomain);
        if (usernameVal) this.variableMap.set("username", usernameVal);
        if (passwordVal) this.variableMap.set("password", passwordVal);
        if (domainVal) this.variableMap.set("domain", domainVal);

        console.log(
          `  ✓ ${authType.toUpperCase()} authentication detected — host: ${host || "(unknown)"}`,
        );
        return;
      }
    }
  }

  /**
   * Detect uploaded mTLS client certificate files (non-JWT).
   * Supports .p12 (self-contained), .pem (cert or cert+key), .key (private key).
   * Pairs .pem + .key by matching basenames; unpaired .pem uses itself as key.
   * Populates this.mtlsCertFiles array of { certFile, keyFile, format }.
   */
  detectMtlsCert() {
    const paths = this.options.csvFilePaths || {};
    const allFiles = Object.keys(paths);

    const pemFiles = allFiles.filter(
      (f) =>
        f.toLowerCase().endsWith(".pem") ||
        f.toLowerCase().endsWith(".crt") ||
        f.toLowerCase().endsWith(".cer"),
    );
    const keyFiles = allFiles.filter((f) => f.toLowerCase().endsWith(".key"));
    const p12Files = allFiles.filter(
      (f) =>
        f.toLowerCase().endsWith(".p12") || f.toLowerCase().endsWith(".pfx"),
    );

    const usedKeys = new Set();

    for (const pem of pemFiles) {
      const base = pem.replace(/\.[^.]+$/, "").toLowerCase();
      const matchedKey = keyFiles.find(
        (k) => k.replace(/\.[^.]+$/, "").toLowerCase() === base,
      );
      if (matchedKey) {
        usedKeys.add(matchedKey);
        this.mtlsCertFiles.push({
          certFile: pem,
          keyFile: matchedKey,
          format: "PEM",
        });
        console.log(`  ✓ Client cert pair detected: ${pem} + ${matchedKey}`);
      } else {
        this.mtlsCertFiles.push({ certFile: pem, keyFile: pem, format: "PEM" });
        console.log(`  ✓ Client certificate detected: ${pem}`);
      }
    }

    for (const p12 of p12Files) {
      this.mtlsCertFiles.push({ certFile: p12, keyFile: p12, format: "PFX" });
      console.log(`  ✓ Client certificate detected: ${p12}`);
    }

    const skipped = keyFiles.filter((k) => !usedKeys.has(k));
    if (skipped.length) {
      console.warn(
        `  ⚠  Skipped standalone key file(s) with no matching .pem: ${skipped.join(", ")}`,
      );
    }
  }

  // ─── Variable Map ────────────────────────────────────────────────────────────

  buildVariableMap() {
    // JMX collections are identified by info.type === 'jmeter'.
    // For Postman/Bruno, skip collection variables with empty values — they are
    // undefined placeholders that generate noise (empty PRM entries, unused
    // ParameterFile parameters). JMX UDVs are kept even when empty (intentional).
    const isJmx = this.collection?.info?.type === "jmeter";

    if (this.collection.variable) {
      this.collection.variable.forEach((v) => {
        if (
          !isJmx &&
          (v.value === undefined || v.value === null || v.value === "")
        )
          return;
        this.variableMap.set(v.key, v.value);
      });
    }
    if (this.collection.environment) {
      Object.entries(this.collection.environment).forEach(([k, v]) => {
        if (!isJmx && (v === undefined || v === null || v === "")) return;
        this.variableMap.set(k, v);
      });
    }
    // Supplement only — never overwrite a real collection/UDV value with an
    // empty placeholder that injectRequestVariables() inserts for {{varName}} refs.
    if (this.options.environmentVars) {
      Object.entries(this.options.environmentVars).forEach(([k, v]) => {
        if (!isJmx && (v === undefined || v === null || v === "")) return;
        const existing = this.variableMap.get(k);
        if (existing === undefined || existing === null || existing === "") {
          this.variableMap.set(k, v);
        }
      });
    }
    // Build csvVarNames from JMX CSVDataSet configs so they are always classified
    // as Tier 3 iteration parameters (never treated as Dynamic via Rule 4).
    const csvDataSets =
      this.options.csvDataSets || this.collection.csvDataSets || [];
    for (const ds of csvDataSets) {
      const cols = (ds.variableNames || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      cols.forEach((col, idx) => {
        this.csvVarNames.set(col, {
          fileName: ds.filename || `${col}.csv`,
          colIndex: idx + 1,
          delimiter: ds.delimiter || ",",
          recycle: ds.recycle !== false,
        });
        // Ensure the var is in variableMap (may have been injected as '' already)
        if (!this.variableMap.has(col)) this.variableMap.set(col, "");
      });
    }
    this.detectScriptSetVariables();
  }

  detectScriptSetVariables() {
    // Groups: 1=pm.*/context (modern), 2=postman.set* (legacy Postman 2.x), 3=bru.set*, 4=env/vars legacy
    // postman.setEnvironmentVariable / postman.setGlobalVariable are the Postman 2.x API —
    // not the same as pm.environment.set() — must be matched separately.
    const setPattern =
      /(?:context|pm\.environment|pm\.collectionVariables|pm\.globals|pm\.variables)\.set\s*\(\s*["']([^"']+)["']|postman\.(?:setEnvironmentVariable|setGlobalVariable)\s*\(\s*["']([^"']+)["']|bru\.(?:setEnv|setEnvVar|setVar|setGlobalVar|setNextEnvVar)\s*\(\s*["']([^"']+)["']|(?:^|[^a-zA-Z0-9_$])(?:env|vars)\.set\s*\(\s*["']([^"']+)["']/gm;
    const scan = (item) => {
      // Support both raw collection (item.event) and normalized request (item.tests)
      const events = item.event || item.tests || [];
      if (Array.isArray(events)) {
        events.forEach((ev) => {
          if (ev.script && ev.script.exec) {
            const text = Array.isArray(ev.script.exec)
              ? ev.script.exec.join("\n")
              : ev.script.exec;
            let m;
            setPattern.lastIndex = 0; // reset /gm regex before each new string — Node 18+ strict lastIndex
            while ((m = setPattern.exec(text)) !== null) {
              // group 1=pm.*/context, 2=postman.set* legacy, 3=bru.set*, 4=env/vars legacy
              const varName = m[1] || m[2] || m[3] || m[4];
              if (varName) this.scriptSetVarNames.add(varName);
            }
          }
        });
      }
      const items = item.item || item.items;
      if (Array.isArray(items)) items.forEach(scan);
    };
    scan(this.collection);
    // Also scan normalized requests (req.tests = brunoParser normalized events)
    this.requests.forEach((req) => {
      const events = req.tests || req.event || [];
      events.forEach((ev) => {
        if (ev.script && ev.script.exec) {
          const text = Array.isArray(ev.script.exec)
            ? ev.script.exec.join("\n")
            : ev.script.exec;
          let m;
          setPattern.lastIndex = 0; // reset /gm regex before each new string — Node 18+ strict lastIndex
          while ((m = setPattern.exec(text)) !== null) {
            // group 1=pm.*/context, 2=postman.set* legacy, 3=bru.set*, 4=env/vars legacy
            const varName = m[1] || m[2] || m[3] || m[4];
            if (varName) this.scriptSetVarNames.add(varName);
          }
        }
      });
    });
  }

  /**
   * Classify variables.
   * NOTE: In Web HTTP/HTML, ALL variables (both correlation targets and static params)
   * use the same {varName} syntax. There is no load.global vs load.params distinction.
   * - Correlation targets → registered via web_reg_save_param_* functions
   * - Static params → defined in ParameterFile.prm, read from collection_data.dat
   */
  classifyVariables() {
    // ── Step 1: Shared classification (Rules 0-5) ──────────────────────────
    // VuGen has no envVarKeys concept — all blank non-credential vars go dynamic (Rule 4).
    const { dynamicVarNames, paramVarNames, usernameParam } =
      _vc.classifyVariables({
        variableMap: this.variableMap,
        correlations: this.correlations,
        scriptSetVarNames: this.scriptSetVarNames,
        csvVarNames: this.csvVarNames,
        // envVarKeys intentionally omitted → defaults to empty Set → VuGen behaviour
      });
    this.dynamicVarNames = dynamicVarNames;
    this.paramVarNames = paramVarNames;

    // ── Step 2: Build VuGen-specific parameters map ────────────────────────
    // Uses collection_data.dat (VuGen format). JMX CSV params include colIndex + delimiter.
    for (const name of this.paramVarNames) {
      const value = this.variableMap.get(name);
      const csvInfo = this.csvVarNames.get(name);
      const isCredential = _vc.CREDENTIAL_PATTERN.test(name);

      if (csvInfo) {
        this.parameters.set(name, {
          name,
          type: "csv",
          fileName: csvInfo.fileName,
          columnName: name,
          colIndex: csvInfo.colIndex,
          delimiter: csvInfo.delimiter,
          nextValue: "iteration",
          nextRow: "sequential",
          onEnd: csvInfo.recycle ? "loop" : "last",
          paramValue: "",
        });
      } else {
        this.parameters.set(name, {
          name,
          type: "csv",
          fileName: "collection_data.dat",
          columnName: name,
          nextValue: isCredential ? "iteration" : "once",
          nextRow: "sequential",
          onEnd: "loop",
          paramValue:
            value !== undefined && value !== null ? String(value) : "",
        });
      }
    }

    // Link all columns from the same CSV file (col 2..N → same as col 1)
    const csvFileFirstCol = new Map();
    for (const [col, info] of this.csvVarNames) {
      if (!csvFileFirstCol.has(info.fileName))
        csvFileFirstCol.set(info.fileName, col);
    }
    for (const [name, config] of this.parameters.entries()) {
      const csvInfo = this.csvVarNames.get(name);
      if (!csvInfo) continue;
      const firstCol = csvFileFirstCol.get(csvInfo.fileName);
      if (firstCol && firstCol !== name) config.nextRow = `same as ${firstCol}`;
    }

    // Link password-like params to username for non-CSV params
    if (usernameParam) {
      for (const [name, config] of this.parameters.entries()) {
        if (
          /^(password|pwd|passwd)$/i.test(name) &&
          !this.csvVarNames.has(name)
        ) {
          config.nextRow = `same as ${usernameParam}`;
        }
      }
    }

    // JWT output vars (e.g. jwt_token set via web_js_run ResultParam) remain in
    // dynamicVarNames (Tier 1) — no ParameterFile.prm entry needed.

    console.log(
      `✓ Classified variables: ${this.paramVarNames.size} parameterized, ${this.dynamicVarNames.size} dynamic (correlations)`,
    );
  }

  // ─── Main Entry ─────────────────────────────────────────────────────────────

  async generate(outputDir) {
    // 1. Run analysis (same as DevWeb)
    await this.analyze();

    // 2. Generate Action.c first so we can scan it for undeclared parameters
    // no runs of blank lines (C strings never hold a raw line break, so this only touches layout)
    const tidyC = (c) => c.replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, "\n\n");
    const actionC = tidyC(this.generateActionC());

    // 3. Scan generated C code for {varName} references not yet in parameters map.
    //    This catches variables like {version} that appear in request URLs but were
    //    not explicitly declared in the collection's variables section.
    // the auto headers are written into vuser_init — scan them too
    this.scanForUndeclaredParams(actionC + (this._tokenFn || "") + (this._autoHeaderBlock || ""));

    // 4. Generate remaining C source files (vuser_init uses this.parameters for logging)
    const vuserInitC = tidyC(this.generateVuserInitC());
    const vuserEndC = tidyC(this.generateVuserEndC());
    const allC = actionC + vuserInitC + vuserEndC;
    const globalsH = this.generateGlobalsH(allC);
    const lreHelpersH = this.generateLreHelpersH(allC + (this._tokenFn || ""));

    // 5. Write C files
    if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

    fs.writeFileSync(path.join(outputDir, "Action.c"), actionC, "utf8");
    fs.writeFileSync(path.join(outputDir, "vuser_init.c"), vuserInitC, "utf8");
    fs.writeFileSync(path.join(outputDir, "vuser_end.c"), vuserEndC, "utf8");
    fs.writeFileSync(path.join(outputDir, "globals.h"), globalsH, "utf8");
    if (lreHelpersH) fs.writeFileSync(path.join(outputDir, "lre_helpers.h"), lreHelpersH, "utf8");
    this.mandatoryFilesGen.hasLreHelpers = !!lreHelpersH;   // listed in the .usr and the upload manifest

    // 6. Write extracted base64/body data files to data/ subfolder
    if (this.extractedDataFiles.size > 0) {
      const dataDir = path.join(outputDir, "data");
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      for (const [, fileInfo] of this.extractedDataFiles.entries()) {
        fs.writeFileSync(
          path.join(dataDir, fileInfo.fileName),
          fileInfo.content,
          "utf8",
        );
        console.log(
          `✓ Extracted: data/${fileInfo.fileName} (${(fileInfo.size / 1024).toFixed(1)} KB, used by ${fileInfo.usedBy.length} request(s))`,
        );
      }
    }

    // 7. Generate config/metadata files — pass data file names so they appear in .usr and ScriptUploadMetadata.xml
    const dataFileNames = Array.from(this.extractedDataFiles.values()).map(
      (f) => f.fileName,
    );
    // The native signing engine calls the product's own OpenSSL library: lre-utils.dat is neither written nor listed.
    const noLreUtils = !!(this.options && this.options.lreEngine === "native");
    this.mandatoryFilesGen.noLreUtils = noLreUtils;
    this.mandatoryFilesGen.ownTransport = this.hasJwt && this.mtlsCertFiles.length > 0;
    this.mandatoryFilesGen.uploadedCertNames = [...new Set(this.mtlsCertFiles.flatMap((c) => [c.certFile, c.keyFile])
      .concat(this.signingFile ? [this.signingFile.file] : []))];
    await this.mandatoryFilesGen.generateAll(
      outputDir,
      this.parameters,
      this.transactionNames,
      dataFileNames,
      this.hasJwt,
      this.detectProxyConfig(),
      this.hasNtlm,
      this.signingFile
        ? this.mtlsCertFiles.concat([{ certFile: this.signingFile.file, keyFile: this.signingFile.file }])
        : this.mtlsCertFiles,
      this.hasDpop,
    );

    // 8. If JWT detected: copy lre-utils.dat + transport.pem from project root.
    //    lre-utils.dat provides createJWT() for VuGen (listed in [ManuallyExtraFiles]).
    //    transport.pem is the private key file used for signing.
    if (this.hasJwt) {
      const PROJECT_ROOT = path.join(__dirname, "..", "..", "..");
      // lre-utils.dat may already be copied by DPoP block below — only copy if not present
      const lreCryptoDest = path.join(outputDir, "lre-utils.dat");
      if (!noLreUtils && !fs.existsSync(lreCryptoDest)) {
        const lreCryptoSrc = path.join(PROJECT_ROOT, "lre-utils.dat");
        if (fs.existsSync(lreCryptoSrc)) {
          fs.copyFileSync(lreCryptoSrc, lreCryptoDest);
          console.log("✓ Copied lre-utils.dat (JWT signing for VuGen)");
        } else {
          console.warn(
            "  ⚠  lre-utils.dat not found in project root. JWT signing requires it.",
          );
        }
      }

      // Copy transport.pem from project root — only when no certificate for mutual TLS was uploaded
      const pemSrc = path.join(PROJECT_ROOT, "transport.pem");
      if (this.mtlsCertFiles.length > 0) {
        // the uploaded certificate is used (copied in step 9)
      } else if (fs.existsSync(pemSrc)) {
        fs.copyFileSync(pemSrc, path.join(outputDir, "transport.pem"));
        console.log("✓ Copied transport.pem");
      } else {
        // Create empty placeholder so VuGen can open the project without errors.
        // User replaces with their actual private key.
        fs.writeFileSync(
          path.join(outputDir, "transport.pem"),
          "# Replace this file with your actual RSA private key (PEM format)\n",
          "utf8",
        );
        console.log(
          "✓ Created transport.pem placeholder (replace with your actual private key)",
        );
      }
    }

    // 8.5. If DPoP detected: copy lre-utils.dat from project root
    //      (may already be copied by JWT block above)
    if (this.hasDpop) {
      const PROJECT_ROOT = path.join(__dirname, "..", "..", "..");
      const lreCryptoDest = path.join(outputDir, "lre-utils.dat");
      if (!noLreUtils && !fs.existsSync(lreCryptoDest)) {
        const lreCryptoSrc = path.join(PROJECT_ROOT, "lre-utils.dat");
        if (fs.existsSync(lreCryptoSrc)) {
          fs.copyFileSync(lreCryptoSrc, lreCryptoDest);
          console.log(
            "✓ Copied lre-utils.dat (unified DPoP + JWT crypto for VuGen)",
          );
        } else {
          console.warn(
            "  ⚠  lre-utils.dat not found in project root. DPoP signing requires it.",
          );
        }
      }
    }

    // the signing key file the user uploaded
    if (this.signingFile) {
      const from = (this.options.csvFilePaths || {})[this.signingFile.file];
      if (from && fs.existsSync(from)) fs.copyFileSync(from, path.join(outputDir, this.signingFile.file));
    }

    // 9. If mTLS certs detected: copy all uploaded cert/key files to output directory.
    if (this.mtlsCertFiles.length > 0) {
      const csvPaths = this.options.csvFilePaths || {};
      const copied = new Set();
      for (const { certFile, keyFile } of this.mtlsCertFiles) {
        for (const fname of [certFile, keyFile]) {
          if (copied.has(fname)) continue;
          copied.add(fname);
          const srcPath = csvPaths[fname];
          if (srcPath && fs.existsSync(srcPath)) {
            fs.copyFileSync(srcPath, path.join(outputDir, fname));
            console.log(`✓ Copied mTLS certificate: ${fname}`);
          } else {
            console.warn(
              `  ⚠  mTLS cert ${fname} not found in uploaded files.`,
            );
          }
        }
      }
    }

    const scriptName =
      this.collection.info?.name || this.collection.name || "VuGenScript";
    console.log(
      `✓ Generated Web HTTP/HTML script "${scriptName}": ${outputDir}`,
    );

    return {
      script: actionC,
      analysis: {
        requests: { total: this.requests.length },
        correlations: {
          totalCorrelations: this.correlations.length,   // every use
          totalValues: new Set(this.correlations.map((c) => c.name)).size,   // each value once (the page's count)
        },
        parameters: { totalParameters: this.parameters.size },
        authentication: { totalConfigs: 0 },
      },
      mandatoryFiles: true,
      extractedDataFiles: dataFileNames,
    };
  }

  /**
   * Extract a request's pre-request script text, in any supported format.
   * Mirrors devweb/scriptGenerator.js's extractScriptFromRequest('prerequest') —
   * VuGen has no equivalent helper, so JWT-per-request detection needs this directly.
   */
  _extractPreScript(request) {
    if (request.preRequestScript) return request.preRequestScript;
    const events = request.tests || request.event || [];
    const ev = events.find(
      (e) => e.listen === "prerequest" || e.listen === "pre-request",
    );
    if (!ev || !ev.script) return null;
    const exec = ev.script.exec;
    if (Array.isArray(exec)) return exec.join("\n");
    if (typeof exec === "string") return exec;
    return null;
  }

  async analyze() {
    // Filter out jsrsasign library-loading requests (kjur.github.io/jsrsasign).
    // These are script-runner HTTP fetches used by Postman/Bruno pre-request scripts to
    // load the jsrsasign JWT library. Our generated scripts use lre-utils.dat's own
    // createJWT()/generateDpopProof() instead (self-contained, no external library),
    // so the library-fetch request must never become a web_custom_request().
    {
      const beforeFilter = this.requests.length;
      this.requests = this.requests.filter(
        (r) => !this._isJsrsasignLoadRequest(r),
      );
      if (this.requests.length < beforeFilter) {
        console.log(
          `  ✓ Skipped ${beforeFilter - this.requests.length} jsrsasign library-loading request(s)`,
        );
      }
    }

    // Correlations
    if (this.options.useCorrelation) {
      this.correlations = this.correlationDetector.analyzeRequests(
        this.requests,
        this.collection,
      );
      // Inject JMX-explicit extractors (RegexExtractor, BoundaryExtractor, etc.)
      this.injectJmxExtractors();
      // Inject script-detected variables that analyzeRequests() missed due to
      // producer-after-consumer ordering (token endpoint placed after consumers in collection).
      this.injectScriptExtractors();
      console.log(` ✓ Detected ${this.correlations.length} correlations`);
    }

    // Custom scripts — parsed for variable detection and JWT fingerprinting.
    // brunoParser normalizes Postman/Bruno events into req.tests[] (listen + script).
    // Some code paths store them as req.event[]. Support both to be generic.
    if (this.options.useCustomScripts) {
      this.requests.forEach((req) => {
        const events = req.tests || req.event || [];
        const preScript = events.find((e) => e.listen === "prerequest")?.script
          ?.exec;
        const testScript = events.find((e) => e.listen === "test")?.script
          ?.exec;
        const preText = Array.isArray(preScript)
          ? preScript.join("\n")
          : preScript || "";
        const testText = Array.isArray(testScript)
          ? testScript.join("\n")
          : testScript || "";

        if (preText || testText) {
          this.customScripts.set(req.id || req.name, {
            preRequest: preText
              ? this.scriptParser.parsePreRequestScript(preText, req.name)
              : null,
            test: testText
              ? this.scriptParser.parseTestScript(testText, req.name)
              : null,
          });
        }

        // JWT detection — scan all scripts (pre, test, and JMX JSR223 pre/post).
        // JMX JSR223 scripts (Java/Groovy) may also contain JWT signing logic.
        const allScriptTexts = [
          preText,
          testText,
          ...(req.preScripts || []).map((s) =>
            typeof s === "string" ? s : s?.code || "",
          ),
          ...(req.postScripts || []).map((s) =>
            typeof s === "string" ? s : s?.code || "",
          ),
        ];
        for (const txt of allScriptTexts.filter(Boolean)) {
          // Check for JWT patterns
          const jwtInfo = CustomScriptParser.detectJwtUsage(txt);
          if (jwtInfo.isJwt) {
            this.hasJwt = true;
            this.jwtVarNames.push(...jwtInfo.outputVars);
            const map = CustomScriptParser.extractJwtClaimMap(txt);
            if (
              map &&
              Object.keys(map).length >
                (this.jwtClaimMap ? Object.keys(this.jwtClaimMap).length : 0)
            ) {
              this.jwtClaimMap = map;
            }
            console.log(
              `    ✓ JWT detected in "${req.name}" (library: ${jwtInfo.library}, algorithm: ${jwtInfo.algorithm})`,
            );
          }

          // Check for DPoP patterns
          const dpopInfo = CustomScriptParser.detectDpopUsage(txt);
          if (dpopInfo.isDpop) {
            this.hasDpop = true;
            this.dpopVarNames.push(...dpopInfo.outputVars);
            if (dpopInfo.keyVar) {
              this.dpopKeyVar = dpopInfo.keyVar;
            }
            console.log(
              `    ✓ DPoP detected in "${req.name}" (key variable: ${dpopInfo.keyVar})`,
            );
          }

          if (jwtInfo.isJwt || dpopInfo.isDpop) break; // one detection per request is enough
        }

        // Per-request dynamic vars (UUID/nonce/random generated per request — not from responses)
        const perReqVars =
          CustomScriptParser.detectPerRequestDynamicVars(preText);
        perReqVars.forEach(({ varName, generationType }) => {
          if (!this.perRequestVars.has(varName)) {
            this.perRequestVars.set(varName, {
              generationType,
              requestNames: [],
            });
            this.scriptSetVarNames.add(varName); // ensure Tier 1 dynamic, never parameterized
          }
          this.perRequestVars.get(varName).requestNames.push(req.name);
        });
      });

      // --- Per-request JWT detection ---------------------------------------------
      // Some collections have MULTIPLE pre-request JWT-signing scripts producing DIFFERENT
      // output variables with different claims (e.g. a primary `jwt_token` used for the
      // Authorization header, plus a secondary JWT used as a raw request body for a
      // registration endpoint). Identify the true primary output var (skipping library
      // loading flags like "jsrsasign-js"), then scan each request's OWN pre-request
      // script independently for additional JWT signers targeting a different output var.
      {
        const _LIBRARY_RE =
          /jsrsasign|kjur|cryptojs|jsonwebtoken|jose|forge|jsbn/i;
        const _primaryOut =
          this.jwtVarNames.find((v) => v && !_LIBRARY_RE.test(v)) || null;

        for (const req of this.requests) {
          const preScript = this._extractPreScript(req);
          if (!preScript) continue;
          const jwtInfo = CustomScriptParser.detectJwtUsage(preScript);
          if (!jwtInfo.isJwt || jwtInfo.outputVars.length === 0) continue;
          const outputvar = jwtInfo.outputVars.find(
            (v) => v && !_LIBRARY_RE.test(v),
          );
          if (!outputvar || outputvar === _primaryOut) continue; // primary JWT — already handled above
          if (this.perRequestJwt.has(req.name)) continue;
          const claimMap = CustomScriptParser.extractJwtClaimMap(preScript);
          if (!claimMap) continue;
          this.perRequestJwt.set(req.name, { claimMap, outputvar });
          this.scriptSetVarNames.add(outputvar);
          console.log(
            `    ✓ Per-request JWT detected for "${req.name}" → ${outputvar}`,
          );
        }
      }
    }

    // Detect NTLM/Kerberos auth BEFORE classifyVariables() so that credential values
    // injected into variableMap (from JMX AuthManager) are picked up for parameterization.
    this.detectNtlmKerberos();

    // Variable classification
    if (this.options.useParameterization) {
      this.classifyVariables();
    }

    // CSRF/XSRF header detection — scan all request headers for known CSRF pattern names.
    // If a header key matches the CSRF pattern AND its value is a template variable,
    // mark the variable as per-request generated using gen_csrf_token() in C.
    this.requests.forEach((req) => {
      (req.headers || [])
        .filter((h) => h.key && h.value && !h.disabled)
        .forEach((h) => {
          if (!CustomScriptParser.isCsrfHeaderName(h.key)) return;

          // Extract the variable name from the header value {{varName}}
          const m = String(h.value).match(/\{\{([^}]+)\}\}/);
          if (!m) return;
          const varName = m[1].trim();

          // Only mark as per-request if it's not already classified and not a static param
          if (this.perRequestVars.has(varName)) return;
          if (this.parameters.has(varName)) return;

          this.perRequestVars.set(varName, {
            generationType: "csrf",
            requestNames: [req.name],
          });
          this.scriptSetVarNames.add(varName); // ensure Tier 1 dynamic, never in ParameterFile.prm
          console.log(
            `  ✓ CSRF header "${h.key}" → per-request gen_csrf_token("_${varName}")`,
          );
        });
    });

    // UUID header detection — covers {{$guid}}/{{$randomUUID}} Postman built-ins AND
    // known UUID-generating header keys (x-fapi-interaction-id, x-request-id, etc.).
    // Runs after CSRF scan so we don't duplicate already-classified CSRF vars.
    // Must run BEFORE analyzeCommonHeaders() so new perRequestVars are seen there.
    {
      const UUID_HEADER_RE =
        /^(x-fapi-interaction-id|x-request-id|x-correlation-id|x-trace-id|x-interaction-id|x-idempotency-key|idempotency-key|x-b3-traceid|request-id|correlation-id)$/i;
      const GUID_BUILTIN = /^\{\{\s*\$(guid|randomUUID)\s*\}\}$/i;

      const allReqsUuid = [
        ...this.requests,
        ...(this.options.setupRequests || []),
        ...(this.options.teardownRequests || []),
      ];

      allReqsUuid.forEach((req) => {
        (req.headers || [])
          .filter((h) => h.key && h.value && !h.disabled)
          .forEach((h) => {
            const val = String(h.value).trim();

            // Trigger 1: value is {{$guid}} or {{$randomUUID}} — any header key
            if (GUID_BUILTIN.test(val)) {
              const varName = this._headerKeyToVarName(h.key) || "requestGuid";
              if (
                !this.perRequestVars.has(varName) &&
                !this.dynamicVarNames.has(varName)
              ) {
                this.perRequestVars.set(varName, {
                  generationType: "uuid",
                  requestNames: [],
                });
                this.scriptSetVarNames.add(varName);
                console.log(
                  `  ✓ UUID header "${h.key}: {{$guid}}" → per-request gen_uuid("_${varName}")`,
                );
              }
              if (this.perRequestVars.has(varName)) {
                this.perRequestVars.get(varName).requestNames.push(req.name);
              }
              // Mutate so replaceParameters() emits {_varName} for this header
              h.value = `{{${varName}}}`;
              return;
            }

            // Trigger 2: UUID-generating header key with {{varName}} value
            if (!UUID_HEADER_RE.test(h.key)) return;
            const m = val.match(/^\{\{([^}$][^}]*)\}\}$/);
            if (!m) return;
            const varName = m[1].trim();
            if (!varName) return;
            if (this.perRequestVars.has(varName)) return;
            if (this.parameters.has(varName)) return;

            this.perRequestVars.set(varName, {
              generationType: "uuid",
              requestNames: [req.name],
            });
            this.scriptSetVarNames.add(varName);
            console.log(
              `  ✓ UUID header "${h.key}" → per-request gen_uuid("_${varName}")`,
            );
          });
      });
    }

    // Detect mTLS client certificate files uploaded alongside the collection
    this.detectMtlsCert();
    // with a JWT, an uploaded signing key is kept apart from the certificates for mutual TLS (core/certFiles.js)
    this.signingFile = null;
    if (this.hasJwt) {
      const plan = planCerts(this.options.csvFilePaths, this.mtlsCertFiles, this.options.signingKey);
      this.signingFile = plan.signing;
      this.mtlsCertFiles = plan.transport;
    }

    // Detect DPoP from request headers — covers collections/HARs where DPoP proofs
    // are hardcoded in headers with no pre-request script (browser-generated DPoP).
    // Must run AFTER script scanning which also sets this.hasDpop from scripts.
    if (!this.hasDpop) {
      for (const req of this.requests) {
        if (this.requestUsesDpop(req)) {
          this.hasDpop = true;
          if (!this.dpopKeyVar) this.dpopKeyVar = "dpop_jwk";
          console.log(
            `  \u2713 DPoP detected from request headers ("${req.name}")`,
          );
          break;
        }
      }
    }

    // Large base64 extraction — scan after parameterization so replaceParameters() works
    this.scanForLargeBase64();

    // Collect JSR223 variable names/types so they can be declared globally before Action().
    const allReqsForScan = [
      ...this.requests,
      ...(this.options.setupRequests || []),
      ...(this.options.teardownRequests || []),
    ];
    this.scanJsr223Vars(allReqsForScan);

    // Build hostname → variable name map for server host parameterization
    this.buildHostVarMap();
  }

  /**
   * Scan all JSR223 pre/post scripts across the given requests and populate
   * this.jsr223GlobalVars with the C variable names and types that will be
   * needed at global scope (before Action(), vuser_init(), vuser_end()).
   */
  scanJsr223Vars(requests) {
    const JAVA_ONLY_EXPR =
      /=~|\bm\b|\bPattern\b|\bMatcher\b|\.group\s*\(|\.matcher\s*\(|\.compile\s*\(|\.matches\s*\(|\.find\s*\(|Pattern\.compile|new\s+Pattern|groovy\.xml|JsonSlurper|XMLSlurper|XmlParser|Base64|MessageDigest|HmacSHA|SecretKey|KeySpec|KeyFactory|Cipher\b|Mac\b|Signature\b|KeyPair|\bRSA\b|\bAES\b|\bDES\b|PKCS|DigestUtils|CryptoJS|getBytes\s*\(|\.sign\s*\(|\.verify\s*\(|JwtBuilder|Jwts\b|Claims\b|signWith\s*\(|\.replace\s*\(|\.substring\s*\(|\.substr\s*\(|\.indexOf\s*\(|\.lastIndexOf\s*\(|\.split\s*\(|\.join\s*\(|\.trim\s*\(\)|\.toLowerCase\s*\(\)|\.toUpperCase\s*\(\)|\.startsWith\s*\(|\.endsWith\s*\(|\.charAt\s*\(|\.slice\s*\(|System\.|Runtime\.|Thread\.|Process\.|ClassLoader\.|File\b|Files\.|Paths?\.|Arrays\.|Collections\.|Properties\b|getProperty\b|getenv\b/;
    const JAVA_RESIDUAL = /[A-Z][a-zA-Z0-9_]+\s*\.\s*[a-z]/;

    const processScript = (scriptObj) => {
      const { code } =
        typeof scriptObj === "string"
          ? { code: scriptObj, lang: "groovy" }
          : scriptObj || {};
      if (!code?.trim()) return;

      for (const rawLine of code.split("\n")) {
        const line = rawLine.trim();
        if (
          !line ||
          line.startsWith("//") ||
          line.startsWith("import ") ||
          line.startsWith("package ")
        )
          continue;

        const m = line.match(
          /^(?:String|int|long|double|Object|def|var)\s+(\w+)\s*=\s*(.+?);\s*$/,
        );
        if (!m) continue;
        const localVar = m[1];
        const rawVal = m[2].trim();
        if (JAVA_ONLY_EXPR.test(rawVal)) continue;
        const valExpr = this._convertJavaExprC(rawVal);
        if (
          JAVA_RESIDUAL.test(valExpr) ||
          /new\s+[A-Z]|(?:prev|ctx|sampler|SampleResult)\s*\.|getResponse|groovy\.|apache\.|java\./.test(
            valExpr,
          )
        )
          continue;

        if (valExpr.includes("time(NULL)")) {
          this.jsr223GlobalVars.set(localVar, "char[64]");
        } else {
          this.jsr223GlobalVars.set(localVar, "const char *");
        }
      }
    };

    for (const req of requests) {
      for (const sc of req.preScripts || []) processScript(sc);
      for (const sc of req.postScripts || []) processScript(sc);
    }
  }

  // ─── C Source File Generation ────────────────────────────────────────────────

  /**
   * globals.h: the declarations every action file sees (VuGen compiles globals.h once, then vuser_init.c, Action.c and vuser_end.c, as
   * one file). With `code` (the text of the three action files) it holds only the random-value helpers that code calls and, when it
   * calls an lre_ helper, the line that includes lre_helpers.h (generateLreHelpersH); without it, every helper (the old file).
   */
  generateGlobalsH(code) {
    const all = code === undefined;
    const tokenFn = all ? "" : this._tokenFn || "";
    if (tokenFn) code += tokenFn;
    const usesUuid = all || /\bgen_uuid\s*\(/.test(code);
    const usesCsrf = all || /\bgen_csrf_token\s*\(/.test(code);
    const usesHex = all || /\bgen_hex64\s*\(/.test(code);
    const usesRand = usesUuid || usesCsrf || usesHex;
    const usesLre = all ? this.hasJwt || this.hasDpop : _lre.lreUsed(code).length > 0;
    const scriptName =
      this.collection.info?.name || this.collection.name || "VuGenScript";

    // Build a comment listing all static parameters so the engineer knows what's available
    const paramList =
      this.parameters.size > 0
        ? Array.from(this.parameters.entries())
            .map(
              ([n, c]) =>
                ` *     {${n}}  [${c.nextValue === "iteration" ? "per-iteration" : "once"}]  ${c.paramValue ? `default="${c.paramValue}"` : "(fill in collection_data.dat)"}`,
            )
            .join("\n")
        : " *     (no static parameters defined)";

    const corrList =
      this.dynamicVarNames.size > 0
        ? Array.from(this.dynamicVarNames)
            .map(
              (n) =>
                ` *     {${n}}  (extracted at runtime by web_reg_save_param_*)`,
            )
            .join("\n")
        : " *     (no correlation parameters)";

    // JSR223 script variables — declared globally so they are visible across
    // the entire Action() / vuser_init() / vuser_end() scope (C89 requirement).
    const jsr223Decls =
      this.jsr223GlobalVars.size > 0
        ? Array.from(this.jsr223GlobalVars.entries())
            .map(([name, cType]) =>
              cType === "char[64]"
                ? `static char          ${name}[64];`
                : `static const char   *${name} = NULL;`,
            )
            .join("\n") + "\n"
        : "";

    return `#ifndef _GLOBALS_H
#define _GLOBALS_H

#include "lrun.h"
#include "web_api.h"
#include "lrw_custom_body.h"

${jsr223Decls}${usesRand ? `/* Random values the script makes: rand() gives 15 bits, so each 16-bit group mixes two calls; seeded once per
   Vuser (its time and Vuser id), so two Vusers do not make the same values. */
static int perfx_r16(void) {
    static int seeded = 0;
    int id, scid;
    char *group;
    if (!seeded) {
        lr_whoami(&id, &group, &scid);
        srand((unsigned int)time(0) ^ (unsigned int)(id * 7919));
        seeded = 1;
    }
    return ((rand() << 8) ^ rand()) & 0xffff;
}

static unsigned int perfx_r32(void) {
    return ((unsigned int)perfx_r16() << 16) | (unsigned int)perfx_r16();
}

` : ""}${usesUuid ? `static void gen_uuid(const char *param_name) {
    lr_param_sprintf(param_name,
        "%04x%04x-%04x-4%03x-%04x-%04x%04x%04x",
        perfx_r16(), perfx_r16(),
        perfx_r16(),
        perfx_r16() & 0x0fff,
        (perfx_r16() & 0x3fff) | 0x8000,
        perfx_r16(), perfx_r16(), perfx_r16());
}

` : ""}${this._basicHelper()}${usesCsrf ? `static void gen_csrf_token(const char *param_name) {
    lr_param_sprintf(param_name,
        "%08x%08x%08x%08x",
        perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32());
}

` : ""}${usesHex ? `static void gen_hex64(const char *param_name) {
    lr_param_sprintf(param_name,
        "%08x%08x%08x%08x%08x%08x%08x%08x",
        perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32(), perfx_r32());
}

` : ""}${usesLre ? "#include \"lre_helpers.h\"\n\n" : ""}${tokenFn}#endif
`;
  }

  /** lre_helpers.h: the lre_ helpers the code calls and nothing else ('' when it calls none; shared/vugen-codegen.js). */
  generateLreHelpersH(code) {
    // options.lreEngine 'auto' = sign with the product's own OpenSSL library, the built-in path as the fallback; unset = the built-in text only
    return _lre.lreHelpersFor(code, { engine: this.options && this.options.lreEngine });
  }

  /**
   * The lre_ helper lines that make the JWT of a claim map (the helpers are in globals.h, see shared/vugen-codegen.js):
   * each = false: the primary JWT, renewed by the nine-minute rule (_jwt_expires_at) as refreshJWT / refreshJWTFromMap did;
   * each = true: a JWT for one request, signed on every call as createJWT / createJWTFromMap did.
   * Returns { pre, calls }. Only an aud template with a backslash cannot be handed to a helper (lr_eval_string drops
   * it): it is worked out in JavaScript first, as before, into the parameter audVarName.
   */
  _jwtHelperCalls(cm, resultParam, indent, each, audVarName) {
    const kid = "{" + (cm.kid || "signing_kid") + "}";
    const key = "{" + (cm.secret || "private_key") + "}";
    const hasDynAud = !!cm._audTemplate;
    let pre = "";
    let audText = null; // the aud as text with {params}
    let audParam = null; // or the parameter that holds it
    if (hasDynAud) {
      if (cm._audTemplate.indexOf("\\") === -1) audText = cm._audTemplate;
      else {
        pre = this._buildJwtAudResolutionStep(cm._audTemplate, audVarName, indent);
        audParam = audVarName;
      }
    }
    let calls;
    if (this._jwtClaimMapNeedsTokenFromMap(cm)) {
      const claims = [];
      if (audText !== null) claims.push({ name: "aud", text: audText });
      else if (audParam) claims.push({ name: "aud", param: audParam });
      else if (!hasDynAud && cm.aud) claims.push({ name: "aud", param: cm.aud });
      if (cm.iss) claims.push({ name: "iss", param: cm.iss });
      if (cm.sub) claims.push({ name: "sub", param: cm.sub });
      if (cm.scope) claims.push({ name: "scope", param: cm.scope });
      for (const [claimName, paramName] of Object.entries(cm.extraClaims || {})) claims.push({ name: claimName, param: paramName });
      for (const [claimName, value] of Object.entries(cm.literalClaims || {})) claims.push({ name: claimName, literal: String(value) });
      if (cm.typ && cm.typ !== "JWT") claims.push({ name: "_typ", literal: cm.typ });
      if (cm.alg && cm.alg !== "PS256") claims.push({ name: "_alg", literal: cm.alg });
      claims.push({ name: "_expOffset", number: Number(cm.expOffset || 600) });
      calls = _lre.lreClaimsCalls(claims, resultParam, kid, key, each, indent);
    } else {
      const clientId = "{" + (cm.iss || cm.sub || "client_id") + "}";
      const aud = audText !== null ? audText : "{" + (audParam || cm.aud || "token_url") + "}";
      const scope = "{" + (cm.scope || "scope") + "}";
      calls = _lre.lreJwtCall(resultParam, clientId, aud, scope, kid, key, indent, each);
    }
    if (calls === null) throw new Error(`The JWT for ${resultParam} cannot be written: a parameter or claim name has a backslash`);
    return { pre, calls };
  }

  /** globals.h: "user:password" as Base64, for a Basic header — only when a request signs in so. */
  _basicHelper() {
    if (this.options.useAuthentication === false || !this.requests.some((r) => (requestAuth(r, this.collection) || {}).kind === "basic")) return "";
    return `/* Basic sign-in: the credentials (their {parameters} filled in) as Base64, saved as a parameter. */
static void perfx_basic(const char *param_name, const char *credentials) {
    static const char b64[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    static char out[4100];
    char *in = lr_eval_string((char *)credentials);
    int n = (int)strlen(in), i, o = 0;
    unsigned int v;
    if (n > 3000) n = 3000;
    for (i = 0; i < n; i += 3) {
        v = ((unsigned int)(in[i] & 0xff)) << 16;
        if (i + 1 < n) v |= ((unsigned int)(in[i + 1] & 0xff)) << 8;
        if (i + 2 < n) v |= (unsigned int)(in[i + 2] & 0xff);
        out[o++] = b64[(v >> 18) & 63];
        out[o++] = b64[(v >> 12) & 63];
        out[o++] = i + 1 < n ? b64[(v >> 6) & 63] : '=';
        out[o++] = i + 2 < n ? b64[v & 63] : '=';
    }
    out[o] = 0;
    lr_save_string(out, param_name);
}

`;
  }

  /**
   * True when a JWT claim map needs createJWTFromMap()/refreshJWTFromMap()
   * instead of the fixed-shape createJWT()/refreshJWT() — mirrors DevWeb's
   * equivalent check (src/generators/devweb/scriptGenerator.js): those fixed
   * functions have no mechanism for custom claims and always hardcode
   * typ:"JWT", so routing is needed whenever the script carried non-standard
   * claims (extraClaims/literalClaims) or an explicit typ other than the default.
   */
  _jwtClaimMapNeedsTokenFromMap(cm) {
    return !!(
      cm.exactClaims ||
      (cm.extraClaims && Object.keys(cm.extraClaims).length > 0) ||
      (cm.literalClaims && Object.keys(cm.literalClaims).length > 0) ||
      (cm.typ && cm.typ !== "JWT")
    );
  }

  /**
   * Escapes a value for use as a single-quoted JS string literal embedded
   * inside a C double-quoted "Code=..." string. Two escaping passes: JS-level
   * first (backslash, single-quote — what a JS single-quoted string needs),
   * then C-level on the RESULT (backslash, double-quote — what the enclosing
   * C string literal needs) — mirrors the existing `_audTemplate.replace(/"/g,
   * '\\"')` C-embedding convention used elsewhere in this file.
   */
  _jsSingleQuotedForCString(value) {
    let s = String(value);
    // "/" → "\/" (same character to JS): VuGen scans web_js_run Code= for "//"
    // line comments and warns (MWAR-26311) on e.g. 'https://', which must not
    // appear literally in a Code= string.
    s = s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\//g, "\\/");
    s = s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    return "'" + s + "'";
  }

  /**
   * Parses a `_audTemplate` string (e.g. "https://{iam-host}/as/token.oauth2",
   * produced by customScriptParser.js's buildConcatTemplate/buildLRTemplate)
   * into a JS concatenation expression that resolves each {name} placeholder
   * via LR.getParam(name) — e.g. 'https://'+LR.getParam('iam-host')+'/as/token.oauth2'.
   *
   * Deliberately does NOT rely on LoadRunner's own lr_eval_string() `{name}`
   * substitution. The placeholder name is whatever literal string the
   * original script passed to its getter call (e.g.
   * postman.getEnvironmentVariable("iam-host")) — unrestricted, can contain
   * hyphens, dots, anything. LR.getParam() takes a plain JS string with no
   * such restriction, so resolving the substitution in JS (inside
   * web_js_run's own engine) sidesteps the question entirely, instead of
   * depending on lr_eval_string correctly matching a parameter name that may
   * contain characters its own `{...}` substitution doesn't handle.
   */
  _buildAudConcatExpr(template) {
    const re = /\{([^{}]+)\}/g;
    const parts = [];
    let lastIndex = 0;
    let m;
    while ((m = re.exec(template)) !== null) {
      if (m.index > lastIndex) {
        parts.push(this._jsSingleQuotedForCString(template.slice(lastIndex, m.index)));
      }
      parts.push(`LR.getParam(${this._jsSingleQuotedForCString(m[1])})`);
      lastIndex = re.lastIndex;
    }
    if (lastIndex < template.length) {
      parts.push(this._jsSingleQuotedForCString(template.slice(lastIndex)));
    }
    return parts.length > 0 ? parts.join("+") : "''";
  }

  /**
   * Builds the pre-step that resolves a dynamic `aud` BEFORE the main JWT
   * web_js_run call: a single extra web_js_run that computes the
   * concatenated string (via _buildAudConcatExpr) and stores it under
   * audVarName via LR.setParam() — the main call then reads it back with
   * LR.getParam(audVarName), exactly like every other claim.
   */
  _buildJwtAudResolutionStep(audTemplate, audVarName, indent) {
    const audExpr = this._buildAudConcatExpr(audTemplate);
    return (
      `${indent}web_js_run(\n` +
      `${indent}    "Code=LR.setParam(${this._jsSingleQuotedForCString(audVarName)}, ${audExpr});",\n` +
      `${indent}    LAST);\n\n`
    );
  }

  generateVuserInitC() {
    // NTLM / Kerberos web_set_user is in Action (see generateActionC), like the Recorder and Script Studio
    const ntlmBlock = "";

    // mTLS client certificate block (unchanged — only when JWT is NOT active)
    const certBlock =
      this.mtlsCertFiles.length > 0 && !this.hasJwt
        ? this.mtlsCertFiles
            .map(
              (c) => `
  web_set_certificate_ex(
    "CertFilePath=${c.certFile}",
    "CertFormat=${c.format}",
    "KeyFilePath=${c.keyFile}",
    "KeyFormat=${c.format}",
    LAST);`,
            )
            .join("\n") + "\n"
        : "";

    // DPoP: nothing is loaded here any more. VuGen empties its JavaScript engine every iteration, and the lre_dpop helper
    // (globals.h) loads lre-utils.js and starts the key in the iteration that makes a proof (a setup request included).
    const dpopInitBlock = "";

    // — SetUp Thread Group content ————————————————
    const setupRequests = this.options.setupRequests || [];
    let setupBlock = "";
    for (const req of setupRequests) {
      setupBlock += this.generateWebFunction(req, "    ");
    }

    // ── Global params: read from [CommandArguments] in default.cfg ─────────────
    // All collection-level vars (JMX UDVs, Postman/Bruno collection vars) are written
    // to [CommandArguments] and read here once at script startup via lr_get_attrib_string().
    // lr_save_string() promotes each value to an LR parameter, making {name} and
    // LR.getParam('name') available throughout Action.c and web_js_run() calls.
    const globalParamEntries = [];
    if (this.parameters && this.parameters.size > 0) {
      for (const [name, cfg] of this.parameters.entries()) {
        if (!cfg.fileName || cfg.fileName === "collection_data.dat") {
          globalParamEntries.push(name);
        }
      }
    }

    // One small function reads a setting and promotes it to the parameter of the same name (no variable for each setting)
    const fileScopeBlock = globalParamEntries.length
      ? "// A setting (default.cfg, or Runtime Settings > Additional attributes) becomes the parameter of the same name\n" +
        "void read_setting(char *name)\n{\n" +
        "    char *value = lr_get_attrib_string(name);\n" +
        "    if (value) lr_save_string(value, name);\n}\n\n"
      : "";

    // Body: one call for each setting
    let attribBlock = "";
    if (globalParamEntries.length > 0) {
      attribBlock += "\n";
      for (const name of globalParamEntries) attribBlock += `  read_setting("${name}");\n`;
    }

    // JWT init block: written only when the script has setup requests that need the JWT before Action runs. Otherwise nothing is signed in
    // vuser_init: the JWT is signed in Action, where the request that sends it is (jwtSetup in generateActionC), and the first access token
    // of a collection that starts with the token request is fetched by get_token() (called at the end of vuser_init).
    // Two separate web_js_run calls so each Code= is a single expression —
    // multi-statement Code= strings confuse VuGen's ES3 JS engine.
    const jwtInitBlock = this.hasJwt
      ? (() => {
          const cm = this.jwtClaimMap || {};
          const outputParam = this._primaryJwtVar(cm, "jwt");
          const resultParam = outputParam.startsWith("_")
            ? outputParam
            : "_" + outputParam;

          // the first token, made here so a setup request can send it: lre_jwt makes it, keeps it in resultParam and sets
          // _jwt_expires_at (nine minutes), the same state the two blocks that were written here left
          // Only a script with setup requests (they run here, in vuser_init) needs the token this early; otherwise the first
          // lre_jwt in Action makes it, and renews it only when _jwt_expires_at has passed.
          const needsToken = (this.options.setupRequests || []).length > 0;
          const h = needsToken ? this._jwtHelperCalls(cm, resultParam, "  ", false, "_jwt_aud") : null;
          return `${this._jwtCertBlock()}${this._signingKeyBlock(cm)}${h ? `\n${h.pre}${h.calls}\n  lr_output_message("JWT initialized (expires in 9 min).");\n` : ""}`;
        })()
      : "";

    // Setup comment block — only emitted when lre-utils.dat is included (JWT or DPoP).
    // The generated SOURCES line already references "File=lre-utils.js" directly, so the
    // user only needs to rename the file and re-point VuGen's Extra Files at it — no manual
    // code edit required.
    const lreSetupComment =
      (this.hasJwt || this.hasDpop) && !(this.options && this.options.lreEngine === "native")
        ? `/* SETUP REQUIRED (once): lre-utils.dat is the JWT/DPoP crypto library, shipped as .dat so antivirus scanners let it through.\n` +
          `   1. Rename it to lre-utils.js.\n` +
          `   2. In VuGen: Script > Script Properties > Extra Files - remove lre-utils.dat, add lre-utils.js. */\n\n`
        : "";

    // Servers — set once per Vuser; overridable in Runtime Settings > Additional attributes (same as the Recorder)
    const usedHosts = this._usedHostVars(setupBlock);
    const setServerFn = usedHosts.length
      ? "// Server value: the Runtime Settings attribute with this name when there is one, else the value here\n" +
        "void set_server(char *name, char *value_here)\n{\n" +
        "    char *value = lr_get_attrib_string(name);\n" +
        "    lr_save_string(value != NULL && value[0] != '\\0' ? value : value_here, name);\n}\n\n"
      : "";
    const serverBlock = usedHosts.length
      ? "    // Servers — change a value here to run against another environment, or add an attribute with the same\n" +
        "    // name in Runtime Settings > Additional attributes (it wins over the value here)\n" +
        usedHosts.map(([h, v]) => `    set_server("${v}", "${h}");\n`).join("") + "\n"
      : "";
    return `${lreSetupComment}${fileScopeBlock}${setServerFn}vuser_init()
{
${serverBlock}    web_set_sockets_option("SSL_VERSION", "AUTO");

${this._indent4(ntlmBlock + certBlock + dpopInitBlock + attribBlock + jwtInitBlock)}${setupBlock}${this._autoHeaderBlock ? "\n" + this._autoHeaderBlock : ""}${this._tokenFn && this._tokenAtTop ? "\n    get_token();   // the first access token (globals.h)\n" : ""}
    return 0;
}
`;
  }
  /** The certificate for mutual TLS of a script with a JWT: the uploaded one, else transport.pem. */
  _jwtCertBlock() {
    const pairs = this.mtlsCertFiles.length ? this.mtlsCertFiles : [{ certFile: "transport.pem", keyFile: "transport.pem", format: "PEM" }];
    const needPassword = pairs.some((c) => c.encrypted);
    const password = needPassword
      ? '\n  /* the password of the certificate key: Runtime Settings > Additional attributes > transport_key_password */\n' +
        '  lr_save_string(lr_get_attrib_string("transport_key_password") ? lr_get_attrib_string("transport_key_password") : "", "transport_key_password");\n'
      : "";
    return password + pairs.map((c) => `
  web_set_certificate_ex(
    "CertFilePath=${_lre.escapeCString(c.certFile)}",
    "CertFormat=${c.format}",
    "KeyFilePath=${_lre.escapeCString(c.keyFile)}",
    "KeyFormat=${c.format}",${c.encrypted ? '\n    "Password={transport_key_password}",' : ""}
    LAST);`).join("\n") + "\n";
  }

  /** The uploaded signing key file: read once for the Vuser; the JWT calls then sign with it instead of a key from the environment. */
  _signingKeyBlock(cm) {
    if (!this.signingFile) return "";
    const name = cm.secret || "private_key";
    const file = _lre.escapeCString(this.signingFile.file).replace(/\*\//g, "");
    if (this.options.lreEngine !== "native") {
      return `\n  /* ${file} is in the script folder but not used: a key file needs the Native signing choice. The key in {${name}} signs. */\n`;
    }
    return `
  /* the JWT is signed with ${file}${this.signingFile.encrypted ? "; its password: Runtime Settings > Additional attributes > signing_key_password" : ""} */
  if (lre_key_file("${name}", "${file}", ${this.signingFile.encrypted ? 'lr_get_attrib_string("signing_key_password")' : '""'}) != 0) {
    lr_exit(LR_EXIT_VUSER, LR_FAIL);
  }
`;
  }

  generateVuserEndC() {
    const scriptName =
      this.collection.info?.name || this.collection.name || "VuGenScript";

    // ── TearDown Thread Group content ─────────────────────────────────────────
    const teardownRequests = this.options.teardownRequests || [];
    const teardownScripts = this.options.teardownScripts || [];
    let teardownBlock = "";
    for (const req of teardownRequests) {
      teardownBlock += this.generateWebFunction(req, "    ");
    }

    const hasTeardown = teardownRequests.length || teardownScripts.length;

    return `vuser_end()
{
${teardownBlock}
    return 0;
}
`;
  }

  /**
   * Analyse headers across all requests and classify them for VuGen C.
   *
   * Returns { globalHeaders, perRequestKeys }:
   *   globalHeaders  — headers that EVERY request sends, with one value (same rule as the Recorder and Script
   *                    Studio), and that are never per-user or per-request (authorization, cookie, DPoP, origin,
   *                    CSRF). These are set via web_add_auto_header() once in vuser_init().
   *   perRequestKeys — keys that vary per request or use per-request UUID vars (web_add_header each time).
   */
  analyzeCommonHeaders() {
    if (this._cachedCommonHeaders) return this._cachedCommonHeaders;

    const headerFreq = new Map();
    const totalRequests = this.requests.length || 1;

    this.requests.forEach((req) => {
      (req.headers || [])
        .filter((h) => h.key && h.value && !h.disabled)
        .forEach((h) => {
          if (!headerFreq.has(h.key))
            headerFreq.set(h.key, { count: 0, values: new Map() });
          const entry = headerFreq.get(h.key);
          entry.count++;
          const raw = String(h.value);
          entry.values.set(raw, (entry.values.get(raw) || 0) + 1);
        });
    });

    const globalHeaders = new Map(); // key → replaceParameters(value) for web_add_auto_header
    const perRequestKeys = new Set();
    // Never global: credentials and tokens (sent before they exist, or to requests that must not get them),
    // cookies (VuGen keeps them), per-request proofs, CORS and CSRF values
    const NEVER_GLOBAL = /^(authorization|proxy-authorization|cookie|dpop(-pf)?|origin|access-control-request-.*|.*(csrf|xsrf).*)$/i;

    headerFreq.forEach((entry, key) => {
      // Content-Type varies by body type — always per-request
      if (key.toLowerCase() === "content-type") {
        perRequestKeys.add(key);
        return;
      }

      // DPoP / DPoP-Nonce-bound proofs share the SAME "{{dpop_proof}}" template
      // string across every request (that's why they'd otherwise pass the ≥70%
      // "same value template" check below and get classified as global), but
      // each request needs a GENUINELY DIFFERENT signed value bound to its own
      // htu/htm — generateRequestBlock() makes one right before each request
      // into _dpop_proof / _dpop_pf_proof for generateAddHeaders() to send. If this
      // header were classified as global, generateAddHeaders() would skip it
      // entirely (already present in globalHeaders) and the ONLY thing emitted
      // would be web_add_auto_header("DPoP", "{_dpop_proof}") — a parameter
      // that is never actually set anywhere, silently sending an unresolved
      // placeholder as the DPoP header on every request.
      if (/^dpop(-pf)?$/i.test(key)) {
        perRequestKeys.add(key);
        return;
      }

      // Global only when every request sends it with the same value — otherwise a request that did not send it
      // (or sent another value) would get it from web_add_auto_header
      if (NEVER_GLOBAL.test(key) || entry.count < totalRequests || entry.values.size !== 1) {
        perRequestKeys.add(key);
        return;
      }

      // Find dominant value
      let dominantRaw = "";
      let best = 0;
      entry.values.forEach((cnt, val) => {
        if (cnt > best) {
          dominantRaw = val;
          best = cnt;
        }
      });

      // If value uses a per-request UUID var → per-request
      const isPerReq =
        this.perRequestVars &&
        Array.from(this.perRequestVars.keys()).some((v) =>
          dominantRaw.includes(`{{${v}}}`),
        );
      if (isPerReq) {
        perRequestKeys.add(key);
        return;
      }

      globalHeaders.set(key, this.replaceParameters(dominantRaw));
    });

    this._cachedCommonHeaders = { globalHeaders, perRequestKeys };
    return this._cachedCommonHeaders;
  }

  generateActionC() {
    const scriptName =
      this.collection.info?.name || this.collection.name || "VuGenScript";
    const timestamp = new Date().toISOString();

    // Analyse common headers for this collection
    const { globalHeaders } = this.analyzeCommonHeaders();

    // JWT setup block — certificate + token generation via lre-utils.dat
    // web_js_run() executes JavaScript using VuGen's built-in JS engine.
    // createJWT() is a function inside lre-utils.dat.
    // JWT refresh block — mirrors DevWeb's load.action() expiry-check pattern.
    // The first call here makes the token and sets _jwt_expires_at (nine minutes from signing).
    // Later calls only sign again when that time has passed.
    // No SOURCES block: lre-utils.dat was loaded in vuser_init.c and the JS
    // context persists for the entire vuser lifetime (same mechanism as DPoP).
    // web_set_certificate_ex also lives in vuser_init.c — not repeated here.
    //
    // Two separate web_js_run calls, each with a single ternary expression:
    //   Call 1 — token: if expired call createJWT (same call as in vuser_init),
    //                   else return the existing token (ResultParam re-sets it unchanged).
    //   Call 2 — expiry: if expired set a new 9-min timestamp, else keep existing.
    // Using ternary (not if-statement) avoids multi-statement Code= strings which
    // cause "RSA Parse: expected outer sequence" in VuGen's ES3 JS engine.
    const candidate = this._tokenReuseRequest();
    const tokenFn = candidate ? this._tokenFunction(candidate) : "";
    const tokenRequest = tokenFn ? candidate : null;
    // the token request, found for either mode: "new JWT every iteration" signs its JWT on every call (see generateRequestBlock)
    this._tokenFound = this._findTokenRequest();
    const everyIteration = this.options.jwtMode === "every" && !!this._tokenFound;
    const ownJwtToken = !!(this._tokenFound && this.perRequestJwt && this.perRequestJwt.has(this._tokenFound.name));
    // the primary JWT is not needed when the token request is the only one that sends it (it is get_token's, or signed every call)
    const primaryOnlyForToken = !!this._tokenFound && !ownJwtToken && (tokenRequest || everyIteration);
    const jwtSetup = this.hasJwt && !primaryOnlyForToken
      ? (() => {
          const cm = this.jwtClaimMap || {};
          const outputParam = this._primaryJwtVar(cm, "jwt");
          const resultParam = outputParam.startsWith("_")
            ? outputParam
            : "_" + outputParam;

          // lre_jwt / lre_jwt_claims (globals.h) run refreshJWT / refreshJWTFromMap in lre-utils.js, which own all state:
          // the token is kept in resultParam, the time it runs out in _jwt_expires_at (nine minutes), and a new one is
          // signed only when that time has passed. "Simulate a new user on each iteration" empties the JavaScript engine
          // (BUG-092): the helper loads lre-utils.js again when it is missing; nothing is lost, the state is in parameters.
          const h = this._jwtHelperCalls(cm, resultParam, "  ", false, "_jwt_aud");
          return `
${h.pre}${h.calls}
`;
        })()
      : "";

    // DPoP: the JavaScript engine starts empty on every iteration; lre_dpop (globals.h) loads lre-utils.js again and starts
    // the key (a new one each iteration, or dpop_jwk) in the iteration that makes a proof, so nothing is written here
    const dpopSetup = "";

    // Global persistent headers — applied to ALL subsequent requests automatically.
    // web_add_auto_header() persists until explicitly removed, unlike web_add_header().
    const autoHeaderLines = Array.from(globalHeaders.entries())
      .map(([k, v]) => {
        const tc = k
          .split("-")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
          .join("-");
        return `    web_add_auto_header("${tc}", "${this.applyHostVars(v).replace(/"/g, '\\"')}");`;
      })
      .join("\n");
    // set once in vuser_init (kept after a new-user reset, like the servers)
    this._autoHeaderBlock =
      globalHeaders.size > 0 ? `    // Headers every request sends\n${autoHeaderLines}\n\n` : "";

    // C89: all local variable declarations must appear at the TOP of Action()
    // before any statements. Collect them here and emit as a block.
    const localDecls = [];
    const needsTs =
      this.perRequestVars &&
      Array.from(this.perRequestVars.values()).some(
        (v) => v.generationType === "timestamp",
      );
    if (needsTs) localDecls.push("    char _ts[32];");

    const declBlock =
      localDecls.length > 0 ? localDecls.join("\n") + "\n\n" : "";

    // NTLM / Kerberos credentials — in Action, so every iteration (each a new user with "Simulate a new user")
    // sets them for its own {username}; the server as its parameter when it is one
    const ntlmSetup = this.hasNtlm
      ? `    // Windows (NTLM / Kerberos) sign-in for this server\n` +
        `    web_set_user("{username}", "{password}", "${this.applyHostVars(this.ntlmHost)}");\n\n`
      : "";
    // Digest: the engine answers the server's question with these users — one per server
    const digest = new Map();
    if (this.options.useAuthentication !== false) for (const r of this.requests) {
      const a = requestAuth(r, this.collection);
      const host = a && a.kind === "digest" ? signInHost(r, this.variableMap) : "";
      if (host && !digest.has(host)) digest.set(host, a);
    }
    // a sign-in the converter does not write is said once, not left out in silence
    const missing = {};
    if (this.options.useAuthentication !== false) for (const r of this.requests) {
      const a = requestAuth(r, this.collection);
      if (!a || a.kind !== "other" || /^(bearer|ntlm|kerberos)$/.test(a.type) || this.getAuthHeader(r)) continue;
      if ((r.headers || []).some((h) => h && !h.disabled && /^authorization$/i.test(h.key || ""))) continue;
      missing[a.type] = (missing[a.type] || 0) + 1;
    }
    const missingNote = Object.keys(missing).map((k) => `    // ${missing[k]} request${missing[k] === 1 ? " signs" : "s sign"} in with ${k.replace(/[^a-z0-9_-]/g, "")}: the converter does not write this kind for VuGen — add the header or the token request\n`).join("");
    const digestSetup = digest.size
      ? `    // Digest sign-in: the engine answers the server's question\n` + [...digest].map(([h, a]) => `    web_set_user("${escapeCString(this.replaceParameters(a.username))}", "${escapeCString(this.replaceParameters(a.password))}", "${this.applyHostVars(h)}");\n`).join("") + "\n"
      : "";

    // the token request that is written once, as get_token() in globals.h; "" when this collection keeps it in Action
    this._tokenRequest = tokenRequest;
    this._tokenFn = tokenFn;
    // first request of the collection: vuser_init and the top of Action; anywhere else: at its own place in Action (generateSequentialRequests),
    // because what comes before it (a registration) may be what lets the token be fetched
    this._tokenAtTop = !!tokenRequest && this.requests[0] === tokenRequest;
    const tokenCall = this._tokenFn && this._tokenAtTop
      ? "    // The token request is get_token() in globals.h: it is sent only when the access token is about to run out\n" +
        "    if (get_token() != 0) lr_exit(LR_EXIT_ITERATION_AND_CONTINUE, LR_FAIL);\n\n"
      : "";

    let code = `Action()
{
${declBlock}${this._actionServerNote() ? "    // Set in vuser_init: " + this._actionServerNote() + "\n\n" : ""}${missingNote ? missingNote + "\n" : ""}${ntlmSetup}${digestSetup}${this._indent4(dpopSetup)}${this._indent4(jwtSetup)}${tokenCall}`;

    code += this.generateSequentialRequests();

    code += `
    return 0;
}
`;
    this._actionCode = code;
    return code;
  }

  /** Servers that the generated script really uses ({Name} in Action, setup or teardown requests). */
  _usedHostVars(extraText = "") {
    if (!this.hostVarMap || !this.hostVarMap.size) return [];
    const teardown = (this.options.teardownRequests || [])
      .map((r) => this.applyHostVars(this.replaceParameters(typeof r.url === "string" ? r.url : r.url?.raw || "")))
      .join("\n");
    const text = (this._actionCode || "") + (this._tokenFn || "") + extraText + teardown;
    return [...this.hostVarMap].filter(([, v]) => text.includes(`{${v}}`));
  }

  /** "Set in vuser_init: …" note at the top of Action; empty when it would only say "the SSL setting" (nothing to point at). */
  _actionServerNote() {
    const parts = [];
    const names = this.hostVarMap ? [...this.hostVarMap.values()] : [];
    const usesServer = names.length > 0 && (this.requests || []).some((r) => {
      const u = this.applyHostVars(this.replaceParameters(typeof r.url === "string" ? r.url : r.url?.raw || ""));
      return names.some((n) => u.includes(`{${n}}`));
    });
    if (usesServer) parts.push("the servers");
    if (!usesServer && !this._autoHeaderBlock) return "";
    parts.push("the SSL setting");
    if (this._autoHeaderBlock) parts.push("the headers every request sends");
    // "the servers, the SSL setting and the headers every request sends" — the order of vuser_init
    return parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1] : parts[0];
  }

  /** Blocks written with 2-space steps → the script's 4-space steps (leading spaces doubled). */
  _indent4(block) {
    return String(block || "").replace(/^( +)(?=\S)/gm, (m) => m + m);
  }

  // ─── Requests ────────────────────────────────────────────────────────────────

  /**
   * Generate per-request transactions, in the order of the collection / test plan (a request in a sub-folder or
   * controller stays where it is: one folder after the other ran it after everything outside its folder).
   *
   * Each API request = one LR transaction: T{nn}_{RequestName}; folders have no outer transaction.
   * All transaction names are collected in this.transactionNames for the .usr file.
   */
  generateSequentialRequests() {
    let code = "";
    let txCounter = 1;
    this.transactionNames = [];

    this.requests.forEach((request, idx) => {
      const txName = this.formatTransactionName(request.name, txCounter);
      this.transactionNames.push(txName);
      txCounter++;
      if (request === this._tokenRequest) {
        // the token request is get_token(): it sends the request only when there is no token or it is about to run out
        if (!this._tokenAtTop) {
          code += "    // The access token: get_token() (globals.h) sends this request only when the token is about to run out\n" +
            "    if (get_token() != 0) lr_exit(LR_EXIT_ITERATION_AND_CONTINUE, LR_FAIL);\n\n";
          if (this.options.thinkTime > 0 && idx < this.requests.length - 1) code += `    lr_think_time(${this.options.thinkTime});\n\n`;
        }
        return;
      }

      code += `    lr_start_transaction("${txName}");\n\n`;
      code += this.generateRequestBlock(request, 1);
      code += `\n    lr_end_transaction("${txName}", LR_AUTO);\n`;

      // Think time between steps — none after the last one (the iteration pacing follows)
      if (this.options.thinkTime > 0 && idx < this.requests.length - 1) {
        code += `\n    lr_think_time(${this.options.thinkTime});\n`;
      }
      code += "\n";
    });
    return code;
  }
  // ─── Single Request Block ────────────────────────────────────────────────────

  /**
   * Generate C code for one request:
   *   1. Per-request dynamic var generation (UUID/nonce — before correlation and headers)
   *   2. web_reg_save_param_* calls (correlation registrations) — BEFORE the request
   *   3. web_add_header() calls — immediately before the request
   *   4. web_url() or web_custom_request()
   */
  generateRequestBlock(request, indentLevel = 1, inTokenFunction = false) {
    const indent = "    ".repeat(indentLevel);
    let code = "";

    // 0. JSR223 Pre-processor (JMX only) — runs before the request.
    // Variables used by these scripts are declared globally in globals.h (jsr223GlobalVars),
    // so no declarations appear here — only assignments and LR API calls.
    if (request.preScripts && request.preScripts.length) {
      for (const sc of request.preScripts) {
        const block = this.convertJsr223Script(sc, "Pre", indent);
        if (block) code += block;
      }
    }

    // 1. Per-request dynamic variable generation (uuid / csrf / nonce / timestamp)
    code += this.generatePerRequestVarCode(request, indent);

    // 1.5. DPoP proof (RFC 9449) — one fresh proof right before each request that sends one, made by
    // lre-utils.js (loaded again at the top of Action on every iteration). Checked with VuGen against a DPoP
    // verifier: the proof URL is the URL this request is sent to — {parameters} read with LR.getParam, since VuGen
    // does not substitute {…} inside web_js_run code (a literal "{base_url}/token" was signed before) — and "ath"
    // is the hash of the token this request presents (none when it presents none, e.g. the token request).
    if (this.hasDpop && this.requestUsesDpop(request)) {
      const rawUrl =
        typeof request.url === "string" ? request.url : request.url?.raw || "";
      const htuC = this.applyHostVars(this.replaceParameters(rawUrl.split("?")[0].split("#")[0]));
      const htm = (request.method || "POST").toUpperCase();
      const authH = (request.headers || []).find(
        (h) => h.key && !h.disabled && h.key.toLowerCase() === "authorization",
      );
      const authM = authH && /^(?:bearer|dpop)\s+(.+)$/i.exec(this.replaceParameters(String(authH.value || "")));
      const tokenJs = authM ? this._cStrToJs(authM[1]) : "";
      for (const dk of this.getDpopHeaderKeys(request)) {
        const resultParam = dk === "dpop-pf" ? "_dpop_pf_proof" : "_dpop_proof";
        // lre_dpop(out, url with {params}, method, token): the token is the one the request presents, none for DPoP-PF
        const helperLine = _lre.lreDpopCall(resultParam, htuC, htm, dk === "dpop" && authM ? authM[1] : "", indent);
        if (helperLine !== null) code += helperLine;
        else {
          // an argument with a backslash cannot be handed to a helper (lr_eval_string drops it): the call as it was written before
          const js = `generateDpopProof(${this._cStrToJs(htuC)}, '${htm}'${dk === "dpop" && tokenJs ? ", " + tokenJs : ""});`;
          code += `${indent}lre_ensure(1);\n`;
          code += `${indent}web_js_run(\n`;
          code += `${indent}    "Code=${this.escapeCString(js)}",\n`;
          code += `${indent}    "ResultParam=${resultParam}",\n`;
          code += `${indent}    LAST);\n`;
        }
      }
    }

    // 1.6. Per-request JWT — requests with their OWN JWT pre-request script, distinct
    // from the primary JWT (e.g. a JWT used as the raw request body).
    code += this.generatePerRequestJwtCode(request, indent);

    // 2. Correlation registrations (must come BEFORE the producing request)
    code += this.generateCorrelationRegistrations(request, indent);

    // 2.5. The request that sends the primary JWT gets the access token back: when the response says how long it lives
    // (expires_in), the JWT is renewed at that time (lre_jwt_expiry, never later than nine minutes); without it nothing changes.
    const everyCall = !inTokenFunction && this.options.jwtMode === "every" && request === this._tokenFound && this.requestSendsPrimaryJwt(request);
    if (everyCall) {
      const cm = this.jwtClaimMap || {};
      const out = this._primaryJwtVar(cm, "jwt");
      const h = this._jwtHelperCalls(cm, out.startsWith("_") ? out : "_" + out, indent, true, "_jwt_aud");
      code += `${h.pre}${h.calls}\n`;
    }
    // only the token request (it sends grant_type) answers with expires_in; a registration or another request that sends the JWT does not
    const jwtExpiry = !inTokenFunction && !everyCall && this.requestSendsPrimaryJwt(request) && /grant_type/.test(JSON.stringify(request.body || null));
    if (jwtExpiry) {
      code += `${indent}lr_save_string("", "_jwt_expires_in");
`;
      code += `${indent}web_reg_save_param_json("ParamName=_jwt_expires_in",
`;
      code += `${indent}    "QueryString=$.expires_in",
`;
      code += `${indent}    "NotFound=Warning",
`;
      code += `${indent}    LAST);
`;
    }

    // 3. Headers
    code += this.generateAddHeaders(request, indent);

    // 4. Web function
    code += this.generateWebFunction(request, indent);
    if (jwtExpiry) code += `${indent}lre_jwt_expiry();
`;

    // 5. JSR223 Post-processor (JMX only) — runs after the request.
    // Same as pre-processor: variables are in globals.h, no inline declarations needed.
    if (request.postScripts && request.postScripts.length) {
      for (const sc of request.postScripts) {
        const block = this.convertJsr223Script(sc, "Post", indent);
        if (block) code += block;
      }
    }

    return code;
  }

  /**
   * The request that fetches the access token, when it can be written once as get_token() and reused until the token runs out;
   * null keeps the script as it always was. Only for the plain case: Native signing, the first request of the collection, a
   * client_credentials request that sends the JWT and whose JSON answer gives access_token, nothing in it that changes between
   * iterations, and at least one request after it (a collection with the token request alone tests the token server).
   */
  _tokenReuseRequest() {
    if (!this.options || this.options.lreEngine !== "native") return null;
    if (this.options.jwtMode === "every") return null;
    return this._findTokenRequest();
  }

  /**
   * The one request that fetches the access token (client_credentials), wherever it sits in the collection: it sends a JWT in its
   * body, either the primary one (only this request sends it) or its OWN per-request JWT (the collection may have other requests with
   * theirs, such as a registration first), and the answer gives access_token. Nothing else in it may change between iterations, and
   * no other request may fetch a token or send the same JWT. null when the collection has no such request; the script is then written as before.
   * Not mode-dependent: _tokenReuseRequest (get_token, reused until expires_in) and the every-iteration signing both start from it.
   */
  _findTokenRequest() {
    if (!this.options || !this.hasJwt || this.hasNtlm) return null;
    if ((this.options.setupRequests || []).length) return null;
    const requests = this.requests || [];
    if (requests.length < 2) return null;
    // a DPoP header's variable is made by the script for every request (lre_dpop): it is not the JWT being sent again
    const sent = (r) => JSON.stringify([r.url, (r.headers || []).filter((h) => !/^dpop(-pf)?$/i.test(String(h.key || "").trim())), r.body, r.auth]);
    const tokens = requests.filter((r) => /grant_type/.test(sent(r)));
    if (tokens.length !== 1) return null;
    const token = tokens[0];
    if (!/grant_type(=|"\s*,\s*"value"\s*:\s*")client_credentials/.test(sent(token))) return null;
    const own = this.perRequestJwt && this.perRequestJwt.get(token.name);
    const ownVar = own && own.outputvar;
    const sendsOwn = !!ownVar && sent(token).includes("{{" + ownVar + "}}");
    if (!this.requestSendsPrimaryJwt(token) && !sendsOwn) return null;
    // a per-request JWT is only what this request sends; the primary JWT case keeps the old rule (no other JWT in the collection at all)
    if (!sendsOwn && this.perRequestJwt && this.perRequestJwt.size) return null;
    if ((token.preScripts || []).length || (token.postScripts || []).length) return null;
    if (this.perRequestVars && [...this.perRequestVars.keys()].some((v) => this.requestUsesVar(token, v))) return null;
    const auth = requestAuth(token, this.collection);
    if (auth && auth.kind === "digest") return null;
    const jwtVars = sendsOwn ? [ownVar] : (this.jwtVarNames || []).filter(Boolean);
    const another = requests.some((r) => r !== token && jwtVars.some((v) => sent(r).includes("{{" + v + "}}")));
    return another ? null : token;
  }

  /** get_token() for globals.h, or "" when the request's lines do not fit it (the rule above is then not applied). */
  _tokenFunction(request) {
    const ownJwt = this.perRequestJwt && this.perRequestJwt.get(request.name);
    const cm = this.jwtClaimMap || {};
    const outputParam = ownJwt ? ownJwt.outputvar : this._primaryJwtVar(cm, "jwt");
    const resultParam = outputParam.startsWith("_") ? outputParam : "_" + outputParam;
    // its own JWT is signed by the request block itself (generatePerRequestJwtCode); the primary one is signed here, every call
    const jwt = ownJwt ? { pre: "", calls: "" } : this._jwtHelperCalls(cm, resultParam, "  ", true, "_jwt_aud");
    const block = this.generateRequestBlock(request, 1, true);
    // lre_token_needed() captures access_token itself: the same capture is not written twice
    const capture = /[ \t]*web_reg_save_param_json\("ParamName=access_token",\s*"QueryString=\$\.access_token",\s*(?:"[^"\n]*",\s*)*LAST\);\n/;
    if (!capture.test(block)) return "";
    const txName = this.formatTransactionName(request.name, this.requests.indexOf(request) + 1);
    const signed = this._indent4(`${jwt.pre}${jwt.calls}`).replace(/\n*$/, "\n");
    const body = (ownJwt ? "" : signed) +
      `\n    lr_start_transaction("${txName}");\n\n` + block.replace(capture, "") + `\n    lr_end_transaction("${txName}", LR_AUTO);\n`;
    // a script step between the captures and the request would take them; a value that changes per iteration cannot be reused
    if (/\bweb_js_run\b|\blre_ensure\b/.test(body)) return "";
    const own = new Set(["access_token", resultParam, "_dpop_proof", "_dpop_pf_proof"]);
    const used = [...body.matchAll(/\{([A-Za-z_$][A-Za-z0-9_$.-]*)\}/g)].map((m) => m[1]).filter((n) => !own.has(n));
    const changes = (n) => {
      const p = this.parameters && this.parameters.get(n);
      return n.startsWith("$") || (this.dynamicVarNames && this.dynamicVarNames.has(n)) ||
        !!(p && (p.nextValue === "iteration" || (p.fileName && p.fileName !== "collection_data.dat")));
    };
    if (used.some(changes)) return "";
    return "/* The access token, read together with its expires_in. Called where the token request was (or in vuser_init and at the top of Action when it\n" +
      "   is the first request): it sends the request only when there is no token yet or the one in {access_token} is about to run out\n" +
      "   (lre_token_needed / lre_token_save are in lre_helpers.h). */\n" +
      "int get_token()\n{\n    if (!lre_token_needed()) return 0;\n\n" + body + "\n    return lre_token_save();\n}\n\n";
  }

  /**
   * The name of the primary JWT: the one the claim map names, else the variable the script itself sets (the name its requests send:
   * a Groovy / Java script has no claim map), else the old default.
   */
  _primaryJwtVar(cm, fallback) {
    const lib = /jsrsasign|kjur|cryptojs|jsonwebtoken|jose|forge|jsbn/i;
    return (cm && cm.output) || (this.jwtVarNames || []).find((v) => v && !lib.test(v)) || fallback;
  }

  /** True for a request that sends the primary JWT (the one lre_jwt keeps), not a request's own per-request JWT. */
  requestSendsPrimaryJwt(request) {
    if (!this.hasJwt || !this.jwtVarNames || !this.jwtVarNames.length) return false;
    if (this.perRequestJwt && this.perRequestJwt.has(request.name)) return false;
    // the JWT in the body (an assertion or client_assertion field) is what a token request sends; in a header or the address it is a request
    // to an API, whose answer says nothing about the JWT's life
    const text = JSON.stringify(request.body || null);
    return this.jwtVarNames.some((v) => v && text.includes("{{" + v + "}}"));
  }

  /**
   * Generate C code for a request's OWN per-request JWT — distinct from the primary JWT
   * (e.g. a JWT used as the raw request body for a registration endpoint). Always generated
   * fresh via createJWT() (NOT refreshJWT()) since it's signed for one-time use and must not
   * be cached/reused across iterations the way the primary JWT is.
   */
  generatePerRequestJwtCode(request, indent) {
    if (!this.perRequestJwt || !this.perRequestJwt.has(request.name)) return "";

    const { claimMap: cm, outputvar } = this.perRequestJwt.get(request.name);
    const safeOv = outputvar.replace(/[^a-zA-Z0-9_]/g, "_");
    const resultParam = outputvar.startsWith("_") ? outputvar : "_" + outputvar;

    // lre_jwt_every_call / lre_jwt_claims_every_call (globals.h): signed on every call, never kept for the next
    // iteration, as createJWT / createJWTFromMap were written here before
    const h = this._jwtHelperCalls(cm, resultParam, indent, true, `_jwt_aud_${safeOv}`);
    return `${h.pre}${h.calls}\n`;
  }
  /**
   * Generate C code to create per-request dynamic values (UUID, nonce, timestamp).
   * Emits a C block that saves a unique value into an LR parameter BEFORE the request headers.
   *
   * Example output for interaction_id (uuid):
   *   { char _interaction_id[64]; int _v, _sc; char *_g;
   *     lr_whoami(&_v, &_g, &_sc);
   *     sprintf(_interaction_id, "id-%d-%ld-%d", _v, (long)time(NULL), rand() % 9999);
   *     lr_save_string(_interaction_id, "_interaction_id"); }
   */
  generatePerRequestVarCode(request, indent) {
    if (!this.perRequestVars || this.perRequestVars.size === 0) return "";

    let code = "";
    this.perRequestVars.forEach((info, varName) => {
      if (!this.requestUsesVar(request, varName)) return;

      const paramName = `_${varName}`; // _ prefix = VuGen convention for dynamic LR params
      const genType = info.generationType;

      // Call the appropriate generator function defined in globals.h.
      // These are proper C functions (not macros) — one call per request that needs a fresh value.
      if (genType === "uuid") {
        // gen_uuid() — UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
        code += `${indent}gen_uuid("${paramName}");\n`;
      } else if (genType === "csrf" || genType === "hex32") {
        // gen_csrf_token() — 32-char hex (16 bytes): for CSRF/XSRF tokens
        code += `${indent}gen_csrf_token("${paramName}");\n`;
      } else if (genType === "hex64" || genType === "nonce") {
        // gen_hex64() — 64-char hex (32 bytes): for high-entropy nonces
        code += `${indent}gen_hex64("${paramName}");\n`;
      } else if (genType === "random" || genType === "alphanumeric") {
        // Default: use UUID format (widely compatible)
        code += `${indent}gen_uuid("${paramName}");\n`;
      } else if (genType === "timestamp") {
        // _ts[32] is declared at the top of Action() — just use it here
        code += `${indent}sprintf(_ts, "%ld", (long)time(NULL));\n`;
        code += `${indent}lr_save_string(_ts, "${paramName}");\n`;
      }
    });
    return code;
  }

  /**
   * Check if a request uses DPoP headers (DPoP or dpop header present)
   */
  requestUsesDpop(request) {
    if (!request.headers) return false;
    return request.headers.some(
      (h) => h.key && !h.disabled && /^dpop(-pf)?$/i.test(h.key.trim()),
    );
  }

  /**
   * Get all DPoP header keys on a request (e.g. ['dpop'], ['dpop-pf']).
   */
  getDpopHeaderKeys(request) {
    if (!request.headers) return [];
    return request.headers
      .filter((h) => h.key && !h.disabled && /^dpop(-pf)?$/i.test(h.key.trim()))
      .map((h) => h.key.trim().toLowerCase());
  }

  /**
   * Extract HTU (HTTP Target URI) for DPoP proof from request URL
   */
  extractDpopHtu(request) {
    const url =
      typeof request.url === "string" ? request.url : request.url?.raw || "";
    // Remove query parameters for HTU
    const baseUrl = url.split("?")[0];
    return this.replaceParameters(baseUrl);
  }

  /**
   * Find the correlation variable name used as the Bearer token in Authorization headers.
   * Scans all requests for Authorization: Bearer {{varName}} and returns the first match.
   */
  findBearerTokenVar() {
    if (this._bearerTokenVar) return this._bearerTokenVar;
    // Check request headers for Authorization: Bearer {{varName}}
    for (const req of this.requests) {
      for (const h of req.headers || []) {
        if (!h.key || h.disabled) continue;
        if (h.key.toLowerCase() !== "authorization") continue;
        const m = String(h.value).match(/Bearer\s+\{\{([^}]+)\}\}/i);
        if (m) {
          this._bearerTokenVar = m[1].trim().replace(/[^a-zA-Z0-9_]/g, "_");
          return this._bearerTokenVar;
        }
      }
      if (req.auth?.type === "bearer") {
        const token =
          req.auth.bearer?.token ||
          (Array.isArray(req.auth.bearer)
            ? req.auth.bearer.find((e) => e.key === "token")?.value
            : null);
        if (token) {
          const m = String(token).match(/\{\{([^}]+)\}\}/);
          if (m) {
            this._bearerTokenVar = m[1].trim().replace(/[^a-zA-Z0-9_]/g, "_");
            return this._bearerTokenVar;
          }
        }
      }
    }

    for (const name of this.dynamicVarNames) {
      if (/^_?access.?token$|^_?token$|^_?bearer.?token$/i.test(name)) {
        this._bearerTokenVar = name;
        return this._bearerTokenVar;
      }
    }

    this._bearerTokenVar = "AccessToken";
    return this._bearerTokenVar;
  }

  /**
   * Check if a request uses a given variable name ({{varName}}) in URL, headers, or body.
   */
  requestUsesVar(request, varName) {
    const pattern = new RegExp(`\\{\\{\\s*${varName}\\s*\\}\\}`);
    const url =
      typeof request.url === "string" ? request.url : request.url?.raw || "";
    if (pattern.test(url)) return true;
    if (request.headers?.some((h) => pattern.test(h.value || ""))) return true;
    if (request.body?.raw && pattern.test(request.body.raw)) return true;
    return false;
  }

  // ─── Correlation ─────────────────────────────────────────────────────────────

  /**
   * Inject JMX-explicit extractors into this.correlations so VuGen web_reg_save_param_*
   * calls are emitted for them automatically.
   */
  injectJmxExtractors() {
    const seenNames = new Set(this.correlations.map((c) => c.name));
    for (const request of this.requests) {
      for (const item of request.extractors || []) {
        if (item.listen !== "extractor" || !item.extractor) continue;
        const extractor = item.extractor;
        const name = extractor.name;
        if (!name || seenNames.has(name)) continue;
        seenNames.add(name);

        const base = {
          name,
          producerRequest: request.name,
          consumerRequests: [],
          scope: extractor.scope || "body",
          matchNumber: extractor.matchNumber || "1",
        };

        let corr;
        switch ((extractor.type || "").toLowerCase()) {
          case "regex":
          case "regexp":
            corr = {
              ...base,
              extractorType: "regex",
              pattern: extractor.regex || "(.+?)",
            };
            break;
          case "jsonpath":
          case "json":
            corr = {
              ...base,
              extractorType: "json",
              extractPath:
                extractor.jsonPath || extractor.expression || `$.${name}`,
            };
            break;
          case "boundary":
            corr = {
              ...base,
              extractorType: "boundary",
              leftBound: extractor.leftBoundary || extractor.lowerBound || "",
              rightBound: extractor.rightBoundary || extractor.upperBound || "",
            };
            break;
          case "xpath":
          case "xpath2":
            corr = {
              ...base,
              extractorType: "xpath",
              xpathQuery: extractor.xpath || `//${name}`,
            };
            break;
          default:
            corr = { ...base, extractorType: "regex", pattern: "(.+?)" };
        }
        this.correlations.push(corr);
      }
    }
  }

  /**
   * Inject correlations for variables set by post-response test scripts.
   *
   * analyzeRequests() has a producer-before-consumer ordering constraint — it only
   * creates a correlation when the producer request index is lower than the consumer
   * request index. In many real-world Postman collections the token endpoint is placed
   * AFTER the requests that use the token (e.g. producer at index 6, consumers at 0-5),
   * so analyzeRequests() finds 0 correlations even when the script is parsed correctly.
   *
   * This method bypasses that constraint by directly injecting a correlation for every
   * variable set by a post-response script that doesn't already have one. It runs after
   * both analyzeRequests() and injectJmxExtractors() so it never creates duplicates.
   */
  injectScriptExtractors() {
    const seenNames = new Set(this.correlations.map((c) => c.name));
    for (let i = 0; i < this.requests.length; i++) {
      const request = this.requests[i];
      const testScript = this.correlationDetector.extractTestScript(request);
      if (!testScript) continue;
      const setVars = this.correlationDetector.extractSetVariables(testScript);
      for (const varInfo of setVars) {
        const name = varInfo.name;
        if (!name || seenNames.has(name)) continue;
        // Skip library-loading or crypto identifiers — not real correlation targets
        if (/jsrsasign|kjur|cryptojs|jsonwebtoken|jose|forge|jsbn/i.test(name))
          continue;
        seenNames.add(name);
        this.correlations.push({
          name,
          producerRequest: request.name,
          consumerRequests: [],
          extractorType: varInfo.extractorType || "json",
          extractPath: varInfo.extractPath || `$.${name}`,
          leftBound: varInfo.leftBound,
          rightBound: varInfo.rightBound,
          pattern: varInfo.pattern,
          xpathQuery: varInfo.xpathQuery,
          _fromScript: true,
        });
        this.scriptSetVarNames.add(name);
      }
    }
  }

  /**
   * VuGen's XPath is namespace-aware: "/batchInfo/id" finds nothing in <batchInfo xmlns="…"> (Salesforce Bulk API),
   * while DevWeb matches it. A plain element path ("/a/b", "//a/b[2]") is written with local-name() for VuGen, which
   * matches with or without a namespace — as JMeter's XPath extractor does by default. Checked with VuGen.
   */
  _vugenXpath(q) {
    return _vugen.vugenXpath(q);   // the shared rule (Script Studio uses the same)
  }

  generateCorrelationRegistrations(request, indent) {
    const produced = this.correlations.filter(
      (c) =>
        c.producerRequest === request.name || c.producerRequest === request.id,
    );
    if (produced.length === 0) return "";

    // Deduplicate: keep only the FIRST (best-quality) correlation per variable name.
    // The correlation detector may assign the same variable to the same request multiple
    // times (e.g. _endpoint from heuristic + script detection). VuGen only needs one.
    const seen = new Set();
    const unique = produced.filter((corr) => {
      if (seen.has(corr.name)) return false;
      seen.add(corr.name);
      return true;
    });

    let code = "";
    unique.forEach((corr) => {
      // Determine the best JSON path for the extraction.
      // corr.extractPath may be: '$.access_token' (good), '$' (root only — bad), or empty.
      // When the path is missing or just '$', derive it from the variable name.
      const rawPath = corr.extractPath || "";
      const corrBase = corr.name.replace(/^_/, ""); // strip leading _ for path guess

      // A valid specific path has at least one dot after $ (e.g. $.access_token, $[0].id)
      const hasValidPath =
        rawPath.startsWith("$") && rawPath.length > 1 && rawPath !== "$";
      const jsonPath = hasValidPath ? rawPath : `$.${corrBase}`;

      // What the script does (XPath, regex, header, cookie, boundary) wins over the type guessed from the name —
      // "_batchId" is typed "id" and became a JSON extractor on an XML response (BUG-103); DevWeb already did this
      const explicitKind = /^(xpath|regex|regexp|header|cookie|boundary)$/.test(corr.extractorType || "")
        ? corr.extractorType
        : null;
      switch (explicitKind || corr.type || corr.extractorType) {
        case "json":
        case "jsonpath":
        case "token":
        case "id":
        case "sessionId":
          code += _vugen.emitJson(corr.name, jsonPath, indent);
          break;

        case "header": {
          const headerName = corr.extractPath || corrBase;
          code += _vugen.emitBoundary(
            corr.name,
            {
              lb: `${headerName}: `,
              rb: "\r\n",
              search: "Headers",
              ord: 1,
              ignoreCase: true, // the engine compares case; a script may read "x-token" from a server sending "X-Token"
            },
            indent,
          );
          break;
        }

        case "cookie": {
          const cookieName = corr.extractPath || corrBase;
          code += _vugen.emitBoundary(
            corr.name,
            {
              lb: `${cookieName}=`,
              rb: ";",
              search: "Headers",
              ord: 1,
            },
            indent,
          );
          break;
        }

        case "boundary":
        case "csrf": {
          const bScope = _vugen.vugenSearchFilter(
            corr.scope || corr.extractorScope,
          );
          code += _vugen.emitBoundary(
            corr.name,
            {
              lb: corr.leftBoundary || undefined,
              rb: corr.rightBoundary || undefined,
              search: bScope || undefined,
              ord: 1,
            },
            indent,
          );
          break;
        }

        case "regex":
        case "regexp": {
          const vScope = _vugen.vugenRegexpScope(
            corr.scope || corr.extractorScope,
          );
          const matchNo = Math.max(1, parseInt(corr.matchNumber || "1", 10));
          code += _vugen.emitRegexp(
            corr.name,
            {
              pattern: corr.pattern || `${corrBase}=([^&"'\\s]+)`,
              group: 1,
              scope: vScope || undefined,
              ordinal: matchNo,
            },
            indent,
          );
          break;
        }

        case "xpath": {
          code += _vugen.emitXpath(corr.name, this._vugenXpath(corr.xpathQuery || `//${corrBase}`), indent);
          break;
        }

        default:
          code += _vugen.emitJson(corr.name, jsonPath, indent);
      }
    });
    return code;
  }

  // —— Headers ——————————————————————————————————————
  generateAddHeaders(request, indent) {
    // Global headers are already set via web_add_auto_header() at the start of Action().
    // Only emit web_add_header() for headers that are:
    //   — Specific to this request (not in globalHeaders), OR
    //   — Per-request dynamic (UUID etc.)
    const { globalHeaders } = this.analyzeCommonHeaders();
    const globalKeys = new Set(
      Array.from(globalHeaders.keys()).map((k) => k.toLowerCase()),
    );

    const headers = [];

    // Collection-level headers (skip those already handled as global auto-headers)
    if (this.collection.collectionHeaders) {
      this.collection.collectionHeaders.forEach((h) => {
        if (
          h.key &&
          h.value &&
          !h.disabled &&
          !globalKeys.has(h.key.toLowerCase())
        )
          headers.push(h);
      });
    }

    // Request-level headers (skip global ones — they're already persistent via auto-header)
    const multipart = this._multipartParts(request).length > 0;   // its Content-Type holds the boundary: written with the body
    if (request.headers && Array.isArray(request.headers)) {
      request.headers.forEach((h) => {
        if (
          !(multipart && h.key && h.key.toLowerCase() === "content-type") &&
          h.key &&
          h.value &&
          !h.disabled &&
          !globalKeys.has(h.key.toLowerCase())
        )
          headers.push(h);
      });
    }

    // Auth header injection — only if not already in global auto-headers
    const hasExplicitAuth = headers.some(
      (h) => h.key?.toLowerCase() === "authorization",
    );
    const authInGlobal = globalKeys.has("authorization");
    let before = "";
    {
      // (switched off in the settings: Basic is not written; Bearer and API key headers are, as before)
      const sign = requestAuth(request, this.collection);
      if (sign && sign.kind === "apikey") {
        // (in the address: applyQueryKeys)
        if (sign.in === "header" && !headers.some((h) => h.key.toLowerCase() === sign.key.toLowerCase()) && !globalKeys.has(sign.key.toLowerCase())) headers.push({ key: sign.key, value: sign.value });
      } else if (!hasExplicitAuth && !authInGlobal) {
        if (sign && sign.kind === "basic") {
          if (this.options.useAuthentication !== false) {
          // made when the request is sent (globals.h): the user and the password may change every iteration
          before = `${indent}perfx_basic("_basic_auth", "${escapeCString(this.replaceParameters(sign.username + ":" + sign.password))}");\n`;
          headers.push({ key: "Authorization", value: "Basic {_basic_auth}" });
          }
        } else {
          const authHeader = this.getAuthHeader(request);
          if (authHeader) headers.push(authHeader);
        }
      }
    }

    if (headers.length === 0) return before;

    return before + headers
      .map((h) => {
        const hdrKey = h.key
          .split("-")
          .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
          .join("-");
        // DPoP headers: the proof made just before this request (generateRequestBlock step 1.5)
        if (this.hasDpop && /^dpop(-pf)?$/i.test(h.key)) {
          const paramName = h.key.toLowerCase() === "dpop-pf" ? "_dpop_pf_proof" : "_dpop_proof";
          return `${indent}web_add_header("${hdrKey}", "{${paramName}}");\n`;
        }
        return `${indent}web_add_header("${hdrKey}", "${this.applyHostVars(this.replaceParameters(String(h.value)))}");\n`;
      })
      .join("");
  }

  /**
   * Normalize auth section lookup — handles both formats:
   *   Postman array: auth.bearer = [{ key: 'token', value: '...' }, ...]
   *   Bruno object:  auth.bearer = { token: '...' }
   */
  getAuthValue(authSection, key) {
    if (!authSection) return undefined;
    if (Array.isArray(authSection))
      return authSection.find((e) => e.key === key)?.value;
    return authSection[key];
  }

  getAuthHeader(request) {
    const auth = authOf(request, this.collection);
    if (!auth) return null;

    switch (auth.type) {
      case "bearer": {
        const token = this.getAuthValue(auth.bearer, "token");
        if (token) return { key: "Authorization", value: `Bearer ${token}` };
        break;
      }
      case "oauth2": {
        // a token kept in the collection is sent as it is; fetching one is a request of its own
        const token = this.getAuthValue(auth.oauth2, "accessToken");
        if (token) return { key: "Authorization", value: `${this.getAuthValue(auth.oauth2, "headerPrefix") || "Bearer"} ${token}` };
        break;
      }
    }
    return null;
  }

  // ─── Web Functions ────────────────────────────────────────────────────────────

  generateWebFunction(request, indent) {
    const method = (request.method || "GET").toUpperCase();
    const url = this.buildUrl(request);
    const contentType = this.getContentType(request);

    // Each request gets the next snapshot file: t1.inf, t2.inf, t3.inf, ...
    // VuGen records the response body in this file during replay for viewing in the UI.
    const snapshot = `t${++this.snapshotCounter}.inf`;

    if (method === "GET" || method === "HEAD") {
      return this.generateWebUrl(request, url, snapshot, indent);
    } else if (this._multipartParts(request).length) {
      return this.generateWebSubmitData(request, url, method, snapshot, indent);
    } else {
      return this.generateWebCustomRequest(
        request,
        url,
        method,
        contentType,
        snapshot,
        indent,
      );
    }
  }

  generateWebUrl(request, url, snapshot, indent) {
    let code = `${indent}web_url("${this.sanitizeCName(request.name)}",\n`;
    code += `${indent}    "URL=${this.applyHostVars(url)}",\n`;
    code += `${indent}    "Resource=0",\n`;
    code += `${indent}    "RecContentType=application/json",\n`;
    code += `${indent}    "Referer=",\n`;
    code += `${indent}    "Snapshot=${snapshot}",\n`;
    code += `${indent}    "Mode=HTTP",\n`;
    code += `${indent}    LAST);\n`;
    return code;
  }

  /** The parts of a multipart (form-data) body: [{ name, value, file, contentType }]; none for other bodies. */
  _multipartParts(request) {
    const body = request.body;
    if (!body || body.mode !== "formdata") return [];
    const parts = [];
    for (const p of body.formdata || []) {
      if (!p || !p.key || p.disabled) continue;
      if (p.type !== "file") { parts.push({ name: p.key, value: p.value == null ? "" : String(p.value), contentType: p.contentType }); continue; }
      const files = [].concat(p.src == null || p.src === "" ? p.value || p.key : p.src);
      // the file lies next to the script (its name, no folder)
      files.forEach((src) => parts.push({ name: p.key, value: String(src).split(/[\\/]/).pop(), file: true, contentType: p.contentType }));
    }
    return parts;
  }

  /**
   * A multipart (form-data) body. POST: web_submit_data, which builds the parts and their boundary; a file part is read
   * from the script folder. Other methods (web_submit_data sends POST only): the parts written into
   * web_custom_request — text parts only, a file part is left to a comment.
   */
  generateWebSubmitData(request, url, method, snapshot, indent) {
    const parts = this._multipartParts(request);
    const text = (v) => this.escapeCBodyString(this.applyHostVars(this.replaceParameters(v)));
    const files = [...new Set(parts.filter((p) => p.file).map((p) => p.value))];
    let code = "";
    if (method === "POST") {
      if (files.length) code += `${indent}// Put ${files.join(", ").replace(/\*\//g, "")} into the script folder\n`;
      code += `${indent}web_submit_data("${this.sanitizeCName(request.name)}",\n`;
      code += `${indent}    "Action=${this.applyHostVars(url)}",\n`;
      for (const a of ["Method=POST", "EncType=multipart/form-data", "RecContentType=application/json", "Referer=", `Snapshot=${snapshot}`, "Mode=HTTP"]) code += `${indent}    "${a}",\n`;
      code += `${indent}    ITEMDATA,\n`;
      for (const p of parts) code += `${indent}    "Name=${text(p.name)}", "Value=${text(p.value)}", ${p.file ? '"File=Yes", ' : ""}${p.contentType ? `"ContentType=${text(p.contentType)}", ` : ""}ENDITEM,\n`;
      return code + `${indent}    LAST);\n`;
    }
    const boundary = "----PerfXFormBoundary";
    if (files.length) code += `${indent}// ${method} with a file part (${files.join(", ").replace(/\*\//g, "")}): add the file by hand\n`;
    code += `${indent}web_custom_request("${this.sanitizeCName(request.name)}",\n`;
    code += `${indent}    "URL=${this.applyHostVars(url)}",\n`;
    for (const a of [`Method=${method}`, "Resource=0", "RecContentType=application/json", "Referer=", `Snapshot=${snapshot}`, "Mode=HTTP", `EncType=multipart/form-data; boundary=${boundary}`]) code += `${indent}    "${a}",\n`;
    const lines = parts.filter((p) => !p.file).map((p) => `--${boundary}\\r\\nContent-Disposition: form-data; name=\\"${text(p.name)}\\"${p.contentType ? `\\r\\nContent-Type: ${text(p.contentType)}` : ""}\\r\\n\\r\\n${text(p.value)}\\r\\n`);
    code += `${indent}    "Body="\n` + lines.concat(`--${boundary}--\\r\\n`).map((l) => `${indent}        "${l}"`).join("\n") + ",\n";
    return code + `${indent}    LAST);\n`;
  }

  generateWebCustomRequest(
    request,
    url,
    method,
    contentType,
    snapshot,
    indent,
  ) {
    const bodyResult = this.generateBodyForC(request);

    let code = `${indent}web_custom_request("${this.sanitizeCName(request.name)}",\n`;
    code += `${indent}    "URL=${this.applyHostVars(url)}",\n`;
    code += `${indent}    "Method=${method}",\n`;
    code += `${indent}    "Resource=0",\n`;
    code += `${indent}    "RecContentType=application/json",\n`;
    code += `${indent}    "Referer=",\n`;
    code += `${indent}    "Snapshot=${snapshot}",\n`;
    code += `${indent}    "Mode=HTTP",\n`;

    if (contentType) {
      code += `${indent}    "EncType=${contentType}",\n`;
    }
    if (bodyResult?.bodyFile) {
      // Large base64 body — VuGen reads file at runtime, substitutes {params} within it
      code += `${indent}    "BodyFilePath=${bodyResult.bodyFile}",\n`;
    } else if (bodyResult?.bodyLines) {
      // Multi-line C string literal concatenation — one field per line for readability
      const fi = `${indent}        `;
      code += `${indent}    "Body={"\n`;
      bodyResult.bodyLines.forEach((line, i) => {
        const comma = i < bodyResult.bodyLines.length - 1 ? "," : "";
        code += `${fi}"${line}${comma}"\n`;
      });
      code += `${indent}    "}",\n`;
    } else if (bodyResult?.body) {
      code += `${indent}    "Body=${bodyResult.body}",\n`;
    }

    code += `${indent}    LAST);\n`;
    return code;
  }

  // ─── URL & Body ──────────────────────────────────────────────────────────────

  buildUrl(request) {
    let url = request.url || "";

    // Split off query string manually (never use new URL() — breaks {{variables}})
    const qIdx = url.indexOf("?");
    let base = qIdx >= 0 ? url.substring(0, qIdx) : url;
    let query = qIdx >= 0 ? url.substring(qIdx + 1) : "";

    // Merge explicit query params from request.query
    if (request.query && Array.isArray(request.query)) {
      const enabled = request.query.filter((q) => !q.disabled && q.key);
      if (enabled.length > 0) {
        const qStr = enabled
          .map(
            (q) =>
              `${encodeURIComponent(q.key)}=${this.vuGenEncodeValue(q.value || "")}`,
          )
          .join("&");
        query = query ? `${query}&${qStr}` : qStr;
      }
    }

    const fullUrl = query ? `${base}?${query}` : base;
    return this.replaceParameters(fullUrl);
  }

  /**
   * Generate body for a C web_custom_request call.
   * Returns:
   *   { body: string }     — inline "Body=..." attribute value
   *   { bodyFile: string } — "BodyFilePath=..." for large base64 or large JSON bodies
   *   null                 — no body (a multipart body is written by generateWebSubmitData)
   *
   * VuGen's BodyFilePath= reads the file at runtime and performs {param} substitution
   * within it, so {varName} LR parameter references work inside body files.
   */
  generateBodyForC(request) {
    if (!request.body) return null;

    const { mode, raw, urlencoded } = request.body;

    if (mode === "raw" && raw) {
      // Case 1: Entire raw body was detected as large base64 — use BodyFilePath
      const rawKey = `${request.name}::__raw__`;
      if (this.largeValueIndex.has(rawKey)) {
        const fileInfo = this.extractedDataFiles.get(
          this.largeValueIndex.get(rawKey),
        );
        return { bodyFile: `data/${fileInfo.fileName}` };
      }

      // Case 2: JSON body with embedded large base64 field(s) — use BodyFilePath
      const jsonKey = `${request.name}::__json__`;
      if (this.largeValueIndex.has(jsonKey)) {
        const fileInfo = this.extractedDataFiles.get(
          this.largeValueIndex.get(jsonKey),
        );
        return { bodyFile: `data/${fileInfo.fileName}` };
      }

      // Normal case: inline body — produce compact JSON then split into per-field lines.
      // Both paths (valid JSON and fallback) share the same split+format logic.
      let withParams;
      try {
        const parsed = JSON.parse(raw);
        withParams = this.replaceParameters(JSON.stringify(parsed));
      } catch {
        // JSON.parse failed (unquoted {{variables}} or non-standard body).
        // Compact first to strip pretty-printing whitespace.
        // Only JSON: in a text or XML body the spaces are part of what is sent.
        withParams = this.replaceParameters(looksLikeJson(raw) ? this._compactJsonBody(raw) : raw);
      }
      const lines = this._splitBodyFields(withParams);
      if (lines && lines.length > 1) {
        return { bodyLines: lines.map((f) => this.escapeCBodyString(f)) };
      }
      return { body: this.escapeCBodyString(withParams) };
    }

    if (mode === "urlencoded" && urlencoded) {
      const parts = urlencoded
        .filter((p) => !p.disabled && p.key)
        .map(
          (p) =>
            `${encodeURIComponent(p.key)}=${this.vuGenEncodeValue(p.value || "")}`,
        );
      return { body: parts.join("&") };
    }

    return null;
  }

  /**
   * Convert a parsed JSON object to a C string literal suitable for Body=...
   * All {{variable}} references are converted to {variable} (LR param syntax).
   * Example: { "user": "{{username}}" } → {\"user\":\"{username}\"}
   * Nested JSON string values, e.g. { "json": "{\"k\":\"v\"}" },
   * are double-escaped so C sees the backslash: {\"json\":\"{\\\"k\\\":\\\"v\\\"}\"}
   */
  jsonToCString(obj) {
    const jsonStr = JSON.stringify(obj);
    const withParams = this.replaceParameters(jsonStr);
    return this.escapeCBodyString(withParams);
  }

  /**
   * Compact a raw JSON body by stripping formatting whitespace (newlines, tabs,
   * leading indentation) that sits OUTSIDE of JSON string literals.
   *
   * Used in the fallback path when JSON.parse fails (e.g. the body contains
   * {{variable}} placeholders that aren't valid JSON values). Without this step,
   * pretty-printed JMX bodies produce \n sequences embedded in the generated C
   * string, which is syntactically valid but ugly and confusing.
   *
   * Inside string literals the content is kept verbatim — only inter-token
   * whitespace is removed.
   */
  _compactJsonBody(str) {
    const out = [];
    let inStr = false,
      esc = false;
    for (const c of str) {
      if (esc) {
        out.push(c);
        esc = false;
        continue;
      }
      if (c === "\\" && inStr) {
        out.push(c);
        esc = true;
        continue;
      }
      if (c === '"') {
        inStr = !inStr;
        out.push(c);
        continue;
      }
      // Outside strings, all whitespace is insignificant in JSON — strip it entirely.
      if (!inStr && (c === " " || c === "\t" || c === "\r" || c === "\n"))
        continue;
      out.push(c);
    }
    return out.join("");
  }

  /**
   * Split a compact JSON object body into individual field strings for multi-line
   * C string literal output.
   *
   * Input:  {"username":"{userName}","json":"{\"cond\":\"or\"}","flag":true}
   * Output: ['"username":"{userName}"', '"json":"{\"cond\":\"or\"}"', '"flag":true']
   *
   * Returns null when the body is not a JSON object (array, plain string, etc.) so
   * the caller falls back to a single-line Body= parameter.
   */
  _splitBodyFields(str) {
    if (!str || str[0] !== "{" || str[str.length - 1] !== "}") return null;
    const inner = str.slice(1, -1);
    const fields = [];
    let depth = 0,
      inStr = false,
      esc = false,
      start = 0;
    for (let i = 0; i < inner.length; i++) {
      const c = inner[i];
      if (esc) {
        esc = false;
        continue;
      }
      if (c === "\\" && inStr) {
        esc = true;
        continue;
      }
      if (c === '"') {
        inStr = !inStr;
        continue;
      }
      if (!inStr) {
        if (c === "{" || c === "[") depth++;
        else if (c === "}" || c === "]") depth--;
        else if (c === "," && depth === 0) {
          fields.push(inner.slice(start, i));
          start = i + 1;
        }
      }
    }
    if (start < inner.length) fields.push(inner.slice(start));
    return fields.length > 0 ? fields : null;
  }

  /**
   * Escape a string for use as a C "Body=..." parameter value.
   *
   * Handles both JSON.stringify output (with JSON escape sequences) and raw bodies
   * from JMX files that may contain actual newline/tab characters:
   *   actual \r  → stripped         (CR removed; CRLF becomes LF then \n)
   *   actual \n  → \\n              (real LF → C newline escape — keeps body valid, avoids broken string literal)
   *   actual \t  → \\t              (real TAB → C tab escape)
   *   \"  → \\\"                    (JSON-escaped quote → C escaped-backslash + escaped-quote)
   *   \\  → \\\\                    (JSON-escaped backslash → C double-escaped backslash)
   *   "   → \"                      (JSON string delimiter → C escaped-quote)
   *   \n, \t, \uXXXX (2-char seqs)  → unchanged (already valid C escape sequences)
   *
   * Matching \\. atomically (backslash + any char) before plain " avoids the
   * old double-escaping bug where the " inside an existing \" got re-escaped to \\"
   * (which breaks C string parsing because \\ consumes both backslashes and then " closes the string).
   *
   * The newline/tab handling is critical for JMX bodies: pretty-printed JSON stored
   * in JMX XML (or normalised from literal \\r\\n sequences) contains actual newline
   * characters. Without escaping them, the generated C string literal spans multiple
   * source lines, which is a C syntax error.
   */
  escapeCBodyString(str) {
    const BS = "\\"; // single backslash character
    return str
      .replace(/\r/g, "") // strip carriage returns (CRLF → LF, lone CR → gone)
      .replace(/\n/g, "\\n") // actual newline → \n escape (prevents broken C string literals)
      .replace(/\t/g, "\\t") // actual tab → \t escape
      .replace(/\\.|"/g, (match) => {
        if (match === BS + '"') return BS + BS + BS + '"'; // \" → \\\"  (runtime: \")
        if (match === BS + BS) return BS + BS + BS + BS; // \\ → \\\\  (runtime: \\)
        if (match === '"') return BS + '"'; // "  → \"    (runtime: ")
        return match; // \n,\t,etc. (2-char seqs) unchanged
      });
  }

  /**
   * Convert a JSR223/BeanShell script (Java/Groovy) to VuGen C equivalents.
   * Emits lr_save_string / lr_eval_string calls for known patterns;
   * all other lines become TODO comments.
   */
  convertJsr223Script(scriptObj, phase, indent) {
    if (!scriptObj) return "";
    const { code, lang } =
      typeof scriptObj === "string"
        ? { code: scriptObj, lang: "groovy" }
        : scriptObj;
    if (!code || !code.trim()) return "";

    const langLabel =
      lang === "javascript"
        ? "JavaScript"
        : lang === "beanshell"
          ? "BeanShell"
          : "Groovy";
    // Variables declared globally in globals.h — only emit assignments here.
    const statements = []; // lr_save_string, lr_param_sprintf, assignments, etc.
    // Track vars assigned so far — allows safe cross-line reference in vars.put("k", localVar).
    const declaredLocalVars = new Set();
    let skipped = 0;

    // Patterns in raw Java/Groovy value expressions that have NO C equivalent.
    // Any line whose value matches this is skipped entirely (counted in TODO note).
    const JAVA_ONLY_EXPR =
      /=~|\bm\b|\bPattern\b|\bMatcher\b|\.group\s*\(|\.matcher\s*\(|\.compile\s*\(|\.matches\s*\(|\.find\s*\(|Pattern\.compile|new\s+Pattern|groovy\.xml|JsonSlurper|XMLSlurper|XmlParser|Base64|MessageDigest|HmacSHA|SecretKey|KeySpec|KeyFactory|Cipher\b|Mac\b|Signature\b|KeyPair|\bRSA\b|\bAES\b|\bDES\b|PKCS|DigestUtils|CryptoJS|getBytes\s*\(|\.sign\s*\(|\.verify\s*\(|JwtBuilder|Jwts\b|Claims\b|signWith\s*\(|\.replace\s*\(|\.substring\s*\(|\.substr\s*\(|\.indexOf\s*\(|\.lastIndexOf\s*\(|\.split\s*\(|\.join\s*\(|\.trim\s*\(\)|\.toLowerCase\s*\(\)|\.toUpperCase\s*\(\)|\.startsWith\s*\(|\.endsWith\s*\(|\.charAt\s*\(|\.slice\s*\(|System\.|Runtime\.|Thread\.|Process\.|ClassLoader\.|File\b|Files\.|Paths?\.|Arrays\.|Collections\.|Properties\b|getProperty\b|getenv\b/;

    // After _convertJavaExprC(), check if the result still contains Java constructs.
    // Catches anything the explicit rules above missed (e.g. custom Java classes).
    // Pattern: UpperCaseIdentifier.lowerCaseMethod — typical Java static call style.
    const JAVA_RESIDUAL = /[A-Z][a-zA-Z0-9_]+\s*\.\s*[a-z]/;

    // What makes a safe C r-value after conversion?
    //   • string literal  "..."
    //   • number          123
    //   • lr_eval_string(...) — LR param read
    //   • (long)time(NULL) — timestamp
    //   • a local var previously declared in this same block
    const isSafeCValue = (expr, localVars) =>
      /^"[^"]*"$/.test(expr) ||
      /^\d/.test(expr) ||
      /^lr_eval_string\(/.test(expr) ||
      /^\(long\)time\(NULL\)/.test(expr) ||
      expr === "__VUGEN_UUID__" ||
      localVars.has(expr.trim());

    for (const rawLine of code.split("\n")) {
      const line = rawLine.trim();
      if (
        !line ||
        line.startsWith("//") ||
        line.startsWith("import ") ||
        line.startsWith("package ")
      )
        continue;

      // vars.put / props.put → lr_save_string (pure statements — no declarations needed)
      const putMatch = line.match(
        /^(?:vars|props)\.put\s*\(\s*["']([^"']+)["']\s*,\s*(.+?)\s*\);\s*$/,
      );
      if (putMatch) {
        const varName = putMatch[1].replace(/[^a-zA-Z0-9_]/g, "_");
        const rawVal = putMatch[2].trim();
        if (JAVA_ONLY_EXPR.test(rawVal)) {
          skipped++;
          continue;
        }
        const valExpr = this._convertJavaExprC(rawVal);
        if (JAVA_RESIDUAL.test(valExpr)) {
          skipped++;
          continue;
        }
        if (valExpr.includes("__VUGEN_UUID__")) {
          statements.push(
            `${indent}gen_uuid("_uuid");`,   // globals.h: a version 4 UUID, seeded once per Vuser
          );
          statements.push(
            `${indent}lr_save_string(lr_eval_string("{_uuid}"), "${varName}");`,
          );
        } else if (isSafeCValue(valExpr, declaredLocalVars)) {
          statements.push(`${indent}lr_save_string(${valExpr}, "${varName}");`);
        } else {
          // Value is an identifier that was never declared as a C variable — skip safely.
          skipped++;
        }
        continue;
      }

      // Type declarations: String x = expr; / def x = expr; / int x = expr;
      // Variables are declared globally in globals.h (by scanJsr223Vars) — emit assignment only.
      const typeAssignMatch = line.match(
        /^(?:String|int|long|double|Object|def|var)\s+(\w+)\s*=\s*(.+?);\s*$/,
      );
      if (typeAssignMatch) {
        const localVar = typeAssignMatch[1];
        const rawVal = typeAssignMatch[2].trim();
        if (JAVA_ONLY_EXPR.test(rawVal)) {
          skipped++;
          continue;
        }
        const valExpr = this._convertJavaExprC(rawVal);
        if (
          JAVA_RESIDUAL.test(valExpr) ||
          /new\s+[A-Z]|(?:prev|ctx|sampler|SampleResult)\s*\.|getResponse|groovy\.|apache\.|java\./.test(
            valExpr,
          )
        ) {
          skipped++;
          continue;
        }
        if (valExpr.includes("__VUGEN_UUID__")) {
          statements.push(
            `${indent}gen_uuid("_uuid");`,   // globals.h: a version 4 UUID, seeded once per Vuser
          );
          statements.push(`${indent}${localVar} = lr_eval_string("{_uuid}");`);
          declaredLocalVars.add(localVar);
        } else if (valExpr.includes("time(NULL)")) {
          statements.push(`${indent}sprintf(${localVar}, "%ld", ${valExpr});`);
          declaredLocalVars.add(localVar);
        } else if (
          isSafeCValue(valExpr, declaredLocalVars) ||
          this.jsr223GlobalVars.has(localVar)
        ) {
          statements.push(`${indent}${localVar} = ${valExpr};`);
          declaredLocalVars.add(localVar);
        } else {
          skipped++;
        }
        continue;
      }

      // log.* → silently drop
      if (/^log\.(info|debug|warn|error)\s*\(/.test(line)) continue;

      skipped++;
    }

    if (statements.length === 0) return "";

    return statements.join("\n") + "\n";
  }

  /**
   * Scan all request URLs and header values to extract unique hostnames.
   * Builds this.hostVarMap: hostname → LR param name (ServerHost, ServerHost1, ...).
   */
  buildHostVarMap() {
    const hostFreq = new Map();

    const extractHosts = (str) => {
      if (!str) return;
      const matches = String(str).match(/https?:\/\/([^\/\s"'`?#{}]+)/g) || [];
      for (const m of matches) {
        const host = m.replace(/^https?:\/\//, "");
        if (!host || /[{$]/.test(host)) continue;
        if (/^localhost$|^127\.|^::1$|^\d+\.\d+\.\d+\.\d+$/.test(host))
          continue;
        hostFreq.set(host, (hostFreq.get(host) || 0) + 1);
      }
    };

    const allReqs = [
      ...this.requests,
      ...(this.options.setupRequests || []),
      ...(this.options.teardownRequests || []),
    ];

    for (const req of allReqs) {
      extractHosts(req.url);
      for (const h of req.headers || []) {
        if (h.value && !h.disabled) extractHosts(String(h.value));
      }
      if (req.body?.urlencoded) {
        for (const p of req.body.urlencoded) extractHosts(p.value || "");
      }
      if (req.body?.raw) extractHosts(req.body.raw);
    }

    if (this.variableMap) {
      for (const [, val] of this.variableMap) extractHosts(String(val || ""));
    }

    const sorted = [...hostFreq.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    );

    // Names by role, the same as the Recorder and Script Studio: App_Server, Api_Server … (shared/host-params.js).
    // Only the servers the script really uses are declared (vuser_init) — see _usedHostVars().
    const names = HostParams.defaultNames(sorted.map(([h]) => h));
    this.hostVarMap = new Map();
    for (const [host] of sorted) this.hostVarMap.set(host, names[host]);
    // names chosen on the page after a conversion (src/core/scriptSettings.js); none → the defaults above
    ScriptSettings.applyServerNames(this.hostVarMap, this.options.serverNames, [
      ...(this.variableMap ? [...this.variableMap.keys()] : []),
      ...Object.keys(this.options.environmentVars || {}),
    ]);
  }

  /**
   * A C string value with {Param} parts as a JavaScript expression for web_js_run code:
   * "{base_url}/v1/{id}" -> LR.getParam('base_url') + '/v1/' + LR.getParam('id'). VuGen does not substitute
   * {…} parameters inside web_js_run code, so they are read with LR.getParam.
   */
  _cStrToJs(str) {
    const parts = String(str).split(/\{([A-Za-z_][A-Za-z0-9_]*)\}/);
    const js = [];
    parts.forEach((p, i) => {
      if (i % 2) js.push(`LR.getParam('${p}')`);
      else if (p) js.push(`'${p.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`);
    });
    return js.join(" + ") || "''";
  }

  /**
   * Replace known hostnames with {ServerHost} LR parameter references.
   */
  applyHostVars(str) {
    if (!str || !this.hostVarMap || this.hostVarMap.size === 0) return str;
    let result = String(str);
    // longest name first, so "api.shop.com" is never half-replaced by "shop.com"
    for (const [host, varName] of [...this.hostVarMap].sort((a, b) => b[0].length - a[0].length)) {
      result = result.split(host).join(`{${varName}}`);
    }
    return result;
  }

  _convertJavaExprC(expr) {
    // Use a sentinel for UUID so convertJsr223Script() can emit the correct two-line C idiom.
    // lr_param_sprintf() is void — it stores into a LR parameter, not usable as an expression.
    return (
      expr
        .replace(/UUID\.randomUUID\(\)\.toString\(\)/g, "__VUGEN_UUID__")
        .replace(
          /java\.util\.UUID\.randomUUID\(\)\.toString\(\)/g,
          "__VUGEN_UUID__",
        )
        .replace(/System\.currentTimeMillis\(\)/g, "(long)time(NULL)*1000")
        .replace(/new\s+Date\(\)\.getTime\(\)/g, "(long)time(NULL)*1000")
        .replace(/String\.valueOf\s*\(([^)]+)\)/g, "$1")
        .replace(/\$\{([^}]+)\}/g, 'lr_eval_string("{$1}")')
        .replace(
          /(?:vars|props)\.get\s*\(\s*["']([^"']+)["']\s*\)/g,
          'lr_eval_string("{$1}")',
        )
        // Strip Java string-concatenation-with-empty-string idiom used for toString():
        // "value" + ""  or  "" + "value"  → just "value"
        .replace(/\s*\+\s*""\s*/g, "")
        .replace(/\s*""\s*\+\s*/g, "")
    );
  }

  /**
   * Convert a header key (kebab-case / snake_case) to a camelCase C-safe identifier.
   * Used to synthesize a stable LR parameter name from a header key.
   *   x-fapi-interaction-id → xFapiInteractionId
   *   x-request-id          → xRequestId
   */
  _headerKeyToVarName(key) {
    const camel = String(key)
      .toLowerCase()
      .replace(/[^a-z0-9]+([a-z0-9])/g, (_, c) => c.toUpperCase());
    return /^[a-zA-Z_]/.test(camel) ? camel : `_${camel}`;
  }

  /**
   * Returns true if the request is a jsrsasign library-fetch that must be skipped.
   * Postman/Bruno pre-request scripts load jsrsasign at runtime via HTTP before signing.
   * Our converted scripts ship jsrassign.js locally, so the fetch must not become a C request.
   * Handles parameterized hostnames (e.g. {{jsrsasignHost}}/jsrassign-latest-all-min.js).
   */
  _isJsrsasignLoadRequest(req) {
    const url = (
      typeof req.url === "string" ? req.url : req.url?.raw || ""
    ).toLowerCase();
    const name = (req.name || "").toLowerCase();
    return (
      /jsrs?asign/.test(url) ||
      /kjur\.github/.test(url) ||
      /jsrs?asign/.test(name)
    );
  }

  /**
   * Escape a string for use in other C string literals.
   */
  escapeCString(str) {
    return _u.escapeCString(str);
  }

  /**
   * Map JMX extractor scope → VuGen Search= filter string (or '' for body default).
   * VuGen web_reg_save_param Search= values (boundary extractor):
   *   Body (default when omitted), Headers, Noresource, ALL
   */
  _vugenSearchFilter(scope) {
    return _vugen.vugenSearchFilter(scope);
  }
  _vugenRegexpScope(scope) {
    return _vugen.vugenRegexpScope(scope);
  }

  getContentType(request) {
    if (!request.headers) return null;
    const ct = request.headers.find(
      (h) => h.key && h.key.toLowerCase() === "content-type" && !h.disabled,
    );
    if (ct) return ct.value;

    // a raw body left empty: as before (with no EncType the engine sends a form type)
    if (request.body?.mode === "raw" && !String(request.body.raw || "").trim()) return "application/json";
    // what Postman / Bruno add by themselves
    return impliedContentType(request.body);
  }

  // ─── Undeclared Parameter Scanner ───────────────────────────────────────────

  /**
   * Scan generated C code for {varName} references that are NOT already in the
   * parameters map or dynamic-vars set.
   *
   * Why: A collection may use {{version}} in a URL but not define it as a collection
   * variable. replaceParameters() converts it to {version} in the C code, but
   * classifyVariables() never saw it (it wasn't in the variable map). Without this
   * scan, {version} would appear in Action.c but have no entry in ParameterFile.prm
   * or collection_data.dat — causing VuGen to leave {version} as literal text.
   *
   * Pattern: LR parameter references are {word} — a word starting with a letter or
   * underscore, containing only alphanumeric chars and underscores.
   * Underscore-prefixed vars ({_accessToken}) are correlation targets — skip them.
   * Single-letter format specifiers (%d → "d") are guarded against by the alpha-only
   * check (they never appear as {d} in properly generated code anyway).
   */
  scanForUndeclaredParams(cCode) {
    const varPattern = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
    const credentialPattern = _vc.CREDENTIAL_PATTERN;
    // Host LR param names (ServerHost, ServerHost1, ...) are set via lr_save_string() in vuser_init —
    // they must NOT appear in [CommandArguments] / ParameterFile.prm.
    const hostParamNames = this.hostVarMap
      ? new Set(this.hostVarMap.values())
      : new Set();
    let match;
    let added = 0;

    while ((match = varPattern.exec(cCode)) !== null) {
      const varName = match[1];

      // Skip host LR params (e.g. ServerHost, ServerHost1) — set by lr_save_string(), not command args
      if (hostParamNames.has(varName)) continue;
      // Skip already-classified variables and dynamic/per-request vars
      if (this.parameters.has(varName)) continue;
      if (this.dynamicVarNames.has(varName)) continue;
      // Per-request vars use _ prefix in generated code — _varName won't be a parameter
      if (varName.startsWith("_")) continue;
      // Skip per-request vars that were renamed with _ prefix
      const baseVarName = varName.replace(/^_/, "");
      if (this.perRequestVars && this.perRequestVars.has(baseVarName)) continue;

      // Add to parameters map so it appears in ParameterFile.prm and collection_data.dat
      const isCredential = credentialPattern.test(varName);
      this.parameters.set(varName, {
        name: varName,
        type: "csv",
        fileName: "collection_data.dat",
        columnName: varName,
        nextValue: isCredential ? "iteration" : "once",
        nextRow: "sequential",
        onEnd: "loop",
        paramValue: "", // empty — user must fill in collection_data.dat
      });
      added++;
    }

    if (added > 0) {
      console.log(
        `  ⚠  Auto-detected ${added} undeclared parameter(s) in Action.c — added to ParameterFile.prm with empty values. Fill them in collection_data.dat.`,
      );
    }
  }

  // ─── Parameter Replacement ───────────────────────────────────────────────────

  /**
   * Replace {{variableName}} with {variableName} (VuGen LR parameter syntax).
   * Both correlation targets and static params use the same {varName} syntax in C.
   */
  replaceParameters(str) {
    if (!str || typeof str !== "string") return str;

    // Strip DevWeb-format references: ${load.global.varName} / ${load.params.varName} → {{varName}}
    // These appear when JMX files were generated from or alongside DevWeb scripts.
    str = str.replace(/\$\{load\.(?:global|params)\.([^}]+)\}/g, "{{$1}}");

    return str.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
      const trimmed = varName.trim();
      // Skip Postman built-in dynamic variables ($guid, $timestamp, etc.)
      if (trimmed.startsWith("$")) return match;
      // Per-request dynamic vars (UUID/nonce) use _ prefix — gen_uuid() stores as "_varName"
      if (this.perRequestVars && this.perRequestVars.has(trimmed))
        return `{_${trimmed}}`;
      // JWT output vars (primary + per-request) use _ prefix — web_js_run's ResultParam=
      // always stores under "_name" (see generateActionC() / generatePerRequestJwtCode()).
      // BUG-035: without this, {jwt_token} resolved to an undefined LR param at runtime
      // since the value was only ever stored under "_jwt_token".
      if (this.jwtVarNames && this.jwtVarNames.includes(trimmed))
        return `{_${trimmed}}`;
      if (this.perRequestJwt) {
        for (const { outputvar } of this.perRequestJwt.values()) {
          if (outputvar === trimmed) return `{_${trimmed}}`;
        }
      }
      // Correlation targets use the plain name — web_reg_save_param_* uses ParamName=name (no _ prefix)
      return `{${trimmed}}`;
    });
  }

  /**
   * URL-encode a value for use in VuGen Web HTTP/HTML context.
   * Encodes special characters but preserves {varName} LR parameter placeholders —
   * these must stay unencoded so VuGen can substitute parameter values at runtime.
   *
   * Example: "{{clientId}}" → replaceParameters → "{clientId}"
   *          → encodeURIComponent → "%7BclientId%7D"   ← WRONG
   *          → restore braces    → "{clientId}"        ← CORRECT
   */
  vuGenEncodeValue(str) {
    if (str === null || str === undefined) return str;
    const withParams = this.replaceParameters(String(str));
    return encodeURIComponent(withParams)
      .replace(/%7B/gi, "{")
      .replace(/%7D/gi, "}");
  }

  // ─── Large Base64 Extraction ─────────────────────────────────────────────────

  /**
   * Check if a string is a large base64-encoded value.
   * Must be >= BASE64_THRESHOLD chars and contain only base64 characters.
   */
  isBase64(str) {
    if (!str || typeof str !== "string") return false;
    const stripped = str.replace(/\s/g, "");
    if (stripped.length < this.BASE64_THRESHOLD) return false;
    return /^[A-Za-z0-9+/=]+$/.test(stripped);
  }

  /**
   * Generate a short MD5 hash prefix for deduplication (12 hex chars).
   */
  hashContent(content) {
    return crypto
      .createHash("md5")
      .update(content)
      .digest("hex")
      .substring(0, 12);
  }

  /**
   * Generate a safe file name for an extracted data file.
   */
  safeDataFileName(requestName, suffix) {
    return this.sanitizeCName(requestName) + "_" + suffix;
  }

  /**
   * Scan all POST/PUT/PATCH requests for large base64 values in raw bodies.
   *
   * Two cases handled:
   *   1. Entire raw body is base64 → extracted to data/requestName_body.b64
   *      Action.c uses: "BodyFilePath=data/requestName_body.b64"
   *
   *   2. JSON body contains embedded base64 field(s) → entire processed JSON written
   *      to data/requestName_body.dat with {varName} LR param syntax preserved.
   *      Action.c uses: "BodyFilePath=data/requestName_body.dat"
   *      VuGen substitutes {param} references within BodyFilePath files at runtime.
   *
   * Identical content across requests is deduplicated via MD5 hash.
   */
  scanForLargeBase64() {
    let totalFound = 0;
    let deduplicated = 0;

    this.requests.forEach((request) => {
      if (!request.body) return;
      const method = (request.method || "GET").toUpperCase();
      if (!["POST", "PUT", "PATCH"].includes(method)) return;

      const { mode, raw } = request.body;
      if (mode !== "raw" || !raw) return;

      // Case 1: Entire raw body is large base64
      if (this.isBase64(raw)) {
        const hash = this.hashContent(raw);
        const indexKey = `${request.name}::__raw__`;
        if (this.extractedDataFiles.has(hash)) {
          this.extractedDataFiles.get(hash).usedBy.push(request.name);
          this.largeValueIndex.set(indexKey, hash);
          deduplicated++;
        } else {
          const varName = this.safeDataFileName(request.name, "body");
          const fileName = `${varName}.b64`;
          this.extractedDataFiles.set(hash, {
            varName,
            fileName,
            content: raw,
            size: raw.length,
            usedBy: [request.name],
          });
          this.largeValueIndex.set(indexKey, hash);
          totalFound++;
        }
        return; // Don't also check as JSON
      }

      // Case 2: JSON body with embedded large base64 field(s)
      try {
        const parsed = JSON.parse(raw);
        let hasLargeBase64 = false;
        this._scanObjectForBase64(parsed, request.name, "", () => {
          hasLargeBase64 = true;
        });

        if (hasLargeBase64) {
          // Write entire processed JSON (with {varName} LR params for non-base64 fields)
          const processedContent = this.replaceParameters(raw);
          const hash = this.hashContent(raw); // hash original for deduplication
          const indexKey = `${request.name}::__json__`;
          if (this.extractedDataFiles.has(hash)) {
            this.extractedDataFiles.get(hash).usedBy.push(request.name);
            this.largeValueIndex.set(indexKey, hash);
            deduplicated++;
          } else {
            const varName = this.safeDataFileName(request.name, "body");
            const fileName = `${varName}.dat`;
            this.extractedDataFiles.set(hash, {
              varName,
              fileName,
              content: processedContent,
              size: processedContent.length,
              usedBy: [request.name],
            });
            this.largeValueIndex.set(indexKey, hash);
            totalFound++;
          }
        }
      } catch {
        // Not JSON — already handled by isBase64 check above
      }
    });

    if (totalFound > 0 || deduplicated > 0) {
      console.log(
        `✓ Extracted ${totalFound + deduplicated} large body/base64 value(s) to data/ folder (${totalFound} unique, ${deduplicated} deduplicated)`,
      );
    }
  }

  /**
   * Recursively scan a parsed JSON object for large base64 string values.
   * Calls onFound(fieldPath, value) for each match found.
   */
  _scanObjectForBase64(obj, requestName, currentPath, onFound) {
    if (typeof obj === "string") {
      if (this.isBase64(obj)) onFound(currentPath, obj);
      return;
    }
    if (Array.isArray(obj)) {
      obj.forEach((item, i) =>
        this._scanObjectForBase64(
          item,
          requestName,
          `${currentPath}[${i}]`,
          onFound,
        ),
      );
      return;
    }
    if (typeof obj === "object" && obj !== null) {
      Object.entries(obj).forEach(([key, value]) => {
        const p = currentPath ? `${currentPath}.${key}` : key;
        this._scanObjectForBase64(value, requestName, p, onFound);
      });
    }
  }

  // ─── Utilities ────────────────────────────────────────────────────────────────

  formatTransactionName(rawName, seqNum) {
    const padded = String(seqNum).padStart(2, "0");
    // a name that already starts with its own number ("T01_Login", "01 - Login", "3. Search") keeps one number:
    // SC01_01_LOGIN, not SC01_01_01_LOGIN
    let name = String(rawName).replace(/^\s*[Tt]?\d{1,3}\s*[-_.:)]+\s*|^\s*[Tt]?\d{1,3}\s+(?=\D)/, "");
    name = name.replace(/-/g, "_");
    name = name
      .replace(/[^a-zA-Z0-9_]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "");
    name = name ? name.toUpperCase() : `REQ${padded}`;
    return `SC01_${padded}_${name}`;
  }

  /**
   * Create a safe C identifier: spaces and non-alphanumeric chars → underscores.
   */
  sanitizeCName(name) {
    return (
      String(name)
        .replace(/[^a-zA-Z0-9_]/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_|_$/g, "")
        .replace(/^[0-9]+/, "") || // C identifiers cannot start with a digit
      "request"
    );
  }

  // ─── JWT Pre-generation Helper ────────────────────────────────────────────────

  /**
   * Generate generate_jwt.js — a standalone Node.js script that creates a JWT
   * token and prints it to stdout.  Users run this BEFORE the VuGen test and
   * paste the token into collection_data.dat (jwtToken column).
   *
   * Uses jwt-helper.js (the same library as DevWeb scripts).
   * Placed in the output folder alongside jwt-utils.dat + transport.pem.
   *
   * Usage:
   *   node generate_jwt.js
   *   → prints signed JWT to stdout
   *
   * For long tests (token lifetime < test duration):
   *   node generate_jwt.js >> tokens.dat  (repeat for each user row)
   */
  generateJwtHelperScript() {
    const scriptName =
      this.collection.info?.name || this.collection.name || "VuGenScript";
    return `#!/usr/bin/env node
/**
 * generate_jwt.js — Pre-generate JWT token for VuGen Web HTTP/HTML scripts.
 *
 * Generated by: Bruno to DevWeb Converter v2.7.0
 * Script:       ${scriptName}
 *
 * USAGE:
 *   node generate_jwt.js
 *   Prints the signed JWT token to stdout.
 *
 * HOW TO USE IN VUGEN:
 *   1. Run this script: node generate_jwt.js
 *   2. Copy the output token to collection_data.dat → jwtToken column.
 *   3. Set GenerateNewVal="Once" for jwtToken in ParameterFile.prm.
 *   4. For long tests: regenerate before each test run or before token expires.
 *
 * DEPENDENCIES:
 *   - jwt-helper.js (in same folder — uses only Node.js built-in crypto, no npm)
 *   - transport.pem (private key — replace placeholder with your actual key)
 */

'use strict';

const jwtLib = require('./jwt-helper');
const path   = require('path');

// ── TODO: Update these values to match your API's JWT requirements ──────────
const options = {
  algorithm: 'RS256',          // PS256, RS256, HS256, ES256 — check your API spec
  keyPath:   path.join(__dirname, 'transport.pem'),  // private key PEM file
  payload: {
    // TODO: Replace placeholder values with your actual claims
    sub: 'YOUR_CLIENT_ID',     // subject — typically the client/application ID
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600,   // 10 minutes — adjust as needed
    // Add any additional claims required by your API:
    // iss: 'your-issuer',
    // aud: 'your-audience',
    // jti: require('crypto').randomUUID()
  }
};
// ─────────────────────────────────────────────────────────────────────────────

try {
  const token = jwtLib.generate(options);
  process.stdout.write(token + '\\n');
} catch (err) {
  process.stderr.write('[generate_jwt] ERROR: ' + err.message + '\\n');
  process.stderr.write('  Check: transport.pem exists and contains a valid private key.\\n');
  process.exit(1);
}
`;
  }
}

module.exports = WebHttpScriptGenerator;
