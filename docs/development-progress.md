# EchoReader — Development Progress & Handover

Last updated: 2026-12-29

## 1. Git & Remote Status (Read-Only Check — No Push / No Merge Performed)

- Local branch: `main` at `e41e462`
- Remote `origin/main`: `8b7684c` (**2 commits ahead** of local `main`, fast-forwardable if working tree were clean)
  - `8f07069` — Add Version 2 memberships, billing, Google Play Billing and legal pages (52 files, including `api/subscriptions*.php`, `api/billing*.php`, `web-app/memberships.js`, `android-live/`, `docs/payment-integration.md`)
  - `8b7684c` — Merge `origin/main` into `main`
- **Overlap warning:** Local uncommitted changes touch `web-app/app.js` and `web-app/index.html`, which are also modified by `origin/main`. **Do not pull/merge blindly.** Reconcile carefully before deployment so neither local audiobook/voice work nor the friend's Version 2 payment/membership integration is lost.
- No files under `api/`, `android-live/`, or payment/membership code were modified.
- No push to GitHub or deployment to Hostinger was performed.

## 2. Step-by-Step Status

| Step | Task | Status | Notes |
| --- | --- | --- | --- |
| 1 | Audiobook storage reliability | **Validated & Complete** | Verified via `scripts/test-audiobook.mjs` (missing storage, failed writes, corruption, quota, reload, account isolation, duplicate passages, scoped clearing, logout). |
| 2 | Kokoro generation & playback performance | **Validated & Complete** | Verified via `scripts/test-kokoro.mjs` (prefetch, parallel helper, adaptive buffering, silence trimming, deduplicated playback+download generation). |
| 3 | Progressive downloads & offline playback | **Implemented (Unit-Tested)** | Added dynamic reading-position reprioritisation (`nextChunkIndex`), voice/speed/quality mismatch display, active other-book download notice, `Cancelled` recovery without unnecessary full-cache re-scans, offline model fetch message, and voice/speed change refresh listener. Real-browser offline testing still recommended. |
| 4 | Audiobook storage management | **Implemented (Unit-Tested)** | Added Compact/Default/High (~14.4 / ~28.8 / ~43.2 MB/h) labels, remaining passages count on summary card, per-chapter estimated sizes before download, measured per-book `savedBooks` list with individual Delete & Manage actions (including orphaned removed books), `navigator.storage.persisted()` check + `persist()` request, insufficient-storage and low-space warnings, and primary-button gradient alignment. |
| 5 | Voice previews | **Partially Complete** | Fixed idle `speechSynthesis.cancel()` guard (first-click reliability), fixed `aria-label` reset in `clearRowStates()`, stopped inline `reader-kokoro.js` preview from forcing a 92 MB download (plays bundled MP3 first), aligned `.voice-picker-apply` with `.reader-ui .btn.primary`, and added honest handling for missing `*-common.mp3` clips (uses live Kokoro only if model is already loaded, never triggers forced download). **Remaining:** generate the 14 `web-app/voice-samples/kokoro-*-common.mp3` files locally using the cached `hexgrad/Kokoro-82M` model. |
| 6 | Voice personalities & recommendations | **Implemented (Unit-Tested)** | Expanded all 14 Kokoro profiles with honest characteristics and recommended reading material (storytelling/novels, bedtime, fantasy/adventure, academic/professional, news/articles, classics, YA, biographies) and surfaced descriptions in the current-narrator overview card. |
| 7 | WebGPU acceleration | **Investigated (Documented)** | See Section 4 below. Kept WASM primary (`device:'wasm'`), preserved by `test-kokoro.mjs`. Real-device GPU benchmarks still needed before enabling WebGPU. |
| 8 | Narration quality & compression check | **Partially Complete** | Verified `EchoAudioCodec` stores real 4-bit IMA ADPCM mono (`ERAD` header: 4,016 / 8,016 / 12,016 bytes/sec at 32/64/96 kbps), not WAV. Fixed `2000`–`2009` year pronunciation bug, added `vs.` / `etc.` expansion, and added soft peak limiter (`0.98` ceiling) in `schedule()`. Human listening comparison across 32/64/96 kbps still recommended. |
| 9 | Multilingual narration | **Investigated (Documented)** | See Section 5 below. Not advertised until tested in browser. |
| 10 | Expressive narration | **Evaluated (Documented)** | See Section 6 below. No new TTS engine added yet (per handover recommendation). |
| 11 | Usability audit | **In Progress** | Fixed Apply/primary button consistency, storage panel clarity, voice-picker overview & preview states. Full interactive desktop + mobile browser QA still recommended. |
| 12 | Regression testing & launch prep | **Automated Checks Passing** | All Node test suites + production build check run below. Real-device browser/offline/payment QA + Git reconciliation pending before launch. |

## 3. Changed Files in This Session

