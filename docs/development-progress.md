# EchoReader — Development Progress & Handover

Last updated: 2026-12-29 (Session 2 — Playback, Narrator-Specific Storage & Voice Picker Refinement)

## 1. Git & Integration Status (No Push / No Deploy)

- **Backup branch (pre-integration):** `backup/main-before-integration` → `e41e462`
- **Local checkpoint branch:** `checkpoint/local-audiobook-work` → `6b9e6f1`
- **Integration branch (active):** `integration/audiobook-plus-v2` (branched from `origin/main` `8b7684c`, merged `6b9e6f1` at `28e859b`, followed by `1d96de1` and this session's local checkpoint).
- No files under `api/`, `android-live/`, or payment/membership code were modified. No push or Hostinger deploy was performed.

## 2. Completed in This Session (Verified)

### A. Downloaded Audiobook Playback (`web-app/reader-kokoro.js`, `web-app/app.js`)
- **Root causes identified & fixed:**
  1. **Origin/port isolation:** VS Code Live Preview/Live Server (`127.0.0.1:5500` / `localhost`), `npm run dev:reader` (`127.0.0.1:5179`), and `npm run dev:app` (`127.0.0.1:5180`) each have separate Cache Storage and `localStorage` origins. `preview.html` also uses `ownerId() === 'guest'` (`echoreader-kokoro-audio-v4-guest`), while signed-in accounts use `echoreader-kokoro-audio-v4-user-<id>`.
  2. **Partial-download / offline buffering stall (`flushReady`):** Previously, `flushReady` held back cached passage `0` waiting for `probe = 3` passages, triggering a 92 MB model load even when passages `0..1` were cached. Cached clips now carry `fromCache: true` and schedule/play immediately without waiting for uncached passages.
  3. **Model-download prompt blocking cached playback (`allow(bookId)`):** Playback of cached books previously popped `window.confirm()` on reload before checking Cache Storage. Added `cachedBooksSet` (`echoreader-kokoro-cached-books-<owner>`) + `allow(bookId)` so cached playback starts immediately; `allow()` is only checked in `generate()` if playback reaches an uncached passage.
  4. **Mid-passage resume & playback speed reuse:** `verifiedClip` now reads `X-Echo-Speed`. `findCachedClip` falls back to `1×` cached recordings (adjusting `AudioBufferSourceNode.playbackRate` in `schedule()` without regenerating) and slices enclosing cached chunks when resuming mid-passage from `playerPosition`.
- **Verified in real Chrome (`preview.html`):** Partial cached book (2 of 5 passages at `1×`) played immediately from mid-passage offset `5` at `1.25×` speed (`playbackActive: true`, `char: 8`) without prompting for model download until reaching uncached passage `2`.

### B. Narrator-Specific Downloads & Storage Info (`web-app/reader-audiobook.js`, `web-app/reader-audiobook.css`)
- **Narrator-specific tracking (`collectNarratorVersions`):** Groups saved book recordings by `(voice, kbps, speed)` with narrator name, accent (`US English` / `UK English`), quality, actual bytes, verified passage count, and completion status.
- **Preservation & reuse on voice switch:** Switching narrators never deletes or overwrites another narrator's recording. Added `checkNarratorSwitch` + `showNarratorSwitchDialog` in `reader-audiobook.js` (invoked from `reader-voice-picker.js` on `Apply voice`) offering:
  1. **Continue listening to [existing narrator]** (switches back and plays immediately)
  2. **Generate narration using [new narrator]** (keeps existing recording, shows additional storage estimate)
  3. **Cancel and return to [existing narrator]**
- **Per-narrator management in Storage Panel:** Displays **Downloaded narrators for this book** with individual **Play**, **Resume**, and **Delete** buttons, plus active narrator/accent/quality, actual consumed vs estimated remaining storage, and passage counts.

### C. Voice Selection UI Refinement (`web-app/reader-voice-picker.js`, `web-app/reader-voice-picker.css`)
- Removed all coloured circular letter avatars (`.voice-row-avatar`, `.voice-current-avatar`) and the `.voice-current-badge` pill.
- Replaced rounded per-voice cards with a compact, typography-focused list using subtle hairline separators (`border-bottom`), left accent bar + check icon for selection, right-aligned accent/language labels, voice description + recommended reading material, consistent **Introduction** / **Same sentence** controls, and `.btn.primary`-matched **Apply voice** button.
- Verified in real Chrome desktop (`1280×800`) and mobile (`390×844`): `avatars: 0`, zero horizontal overflow, first-click playback for both preview modes.

### D. Voice Preview Reliability Follow-up (Post-Screenshot Fix)
- **User screenshot issue:** `Lily` (`kokoro:bf_lily`) Introduction preview showed `"Could not play this sample. Please try again."` in the user's VS Code preview pane.
- **Checks run:** All 28 files (14 MP3s + 14 WAVs) verified with valid headers, playback via `new Audio()` (`28/28`), and `AudioContext.decodeAudioData()` (`28/28`).
- **Fixes applied:**
  1. Added `Accept-Ranges: bytes` and `206 Partial Content` byte-range support for audio files in [scripts/serve-reader-preview.mjs](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/serve-reader-preview.mjs).
  2. Added two-tier automatic fallback in [web-app/reader-voice-picker.js](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-voice-picker.js): `HTMLAudioElement` → Web Audio (`fetch` + `decodeAudioData`) → matching 16-bit PCM WAV (`KOKORO_COMMON_SAMPLES`) for webviews without MP3 decoders (e.g. Electron / VS Code Simple Browser).
  3. Replaced silent error swallowing with `describeMediaError()` + `console.warn`, ignoring transient `AbortError` when switching quickly between voices, and cleanly stopping Web Audio buffer sources inside `stopAllPreviews()`.
  4. Added `box-sizing: border-box`, `margin: auto`, and `max-height: calc(100vh - 24px)` on `.voice-picker-dialog` in [web-app/reader-voice-picker.css](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-voice-picker.css) so short viewports never clip the top edge.
  5. Bumped asset versions to `voice-picker-12` and Service Worker cache to `echoreader-shell-v3`.
- **Verified in Chrome:** `206 Partial Content` returned (`bytes 0-1023/43200`), rapid switching (`Adam → Alice → Lily → Daniel → Michael`) produced zero errors, simulated `NotSupportedError` on `Lily` MP3 fell back and played (`playing: true`, `error: false`), and `390×560` short viewport stayed centered (`dlgTop: 12`, `closeTop: 29`).

## 3. Deferred to Next Session (Per User Request)

- **Task 7 (SSL certificate trust issue)** — Windows root CA / local SSL error blocking `git fetch origin`, `pip install lameenc`, and HuggingFace downloads.
- **Task 9 (WebGPU acceleration benchmarks)** — `wasm q8` vs `webgpu fp32/fp16` (blocked until SSL / HuggingFace access is resolved).
- **Task 11 (Remaining integration items)** — Copy/expose `manifest.json` for `web-app/`, add Version 2 API routes (`billing.php`, `subscriptions.php`, `admin_memberships.php`) to `scripts/reader-dev-router`, and test against staging DB.
- **Task 12 & 13 (Multilingual & expressive narration)** — Research complete; implementation deferred.

## 4. Verification Results (Current Checkpoint)

- **All 18/18 Node test suites passed** (`TOTAL FAILED: 0`), including updated assertions in `scripts/test-audiobook.mjs` and `scripts/test-sw.mjs`.
- **`npm run build` (`tsc --noEmit && vite build`) succeeded** (`dist/index.html`, `dist/assets/index-C3GwwvtC.css`, `dist/assets/index-CQBW_d-k.js`).
- **Chrome Browser QA (`scripts/qa-browser.mjs`):** Passed on desktop (`1280×800`) and mobile (`390×844`) with updated screenshots inspected.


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
