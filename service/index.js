// otube/service/index.js — local proxy of the "OTube" app.
//
// Runs inside the TV as the package web service (tizen:service). It is the
// only thing standing between the WebView and YouTube:
//
//   http://127.0.0.1:8792/<path>  ->  https://www.youtube.com/<path>
//   /cors-bypass/<url>            ->  generic relay (googlevideo, hot config…)
//   /__inject.js /__vector.js     -> scripts injected into the page
//   /__ping                       -> readiness probe used by the launcher
//
// Rewriting and ad filtering live in rewrite.js, the injected userscript is
// userscript.js, and /__vector.js is the mse-emss library + its install
// (bundles.js — the library itself is a dependency, see package.json).
//
// Tizen web service contract: module.exports = { onStart, onRequest, onStop }.
"use strict";

var http = require("http");
var https = require("https");
var fs = require("fs");
var pathmod = require("path");
var urlmod = require("url");
var R = require("./rewrite.js");
var B = require("./bundles.js");

/* The page talks to 127.0.0.1 (same machine). The dev channel (./dev.js, a
 * local file) widens the listen address to 0.0.0.0 so the computer can reach
 * its log / pilot WebSocket at ws://<tv>:8792/__ws. */
var PORT = 8792;
var HOST = "127.0.0.1";
var UPSTREAM = R.UPSTREAM;
var TIMEOUT = 30000;

var DIR = __dirname;

/* The panel AND the viewport announced as 3840x2160 BEFORE any page script:
   the TV reports screen 1920x1080 dpr 1, and the userscript pins the quality
   to the screen (yt-player-quality cap + the setPlaybackQualityRange target)
   as soon as it runs. The page is the window itself (no iframe), so the 4K
   viewport comes from <html> zoom 0.5 + innerWidth/innerHeight, so the page
   lays out in 3840x2160 CSS pixels whatever the panel. */
var SCREEN_JS =
  "(function(){try{[\"width\",\"height\",\"availWidth\",\"availHeight\"].forEach(function(n){" +
  "var p=window.Screen&&Screen.prototype;if(!p)return;" +
  "var d=Object.getOwnPropertyDescriptor(p,n);" +
  "if(!d||d.configurable!==false)Object.defineProperty(p,n,{get:function(){" +
  "return n.indexOf(\"idth\")>=0?3840:2160;},configurable:true});});}catch(e){}" +
  "try{if(document.documentElement&&document.documentElement.style){" +
  "document.documentElement.style.zoom=\"0.5\";}" +
  "[\"innerWidth\",\"innerHeight\"].forEach(function(n){" +
  "Object.defineProperty(window,n,{get:function(){return n===\"innerWidth\"?3840:2160;}," +
  "configurable:true});});}catch(e){}})();";

/* Injects the userscript + the mse-emss bundle as early as possible so the
   JSON.parse patch and the screen announcement are in place before the player
   scripts run. */
function injectIntoHtml(html, base) {
  html = R.rewriteText(html, base);
  var tag = '<script>' + SCREEN_JS + '</script>' +
            '<script src="/__dev.js"></script>' +
            '<script src="/__inject.js"></script>' +
            '<script src="/__vector.js"></script>';
  var m = /<head[^>]*>/i.exec(html);
  if (m) return html.slice(0, m.index + m[0].length) + tag + html.slice(m.index + m[0].length);
  var i = html.indexOf("</head>");
  if (i >= 0) return html.slice(0, i) + tag + html.slice(i);
  return tag + html;
}

function json(res, code, obj) {
  var b = Buffer.from(JSON.stringify(obj), "utf8");
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": b.length,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(b);
}

function sendBytes(res, code, data, ctype, extra, head) {
  var h = { "Content-Type": ctype, "Content-Length": data.length };
  if (extra) {
    for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
  }
  res.writeHead(code, h);
  if (head) res.end(); else res.end(data);
}

function sendScript(res, src) {
  sendBytes(res, 200, Buffer.from(src, "utf8"),
            "text/javascript; charset=utf-8", { "Cache-Control": "no-store" });
}

/* ---- upstream relay ------------------------------------------------------ */
var HOP_OUT = ("host connection accept-encoding content-length cookie user-agent " +
               "origin referer transfer-encoding te trailer upgrade keep-alive " +
               "proxy-connection expect").split(" ");

