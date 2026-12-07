/**
 * The uploaded certificate and key files of a collection that signs a JWT: which one signs, which ones are for mutual TLS.
 * Used by both generators. A collection without a JWT does not come here: its certificates are handled as before.
 *
 *   planCerts(paths, pairs, choice) → { signing: { file, encrypted } | null, transport: [pair + { encrypted }] }
 *     paths   { file name: path on disk } of the uploaded files
 *     pairs   the client certificate pairs the generator found [{ certFile, keyFile, format }]
 *     choice  options.signingKey: a file name chosen on the page, "none", or absent (then: a private key file whose name
 *             contains "sign", a .key before a .pem)
 */
const fs = require("fs");

const base = (f) => f.replace(/\.[^.]+$/, "").toLowerCase();
const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch (e) { return ""; } };

function planCerts(paths, pairs, choice) {
  const files = Object.keys(paths || {});
  const holdsKey = (f) => /\.(pem|key)$/i.test(f) && /PRIVATE KEY-----/.test(read(paths[f]));
  const encrypted = (f) => /ENCRYPTED/.test(read(paths[f]));

  let file = null;
  if (choice !== "none") {
    if (choice && files.includes(choice) && holdsKey(choice)) file = choice;
    else if (!choice) {
      const named = files.filter((f) => /sign/i.test(f) && holdsKey(f));
      file = named.find((f) => /\.key$/i.test(f)) || named[0] || null;
    }
  }

  // the signing pair (signing.pem + signing.key) is not a TLS certificate; a file also named "transport" stays one
  // with no choice made, a file named "sign…" is never used for TLS, even a certificate without a key
  const ofSigning = (f) => !/transport/i.test(f) && ((!choice && /sign/i.test(f)) || (!!file && (f === file || base(f) === base(file))));
  const transport = (pairs || [])
    .filter((p) => !ofSigning(p.certFile) && !ofSigning(p.keyFile))
    .map((p) => Object.assign({}, p, { encrypted: p.format === "PEM" && !!paths[p.keyFile] && encrypted(p.keyFile) }));

  return { signing: file ? { file, encrypted: encrypted(file) } : null, transport };
}

module.exports = { planCerts };
