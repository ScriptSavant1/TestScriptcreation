'use strict';

/**
 * Reads the claims of a JWT that a Groovy / Java script (a JMeter JSR223 or BeanShell element) builds and signs, into the claim map
 * the generators use (the same fields customScriptParser.extractJwtClaimMap makes for a Postman / Bruno script):
 *   kid, iss, sub, aud, scope   the NAME of the parameter that holds the value (vars.get("client_id") gives "client_id")
 *   _audTemplate + aud          an audience that is text, or text with parameters: "https://{host}/token" (aud = "_jwt_aud")
 *   extraClaims                 { claim: parameter name }   a claim other than the standard ones
 *   literalClaims               { claim: text }             a claim with a fixed value (a standard claim too)
 *   typ, expOffset              header type (when it is not JWT), seconds the token lives
 *   secret                      the parameter that holds the private key
 *   output                      the variable the script puts the token in
 *   exactClaims                 true: the script's claims are exactly these, no default claim is added for one it does not set
 *
 * Understood: Nimbus (JWTClaimsSet.Builder / JWSHeader.Builder), Auth0 (JWT.create().with...), JJWT (Jwts.builder()), claims put into a map
 * (claims.put("iss", x), attributes.put(...)). A value is vars.get / vars.getObject / props.get / props.getProperty of a name, a local
 * variable set from one, a string, a Groovy string with ${...}, or those joined with +.
 * Not understood (returned in notes, never guessed): a claim built from anything else, e.g. a method of your own, or several audiences.
 * The signature scheme is not read: the generated scripts sign with PS256 (PSS, SHA-256).
 */

const STANDARD = /^(iss|sub|aud|scope)$/;
const SKIPPED_CLAIMS = /^(iat|exp|nbf|jti)$/i; // the signing library writes iat, exp and jti itself

/** Text without comments (// and block comments), strings kept as they are. */
function stripComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"' || c === "'") {
      const q = c;
      let j = i + 1;
      while (j < n && text[j] !== q) j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const e = text.indexOf('*/', i + 2);
      i = e < 0 ? n : e + 2;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/** Index after the quote that closes the string starting at i. A Groovy string (") may hold ${ ... } with strings of its own. */
function skipString(text, i) {
  const q = text[i];
  let j = i + 1;
  while (j < text.length && text[j] !== q) {
    if (text[j] === '\\') j += 2;
    else if (q === '"' && text[j] === '$' && text[j + 1] === '{') {
      let d = 1;
      j += 2;
      while (j < text.length && d > 0) {
        if (text[j] === '"' || text[j] === "'") { j = skipString(text, j); continue; }
        if (text[j] === '{') d++;
        else if (text[j] === '}') d--;
        j++;
      }
    } else j++;
  }
  return j + 1;
}

/** Splits text at the top-level occurrences of a separator character (not inside strings or brackets). */
function splitTop(text, sep) {
  const parts = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipString(text, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === sep && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
    i++;
  }
  parts.push(text.slice(start));
  return parts;
}

/** The arguments of the call whose "(" is at openIdx: { args: [text...], end: index after the ")" }, or null. */
function readCall(text, openIdx) {
  let depth = 0;
  let i = openIdx;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipString(text, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        const inner = text.slice(openIdx + 1, i).trim();
        return { args: inner === '' ? [] : splitTop(inner, ',').map((a) => a.trim()), end: i + 1 };
      }
    }
    i++;
  }
  return null;
}

/** One statement from start: up to a ";" or a line end at the top level (a line that goes on with + or an open bracket is one statement). */
function readStatement(text, start) {
  let depth = 0;
  let i = start;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipString(text, i); continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth <= 0 && c === ';') return { text: text.slice(start, i), end: i + 1 };
    else if (depth <= 0 && c === '\n') {
      const before = text.slice(start, i).trimEnd();
      const after = text.slice(i).trimStart();
      if (!/[+,?:&|(]$/.test(before) && !/^[+.?:&|]/.test(after)) return { text: text.slice(start, i), end: i + 1 };
    }
    i++;
  }
  return { text: text.slice(start), end: text.length };
}