var HOP_IN = ("content-security-policy x-frame-options content-encoding " +
              "content-length transfer-encoding connection " +
              "strict-transport-security cross-origin-opener-policy " +
              "cross-origin-embedder-policy cross-origin-resource-policy " +
              "location keep-alive content-type alt-svc").split(" ");

/* Reads the request body. Tizen Chromium sends chunked POSTs: decode them and
   re-emit with a Content-Length, otherwise googlevideo cuts the response
   (502 -> "Something went wrong" on screen). */
function readBody(req, cb) {
  var te = String(req.headers["transfer-encoding"] || "").toLowerCase();
  var chunks = [], total = 0;
  if (te.indexOf("chunked") < 0) {
    var n = parseInt(req.headers["content-length"] || "0", 10) || 0;
    if (!n) return cb(Buffer.alloc(0));
  }
  req.on("data", function (c) { total += c.length; chunks.push(c); });
  req.on("end", function () { cb(Buffer.concat(chunks, total)); });
  req.on("error", function () { cb(Buffer.alloc(0)); });
}

/* Upstream headers (rawHeaders) -> [[k, v], …] for the client.
   Dropped: CSP, XFO, COOP/COEP/CORP, encoding/length/transfer, Location
   (re-added below, rewritten to the proxy). */
function filtersIn(raw, base, loc) {
  var out = [];
  for (var i = 0; i + 1 < raw.length; i += 2) {
    var k = raw[i], v = raw[i + 1], kl = k.toLowerCase();
    if (kl === "set-cookie") { out.push(["Set-Cookie", R.setCookieDown(v)]); continue; }
    if (HOP_IN.indexOf(kl) >= 0) continue;
    out.push([k, v]);
  }
  if (loc) out.push(["Location", String(loc).split("https://" + UPSTREAM).join(base)]);
  return out;
}

function relay(req, res, method, path, query, body) {
  var base = "http://" + (req.headers.host || ("127.0.0.1:" + PORT));
  var upHost, upHttps, target;

  if (req.url.indexOf("/cors-bypass/") === 0) {
    var u2 = urlmod.parse(req.url.slice("/cors-bypass/".length));
    upHost = u2.host;
    target = R.unversion(u2.pathname || "/") + (u2.search || "");
    upHttps = (u2.protocol || "https:") === "https:";
  } else {
    upHost = UPSTREAM;
    upHttps = true;
    target = R.unversion(path) + (query ? "?" + query : "");
  }
  if (!upHost) return json(res, 400, { error: "missing host" });

  // Ad network: answer 204 without relaying; the player copes without it.
  if (R.isAdHost(upHost)) return sendBytes(res, 204, Buffer.alloc(0), "text/plain");

  var hdrs = {};
  for (var k in req.headers) {
    if (!Object.prototype.hasOwnProperty.call(req.headers, k)) continue;
    var kl = k.toLowerCase();
    if (HOP_OUT.indexOf(kl) >= 0) continue;
    if (kl.indexOf("sec-ch-ua") === 0) continue;
    hdrs[k] = req.headers[k];
  }
  hdrs["Host"] = upHost;
  hdrs["Accept-Encoding"] = "identity";
  /* the TV's own User-Agent (a Tizen SMART-TV one) is kept: relayed as the
     WebView sent it; R.UA only when the request carries none. */
  hdrs["User-Agent"] = req.headers["user-agent"] || R.UA;
  hdrs["Origin"] = "https://" + UPSTREAM;
  var ref = req.headers.referer;
  hdrs["Referer"] = ref ? String(ref).split(base).join("https://" + UPSTREAM)
                        : "https://" + UPSTREAM + "/tv";
  if (req.headers.cookie) hdrs["Cookie"] = R.cookieUp(req.headers.cookie);
  if (body && body.length) hdrs["Content-Length"] = body.length;

  var attempt = 0;
  function go() {
    // rejectUnauthorized:false — the TV has no usable CA bundle for Google's
    // roots, and the proxy only talks to youtube.com / googlevideo.com.
    var up = (upHttps ? https : http).request({
      host: upHost, path: target, method: method, headers: hdrs,
      timeout: TIMEOUT, rejectUnauthorized: false
    });
    up.on("error", function (e) {
      if (attempt++ < 1 && method !== "POST") return go();     // one retry
      var msg = String((e && e.message) || e);
      errEv("proxy-error", { host: upHost, path: String(target).slice(0, 120), m: msg });
      if (res.headersSent) { try { res.end(); } catch (x) {} return; }
      json(res, 502, { error: "upstream", detail: msg });
    });
    up.on("timeout", function () { up.destroy(new Error("timeout")); });
    if (body && body.length) up.write(body);
    up.end();
    up.on("response", function (r) {
      onUpstream(res, method, r, up, base, upHost, target, path);
    });
  }
  go();
}


