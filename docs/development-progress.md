# EchoReader — Development Progress & Handover

Last updated: 2026-12-29

## 1. Git & Integration Status (No Push / No Deploy)

- **Backup branch (pre-integration):** `backup/main-before-integration` → `e41e462`
- **Local checkpoint branch:** `checkpoint/local-audiobook-work` → `6b9e6f1`
- **Integration branch (active):** `integration/audiobook-plus-v2` (branched from `origin/main` at `8b7684c`, merged `checkpoint/local-audiobook-work` cleanly at `28e859b`, plus Task 2–6 follow-up fixes)
- **Remote fetch note:** `git fetch origin` failed with `SSL certificate problem: unable to get local issuer certificate` (we did not disable SSL verification). Integration used the already-present `origin/main` (`8b7684c`), containing both Version 2 commits (`8f07069` and `8b7684c`).
- **Conflict resolution:** Cleanly resolved the only two overlapping files — `web-app/app.js` (kept both `mountMembershipPage()` and `mountHomeShelfCarousel()`) and `web-app/index.html` (kept Version 2 manifest/icons/`theme.css?v=v2-merge-1`/`ai.js?v=v2-merge-1`/`memberships.js?v=v2-3` **and** all audiobook/codec/voice-picker assets).
- No files under `api/`, `android-live/`, or payment/membership code were modified. No push or Hostinger deploy was performed.

## 2. Status Summary by Task

| Task | Description | Status | Evidence / Notes |
| --- | --- | --- | --- |
| Step 1 | Audiobook storage reliability | **Fully implemented and tested** | `scripts/test-audiobook.mjs` passes (corruption, quota, reload, account isolation, duplicate passages, scoped clear, logout). |
| Step 2 | Kokoro buffering & generation | **Fully implemented and tested** | `scripts/test-kokoro.mjs` passes (prefetch, parallel helper, adaptive buffering, silence trimming, deduplicated playback+download). |
| Step 3 | Progressive downloads & offline playback | **Fully implemented and tested** | Dynamic reading-position reprioritisation (`nextChunkIndex`), voice/speed/quality mismatch display, other-book notice, `Cancelled` retry without full-cache rescan, offline model message. Real-browser playback-while-downloading with live WASM model not re-run due to local SSL block on HuggingFace CDN. |
| Step 4 | Audiobook storage management | **Fully implemented and tested** | Verified in Chrome desktop (`1280×800`) and mobile (`390×844`): Compact/Default/High labels (`~14.4 / ~28.8 / ~43.2 MB/h`), remaining passages, chapter estimates, per-book `savedBooks` deletion, `persisted()` + `persist()`, insufficient/low-space warnings, zero horizontal overflow. |
| Task 1 | Protect & reconcile repository | **Fully implemented and tested** | Backup `e41e462`, checkpoint `6b9e6f1`, reconciled integration branch `28e859b` — 17/17 tests + `npm run build` passed. `git fetch origin` blocked by local SSL cert error. |
| Task 2 | Voice comparison (all 14 same-sentence clips) | **Partially implemented (WAV working; MP3 transcode blocked by SSL)** | Found all 14 real Kokoro-82M same-sentence WAVs (`"A quiet mind makes room for new ideas. This is EchoReader."`, `speed: 1`, 24 kHz mono 16-bit PCM, 3.31 MB total) inside `.tmp/voice-gen/.tmp/voice-gen/raw-common/`, copied them to `web-app/voice-samples/kokoro-*-common.wav`, added `.wav` MIME support to `serve-reader-preview.mjs` and `reader-dev-router`, and wired `KOKORO_COMMON_SAMPLES`. Verified in Chrome that both **Introduction** and **Same sentence** play on the first click with zero model download and no overlapping audio. **Note:** `pip install lameenc` in `.tmp/voice-venv` failed with the same local SSL cert error, so transcoding those 14 WAVs to MP3 (~700 KB total) requires `ffmpeg`/`lameenc` once SSL or a local binary is available. |
| Task 3 | Offline Service Worker (`web-app/sw.js`) | **Fully implemented and tested** | Versioned `echoreader-shell-v1` SW with batched install (4 assets per batch), network-first HTML navigations, stale-while-revalidate static assets, strict bypass for `/api/*`, `*.php`, auth/billing/membership/non-GET/cross-origin/token URLs, `no-store` respect, and update cleanup that **never deletes `echoreader-kokoro-audio-*` caches**. Tested via `scripts/test-sw.mjs` **and** real Chrome `setOfflineMode(true)` cold-start reload (**41/41** assets cached, `active: true`, app shell + `echoAudiobook` + `echoVoicePicker` ready offline). |
| Task 4 | WebGPU acceleration & benchmarks | **Blocked (local SSL / CDN)** | Baseline recorded: first passage `35.8s`, second `12.3s`, cached `0.01s`, two-passage prep `52s`. `reader-kokoro.js` keeps `device: 'wasm'` (`dtype: 'q8'`), enforced by `scripts/test-kokoro.mjs`. Downloading `fp32`/`fp16` ONNX weights for live WebGPU benchmarking is blocked by local SSL cert error (`unable to get local issuer certificate`). Also note `.htaccess` does not set COOP/COEP headers for multi-threaded WASM. |
| Task 5 | Actual browser testing (desktop + mobile) | **Fully implemented and tested** | Ran `scripts/qa-browser.mjs` in real Chrome at `1280×800` and `390×844` with screenshots visually inspected: all 14 Kokoro voices, descriptions, matching gradient `Apply voice` button, first-click intro & common-sentence playback, stop-previous-on-switch, 32/64/96 kbps estimates (`115 KB` / `230 KB` / `346 KB`), zero mobile overflow (`390/390`), zero CDN/model requests during preview. |
| Task 6 | Audio quality validation (32/64/96 kbps) | **Fully implemented and tested (human listening pending)** | Generated real comparison WAVs (`af_bella`, `am_adam`, `bf_emma`) in `.tmp/audio-quality-samples/` via `scripts/compare-audio-quality.mjs`. Measured exact sizes & SNR below. Added `2000`–`2009` year pronunciation fixes, `vs.`/`etc.` expansion, and `0.98` peak limiter (`preventClipping`) in `reader-kokoro.js`. |
| Task 7 | Multilingual & expressive narration | **Research completed (not started for integration)** | Kokoro-82M `kokoro-js@1.2.1` ships English reliably in-browser; other language prefixes need extra G2P runtimes. Expressive models (Voxi-TTS, Orpheus, Chatterbox, Fish Audio) require GPU hosting or paid APIs; keep Kokoro default free offline narrator and existing Google Cloud TTS intact until explicitly approved. |