const NAME = '(["\'])([^"\']+)\\1';
// a value read from a JMeter variable or property
const GETTERS = [
  new RegExp('^(?:vars|props)\\s*\\.\\s*(?:get|getObject|getProperty)\\s*\\(\\s*' + NAME + '\\s*(?:,\\s*[^)]*)?\\)$'),
  new RegExp('^(?:vars|props)\\s*\\[\\s*' + NAME + '\\s*\\]$'),
  new RegExp('^(?:ctx|context)\\s*\\.\\s*getVariables\\s*\\(\\s*\\)\\s*\\.\\s*(?:get|getObject)\\s*\\(\\s*' + NAME + '\\s*\\)$'),
  new RegExp('^(?:ctx|context)\\s*\\.\\s*getProperties\\s*\\(\\s*\\)\\s*\\.\\s*(?:get|getProperty)\\s*\\(\\s*' + NAME + '\\s*\\)$'),
  new RegExp('^System\\s*\\.\\s*getProperty\\s*\\(\\s*' + NAME + '\\s*\\)$'),
];

function getterName(expr) {
  for (const re of GETTERS) {
    const m = re.exec(expr);
    if (m) return m[2];
  }
  return null;
}

/** An expression without the conversions around it: x.toString(), x?.toString(), x as String, (String) x, String.valueOf(x), (x). */
function unwrap(expr) {
  let e = expr.trim();
  for (let guard = 0; guard < 8; guard++) {
    const before = e;
    e = e.replace(/\s*\?*\.\s*(?:toString|trim|strip)\s*\(\s*\)\s*$/, '');
    e = e.replace(/\s+as\s+(?:String|CharSequence)\s*$/, '');
    e = e.replace(/^\(\s*(?:String|CharSequence|Object)\s*\)\s*/, '');
    const vo = /^(?:String\s*\.\s*valueOf|Objects\s*\.\s*toString|String\s*\.\s*format)\s*\(/.exec(e);
    if (vo) { const c = readCall(e, vo[0].length - 1); if (c && c.end === e.length && c.args.length === 1) e = c.args[0]; }
    if (e.startsWith('(')) { const c = readCall(e, 0); if (c && c.end === e.length && c.args.length === 1) e = c.args[0]; }
    e = e.trim();
    if (e === before) break;
  }
  return e;
}

/**
 * What an expression is: { kind: 'param', name } | { kind: 'literal', value } | { kind: 'template', text } (text with {parameters}) | null.
 * syms: variable name -> what it was set to.
 */
function resolve(expr, syms, depth = 0) {
  if (depth > 12 || expr === undefined || expr === null) return null;
  const e = unwrap(String(expr));
  if (e === '') return null;

  const pieces = splitTop(e, '+');
  if (pieces.length > 1) {
    let text = '';
    let hasParam = false;
    for (const p of pieces) {
      const r = resolve(p, syms, depth + 1);
      if (!r) return null;
      if (r.kind === 'literal') text += r.value;
      else if (r.kind === 'param') { text += '{' + r.name + '}'; hasParam = true; }
      else { text += r.text; hasParam = true; }
    }
    return hasParam ? { kind: 'template', text } : { kind: 'literal', value: text };
  }

  const name = getterName(e);
  if (name) return { kind: 'param', name };

  // a string: 'single' is text, "double" may be a Groovy string with ${expr} or $name
  const sq = /^'((?:[^'\\]|\\.)*)'$/.exec(e);
  if (sq) return { kind: 'literal', value: sq[1].replace(/\\(.)/g, '$1') };
  const dq = e[0] === '"' && skipString(e, 0) === e.length ? [e, e.slice(1, -1)] : null;
  if (dq) {
    const body = dq[1];
    if (!/\$/.test(body)) return { kind: 'literal', value: body.replace(/\\(.)/g, '$1') };
    let text = '';
    let hasParam = false;
    let i = 0;
    while (i < body.length) {
      if (body[i] === '$' && body[i + 1] === '{') {
        let d = 1;
        let j = i + 2;
        while (j < body.length && d > 0) { if (body[j] === '{') d++; else if (body[j] === '}') d--; j++; }
        const r = resolve(body.slice(i + 2, j - 1), syms, depth + 1);
        if (!r) return null;
        if (r.kind === 'literal') text += r.value;
        else if (r.kind === 'param') { text += '{' + r.name + '}'; hasParam = true; }
        else { text += r.text; hasParam = true; }
        i = j;
      } else if (body[i] === '$' && /[A-Za-z_]/.test(body[i + 1] || '')) {
        const m = /^[A-Za-z_]\w*/.exec(body.slice(i + 1));
        const r = syms[m[0]] ? resolve(m[0], syms, depth + 1) : null;
        if (!r) return null;
        if (r.kind === 'literal') text += r.value;
        else if (r.kind === 'param') { text += '{' + r.name + '}'; hasParam = true; }
        else { text += r.text; hasParam = true; }
        i += 1 + m[0].length;
      } else if (body[i] === '\\' && i + 1 < body.length) { text += body[i + 1]; i += 2; }
      else { text += body[i]; i++; }
    }
    return hasParam ? { kind: 'template', text } : { kind: 'literal', value: text };
  }

  if (/^[A-Za-z_]\w*$/.test(e) && syms[e]) return syms[e];
  return null;
}