function onUpstream(res, method, r, up, base, upHost, target, path) {
  var status = r.statusCode;
  var ctype = r.headers["content-type"] || "application/octet-stream";
  var loc = r.headers["location"];
  var rte = String(r.headers["transfer-encoding"] || "").toLowerCase();
  var rcl = r.headers["content-length"];
  var out = filtersIn(r.rawHeaders, base, loc);

  /* the service's detector: an upstream refusal (YouTube 403/429 on a
     googlevideo URL is the classic cause of a video that never starts).
     A 404 on redirector.googlevideo.com/initplayback is expected noise: the
     redirector URL is per session and the player retries it by itself. */
  var benign = status === 404 && /redirector\.googlevideo\.com/.test(upHost || "") &&
               /\/initplayback/.test(String(target) || "");
  if (status >= 400 && !benign) {
    errEv(status >= 500 ? "proxy-5xx" : "proxy-4xx", {
      sev: status >= 500 ? "error" : "warn",
      host: upHost, status: status, path: String(target).slice(0, 120)
    });
  }

  // Video streaming (initplayback / videoplayback / UMP): relay as it comes,
  // never buffer it — buffering a partly-downloaded stream caused 502s.
  if (upHost.indexOf("googlevideo") >= 0 && method !== "HEAD") {
    var chunked = rte.indexOf("chunked") >= 0 || rcl === undefined;
    var h = headersObj(out);
    h["Content-Type"] = ctype;
    if (chunked) { h["Transfer-Encoding"] = "chunked"; delete h["Content-Length"]; }
    else h["Content-Length"] = rcl;
    res.writeHead(status, h);
    r.on("data", function (c) {
      try { res.write(c); } catch (e) { try { up.destroy(); } catch (x) {} }
    });
    r.on("end", function () { try { res.end(); } catch (e) {} });
    r.on("error", function (e) {
      errEv("proxy-stream-cut", { host: upHost, path: String(target).slice(0, 120), m: String((e && e.message) || e).slice(0, 80) });
      try { res.end(); } catch (x) {}
    });
    return;
  }

  var chunks = [], len = 0, done = false;
  r.on("data", function (c) { len += c.length; chunks.push(c); });
  r.on("error", finish);
  r.on("end", finish);
  function finish() {
    if (done) return;
    done = true;
    var data = Buffer.concat(chunks, len);
    try { up.destroy(); } catch (e) {}
    handleBuffered(res, method, status, ctype, out, data, base, path);
  }
}

/* Buffered response: HTML -> inject scripts, JSON -> ad filter,
   JS/CSS -> URL rewriting. */
function handleBuffered(res, method, status, ctype, out, data, base, path) {
  if (ctype.indexOf("text/html") >= 0) {
    data = Buffer.from(injectIntoHtml(data.toString("utf8"), base), "utf8");
    ctype = "text/html; charset=utf-8";
  } else if ((ctype.indexOf("javascript") >= 0 || ctype.indexOf("json") >= 0 ||
              ctype.indexOf("text/css") >= 0) && data.length) {
    var t = data.toString("utf8");
    if (ctype.indexOf("json") >= 0) t = R.stripAdsJson(t);
    t = R.rewriteText(t, base);
    data = Buffer.from(t, "utf8");
    if (ctype.indexOf("javascript") >= 0) {
      // Rewritten JS must not be cached: a rule change has to take effect at
      // once (YouTube serves its bundles with a one-year max-age).
      var keep = [];
      for (var i = 0; i < out.length; i++) {
        var kl = out[i][0].toLowerCase();
        if (kl === "cache-control" || kl === "etag" || kl === "last-modified" ||
            kl === "expires" || kl === "age") continue;
        keep.push(out[i]);
      }
      out = keep;
      out.push(["Cache-Control", "no-store"]);
    }
  }
  var h = headersObj(out);
  h["Content-Type"] = ctype;
  h["Content-Length"] = data.length;
  res.writeHead(status, h);
  if (method === "HEAD") res.end(); else res.end(data);
}

