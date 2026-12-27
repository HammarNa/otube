<p align="center">
  <img src="assets/icon-christmas.svg" width="200" alt="OTube">
</p>

<h1 align="center">OTube</h1>

<p align="center"><b>YouTube without ads. In 4K HDR. On Samsung Tizen. One app, nothing else.</b></p>

<p align="center">🎄 <b>Christmas 2026 release — a gift to the community.</b> 🎁</p>

<p align="center">
  <a href="https://github.com/HammarNa/otube/releases"><img src="https://img.shields.io/github/v/release/HammarNa/otube" alt="release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT"></a>
  <img src="https://img.shields.io/badge/tested%20on-Tizen%206.5-1428a0" alt="Tizen">
  <a href="https://github.com/HammarNa/mse-emss/releases"><img src="https://img.shields.io/github/v/release/HammarNa/mse-emss?label=library%20mse-emss" alt="mse-emss"></a>
  <img src="https://img.shields.io/badge/%F0%9F%8E%84%20christmas%20release-2026-0a7d34" alt="Christmas release">
</p>

---

<p align="center">
  <img src="docs/assets/otube-demo.gif" width="640" alt="OTube playing a 4K HDR video on a Samsung TV">
</p>

<p align="center"><sub>Recorded on a Samsung S95B — <code>3840x2160@60</code>, AV1 10-bit, HDR.</sub></p>

**The YouTube app you already know — same interface, same account, same history — in
4K HDR, ad-free, with nothing to configure.**

Install one widget, open it, watch YouTube in 4K. No PC, no server, no extra
module, no settings.

| | |
|---|---|
| **1 app to install** | one `.wgt` — no TizenBrew, no Homebrew, no root, no extra module |
| **Nothing else to run** | no PC, no Raspberry Pi, no server, no cloud: the local proxy ships **inside** the app |
| **Nothing to configure** | 4K, HDR, quality, ads — automatic from the first launch |
| **Exactly YouTube** | the official YouTube TV interface, your account, your history, your subscriptions |
| **Real 4K HDR 60** | 2160p60 HDR — AV1 10-bit and VP9.2, decoded by the TV's own hardware player |
| **Ad-free** | ad blocks and ad networks stripped from the page before it draws |

## 🎁 Install — 2 minutes, once