/** Local variables and what they were set to, in the order of the script: def x = vars.get("n"); String url = "https://" + host; */
function readVariables(text) {
  const syms = {};
  const declRe = /(?:^|[\s;{(])(?:final\s+)?(?:String|def|var|Object|CharSequence)\s+(\w+)\s*=\s*/g;
  const assignRe = /(?:^|[\s;{])(\w+)\s*=(?!=)\s*/g;
  const spots = [];
  let m;
  while ((m = declRe.exec(text)) !== null) spots.push({ at: m.index + m[0].length, name: m[1], pos: m.index });
  while ((m = assignRe.exec(text)) !== null) {
    if (/^(?:final|String|def|var|Object|CharSequence)$/.test(m[1])) continue;
    spots.push({ at: m.index + m[0].length, name: m[1], pos: m.index, plain: true });
  }
  spots.sort((a, b) => a.pos - b.pos);
  const seen = new Set();
  for (const s of spots) {
    if (seen.has(s.at)) continue;
    seen.add(s.at);
    if (s.plain && !syms[s.name]) continue; // an assignment to something not declared here: not a variable we know
    const st = readStatement(text, s.at);
    const r = resolve(st.text, syms);
    if (r) syms[s.name] = r;
  }
  return syms;
}

/** Seconds from an expiration expression: new Date(System.currentTimeMillis() + 600000), Instant.now().plusSeconds(600), plusMinutes(10)... */
function lifetimeSeconds(expr) {
  const prod = (s) => s.split('*').reduce((a, x) => a * Number(x.replace(/_/g, '').trim()), 1);
  let m = /plusSeconds\s*\(\s*(\d[\d_]*)\s*(?:L)?\s*\)/.exec(expr);
  if (m) return Number(m[1].replace(/_/g, ''));
  m = /plusMinutes\s*\(\s*(\d+)\s*\)/.exec(expr);
  if (m) return Number(m[1]) * 60;
  m = /plusHours\s*\(\s*(\d+)\s*\)/.exec(expr);
  if (m) return Number(m[1]) * 3600;
  m = /Duration\s*\.\s*ofSeconds\s*\(\s*(\d+)/.exec(expr);
  if (m) return Number(m[1]);
  m = /Duration\s*\.\s*ofMinutes\s*\(\s*(\d+)/.exec(expr);
  if (m) return Number(m[1]) * 60;
  m = /(?:currentTimeMillis\s*\(\s*\)|getTime\s*\(\s*\)|now\w*)\s*\)?\s*\+\s*\(?\s*(\d[\d_]*(?:\s*\*\s*\d[\d_]*)*)\s*\)?\s*(?:L\b)?/.exec(expr);
  if (m) return Math.round(prod(m[1]) / 1000);
  m = /\+\s*(\d+)\s*\*\s*1000/.exec(expr);
  if (m) return Number(m[1]);
  return null;
}

/**
 * @param {string} source the script
 * @returns {{ map: Object, notes: string[] } | null} null when the script reads nothing of a JWT
 */
function read(source) {
  if (!source || typeof source !== 'string') return null;
  const text = stripComments(source);
  if (!/\b(?:vars|props|ctx|context)\b/.test(text) && !/JWTClaimsSet|JWSHeader|SignedJWT|JWT\s*\.\s*create|Jwts\s*\./.test(text)) return null;

  const syms = readVariables(text);
  const map = {};
  const notes = [];
  const claim = (name, args, valueIdx) => {
    let valueExpr = args[valueIdx];
    if (valueExpr === undefined) return;
    // an audience given as a list of one: Arrays.asList(x), List.of(x), Collections.singletonList(x), [x]
    const list = /^(?:Arrays\s*\.\s*asList|List\s*\.\s*of|Collections\s*\.\s*singletonList|Set\s*\.\s*of)\s*\(/.exec(valueExpr);
    if (list) {
      const c = readCall(valueExpr, list[0].length - 1);
      if (c && c.end === valueExpr.length) {
        if (c.args.length !== 1) { notes.push(`claim "${name}": more than one value, not read`); return; }
        valueExpr = c.args[0];
      }
    } else if (/^\[[\s\S]*\]$/.test(valueExpr)) {
      const inner = splitTop(valueExpr.slice(1, -1), ',');
      if (inner.length !== 1) { notes.push(`claim "${name}": more than one value, not read`); return; }
      valueExpr = inner[0];
    }
    const r = resolve(valueExpr, syms);
    if (!r) { notes.push(`claim "${name}": its value is built in a way that is not read, set it by hand`); return; }
    if (SKIPPED_CLAIMS.test(name)) return;
    if (name === 'aud') {
      if (r.kind === 'param') map.aud = r.name;
      else { map._audTemplate = r.kind === 'literal' ? r.value : r.text; map.aud = '_jwt_aud'; }
      return;
    }
    if (r.kind === 'template') { notes.push(`claim "${name}": text with parameters is only read for aud, set it by hand`); return; }
    if (STANDARD.test(name)) {
      if (r.kind === 'param') map[name] = r.name;
      else (map.literalClaims = map.literalClaims || {})[name] = r.value;
    } else if (r.kind === 'param') (map.extraClaims = map.extraClaims || {})[name] = r.name;
    else (map.literalClaims = map.literalClaims || {})[name] = r.value;
  };

  // builder methods named after the claim: .issuer(x) .withSubject(x) .setAudience(x)
  const METHODS = { issuer: 'iss', subject: 'sub', audience: 'aud' };
  const methodRe = /\.\s*(?:with|set)?(Issuer|Subject|Audience|issuer|subject|audience)\s*\(/g;
  let m;
  while ((m = methodRe.exec(text)) !== null) {
    const c = readCall(text, m.index + m[0].length - 1);
    if (!c || c.args.length === 0) continue; // .audience() with no argument: JJWT's audience().add(x) is read below
    claim(METHODS[m[1].toLowerCase()], c.args, 0);
  }
  const addRe = /\.\s*audience\s*\(\s*\)\s*\.\s*(?:add|single)\s*\(/g;
  while ((m = addRe.exec(text)) !== null) {
    const c = readCall(text, m.index + m[0].length - 1);
    if (c) claim('aud', c.args, 0);
  }

  // .claim("name", x) / .withClaim("name", x) / .setHeaderParam("name", x) / put("name", x) on a claims map
  const namedRe = /(?:\.\s*(claim|withClaim|setHeaderParam|headerParam|withHeader)|\b(\w*(?:claims?|payload|attributes|jwtBody)\w*)\s*\.\s*(put))\s*\(/gi;
  while ((m = namedRe.exec(text)) !== null) {
    const c = readCall(text, m.index + m[0].length - 1);
    if (!c || c.args.length < 2) continue;
    const nm = /^(["'])([^"']+)\1$/.exec(c.args[0]);
    if (!nm) continue;
    const isHeader = /header/i.test(m[1] || '');
    if (isHeader) {
      if (nm[2] === 'kid') { const r = resolve(c.args[1], syms); if (r && r.kind === 'param') map.kid = r.name; }
      else if (nm[2] === 'typ') { const r = resolve(c.args[1], syms); if (r && r.kind === 'literal' && r.value !== 'JWT') map.typ = r.value; }
      continue;
    }
    claim(nm[2], c.args, 1);
  }
  // claims["name"] = x
  const idxRe = /\b\w*(?:claims?|payload|attributes)\w*\s*\[\s*(["'])([^"']+)\1\s*\]\s*=(?!=)\s*/gi;
  while ((m = idxRe.exec(text)) !== null) {
    const st = readStatement(text, m.index + m[0].length);
    claim(m[2], [st.text], 0);
  }

  // header: the key id and the type
  const kidRe = /\.\s*(?:keyID|keyId|withKeyId|setKeyId)\s*\(/g;
  while ((m = kidRe.exec(text)) !== null) {
    const c = readCall(text, m.index + m[0].length - 1);
    const r = c && c.args.length ? resolve(c.args[0], syms) : null;
    if (r && r.kind === 'param') map.kid = r.name;
  }
  const typeRe = /\.\s*(?:type|withType|setType)\s*\(\s*(?:new\s+JOSEObjectType\s*\(\s*(["'])([^"']+)\1\s*\)|(["'])([^"']+)\3|JOSEObjectType\s*\.\s*(\w+))/g;
  while ((m = typeRe.exec(text)) !== null) {
    const typ = m[2] || m[4] || m[5];
    if (typ && typ !== 'JWT') map.typ = typ;
  }

  // how long the token lives
  const expRe = /\.\s*(?:expirationTime|withExpiresAt|setExpiration|expiration|setExpiresAt|expiresAt)\s*\(/g;
  while ((m = expRe.exec(text)) !== null) {
    const c = readCall(text, m.index + m[0].length - 1);
    const secs = c && c.args.length ? lifetimeSeconds(c.args[0]) : null;
    if (secs && secs > 0 && secs < 86400) { map.expOffset = secs; break; }
  }

  // the private key: the parameter the script reads for it
  const getterRe = /\b(?:vars|props)\s*(?:\.\s*(?:get|getObject|getProperty)\s*\(\s*(["'])([^"']+)\1|\[\s*(["'])([^"']+)\3)/g;
  while ((m = getterRe.exec(text)) !== null) {
    const nameText = m[2] || m[4];
    if (/(^|[_-])(kid|key[_-]?id)$/i.test(nameText) || /^kid$/i.test(nameText)) continue;
    if (/private|prv|pem|secret|key/i.test(nameText) && !map.secret) map.secret = nameText;
  }

  // the variable the token is put in
  const putRe = /\b(?:vars|props)\s*\.\s*(?:put|putObject)\s*\(\s*(["'])([^"']+)\1\s*,/g;
  while ((m = putRe.exec(text)) !== null) {
    const c = readCall(text, text.indexOf('(', m.index));
    const value = c && c.args[1] ? c.args[1] : '';
    if (/serialize|compact|getEncoded|sign\s*\(/.test(value) || /token|jwt|assertion|jws|cred/i.test(m[2])) { map.output = m[2]; break; }
  }

  const found = Object.keys(map).some((k) => k !== 'secret' && k !== 'output');
  if (found) map.exactClaims = true;
  return Object.keys(map).length > 0 ? { map, notes } : null;
}

module.exports = { read, resolve, readVariables, lifetimeSeconds, stripComments, readCall, splitTop };