- [web-app/reader-audiobook.js](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-audiobook.js) — Steps 3 & 4 improvements (`nextChunkIndex`, `collectByBook`, `savedBooks`, `persisted` check, insufficient/low storage warnings, other-book download card, chapter estimates, voice/speed change listener, dead `notify` removal, quality arg in `deleteChapterAudio`).
- [web-app/reader-audiobook.css](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-audiobook.css) — Matched `.audiobook-button.is-primary` to `.reader-ui .btn.primary`, added `.audiobook-saved-row` and notice styles.
- [web-app/reader-voice-picker.js](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-voice-picker.js) — Expanded 14 Kokoro profiles & descriptions, fixed `speechSynthesis.cancel()` guard, `clearRowStates()` ARIA label, honest missing `*-common.mp3` handling with loaded-model fallback.
- [web-app/reader-voice-picker.css](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-voice-picker.css) — Matched `.voice-picker-apply` to `.reader-ui .btn.primary`, added `.voice-current-desc`.
- [web-app/reader-kokoro.js](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-kokoro.js) — Inline `preview()` plays bundled MP3 first, exposed `isReady()`, fixed `2000`–`2009` years and `vs.`/`etc.` in `spokenText()`, added `preventClipping()` peak limiter (`0.98`).
- [web-app/index.html](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/index.html) & [web-app/preview.html](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/preview.html) — Bumped cache-busting query strings for updated CSS/JS.
- [scripts/test-audiobook.mjs](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/test-audiobook.mjs) — Added `savedBooks` and dynamic reading-position reprioritisation assertions.
- [scripts/test-kokoro.mjs](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/test-kokoro.mjs) — Added `2000`–`2009` year and `vs.`/`etc.` assertions.
- [scripts/test-voice-picker.mjs](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/test-voice-picker.mjs) — New automated test suite covering all 14 Kokoro voices, bundled MP3 checks, preview isolation, missing common-sample handling, and loaded-model fallback.
- [docs/development-progress.md](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/docs/development-progress.md) — This document.

## 4. Step 7 — WebGPU Acceleration Findings

- Current engine: `kokoro-js@1.2.1` + `onnx-community/Kokoro-82M-v1.0-ONNX` with `dtype: 'q8'`, `device: 'wasm'`.
- Why WebGPU is currently disabled: `q8` WebGPU kernels in `onnxruntime-web` can emit corrupted audio on some GPUs; switching WebGPU to `fp32`/`fp16` increases model download size substantially (~326 MB for `fp32` vs ~92 MB for `q8`).
- Multi-threaded WASM finding: `.htaccess` does not currently set `Cross-Origin-Opener-Policy: same-origin` or `Cross-Origin-Embedder-Policy: require-corp`, so `window.crossOriginIsolated` is `false` (single-threaded WASM only, which is why `reader-kokoro.js` uses a second cache-only helper worker on `>= 6` cores & `>= 8 GB` RAM).
- Unverified / required next benchmark on real hardware: cold start, warm passage latency, peak RAM, and audio fidelity comparing `wasm` (`q8`) vs `webgpu` (`fp32`/`fp16`) on Chrome desktop and Android WebView before shipping any opt-in WebGPU toggle.

## 5. Step 9 — Multilingual Narration Findings

- Current `reader-kokoro.js` exposes 14 English voices (`a*` US English, `b*` UK English).
- Upstream Kokoro-82M weights include other language families (`e` ES, `f` FR, `h` HI, `i` IT, `j` JA, `p` PT, `z` ZH), but `kokoro-js@1.2.1`'s bundled browser phonemizer does not reliably support all of them without additional G2P runtimes/dictionaries.
- Device voices and Google cloud voices already pass through their native language tags (`lang`).
- Do **not** advertise multilingual Kokoro support until tested per language with real audio samples.

## 6. Step 10 — Expressive Narration Evaluation

| Option | Genuine Emotional Control | Browser / Offline | Hardware & Infra | License / Operating Cost | Recommendation |
| --- | --- | --- | --- | --- | --- |
| Existing Kokoro-82M + better text/pacing preprocessing | No (prosody/pacing only — do not market as true emotion) | Yes, in-browser WASM, offline after 92 MB model | Client CPU only, zero server | Apache 2.0 / \$0 | Keep as default free offline narrator |
| Voxi-TTS / Orpheus / Chatterbox (open-source expressive) | Yes (emotion/style tags or reference audio) | No (too heavy for mobile WebAssembly today) | Dedicated GPU server required | Check per-model license; GPU hosting costs | Defer until server budget & Kokoro stability are locked |
| Fish Audio (API / open weights) | Yes (expressive tags & reference cloning) | Online API only (unless self-hosted GPU) | Cloud API or GPU server | Paid API / commercial license terms | Optional future paid tier (Pro Plus) only after small PoC |
| Existing Google Cloud TTS (`web-app/ai.js`) | Limited (SSML/voice style on select voices) | Online only | Already integrated | Metered per character (plan-gated) | Keep existing integration intact |

## 7. Known Issues & Unverified Items

1. **Missing 14 same-sentence comparison MP3s:** `web-app/voice-samples/kokoro-*-common.mp3` do not exist yet (only the 14 intro MP3s exist). Notably, `models--hexgrad--Kokoro-82M` is already present in `%USERPROFILE%\.cache\huggingface\hub`, so the clips can be generated locally (no paid API) once a Python env with `kokoro`/`soundfile`/`ffmpeg` is available.
2. **Offline cold start (app shell):** No Service Worker (`sw.js`) exists yet. Saved audiobooks play offline once the app is open, but loading the app itself without internet requires a Service Worker in a future step.
3. **Human audio QA:** Listening comparison between original Kokoro 24 kHz output and compressed 32/64/96 kbps ADPCM (especially sibilants at 8 kHz / 32 kbps) has not been performed by ear in this sandbox.
4. **Real browser & Android testing:** Storage quota eviction, mobile responsiveness, touch targets, and GPU WebGPU benchmarking require manual/device testing outside the headless sandbox.
5. **Git reconciliation:** Reconcile `origin/main` (`8b7684c`, Version 2 memberships/billing) with uncommitted local changes before any merge, push, or Hostinger deploy.

## 8. Recommended Next Action

1. Generate the 14 `web-app/voice-samples/kokoro-*-common.mp3` files locally using the cached Kokoro-82M model (`"A quiet mind makes room for new ideas. This is EchoReader."`).
2. Run manual browser testing on both desktop and mobile (voice picker, storage panel, progressive download while listening, account switch).
3. Carefully reconcile the 2 remote commits (`8f07069`, `8b7684c`) with local changes in a clean branch/stash-free backup workflow before preparing a launch checkpoint.
