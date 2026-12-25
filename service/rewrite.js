// service/rewrite.js — URL rewriting and ad filtering rules for the local proxy.
"use strict";

var UPSTREAM = "www.youtube.com";

// Fallback Samsung Tizen TV user agent: the proxy relays the TV's own
// User-Agent (service/index.js) and only uses this one when a request carries
// none. youtube.com/tv redirects a desktop UA to the regular youtube.com page.
// Checked against youtube.com/tv: Tizen 6.0 and 10.1 get the same page, the
// same client version and the same experiment flags — the version only changes
// the `osVersion` YouTube echoes.
var UA = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 10.1) AppleWebKit/537.36 " +
         "(KHTML, like Gecko) 130.0.6723.116/10.1 TV Safari/537.36";

// Rewrite rules version: prefixes static bundles (`/s/<v>/…`). YouTube serves
// the player with a one-year max-age, so changing a rule would not invalidate
// the cached entry — bump this version whenever a rule changes.
var REWRITE_V = "h3";

/* ---- cookies: relayed as they are (the client keeps its own jar) --------- */
// Cookies cannot be set for "localhost" with the Secure / __Host- prefixes,
// and the TV WebView refuses them as well: they go through under a local name
// and are restored on the way out.
function cookieUp(v) {
  return v.split("__LocalSecure-").join("__Secure-")
          .split("__LocalHost-").join("__Host-");
}

function setCookieDown(v) {
  v = v.replace(/^__Secure-/i, "__LocalSecure-");
  v = v.replace(/^__Host-/i, "__LocalHost-");
  v = v.replace(/;?\s*Domain=[^;]+/i, "");     // host-only on the proxy origin
  v = v.replace(/;\s*Secure\b/i, "");          // plain http://127.0.0.1
  v = v.replace(/;\s*SameSite=None\b/i, "");
  return v;
}


/* ---- URL rewriting ------------------------------------------------------- */
// Auxiliary hosts (fonts, images, telemetry) pulled to the proxy origin.
var HOSTS = ["www.gstatic.com", "yt3.ggpht.com", "yt3.googleusercontent.com",
             "clients1.google.com", "s.youtube.com", "jnn-pa.googleapis.com",
             "i.ytimg.com", "googleads.g.doubleclick.net"];

// googlevideo URLs are rewritten in three shapes: plain URL, "//host and the
// JSON-escaped form https:\/\/host. The lookbehind keeps an already rewritten
// URL (…/cors-bypass/https://…) from being wrapped twice.
var GV_RE = /(?<!\/cors-bypass\/)https:\/\/([a-z0-9][a-z0-9.\-]*\.googlevideo\.com)/g;
var WWW_YT_RE = /https?:\/\/www\.youtube\.com/g;
var SUB_YT_RE = /(?<!\/cors-bypass\/)https?:\/\/([a-z0-9][a-z0-9.\-]*\.youtube\.com)/g;
var GV_SLASH_RE = /"\/\/([a-z0-9][a-z0-9.\-]*\.googlevideo\.com)/g;
var GV_ESC_RE = /https:\\\/\\\/([a-z0-9][a-z0-9.\-]*\.googlevideo\.com)/g;

function rewriteText(text, base) {
  var host = base.split("//")[1];
  var p = base + "/cors-bypass/";
  var i, h;

  // 1) auxiliary hosts: same origin
  for (i = 0; i < HOSTS.length; i++) {
    h = HOSTS[i];
    text = text.split("https://" + h).join(p + "https://" + h);
    text = text.split("http://" + h).join(p + "https://" + h);
    text = text.split('"//' + h).join('"' + p + "https://" + h);
    // CSS: url(//www.gstatic.com/…) without quotes — otherwise it is loaded
    // straight from the host (outside the proxy) and blocked by CORS (fonts).
    text = text.split("(//" + h).join("(" + p + "https://" + h);
  }

  // 2) the BARE host `redirector.googlevideo.com` is deliberately NOT rewritten
  //    in the text: the player builds "https://" + b + baseUrl, which would
  //    produce https://http://127.0.0.1:8790/… and break the hot config.
  //    URL forms are covered by rule 4, and at runtime by the userscript.

  // 3) youtube.com -> proxy origin; any other subdomain -> cors-bypass
  text = text.replace(WWW_YT_RE, base);
  text = text.replace(SUB_YT_RE, function (m, g1) { return p + "https://" + g1; });

  // 4) googlevideo: URL, "//host, and JSON-escaped https:\/\/host
  text = text.replace(GV_RE, function (m, g1) { return p + "https://" + g1; });
  text = text.replace(GV_SLASH_RE, function (m, g1) { return '"' + p + "https://" + g1; });
  var escBase = base.split("/").join("\\/").split(":").join("\\:");
  text = text.replace(GV_ESC_RE, function (m, g1) {
    return escBase + "\\/cors-bypass\\/https:\\/\\/" + g1;
  });

  // 5) the player hardcodes its scheme
  text = text.split('this.scheme="https"').join('this.scheme="http"');

  // 6) list of "safe" origins (cookies / internal messages)
  text = text.split('Set(["www.youtube.com","accounts.google.com"]);')
             .join('Set(["www.youtube.com","accounts.google.com","' + host + '"]);');

  // 7) the URL handed to YouTube (history) must not mention the proxy
  text = text.split("=window.location.href;")
             .join('=window.location.href.replace("' + base + '","https://www.youtube.com");');

  // 8) versioned static bundles: /s/player/… and /s/_/… -> /s/h3/…
  //    (the prefix is stripped again before relaying, see unversion()).
  //    Plain and JSON-escaped (\…\/s\/…) forms; no double prefix since the
  //    already-versioned form no longer contains /s/player/.
  var segs = ["player/", "_/"];
  for (i = 0; i < segs.length; i++) {
    var seg = segs[i];
    text = text.split("/s/" + seg).join("/s/" + REWRITE_V + "/" + seg);
    var esc = seg.split("/").join("\\/");
    text = text.split("\\/s\\/" + esc).join("\\/s\\/" + REWRITE_V + "\\/" + esc);
  }
  return text;
}

