#!/usr/bin/env node
/* tools/check-bundles.js — smoke test of what the service serves to the page.
 *
 *   node tools/check-bundles.js
 *
 * Checks three things:
 *   1. the library the widget ships is the one npm resolved
 *      (service/assets/mse-emss.js === node_modules/mse-emss/dist/mse-emss.js);
 *   2. /__vector.js (service/bundles.js: the mse-emss bundle + the bootstrap)
 *      parses as a classic script and exposes / calls what the bootstrap needs;
 *   3. no ES import/export survives into the injected page.
 * Exits 1 on the first problem.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const B = require("../service/bundles.js");

let bad = 0;

/* 1. the shipped library is the npm dependency */
try {
  const src = require.resolve("mse-emss/dist/mse-emss.js");
  const a = fs.readFileSync(src);
  const b = fs.readFileSync(path.join(__dirname, "..", "service", "assets", "mse-emss.js"));
  if (!a.equals(b)) { bad++; console.log("FAIL  service/assets/mse-emss.js is not " + src + " (run: npm run vendor)"); }
  else console.log("ok    library bundle is the npm dependency (" + a.length + " bytes)");
} catch (e) {
  bad++;
  console.log("FAIL  mse-emss not resolved: " + (e && e.message));
}

/* 2. /__vector.js */
const vec = B.vectorJs();
try {
  new vm.Script(vec, { filename: "vector.js" });
  const need = ["window.MseEmss", "M.install({ log:", "window.__otubeDev"];
  const missing = need.filter((n) => vec.indexOf(n) < 0);
  if (missing.length) { bad++; console.log("FAIL  vector bundle: missing " + missing.join(", ")); }
  else console.log("ok    vector bundle (" + vec.length + " bytes)");
} catch (e) {
  bad++;
  console.log("FAIL  vector bundle: " + e.message);
}

/* 3. classic script only */
if (/^\s*(import|export)\s/m.test(vec)) { bad++; console.log("FAIL  import/export left in /__vector.js"); }
else console.log("ok    no import/export left");

process.exit(bad ? 1 : 0);
