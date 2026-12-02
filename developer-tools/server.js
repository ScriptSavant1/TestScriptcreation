/* Developer tools — the server side of the module: the on / off switch and the module's own files.
 * The switch is config/dev-tools.json, { "enabled": true }. It is read on every request, so a change takes effect on the
 * next page load: no restart. Off: the page and its files answer 404, and the portal draws neither the menu group, the
 * Home strip nor the Help section (src/web/views, local "devTools").
 * A file that cannot be read as that leaves the tools on, and says so in the server log. */
"use strict";
const fs = require("fs");
const path = require("path");

const CONFIG = path.join(__dirname, "config", "dev-tools.json");
let warned = "";

function enabled(file = CONFIG) {
  let why;
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")).enabled;
    if (typeof value === "boolean") { warned = ""; return value; }
    why = '"enabled" must be true or false';
  } catch (e) {
    why = e.message;
  }
  if (warned !== why) { warned = why; console.warn(`Developer tools: ${path.basename(file)} cannot be used (${why}); the tools stay on.`); }
  return true;
}

/** The page at …/dev-tools and its files at …/dt, under the bare root and under /converter. */
function mount(app, express, isOn = enabled) {
  const gate = (req, res, next) => (isOn() ? next() : res.status(404).type("text/plain").send("Not found"));
  app.get(["/dev-tools", "/converter/dev-tools"], gate, (req, res) => res.sendFile(path.join(__dirname, "web", "index.html")));
  for (const base of ["/dt", "/converter/dt"]) {
    app.use(base + "/engine", gate, express.static(path.join(__dirname, "engine")));
    app.use(base, gate, express.static(path.join(__dirname, "web"), { index: false }));
  }
}

module.exports = { enabled, mount, CONFIG };