/* Strips the /s/<v>/ version prefix before relaying upstream. */
function unversion(path) {
  var pre = "/s/" + REWRITE_V + "/";
  return path.indexOf(pre) === 0 ? "/s/" + path.slice(pre.length) : path;
}

/* ---- ad filtering: ad networks -> 204, ad keys stripped from JSON -------- */
var AD_HOSTS = ["googlesyndication.com", "doubleclick.net", "googleadservices.com",
                "2mdn.net", "googletagservices.com"];

function isAdHost(host) {
  var h = String(host || "").split(":")[0].toLowerCase();
  for (var i = 0; i < AD_HOSTS.length; i++) {
    var d = AD_HOSTS[i];
    if (h === d || h.slice(-(d.length + 1)) === "." + d) return true;
  }
  return false;
}

// Ad keys removed from JSON responses (dropping just the ad placements is
// enough for the YouTube TV player; the rest are belt and braces).
var AD_KEYS = ["adPlacements", "adSlots", "playerAds", "adParams",
               "adBreakHeartbeatParams", "paidContentOverlay"];

function isReelAd(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  var k = ["command", "onTap"];
  for (var i = 0; i < k.length; i++) {
    var sub = item[k[i]];
    if (sub && typeof sub === "object" && sub.reelWatchEndpoint &&
        typeof sub.reelWatchEndpoint === "object") {
      item = sub;
      break;
    }
  }
  var rw = item && item.reelWatchEndpoint;
  return !!(rw && typeof rw === "object" && rw.adClientParams &&
            typeof rw.adClientParams === "object" && rw.adClientParams.isAd);
}

var DROP = { drop: true };

function adFilter(node) {
  var i, k, y;
  if (Array.isArray(node)) {
    var out = [];
    for (i = 0; i < node.length; i++) {
      if (isReelAd(node[i])) continue;
      y = adFilter(node[i]);
      if (y !== DROP) out.push(y);
    }
    return out;
  }
  if (node && typeof node === "object") {
    if (node.adSlotRenderer !== undefined) return DROP;      // ad block in a feed
    var rw = node.reelWatchEndpoint;
    if (rw && typeof rw === "object" && rw.adClientParams &&
        typeof rw.adClientParams === "object" && rw.adClientParams.isAd) return DROP;
    for (i = 0; i < AD_KEYS.length; i++) {
      k = AD_KEYS[i];
      if (Object.prototype.hasOwnProperty.call(node, k)) {
        if (k === "playerAds") node[k] = false;
        else if (k === "paidContentOverlay") node[k] = null;
        else node[k] = [];
      }
    }
    var keys = Object.keys(node);
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      y = adFilter(node[k]);
      if (y === DROP) delete node[k];
      else node[k] = y;
    }
    return node;
  }
  return node;
}

function stripAdsJson(text) {
  var t = text.replace(/^\s+/, "");
  if (t.charAt(0) !== "{") return text;
  var obj;
  try { obj = JSON.parse(text); } catch (e) { return text; }
  try { obj = adFilter(obj); } catch (e2) { return text; }
  return JSON.stringify(obj);
}

module.exports = {
  UPSTREAM: UPSTREAM, UA: UA, REWRITE_V: REWRITE_V,
  cookieUp: cookieUp, setCookieDown: setCookieDown,
  rewriteText: rewriteText, unversion: unversion,
  isAdHost: isAdHost, stripAdsJson: stripAdsJson
};

