// service/bundles.js — what the page loads for the media library.
//
// The library is **mse-emss**, released on GitHub (HammarNa/mse-emss). The widget
// does NOT carry it: the page loads the bundle from the CDN (jsDelivr serves the
// tagged file: https://cdn.jsdelivr.net/gh/HammarNa/mse-emss@<tag>/dist/mse-emss.js)
// and `bootJs()` then installs it — from that point on `new MediaSource()` on the
// page IS the mse-emss façade, which demuxes, buffers, creates the EMSS tracks
// and drives the TV's hardware player. The page keeps its own MSE code untouched.
//
// LIB_TAG is NOT a frozen version: "latest" follows the newest mse-emss release, so
// a library fix reaches the TV without republishing the app. Pin a tag here
// (LIB_TAG = "v1.0.1") when a version has to be held — the tag must be pushed (the
// URL has to answer 200). tools/check-bundles.js accepts either form.
//
// Not done here (and why): the 4K announcement is the service's pre-script
// (SCREEN_JS in index.js: screen + a 3840x2160 viewport) and the userscript's
// job (/__inject.js: screen x devicePixelRatio); the library knows nothing
// about YouTube or the panel.
"use strict";

/* The released bundle, served by jsDelivr: "latest" or a pinned tag (vX.Y.Z). */
var LIB_TAG = "latest";
var LIB_URL = "https://cdn.jsdelivr.net/gh/HammarNa/mse-emss@" + LIB_TAG + "/dist/mse-emss.js";

function libUrl() { return LIB_URL; }

/* The <script> tag of the library: a blocking script in the <head>, so the
 * façade is in place before any page script builds its MediaSource. */
function libTag() {
  return '<script src="' + LIB_URL + '"></script>';
}

/* The application's bootstrap: install the library (window.MseEmss.install). */
function bootJs() {
  return "\n;(function(){\n  var M = window.MseEmss;\n  if (!M || !M.install) return;\n  M.install();\n})();\n";
}

module.exports = {
  LIB_TAG: LIB_TAG,
  LIB_URL: LIB_URL,
  libUrl: libUrl,
  libTag: libTag,
  bootJs: bootJs
};
