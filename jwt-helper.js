/**
 * JWT helper: Fast JWT generation using Node.js crypto
 * Replaces jsrsasign.js with native crypto (10x faster)
 */

const crypto = require("crypto");

/**
 * Decode HTML entities that may have been introduced when the private key was stored
 * in a web-exported Postman/Bruno collection or a JMX XML file.
 * Without this, crypto.createPrivateKey() throws "DECODER routines:: unsupported"
 * because the PEM structure is corrupted (e.g. newlines encoded as &#10;).
 */
function decodeHtmlEntities(str) {
  if (typeof str !== "string") return str;
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x0*A;/gi, "\n") // &#xA; or &#x000A; — newlines in PEM blocks
    .replace(/&#x0*D;/gi, "\r") // &#xD;
    .replace(/&#0*13;/g, "\r") // &#13;
    .replace(/&#0*10;/g, "\n"); // &#10;
}

/**
 * Normalise a PEM private key delivered through various broken channels.
 *
 * DevWeb/LRE delivers private keys in several corrupted forms:
 *   YAML '>' folded scalar  — newlines become spaces (one long line)
 *   YAML '|' with indents  — leading spaces on every line
 *   CSV / collection_data  — literal '\n' two-character sequence
 *   Windows files          — \r\n line endings
 *
 * This function also decodes HTML entities (handles Postman/Bruno/JMX XML export).
 */
function normalisePem(raw) {
  let s = decodeHtmlEntities(String(raw || ""));

  // Step 1: unescape literal \n sequences (CSV / collection_data.csv delivery)
  s = s.replace(/\\n/g, "\n");

  // Step 2: normalise Windows \r\n and bare \r to Unix \n
  s = s.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  // Step 3: handle YAML '>' folded scalar — newlines were collapsed into spaces,
  // producing one long space-separated blob. Detect and reformat as proper PEM.
  if (!s.includes("\n") || s.split("\n").length < 3) {
    const pemRe =
      /-----([^-]+)-----\s*([A-Za-z0-9+/=\s]+?)\s*-----([^-]+)-----/;
    const m = pemRe.exec(s);
    if (m) {
      const header = "-----" + m[1] + "-----";
      const footer = "-----" + m[3] + "-----";
      const body = m[2].replace(/\s+/g, ""); // strip all whitespace from body
      const lines = body.match(/.{1,64}/g) || []; // standard 64-char line wrap
      s = header + "\n" + lines.join("\n") + "\n" + footer;
    }
  }

  // Step 4: trim leading/trailing whitespace per line (YAML '|' indentation artefact)
  s = s
    .split("\n")
    .map(function (l) {
      return l.trim();
    })
    .filter(function (l) {
      return l.length > 0;
    })
    .join("\n")
    .trim();

  return s;
}

/**
 * Resolve the signing key to use with crypto.createSign().
 *
 * Node 18+ / OpenSSL 3.x: passing a raw PKCS#1 PEM string with PSS padding
 * throws "DECODER routines::unsupported" because OpenSSL 3.x can no longer
 * auto-detect the key type for PSS signing. Must use a KeyObject with an
 * explicit 'type' field instead.
 *
 * Backward compatibility tiers:
 *   Node < 11.6.0  — crypto.createPrivateKey does not exist; return raw PEM string
 *   Node 12-17     — createPrivateKey with explicit type works (OpenSSL 1.x)
 *   Node 18+       — createPrivateKey with explicit type required (OpenSSL 3.x)
 */
function resolveSignKey(normKey) {
  if (typeof crypto.createPrivateKey !== "function") {
    // Very old Node.js — fall back to raw PEM string (same as before this fix)
    return normKey;
  }

  const isPkcs1 = normKey.includes("BEGIN RSA PRIVATE KEY");
  const keyType = isPkcs1 ? "pkcs1" : "pkcs8";

  // Primary path: explicit type (works on all Node 12+ including 18+ / OpenSSL 3.x)
  try {
    return crypto.createPrivateKey({
      key: normKey,
      format: "pem",
      type: keyType,
    });
  } catch (_) {}

  // Fallback path: no explicit type (some Node 12-14 / OpenSSL 1.x edge cases)
  try {
    return crypto.createPrivateKey(normKey);
  } catch (e) {
    // Both KeyObject approaches failed — emit a diagnostic before re-throwing
    var preview = normKey.slice(0, 120).replace(/\n/g, "\\n");
    throw new Error(
      "jwt-helper: createPrivateKey failed. " +
        "Key preview (first 120 chars): [" +
        preview +
        "] | Original error: " +
        e.message,
    );
  }
}

/**
 * Cache of resolved signing keys, keyed by the exact raw (un-normalised) PEM
 * string passed in. normalisePem() + resolveSignKey() are pure functions of
 * that raw text, and the private key value does not change between token
 * refreshes for a given Vuser — only the JWT payload (iat/exp/jti) does — so
 * re-running PEM cleanup and crypto.createPrivateKey() on every refresh
 * (every ~9 min per Vuser, for hours in a real load test) is wasted CPU.
 * A Node KeyObject is immutable and safe to reuse across any number of
 * sign() calls. Keying by the raw string (rather than assuming a single
 * fixed key) keeps this correct even if a script ever signs with more than
 * one distinct secret in the same process — a different raw value simply
 * gets its own cache entry instead of colliding with a stale one.
 */
const _signKeyCache = new Map();

function getCachedSignKey(privateKey) {
  const raw = String(privateKey || "");
  const cached = _signKeyCache.get(raw);
  if (cached !== undefined) return cached;
  const signKey = resolveSignKey(normalisePem(raw));
  _signKeyCache.set(raw, signKey);
  return signKey;
}

/**
 * Generate JWT token with RS256/PS256 algorithm.
 * Accepts PKCS#1 ('BEGIN RSA PRIVATE KEY') and PKCS#8 ('BEGIN PRIVATE KEY') PEM keys.
 * Normalises the key before signing to handle delivery corruption from YAML/CSV/HTML.
 */
function generateJWT(header, payload, privateKey) {
  const base64UrlEncode = function (str) {
    return Buffer.from(str)
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
  };

  const headerEncoded = base64UrlEncode(JSON.stringify(header));
  const payloadEncoded = base64UrlEncode(JSON.stringify(payload));
  const signatureInput = headerEncoded + "." + payloadEncoded;

  // Resolve signing key — cached per distinct raw key value (see getCachedSignKey above)
  const signKey = getCachedSignKey(privateKey);

  const sign = crypto.createSign("RSA-SHA256");
  sign.update(signatureInput);
  sign.end();

  const signature = sign
    .sign(
      {
        key: signKey,
        padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
        saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST,
      },
      "base64",
    )
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

  return signatureInput + "." + signature;
}

// get Jwt Token - auto-generates or refreshes if expired
// call this function whenever you need a JWT token
// claimMap (optional): { kid:'signing_kid', iss:'client_id', aud:'aud', secret:'secret' }
//   Extracted from the original pre-request script by the converter.
//   Maps JWT claim names to the actual parameter names the user chose.
// JWT params are stored in rts.yml userArguments and accessed via load.config.user.args.
/**
 * Signing keys read from files of the script (an uploaded signing key), by the parameter name the claim map signs with.
 * A script that never calls useSigningKeyFile takes its key from the parameters, as before.
 */
const _fileKeys = new Map();

/** Reads a PEM private key file, with or without a password, once. Call it before the first token. */
function useSigningKeyFile(paramName, filePath, password) {
  const shown = String(filePath).split(/[\\/]/).pop();
  let pem;
  try {
    pem = require("fs").readFileSync(filePath, "utf8");
  } catch (e) {
    throw new Error("jwt-helper: the signing key file " + shown + " could not be opened (add it to the script's extra files)");
  }
  try {
    // exported without its password, held in memory only; the error below never shows the key or the password
    const key = crypto.createPrivateKey({ key: pem, format: "pem", passphrase: String(password || "") });
    _fileKeys.set(paramName || "private_key", key.export({ type: "pkcs8", format: "pem" }));
  } catch (e) {
    throw new Error("jwt-helper: the signing key file " + shown + " could not be read (wrong password, or not a PEM private key)");
  }
}

/**
 * fresh = true: a JWT for one use (a request's own JWT, the one sent to fetch an access token): it is neither taken from the kept one
 * nor kept, so the primary JWT and its renewal time stay as they were and no JWT is sent twice.
 */
function getJwtToken(params, claimMap, fresh) {
  if (!fresh && load.global.jwt_Token && Date.now() < load.global.jwt_expires_at) {
    return load.global.jwt_Token; // Return cached token
  }

  // Token expired or doesn't exist - generate new one.
  // JWT parameters live in rts.yml userArguments (load.config.user.args).
  // Fallback to load.params (CSV) for backward compatibility.
  const cm = claimMap || {};
  const args = (load.config && load.config.user && load.config.user.args) || {};

  const resolve = function (cmKey) {
    var fallbacks = Array.prototype.slice.call(arguments, 1);
    if (cm[cmKey] && args[cm[cmKey]]) return args[cm[cmKey]];
    if (cm[cmKey] && params[cm[cmKey]]) return params[cm[cmKey]];
    for (var i = 0; i < fallbacks.length; i++) {
      if (args[fallbacks[i]]) return args[fallbacks[i]];
      if (params[fallbacks[i]]) return params[fallbacks[i]];
    }
    return "";
  };

  const kid = resolve("kid", "signing_kid", "signingKid");
  const clientId = resolve("iss", "client_id", "clientId");
  const aud = resolve("aud", "aud");
  const scope = resolve("scope", "scope");
  const alg = cm.alg || "PS256";

  const header = { kid: kid, typ: "JWT", alg: alg };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    aud: aud,
    iss: clientId,
    sub: resolve("sub", "client_id", "clientId") || clientId,
    iat: now,
    exp: now + 60 * 10, // 10 minutes
    jti: load.utils.uuid(), // DevWeb SDK - cryptographically random GUID v4
  };
  if (scope) payload.scope = scope;

  // Key normalisation (HTML entities, escaped newlines, YAML corruption) is
  // handled inside generateJWT() via normalisePem() — no pre-processing needed here.
  const prvkey = _fileKeys.get(cm.secret || "private_key") || resolve(
    "secret",
    "secret",
    "private_key",
    "signing_private_key",
  );

  if (fresh) return generateJWT(header, payload, prvkey);

  load.global.jwt_Token = generateJWT(header, payload, prvkey);
  load.global.jwt_expires_at = Date.now() + 9 * 60 * 1000; // Refresh at 9 min

  return load.global.jwt_Token;
}

/**
 * Generate a JWT from an arbitrary claim map — for per-request JWTs with non-standard claims
 * (e.g. software_statement, token_endpoint_auth_method) that cannot use the fixed-signature
 * getJwtToken(). Always generates fresh (no caching) since these are one-time-use tokens.
 *
 * claimObj: plain object where each value is either a literal or a param name to resolve.
 *   Standard claims (iss, sub, aud, scope, kid, secret, expOffset) are resolved from params.
 *   typ, alg: used as literal values directly (not resolved — a script rarely sources
 *     these from a variable, and the extractor only ever captures them as literals).
 *   extraClaims: { claimName: paramName } — each resolved from params.
 *   literalClaims: { claimName: value } — each applied as-is, no param resolution
 *     (e.g. a custom claim the script hardcoded, like "login_hint_token": "loginhinttoken").
 * params: load.params merged with load.config.user.args
 */
function getJwtTokenFromMap(claimObj, params) {
  const cm = claimObj || {};
  const args = (load.config && load.config.user && load.config.user.args) || {};
  const resolve = (paramName) => {
    if (!paramName) return "";
    return args[paramName] || params[paramName] || "";
  };

  const kid = resolve(cm.kid || "signing_kid");
  const alg = cm.alg || "PS256";
  const typ = cm.typ || "JWT";
  const expOffset = cm.expOffset ? parseInt(cm.expOffset, 10) : 600;

  const header = { kid, typ, alg };
  const now = Math.floor(Date.now() / 1000);
  const payload = { iat: now, exp: now + expOffset, jti: load.utils.uuid() };

  // Standard optional claims
  if (cm.iss) payload.iss = resolve(cm.iss);
  if (cm.sub) payload.sub = resolve(cm.sub);
  if (cm.aud) payload.aud = resolve(cm.aud);
  if (cm.scope) payload.scope = resolve(cm.scope);

  // Non-standard extra claims — each value is a PARAM NAME to resolve
  const extra = cm.extraClaims || {};
  for (const claimName of Object.keys(extra)) {
    payload[claimName] = resolve(extra[claimName]);
  }

  // Non-standard claims with literal values straight from the script (not param names)
  const literal = cm.literalClaims || {};
  for (const claimName of Object.keys(literal)) {
    payload[claimName] = literal[claimName];
  }

  const prvkey = _fileKeys.get(cm.secret || "private_key") || resolve(cm.secret || "private_key");
  return generateJWT(header, payload, prvkey);
}

module.exports = { generateJWT, getJwtToken, getJwtTokenFromMap, useSigningKeyFile };