function headersObj(pairs) {
  var o = {};
  for (var i = 0; i < pairs.length; i++) {
    var k = pairs[i][0], v = pairs[i][1];
    if (o[k] === undefined) o[k] = v;
    else if (Array.isArray(o[k])) o[k].push(v);
    else o[k] = [o[k], v];
  }
  return o;
}


/* ---- dev channel (log ring, error journal, WebSocket pilot) ------------- *
 * The dev channel lives in ./dev.js, a local file that is NOT in the
 * repository: it holds the log ring (/__log), the error journal (/__errlog,
 * errlog.json) and the WebSocket pilot (/__ws). When the file is absent — the
 * published app — every hook below is a no-op and those routes do not exist. */
var DEV = null;
try { DEV = require("./dev.js")({ DIR: DIR, json: json, readBody: readBody }); } catch (e) {}
function logPush(e) { if (DEV && DEV.log) DEV.log(e); }
function errEv(kind, o) {
  var e = { ev: "err", src: "svc", sev: "error", kind: kind };
  if (o) for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) e[k] = o[k];
  logPush(e);
  return e;
}

/* ---- routing ------------------------------------------------------------- */
function handle(req, res) {
  var method = req.method || "GET";
  var u = urlmod.parse(req.url || "/");
  var path = u.pathname || "/";
  var query = (u.search || "").replace(/^\?/, "");

  if (path === "/__ping") {
    return json(res, 200, { ok: true, node: process.version });
  }
  /* the dev channel's HTTP side: /__log (ring) and /__errlog (error journal) */
  if (DEV && (path === "/__log" || path === "/__errlog")) {
    return DEV.http(req, res, method, path, query);
  }
  if (path === "/__dev.js") {
    /* the page-side dev script (probes, log, pilot) — a local file, absent from
       the repository: an empty script when it is not there */
    try { return sendScript(res, fs.readFileSync(pathmod.join(DIR, "dev-userscript.js"), "utf8")); }
    catch (e) { return sendScript(res, ""); }
  }
  if (path === "/__inject.js") {
    try { return sendScript(res, fs.readFileSync(pathmod.join(DIR, "userscript.js"), "utf8")); }
    catch (e) { return sendBytes(res, 404, Buffer.alloc(0), "text/plain"); }
  }
  if (path === "/__vector.js") {
    try { return sendScript(res, B.vectorJs()); }
    catch (e) { return sendBytes(res, 404, Buffer.alloc(0), "text/plain"); }
  }

  if (method === "POST" || method === "PUT" || method === "PATCH") {
    return readBody(req, function (body) { relay(req, res, method, path, query, body); });
  }
  relay(req, res, method, path, query, Buffer.alloc(0));
}

/* ---- server -------------------------------------------------------------- */
var server = http.createServer(handle);
server.on("error", function (e) {
  console.log("[otube] listen error " + ((e && e.message) || e));
  logPush({ src: "svc", ev: "listen-error", m: String((e && e.message) || e) });
  errEv("svc-error", { m: "listen " + String((e && e.message) || e).slice(0, 100) });
});
if (DEV) DEV.attach(server);           // WebSocket pilot (/__ws), dev only

if (DEV) DEV.load();                   // the error journal of the previous run (dev only)
var BIND = DEV ? "0.0.0.0" : HOST;
server.listen(PORT, BIND, function () {
  console.log("[otube] proxy http://" + BIND + ":" + PORT + " node " + process.version);
  logPush({ src: "svc", ev: "start", host: BIND, port: PORT, node: process.version });
});

// Tizen web service contract (as TizenTube does: "avoid issues on newer
// versions"). The service starts on its own; these hooks are no-ops.
module.exports = {
  onStart: function () {},
  onRequest: function () {},
  onStop: function () {}
};

