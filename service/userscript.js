(function () {
  if (window.__yttv) return;
  window.__yttv = true;
  /* Dev channel: the probes, the log (/__log) and the remote pilot (WebSocket)
     live in dev-userscript.js, served as /__dev.js — a local file, not in the
     repository. Absent: the hooks below do nothing. */
  function dv(fn, a, b, c) {
    try { if (window.__otubeDev && window.__otubeDev[fn]) return window.__otubeDev[fn](a, b, c); } catch (e) {}
    return null;
  }
  function post(o) { dv("post", o); }
  function errm(kind, sev, o) { return dv("errm", kind, sev, o); }
  post({ ev: "hello", href: location.href, ua: navigator.userAgent });

  // 0quater) hide YouTube's debug watermark (« NO DEBUG ACCESS DOMAIN=… »),
  //   shown when the page is not served by youtube.com: <yt-debug-watermark>.
  (function () {
    try {
      var st = document.createElement("style");
      st.textContent = "yt-debug-watermark{display:none !important}";
      (document.head || document.documentElement).appendChild(st);
    } catch (e) {}
  })();

  // 0bis) persistent performance cap: the leanback player stores
  //   « yt-player-performance-cap » (and « -active-set ») in localStorage
  //   (30 days) when it judged playback was not smooth -> the quality stays
  //   stuck (720p) even on a fast link. Remove both and report it.
  try {
    var pcap = localStorage.getItem("yt-player-performance-cap");
    var pset = localStorage.getItem("yt-player-performance-cap-active-set");
    if (pcap || pset) {
      localStorage.removeItem("yt-player-performance-cap");
      localStorage.removeItem("yt-player-performance-cap-active-set");
      post({ ev: "cap", removed: String(pcap || "").slice(0, 160) + " | " + String(pset || "").slice(0, 80) });
    }
  } catch (e) {}

  // 0ter) retained quality: « yt-player-quality » acts as a CAP for the player
  //   (missing -> 720p by default, and it never climbs back). Write the highest
  //   resolution that fits the client screen (2160/1440/1080/720).
  try {
    var sc2 = window.screen, dp2 = window.devicePixelRatio || 1;
    var CW = Math.round(((sc2 && sc2.width) || 0) * dp2);
    var CH = Math.round(((sc2 && sc2.height) || 0) * dp2);
    var LAD = [[3840, 2160], [2560, 1440], [1920, 1080], [1280, 720]], q = 0;
    for (var i = 0; i < LAD.length; i++) {
      if (LAD[i][0] <= CW && LAD[i][1] <= CH) { q = LAD[i][1]; break; }
    }
    if (q) {
      var cur = 0;
      try { cur = Number(JSON.parse(JSON.parse(localStorage.getItem("yt-player-quality")).data).quality) || 0; } catch (e2) {}
      if (cur < q) {
        localStorage.setItem("yt-player-quality", JSON.stringify({
          data: JSON.stringify({ quality: q, previousQuality: cur || q }),
          creation: Date.now(), expiration: Date.now() + 30 * 864e5
        }));
        post({ ev: "cap", removed: "quality " + cur + " -> " + q + " | " });
      }
    }
  } catch (e) {}

  // 0) The TV's own user agent is kept (no spoof: it is the Tizen SMART-TV one
  //    of the panel). Only the REAL screen in physical pixels is announced: the
  //    leanback player compares formats against window.screen (CSS pixels), so
  //    a small window would cap the quality. Announce screen x
  //    devicePixelRatio (the actual panel); devicePixelRatio stays the client's.
  (function () {
    try {
      var sc = window.screen, dp = window.devicePixelRatio || 1;
      if (sc && dp > 1) {
        var SW = Math.round(sc.width * dp), SH = Math.round(sc.height * dp);
        ["width", "height", "availWidth", "availHeight"].forEach(function (n) {
          var proto = window.Screen && Screen.prototype;
          if (!proto) return;
          var d = Object.getOwnPropertyDescriptor(proto, n);
          if (!d || d.configurable !== false) {
            Object.defineProperty(proto, n, {
              get: function () { return n.indexOf("idth") >= 0 ? SW : SH; },
              configurable: true
            });
          }
        });
      }
    } catch (e) {}
  })();

  // 0a) ad blocking: the player reads its responses with JSON.parse -> empty
  //     adPlacements / playerAds / adSlots, and force isInlinePlaybackNoAd
  //     through JSON.stringify (no inline ads).
  (function () {
    var OP = JSON.parse;
    JSON.parse = function () {
      var r = OP.apply(this, arguments);
      try {
        if (r && typeof r === "object") {
          if (r.adPlacements) r.adPlacements = [];
          if (r.playerAds) r.playerAds = false;
          if (r.adSlots) r.adSlots = [];
          if (r.paidContentOverlay) r.paidContentOverlay = null;
          if (r.adParams) r.adParams = [];
        }
      } catch (e) {}
      return r;
    };
    var OS = JSON.stringify;
    JSON.stringify = function (v, rep, sp) {
      try {
        var pc = v && v.playbackContext && v.playbackContext.contentPlaybackContext;
        if (pc && !pc.isInlinePlaybackNoAd) pc.isInlinePlaybackNoAd = true;
      } catch (e) {}
      return OS.call(this, v, rep, sp);
    };
    // YouTube keeps copies of parsed JSON (window._yttv[*].JSON)
    var n = 0;
    var iv = setInterval(function () {
      try {
        if (window._yttv) {
          for (var k in window._yttv) {
            var m = window._yttv[k];
            if (m && m.JSON && m.JSON.parse) {
              m.JSON.parse = JSON.parse;
              m.JSON.stringify = JSON.stringify;
            }
          }
        }
      } catch (e) {}
      if (++n > 40) clearInterval(iv);
    }, 500);
  })();

  // 0) any YouTube/Google host requested at runtime
  //    (redirector.googlevideo.com/initplayback, videoplayback SABR, gstatic…)
  //    goes through the local relay -> the page stays single-origin, no CORS.
  var PROXY = location.origin + "/cors-bypass/";
  function fix(u) {
    if (typeof u !== "string" || !u) return u;
    var raw = u;
    try {
      if (raw.indexOf("//") === 0) raw = "https:" + raw;
      var url = new URL(raw, location.origin);
      var h = url.hostname;
      if (h === "youtube.com" || h === "www.youtube.com") {
        url.protocol = location.protocol;
        url.host = location.host;
        return url.toString();
      }
      if (/(^|\.)(googlevideo|youtube|gstatic|googleapis|ggpht|googleusercontent)\.com$/.test(h) ||
          /(^|\.)google\.com$/.test(h) ||
          /(^|\.)(ytimg\.com|doubleclick\.net)$/.test(h)) {
        if (u.indexOf(PROXY) === 0) return u;
        return PROXY + url.toString();
      }
    } catch (e) {}
    return u;
  }
  var XO = window.XMLHttpRequest && XMLHttpRequest.prototype.open;
  if (XO) {
    XMLHttpRequest.prototype.open = function (m, u) {
      var nu = fix(String(u));
      if (nu === String(u)) return XO.apply(this, arguments);
      return XO.call(this, m, nu, true);   // comme TizenTube : async force
    };
  }
  var OF0 = window.fetch;
  if (OF0) {
    window.fetch = function (input, init) {
      try {
        if (typeof input === "string") {
          var ns = fix(input);
          return ns === input
            ? OF0.apply(this, arguments)
            : (arguments.length > 1 ? OF0.call(this, ns, init) : OF0.call(this, ns));
        }
        if (input instanceof URL) {
          var nus = fix(input.toString());
          return nus === input.toString()
            ? OF0.apply(this, arguments)
            : OF0.call(this, new URL(nus), init);
        }
        if (input instanceof Request) {
          var nu = fix(input.url);
          if (nu === input.url) return OF0.apply(this, arguments);
          // explicit copy: the Request object itself is not reused
          var o = { method: input.method, headers: new Headers(input.headers),
                    mode: input.mode, credentials: input.credentials,
                    cache: input.cache, redirect: input.redirect,
                    referrer: input.referrer, integrity: input.integrity };
          // Chromium 85 (Tizen WebView): `Request.body` always returns null
          // (no stream getter) -> do not rely on it. For a method with a body,
          // clone and read arrayBuffer() (0 bytes = no body).
          var mk = String(input.method || "GET").toUpperCase();
          if ((mk === "POST" || mk === "PUT" || mk === "PATCH") && !input.bodyUsed) {
            return input.clone().arrayBuffer().then(function (buf) {
              if (buf && buf.byteLength) o.body = buf;
              return OF0.call(window, nu, o);
            }, function () { return OF0.call(window, nu, o); });
          }
          return OF0.call(window, nu, o);
        }
      } catch (e) {}
      return OF0.apply(this, arguments);
    };
  }

  if (navigator.sendBeacon) {
    var OSB = navigator.sendBeacon;
    navigator.sendBeacon = function (u, d) {
      return OSB.apply(this, [fix(String(u)), d]);
    };
  }
  // Telemetry leaves through img.src / script.src assignments as well
  // (ptracking, pagead/1p-user-list…), so those setters are patched too.
  try {
    var imgD = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (imgD && imgD.set) {
      Object.defineProperty(HTMLImageElement.prototype, "src", {
        set: function (v) {
          var nv = fix(String(v));
          imgD.set.call(this, nv);
        },
        get: imgD.get, configurable: true
      });
    }
  } catch (e) {}
  try {
    var scD = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, "src");
    if (scD && scD.set) {
      Object.defineProperty(HTMLScriptElement.prototype, "src", {
        set: function (v) {
          var nv = fix(String(v));
          scD.set.call(this, nv);
        },
        get: scD.get, configurable: true
      });
    }
  } catch (e) {}

  // 1) player response (the manifest: formats, itags, sizes)
  var of = window.fetch;
  if (of) {
    window.fetch = function (input, init) {
      var url = (input && input.url) || String(input);
      var p = of.apply(this, arguments);
      if (/\/youtubei\/v1\/(player|next|browse)/.test(url)) {
        p.then(function (res) {
          try {
            res.clone().text().then(function (txt) {
              var j = null; try { j = JSON.parse(txt); } catch (e) {}
              if (/\/player/.test(url) && j) {
                var sd = j.streamingData || {};
                var af = (sd.adaptiveFormats || []).map(function (f) {
                  return { itag: f.itag, mime: f.mimeType, br: f.bitrate,
                           w: f.width || 0, h: f.height || 0, fpi: f.fps || 0,
                           cid: f.contentLength || 0 };
                });
                post({ ev: "player", vid: j.videoDetails && j.videoDetails.videoId,
                       title: j.videoDetails && j.videoDetails.title, fmts: af });
              }
            });
          } catch (e) {}
        }, function () {});
      }
      return p;
    };
  }

  // 2) MSE: init + segments actually pushed by the player
  if (window.MediaSource && window.SourceBuffer) {
    var osb = window.MediaSource.prototype.addSourceBuffer;
    window.MediaSource.prototype.addSourceBuffer = function (mime) {
      var sb;
      try { sb = osb.apply(this, arguments); }
      catch (e2) {
        errm("sb-throw", "error", { m: "addSourceBuffer " + String((e2 && e2.message) || e2).slice(0, 80), mime: String(mime).slice(0, 60) });
        throw e2;
      }
      try { post({ ev: "sb", mime: mime }); } catch (e) {}
      sb.__yttv = { mime: mime, n: 0, bytes: 0 };
      return sb;
    };
    var oap = window.SourceBuffer.prototype.appendBuffer;
    window.SourceBuffer.prototype.appendBuffer = function (buf) {
      try {
        var st = this.__yttv;
        if (st) {
          var u8 = buf instanceof ArrayBuffer ? new Uint8Array(buf)
                   : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
          st.n++; st.bytes += u8.length;
          if (st.n <= 3 || (st.n % 50) === 0) {
            var t4 = String.fromCharCode(u8[4], u8[5], u8[6], u8[7]);
            post({ ev: "seg", mime: st.mime, n: st.n, bytes: u8.length,
                   total: st.bytes, box: t4 });
          }
        }
      } catch (e) {}
      try { return oap.apply(this, arguments); }
      catch (e2) {
        errm("sb-throw", "error", { m: "appendBuffer " + String((e2 && e2.message) || e2).slice(0, 80),
                                    state: this && this.updating ? "updating" : "idle" });
        throw e2;
      }
    };
  }

  // 5) forced quality: pin setPlaybackQualityRange(q, q) to the best quality
  //    available that fits the screen panel. This makes the outcome
  //    deterministic (the ABR no longer drops back and the retained quality
  //    cap stops mattering).
  (function () {
    // The panel is re-read on EVERY tick: the EMSS facade (injected AFTER this
    // script) sets screen to 3840x2160, so a target computed at load time would
    // be 1080 on a 1920x1080 TV.
    function ladTarget() {
      try {
        var sc = window.screen, dp = window.devicePixelRatio || 1;
        var CW = Math.round((sc.width || 0) * dp), CH = Math.round((sc.height || 0) * dp);
        var LAD = [[3840, 2160], [2560, 1440], [1920, 1080], [1280, 720]];
        for (var i = 0; i < LAD.length; i++) {
          if (LAD[i][0] <= CW && LAD[i][1] <= CH) return LAD[i][1];
        }
      } catch (e) {}
      return 0;
    }
    /* FORCE EARLY: pinning the quality only once the video had started
     * (paused / currentTime >= 1) made YouTube create a NEW MediaSource a
     * second in (same codec, same resolution): the visible "starts twice"
     * with a short «Loading» in between. So the range is set as soon as the
     * player AND its quality list exist — before the first MediaSource is
     * built. When the list does not reach the panel ceiling yet (it moves to
     * 2160p once the 3840x2160 viewport is taken into account), we wait up to
     * waitMs before pinning a lower height, to avoid pinning low then pinning
     * again. Re-armed on (video, height). */
    var done = "", wVid = "", wAt = 0, waitMs = 1200;
    function tryForce() {
      try {
        var target = ladTarget();
        if (!target) return;
        var p = document.querySelector(".html5-video-player");
        var v = document.querySelector("video");
        if (!p || !v) return;
        if (!p.getAvailableQualityData || !p.setPlaybackQualityRange) return;
        var vid = "";
        try { vid = (p.getVideoData && (p.getVideoData() || {}).video_id) || location.hash; } catch (e1) {}
        if (!vid) return;
        var list = p.getAvailableQualityData() || [];
        var best = null;
        for (var j = 0; j < list.length; j++) {
          var h = parseInt(list[j].qualityLabel, 10) || 0;
          if (h > 0 && h <= target && (!best || h > best.h)) best = { h: h, q: list[j].quality };
        }
        if (!best) return;
        if (vid !== wVid) { wVid = vid; wAt = 0; }
        if (best.h < target) {
          if (!wAt) wAt = Date.now();
          if (Date.now() - wAt < waitMs) return;
        }
        var key2 = vid + "|" + best.h;
        if (key2 === done) return;
        p.setPlaybackQualityRange(best.q, best.q);
        done = key2;
        post({ ev: "forced", q: best.h, ct: Math.round((v.currentTime || 0) * 10) / 10,
               tgt: target, at: v.currentTime > 0 ? "play" : "start" });
      } catch (e2) {}
    }
    tryForce();
    setInterval(tryForce, 250);
  })();

  // 6) remote: two quick Back presses (Tizen 10009 / 27, < 800 ms) open the
  //    "Quit OTube?" dialog. The page IS the window now (no shell to host
  //    it): the dialog is drawn here, in the 3840x2160 CSS space of the zoomed
  //    <html> (hence the doubled sizes). Left/Right pick, OK answers, Back =
  //    stay.
  (function () {
    var lastBack = 0, dlg = null, ans = "stay";
    function exitApp() {
      try { tizen.application.getCurrentApplication().exit(); return; } catch (e) {}
      try { window.close(); } catch (e) {}
    }
    function build() {
      if (dlg) return dlg;
      var host = document.body || document.documentElement;
      var st = document.createElement("style");
      st.textContent =
        "#yttv-dlg{position:fixed;left:0;top:0;width:100%;height:100%;" +
        "background:rgba(0,0,0,.72);display:none;align-items:center;" +
        "justify-content:center;z-index:2147483647}" +
        "#yttv-dlg.open{display:flex}" +
        "#yttv-dlg .box{background:#1f1f1f;border-radius:56px;padding:112px 144px;max-width:60%}" +
        "#yttv-dlg h2{font-size:88px;margin:0 0 32px;font-weight:700;color:#e8eaed}" +
        "#yttv-dlg p{font-size:56px;margin:0 0 80px;color:#9aa0a6}" +
        "#yttv-dlg .row{display:flex;gap:64px}" +
        "#yttv-dlg button{font-size:60px;padding:36px 96px;border-radius:999px;" +
        "border:6px solid #5f6368;background:#1f1f1f;color:#e8eaed}" +
        "#yttv-dlg button.focus{background:#e8eaed;color:#0f0f0f;border-color:#e8eaed}";
      dlg = document.createElement("div");
      dlg.id = "yttv-dlg";
      dlg.innerHTML = '<div class="box"><h2>Quit OTube?</h2>' +
        '<p>Two quick Back presses — return to the TV home screen?</p>' +
        '<div class="row"><button data-ans="stay" class="focus">Stay</button>' +
        '<button data-ans="quit">Quit</button></div></div>';
      host.appendChild(st);
      host.appendChild(dlg);
      return dlg;
    }
    function render() {
      var bs = dlg.querySelectorAll("button");
      for (var i = 0; i < bs.length; i++)
        bs[i].className = bs[i].getAttribute("data-ans") === ans ? "focus" : "";
    }
    function open() {
      build();
      ans = "stay";
      dlg.classList.add("open");
      render();
      post({ ev: "exit-ask" });
    }
    function close() { if (dlg) dlg.classList.remove("open"); }
    function key(c) {
      if (c === 37 || c === 39) { ans = ans === "stay" ? "quit" : "stay"; render(); return; }
      if (c === 13 || c === 415 || c === 20) { if (ans === "quit") exitApp(); else close(); return; }
      if (c === 10009 || c === 27) close();
    }
    window.addEventListener("keydown", function (e) {
      var c = e.keyCode || e.which;
      if (dlg && dlg.classList.contains("open")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        key(c);
        return;
      }
      if (c !== 10009 && c !== 27) return;
      var now = Date.now();
      // One Tizen Back press emits keydown 10009 THEN keydown 27 (the page
      // translates it): under 150 ms it is the same press, not counted twice.
      if (now - lastBack < 150) return;
      if (now - lastBack < 800) {
        lastBack = 0;
        e.preventDefault();
        e.stopImmediatePropagation();
        open();
        return;
      }
      lastBack = now;
    }, true);
  })();

})();
