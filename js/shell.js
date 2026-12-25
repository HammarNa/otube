// otube/js/shell.js — launcher of the standalone "OTube" WGT.
//
// It serves no YouTube page itself: the local proxy (service/index.js,
// 127.0.0.1:8792) does, and the window is handed over to it
// (location.replace, same model as OTube Ads: no iframe). The page then IS the
// app window; the 4K viewport the player needs to offer 2160p is announced by
// the service's pre-script (html zoom 0.5 + innerWidth/innerHeight +
// window.screen, see SCREEN_JS in service/index.js).
//
// Roles: (1) screen saver off + media keys, (2) start the web service and wait
// for /__ping (no boot screen: the page appears directly), (3) hand over.
"use strict";

var PORT = 8792;
var BASE = "http://127.0.0.1:" + PORT;

var msg = document.getElementById("msg");

/* ---- platform: screen saver + remote keys ------------------------------- */
(function () {
  try {
    var S = window.webapis && webapis.appcommon && webapis.appcommon.AppCommonScreenSaverState;
    webapis.appcommon.setScreenSaver(S ? S.SCREEN_SAVER_OFF : 0, function () {}, function () {});
  } catch (e) {}
  try {
    var names = ["MediaPlayPause", "MediaPlay", "MediaPause", "MediaStop",
      "MediaRewind", "MediaFastForward", "MediaTrackPrevious", "MediaTrackNext",
      "Info", "Menu", "Tools", "Guide", "Caption", "ColorF0Red", "ColorF1Green",
      "ColorF2Yellow", "ColorF3Blue", "ChannelUp", "ChannelDown"];
    var ok = (tizen.tvinputdevice.getSupportedKeys() || []).map(function (x) { return x.name; });
    var list = names.filter(function (n) { return ok.indexOf(n) >= 0; });
    if (tizen.tvinputdevice.registerKeyBatch) tizen.tvinputdevice.registerKeyBatch(list);
    else list.forEach(function (n) { tizen.tvinputdevice.registerKey(n); });
  } catch (e) {}
})();

/* ---- local web service --------------------------------------------------- */
function startService() {
  return new Promise(function (resolve, reject) {
    var pkg = "";
    try { pkg = tizen.application.getCurrentApplication().appInfo.packageId; } catch (e) {}
    var svcId = pkg + ".Service";
    try {
      tizen.application.launchAppControl(
        new tizen.ApplicationControl("http://tizen.org/appcontrol/operation/service"),
        svcId,
        function () { resolve(svcId); },
        function (e) { reject(new Error("launchAppControl " + (e && e.message || e))); }
      );
    } catch (e) { reject(e); }
  });
}

function ping() {
  var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  var to = ctl ? setTimeout(function () { ctl.abort(); }, 1500) : 0;
  return fetch(BASE + "/__ping", { cache: "no-store", signal: ctl ? ctl.signal : undefined })
    .then(function (r) { clearTimeout(to); return r.ok ? r.json() : null; })
    .catch(function () { clearTimeout(to); return null; });
}

/* ---- boot: hand the window over as soon as the service answers -----------
 * The service is started with the app (tizen:service on-boot), so /__ping
 * answers almost immediately and there is no boot screen. While it is silent
 * the launcher waits and says so; there is nothing to retry after the
 * hand-over (the service IS the page). */
startService().catch(function () {});
(function boot() {
  var miss = 0;
  (function tick() {
    ping().then(function (j) {
      if (j && j.ok) {
        var m = /[?&]v=([A-Za-z0-9_-]{11})/.exec(location.hash || "");
        location.replace(BASE + "/tv" + (m ? "#/watch?v=" + m[1] : ""));
        return;
      }
      if (++miss === 5 && msg) msg.textContent = "Waiting for the local service: " + BASE;
      setTimeout(tick, 500);
    });
  })();
})();
