#!/usr/bin/env node
/* tools/vendor-lib.js — bring the mse-emss bundle into the widget.
 *
 *   node tools/vendor-lib.js           # copy node_modules/mse-emss/dist/mse-emss.js
 *   node tools/vendor-lib.js --check   # report drift, exit 1 if any (CI)
 *
 * mse-emss is a dependency of this app (package.json: "mse-emss":
 * "file:../mse-emss"): npm resolves it into node_modules/. The TV has no
 * node_modules — the widget ships the library's built bundle, so the copy is
 * made here (service/assets/mse-emss.js is generated, git-ignored) and the
 * build refuses to package a stale copy.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DEST = path.join(ROOT, "service", "assets", "mse-emss.js");

let SRC;
try {
  SRC = require.resolve("mse-emss/dist/mse-emss.js");
} catch (e) {
  console.error("mse-emss not found in node_modules: run `npm install` first");
  process.exit(2);
}

const a = fs.readFileSync(SRC);
const b = fs.existsSync(DEST) ? fs.readFileSync(DEST) : null;
const same = !!b && a.equals(b);

if (process.argv.includes("--check")) {
  console.log(same ? "service/assets/mse-emss.js up to date (" + a.length + " bytes)"
                   : "drift: service/assets/mse-emss.js is not node_modules/mse-emss/dist/mse-emss.js");
  process.exit(same ? 0 : 1);
}
if (same) { console.log("service/assets/mse-emss.js already up to date (" + a.length + " bytes)"); process.exit(0); }
fs.mkdirSync(path.dirname(DEST), { recursive: true });
fs.writeFileSync(DEST, a);
console.log("copied: " + SRC + " -> service/assets/mse-emss.js (" + a.length + " bytes)");
