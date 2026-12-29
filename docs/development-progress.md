# EchoReader — Development Progress & Handover

Last updated: 2026-12-29 (Session 4 — Kokoro WASM Benchmarks, First-Time Listening, Multilingual Filtering, Expressive PoC & Launch Verification)

## 1. Git & Integration Status (No Push / No Deploy)

- **Backup branch (pre-integration):** `backup/main-before-integration` → `e41e462`
- **Local checkpoint branch:** `checkpoint/local-audiobook-work` → `6b9e6f1`
- **Integration branch (active):** `integration/audiobook-plus-v2` (branched from `origin/main` `8b7684c`)
- **Remote SSL check:** Windows native TLS (`git -c http.sslbackend=schannel ls-remote origin HEAD`) confirmed `origin/main` is at `8b7684c65385d96bacba6f4d2b8ed0c10ac1a0f1` (no newer commits on GitHub).
- No files under `api/`, `android-live/`, or payment/membership code were modified. No push or Hostinger deploy was performed.

## 2. Kokoro Performance Benchmarks (`scripts/benchmark-kokoro.mjs`)

Measured in real Chrome (`dtype: 'q8'`, voice `af_bella`, cached Chrome profile, `--disable-background-timer-throttling`):

| Mode | `crossOriginIsolated` | Model Init | Passage 1 (`3.13s` audio) | Passage 2 (`2.92s` audio) | Real-Time Factor |
| --- | --- | --- | --- | --- | --- |
| **Single-threaded WASM** (production default) | `false` | `32.1s` | `32.5s` | `29.7s` | `10.16×–10.40×` |
| **Multi-threaded WASM** (`COOP: same-origin` + `COEP: credentialless`) | `true` | `30.5s` | `28.5s` | `28.3s` | `9.11×–9.66×` |
| **WebGPU** | — | — | — | — | `navigator.gpu` is `false` (`adapter: null`) in this headless environment |

**Key findings:**
1. The earlier `106s–133s` timings occurred during an uncached cold download + background throttling on longer 240-char sentences; unthrottled cached `q8` WASM runs at **~10× real time** (`~29–32s` per ~3s passage) on this CPU.
2. Multi-threaded WASM (`COOP/COEP credentialless`) is only **~8–12% faster** while carrying compatibility risk for Google Sign-In popups, payment redirects, and older iOS/Android WebViews, so production headers were **not** modified.
3. **First-time listening optimization (`web-app/reader-kokoro.js`):** Reduced the initial uncached buffering hold in `flushReady()` from `3s` / `3` passages down to `1.2s` / `2` passages so playback begins sooner while upcoming passages generate in the background. Cached books play immediately via `allow(bookId)`.

## 3. Feature Status Summary

| Area | Status | Details & Evidence |
| --- | --- | --- |
| Audiobook storage, playback, narrator switching & storage UI | **Fully implemented and tested** | `scripts/test-audiobook.mjs`, `scripts/test-kokoro.mjs`, Chrome QA (`preview.html` desktop & mobile). |
| Voice selection UI & all 28 previews (14 intro MP3s + 14 comparison WAVs) | **Fully implemented and tested** | `scripts/test-voice-picker.mjs`, Chrome range/fallback QA (`28/28` decoded & playable, zero avatars). |
| Offline Service Worker (`echoreader-shell-v5`), update toast, Library badges & `Downloaded` filter | **Fully implemented and tested** | `scripts/test-sw.mjs`, Chrome offline cold-start reload, `test-audiobook.mjs`. |
| Cross-voice loudness normalization & narration text preprocessing | **Fully implemented and tested** | Measured `VOICE_GAINS` + `0.98` peak limiter; Roman numerals, currencies, dashes, abbreviations, `2000`–`2009` years in `spokenText()`. |
| Manifest & Version 2 dev router | **Fully implemented and tested** | [web-app/manifest.json](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/manifest.json), [scripts/reader-dev-router](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/reader-dev-router), `scripts/test-reader-app-router.mjs`. |
| Multilingual narration | **Implemented (UI & honest scoping)** | Verified empirically that `kokoro-js@1.2.1` (`Kokoro-82M-v1.0-ONNX`) ships 28 English voices (`af_*`, `am_*`, `bf_*`, `bm_*`) only. Added automatic book language detection (`detectBookLanguage()`), manual language selector (`[data-voice-lang]`), compatible voice filtering, and honest English-only Kokoro notice in [web-app/reader-voice-picker.js](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/web-app/reader-voice-picker.js). |
| Expressive narration PoC | **PoC generated (not integrated)** | [scripts/expressive-poc.mjs](file:///c:/Users/SYLVESTER%20FIRMINO/OneDrive/Desktop/echoreader-mobile/scripts/expressive-poc.mjs) generates 4 comparison WAVs in `.tmp/expressive-poc/` (Neutral, Calm Storytelling, Multi-Voice Character Dialogue, Suspenseful Delivery). Kokoro-82M adjusts voice/speed/pauses only; genuine emotional prosody (whisper, excitement, sadness) requires an expressive engine (e.g. Fish Audio / Orpheus / Voxi-TTS) evaluated for Pro Plus later. |
| Staging MySQL / Version 2 payment verification | **Unverified (no local DB)** | `api/tests/v2_test.php` requires a live MySQL staging database (`Private database configuration is missing.`). |
| Real-device WebGPU & physical Android offline QA | **Unverified (manual QA required)** | Follow the 13-step Android checklist below. |

## 4. Physical Android Testing Checklist (Manual QA)

1. Sign in to a test account on the staging build.
2. Import a `.epub` or `.txt` book and open it in the reader.
3. Select a Kokoro narrator in **Voice settings** and tap **Apply voice**.
4. Open **Audiobook storage** and download Chapter 1 (or several passages).
5. Force-close the app completely.
6. Enable **Airplane mode** (disable Wi-Fi and mobile data).
7. Reopen EchoReader and verify the app shell + Library load offline with the `Offline` / `Partial` badge.
8. Open the downloaded book and tap **Listen** — confirm playback starts immediately without downloading Kokoro again.
9. Change playback speed (e.g. `1.25×`) and confirm audio continues smoothly.
10. Switch accounts (or sign out) and confirm private audiobook storage is isolated.
11. Reconnect to the internet and confirm reading progress and bookmarks synchronize cleanly.
12. Test **Voice settings** → switch to a second narrator and confirm the existing recording is preserved and reusable.
13. Test an app update and confirm the `Update ready — Refresh` toast preserves all downloaded audiobooks.
