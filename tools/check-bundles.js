#!/usr/bin/env node
/* tools/check-bundles.js — smoke test of what the service serves to the page.
 *
 *   node tools/check-bundles.js            # offline checks
 *   node tools/check-bundles.js --online   # also fetch LIB_URL from the CDN
 *
 * Checks:
 *   1. the media library comes from its CDN release: LIB_URL is a jsDelivr URL
 *      of HammarNa/mse-emss — @latest (follows the newest release) or a pinned
 *      tag …/mse-emss@vX.Y.Z/dist/mse-emss.js;
 *   2. libTag() / bootJs() produce what the page needs (a <script src> of that
 *      URL, then a plain M.install());
 *   3. the scripts the service serves to the page parse.
 * Exits 1 on the first problem.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const B = require("../service/bundles.js");

const ROOT = path.join(__dirname, "..");
const CDN = /^https:\/\/cdn\.jsdelivr\.net\/gh\/HammarNa\/mse-emss@(latest|v\d+\.\d+\.\d+)\/dist\/mse-emss\.js$/;

let bad = 0;
function ok(msg) { console.log("ok    " + msg); }
function fail(msg) { bad++; console.log("FAIL  " + msg); }

/* 1. the library URL */
const url = B.libUrl();
if (!CDN.test(url)) fail("LIB_URL is not a jsDelivr release of mse-emss (@latest or a vX.Y.Z tag): " + url);
else ok("library from the CDN: " + url + " (LIB_TAG " + B.LIB_TAG + ")");

/* 2. the tags injected into the page */
const tag = B.libTag();
const boot = B.bootJs();
if (tag !== '<script src="' + url + '"></script>') fail("libTag() is not the CDN <script>: " + tag);
else ok("libTag() injects the CDN script (blocking, before any page script)");
if (!/M\.install\(\)/.test(boot)) fail("bootJs() does not install the library: " + boot);
else if (/install\(\s*\{/.test(boot)) fail("bootJs() passes options to install(): " + boot);
else ok("bootJs() installs the library with no options");
try {
  new vm.Script(boot, { filename: "boot.js" });
  ok("bootJs() parses");
} catch (e) { fail("bootJs() does not parse: " + e.message); }

/* 3. the served scripts parse */
let clean = true;
for (const f of ["service/index.js", "service/bundles.js", "service/userscript.js", "service/rewrite.js"]) {
  const src = fs.readFileSync(path.join(ROOT, f), "utf8");
  try { new vm.Script(src, { filename: f }); }
  catch (e) { fail(f + " does not parse: " + e.message); clean = false; }
}
if (clean) ok("the served scripts parse");

/* 4. --online: the CDN answers for this tag (the TV fetches it at boot) */
if (process.argv.includes("--online")) {
  const https = require("https");
  const req = https.get(url, { method: "HEAD" }, (res) => {
    if (res.statusCode !== 200) fail("CDN answered " + res.statusCode + " for " + url);
    else ok("CDN answers 200 for " + url + " (resolves to " + (res.headers["x-jsd-version"] || "?") +
            ", " + (res.headers["content-length"] || "?") + " bytes)");
    res.resume();
    process.exit(bad ? 1 : 0);
  });
  req.on("error", (e) => { fail("CDN unreachable: " + e.message); process.exit(1); });
  req.setTimeout(15000, () => { req.destroy(new Error("timeout")); });
} else {
  process.exit(bad ? 1 : 0);
}