1. On the TV: **Settings → General → About this TV → developer mode ON**, then allow your computer's IP.
2. Download `otube-<version>.wgt` from **[Releases](https://github.com/HammarNa/otube/releases/latest)**.
3. From your computer: `TV_IP=<your-tv> tools/install.sh` — or install the `.wgt` with any Tizen installer app.

That's it. Next time, OTube is just an icon on your TV, like the real app.

## What you get

- **The real YouTube, in 4K** — full leanback UI, sign-in, history, subscriptions.
- **HDR at 60 fps** — AV1 10-bit and VP9.2 (measured 3840×2160, `2160p60 HDR`).
- **No ads** — ad slots removed from the data, ad networks blocked, no button to press.
- **No settings** — quality pinned to your panel, 4K viewport set, ads stripped.
- **The TV remote** — D-pad, media keys, double-Back quit dialog.
- **Starts once, cleanly** — no “Loading…” flash a second after playback starts.

<p align="center">
  <img src="docs/assets/stats-4k-hdr-zoom.jpg" width="640" alt="YouTube stats for nerds: Viewport 3840x2160, Current/Optimal Res 3840x2160@60, codec av01 (AV1 10-bit), HDR">
</p>

<p align="center"><sub>YouTube's own <i>Stats for nerds</i>, straight from the TV.</sub></p>

## The 4K HDR path: [mse-emss](https://github.com/HammarNa/mse-emss)

<p align="center">
  <a href="https://github.com/HammarNa/mse-emss/releases"><img src="https://img.shields.io/github/v/release/HammarNa/mse-emss?label=mse-emss" alt="mse-emss release"></a>
  <a href="https://github.com/HammarNa/mse-emss"><img src="https://img.shields.io/badge/Media%20Source%20Extensions-on%20EMSS-0a7d34" alt="Media Source Extensions on EMSS"></a>
</p>

**OTube does not play 4K by itself — the 4K HDR path is [mse-emss](https://github.com/HammarNa/mse-emss)**, an
open-source library that implements Media Source Extensions on top of the TV's hardware media
player (EMSS).

A Tizen WebView normally stops at 1080p: `<video>` is decoded by the web runtime, and that
is where it caps. `mse-emss` goes past the web runtime — the 1080p WebView becomes a
2160p60 HDR player, and every MSE player (dash.js, hls.js, shaka-player, the YouTube TV
player) works on it unchanged.

OTube is its reference app: the full-size example of what the library makes possible.
`mse-emss` is MIT, published on its own, and works in any Tizen WebView.

## How it compares

Every competitor row quotes that project's own README or issue tracker; only the OTube
column is measured here.

| | **OTube** | TizenTube | AxoTube | OmegaTube |
|---|---|---|---|---|
| What it is | **YouTube TV, in one widget** | TizenBrew module, plus standalone app | WebView app for YouTube TV UI | native client with its own player |
| Install | **one `.wgt`** | TizenBrew, then the module | `.wgt` via Apps2Samsung / TizenBrew | installer that creates your own Samsung certificate |
| 4K | **2160p60 HDR**, measured | not supported — “limitations of Tizen’s internal web engine” ([#39](https://github.com/reisxd/TizenTube/issues/39)) | “experimental 1440p/4K”, may stutter | “up to 4K / 1440p (VP9)”, AV1 experimental |
| HDR | **HDR at 60 fps**, measured | “There is NO HDR support” ([#271](https://github.com/reisxd/TizenTube/issues/271)) | not claimed | not claimed |
| Settings | none to touch | module options | 208 settings, phone web config | codec choice, interface plugins |
| Tizen | 6.5 (tested) | 3 → 6.5, Cobalt build for 6+ | 4+ | 5.5+ |

## Limits

- 8K unsupported: the TV's hardware player caps at 3840×2160.
- Tested on a Samsung S95B (2022, Tizen 6.5); AV1 10-bit and VP9.2.

## Dev — build

```sh
npm run build           # build and sign the .wgt (needs keys/)
npm run build:unsigned  # same, without the signing material
npm run check           # what the page is served (CDN library URL)
npm run check -- --online   # … and the CDN answers 200 for that tag
```

The app version in `package.json` is the single source of truth: the build stamps it
into `config.xml` and names the widget `dist/otube-<version>.wgt`.

The library ([mse-emss](https://github.com/HammarNa/mse-emss)) is **not vendored**:
the page loads the bundle from its CDN release (`service/bundles.js`: `LIB_TAG` /
`LIB_URL`), then installs it (`bootJs()`). `LIB_TAG` is `"latest"` — the app follows
the newest library release, so a library fix reaches the TV without republishing the
app; pin a tag (`"v1.0.1"`) there when a version has to be held. `npm run check`
verifies the URL and the injected tags; `--online` adds that the CDN answers 200 (and
prints the version `@latest` resolves to).

## Release notes

Each version has its notes in **`docs/release-notes/vX.Y.Z.md`**: a short summary of
what changed, what was fixed and what was removed — not the commit bodies.
`tools/release.sh` refuses to cut a version without that file, and the release
workflow publishes it (`gh release create … --notes-file`; `--generate-notes` is
only the fallback when the file is absent).

So the commit messages are the material the notes are written from: they stay
detailed and in English.

- subject: `type(scope): what changes` — `fix`, `feat`, `chore`, `doc`, `test`,
  `perf`, `refactor`; the scope is the module (`eos`, `seek`, `demux`, …)
- body: the context and the measurement (TV numbers, measured figures, local dates
  as `TV 27/12`), what changes, what was verified
- no bare subjects: if the body has nothing to say, the commit is not ready
- nothing sensitive in a commit: no token, no key, no local path, no device
  serial, no LAN address — a commit is published forever

```
fix(eos): the drain is paced by the clock, not by 8 s - no silent tail

TV 27/12: YouTube calls endOfStream() once its buffered range covers the
duration (eos at ct 190 on a 290 s video); the platform takes audio only
~ct + 2.5 s, so the fixed 8 s drain pushed 11 s and appendEndOfTrack froze the
audio track at 208.78 s — 81 s of silence.

- drainToEnd(): the deadline is no longer a duration, it follows the clock
- eos-gap: what could not be pushed is traced (k, nx, end, left)
- test: 208 checks, 0 FAIL; TV eos-tail: audio nx 213.04 / duration 214.06
```

## License

MIT — see [LICENSE](LICENSE).

<p align="center">🎄 <b>Merry Christmas</b> 🎄</p>