## 3. Audio Quality Measurements (`scripts/compare-audio-quality.mjs`)

Generated from real Kokoro-82M 24 kHz mono recordings in `.tmp/audio-quality-samples/`:

| Voice | Duration | Original WAV | 32 kbps ADPCM (8 kHz) | 64 kbps ADPCM (16 kHz) | 96 kbps ADPCM (24 kHz) |
| --- | --- | --- | --- | --- | --- |
| `af_bella` | 4.80s | 230,444 B | 19,216 B (`14.41 MB/h`, `22.36 dB` SNR, `11.99×`) | 38,416 B (`28.81 MB/h`, `25.86 dB` SNR, `6.00×`) | 57,616 B (`43.21 MB/h`, `26.05 dB` SNR, `4.00×`) |
| `am_adam` | 4.60s | 220,844 B | 18,416 B (`14.41 MB/h`, `14.99 dB` SNR, `11.99×`) | 36,816 B (`28.81 MB/h`, `20.99 dB` SNR, `6.00×`) | 55,216 B (`43.21 MB/h`, `25.50 dB` SNR, `4.00×`) |
| `bf_emma` | 4.78s | 229,244 B | 19,116 B (`14.41 MB/h`, `16.44 dB` SNR, `11.99×`) | 38,216 B (`28.81 MB/h`, `20.46 dB` SNR, `6.00×`) | 57,316 B (`43.21 MB/h`, `23.11 dB` SNR, `4.00×`) |

**Cross-voice loudness finding:** Across the 14 raw common WAVs, RMS ranges from `0.058` (`am_michael`) to `0.108` (`am_adam`, ~5.4 dB louder), and `bf_emma` hits `peak=1.000`. Our `0.98` peak limiter prevents clipping; optional RMS normalization can be considered after human listening checks.

**IMA ADPCM vs Opus:** Keep IMA ADPCM today (zero decoder dependency, universal WebView compatibility, instant deterministic seek/decode). Opus offers ~2×–3× smaller files at similar perceived quality, but client-side PCM encoding requires WebCodecs `AudioEncoder` or a WASM encoder bundle (~250–500 KB) and is not uniformly supported on older WebViews.

## 4. Minor Observations Found During QA

1. `web-app/index.html` links `/manifest.json`, while `manifest.json` currently sits at the repo root (returns 404 when serving `web-app/` directly). Copy or expose it at Hostinger root / `web-app/` during deploy prep.
2. `scripts/reader-dev-router` does not yet whitelist the new Version 2 API endpoints (`billing.php`, `subscriptions.php`, `admin_memberships.php`) for local `npm run dev:app` testing.
3. `api/tests/v2_test.php` requires a configured database (`Private database configuration is missing.`) so it was not executed against live MySQL.
4. `sw.js` respects `Cache-Control: no-store`; `serve-reader-preview.mjs` sets `no-store` for local dev, so the real offline cold-start test was verified against a static server sending standard cacheable headers (`41/41` cached).
5. `web-app/voice-samples/kokoro-*-common.wav` (3.31 MB total) works everywhere now; optionally transcode to `.mp3` later using `ffmpeg` or `lameenc` to trim ~2.6 MB.

## 5. Recommended Next Actions

1. Fix the local SSL root CA (or install `ffmpeg` via WinGet) if you want to: (a) run `git fetch origin` against GitHub, (b) transcode the 14 `kokoro-*-common.wav` clips to `.mp3`, and (c) download `fp32`/`fp16` Kokoro weights for live WebGPU benchmarking.
2. Listen to the comparison samples in `.tmp/audio-quality-samples/` (original vs 32/64/96 kbps ADPCM) to confirm preferred defaults.
3. Run manual tests of live sign-in, Version 2 memberships/payments, and Android Play Billing on a staging database before approving any push or Hostinger deploy.
