#!/usr/bin/env node
/* tools/build.js — package and sign the "OTube" widget.
 *
 *   node tools/build.js [--out <file.wgt>] [--no-sign]
 *
 * Refuses to package a stale mse-emss copy: service/assets/mse-emss.js must be
 * node_modules/mse-emss/dist/mse-emss.js (tools/vendor-lib.js, run by `npm run
 * build`).
 *
 * Reads the app version from package.json and writes it into config.xml, then
 * zips the app files (config.xml, index.html, icon.png, js/, service/) and
 * signs the package with a Tizen author certificate + a Samsung distributor
 * certificate. Both are PKCS#12 archives, base64 encoded, and can be supplied
 * either as file paths or inline through the environment (for CI):
 *
 *   AUTHOR_P12_B64        base64 of the author .p12      (else keys/author.p12.b64)
 *   DISTRIBUTOR_P12_B64   base64 of the distributor .p12 (else keys/distributor.p12.b64)
 *   KEY_PASS              password of both archives      (default: tizen)
 *
 * Why the same author certificate must be kept: the TV remembers, for a given
 * package id, the author certificate of the first install. Signing with a
 * different author fails with "Author certificate not match".
 */
"use strict";

const fs = require("fs");
const path = require("path");
const JSZip = require("jszip");
const forge = require("node-forge");
const { Signature } = require("tizen");

const ROOT = path.join(__dirname, "..");
/* read on demand: --no-sign must work without any signing material */
function keyPass() { return process.env.KEY_PASS || readLocalPass(); }

// Files shipped in the widget, in zip order. Everything else (docs, assets,
// tools, release metadata) stays out of the package.
const ICONS = ["icon.png", "icon-512x423.png"];
const APP_FILES = ["config.xml", "index.html"].concat(ICONS);
const APP_DIRS = ["js", "service"];

// Only the app goes into the widget: anything else in the way (design pages,
// scratch images, QA harnesses) aborts the build instead of shipping silently.
const SHIPPED = new RegExp(
  "^(config\\.xml|index\\.html|" +
  ICONS.map((f) => f.replace(".", "\\.")).join("|") +
  "|js/[A-Za-z0-9._-]+\\.js|service/([A-Za-z0-9._-]+/)*[A-Za-z0-9._-]+\\.js)$"
);

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

function keyData(envName, defaultPath) {
  if (process.env[envName]) return Buffer.from(process.env[envName].trim(), "base64");
  const p = path.join(ROOT, defaultPath);
  if (!fs.existsSync(p)) {
    throw new Error(`${p} not found: provide ${envName} (base64) or create the file`);
  }
  return Buffer.from(fs.readFileSync(p, "utf8").trim(), "base64");
}

/* KEY_PASS     password of both archives, or keys/password.txt (never committed) */
function readLocalPass() {
  const p = path.join(ROOT, "keys", "password.txt");
  if (fs.existsSync(p)) return fs.readFileSync(p, "utf8").trim();
  throw new Error("KEY_PASS is not set and keys/password.txt is missing");
}

function p12(der) {
  return forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der.toString("binary")), false, keyPass());
}

function collect() {
  const files = [];
  const add = (rel, full) => files.push({
    uri: encodeURIComponent(rel).replace(/%2F/g, "/"),
    data: fs.readFileSync(full)
  });
  for (const f of APP_FILES) add(f, path.join(ROOT, f));
  for (const d of APP_DIRS) {
    (function walk(dir, rel) {
      for (const f of fs.readdirSync(dir).sort()) {
        const full = path.join(dir, f);
        const r = `${rel}/${f}`;
        if (fs.statSync(full).isDirectory()) walk(full, r);
        else if (f !== ".DS_Store") add(r, full);
      }
    })(path.join(ROOT, d), d);
  }
  for (const f of files) {
    if (!SHIPPED.test(f.uri)) throw new Error(`refusing to ship ${f.uri}`);
  }
  return files;
}

/* Version: package.json is the single source of truth, stamped into config.xml. */
function stampVersion() {
  const version = require(path.join(ROOT, "package.json")).version;
  const cfgPath = path.join(ROOT, "config.xml");
  const cfg = fs.readFileSync(cfgPath, "utf8");
  const out = cfg.replace(/(<widget[^>]*\sversion=")[^"]*(")/, `$1${version}$2`);
  if (out !== cfg) fs.writeFileSync(cfgPath, out);
  return version;
}

(async () => {
  const version = stampVersion();
  /* the library bundle shipped in the widget must be the one npm resolved */
  const { spawnSync } = require("child_process");
  const v = spawnSync(process.execPath, [path.join(__dirname, "vendor-lib.js"), "--check"], { stdio: "inherit" });
  if (v.status !== 0) throw new Error("mse-emss bundle out of date: run `npm run vendor` (or `npm run build`)");
  const out = path.resolve(arg("--out", path.join(ROOT, "dist", `otube-${version}.wgt`)));
  fs.mkdirSync(path.dirname(out), { recursive: true });

  const files = collect();
  let entries = files;
  if (!process.argv.includes("--no-sign")) {
    const author = p12(keyData("AUTHOR_P12_B64", "keys/author.p12.b64"));
    const dist = p12(keyData("DISTRIBUTOR_P12_B64", "keys/distributor.p12.b64"));
    const signedAuthor = await new Signature("AuthorSignature", files).sign(author);
    entries = await new Signature("DistributorSignature", signedAuthor).sign(dist);
  }

  const zip = new JSZip();
  for (const f of entries) zip.file(decodeURIComponent(f.uri), f.data);
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  fs.writeFileSync(out, buf);
  console.log(`wgt: ${out} (${buf.length} bytes, version ${version})`);
})().catch((e) => {
  console.error("build failed:", e && e.stack ? e.stack : e);
  process.exit(1);
});
