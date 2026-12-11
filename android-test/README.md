# EchoReader Android phone test

This is a separate, installable Android test app built from the current `web-app` reader. Its package is `za.co.echoreader.test`, labelled **EchoReader Test**, so it can coexist with the original Echo Reader app.

## What you can try

- Two included short samples and imports of TXT, Markdown and text-based PDF files, with optional cover images.
- The current themes, page controls, selected-word narration, automatic page following, sound settings, book menus, notifications and tutorial.
- Android's installed text-to-speech voices, selected through the reader's voice control.
- A local library, reading position and preferences retained after closing the app.
- Android media controls for play/pause and silent 10-second skips, with a background narration service.
- Separate Favorites and Saved filters, a profile settings gear and elapsed reading/listening time.

Scanned PDFs still need text recognition, which this reader does not provide. Voice quality and available languages depend on the phone's speech engine and downloaded voices. Some phone voices require internet access.

This build has no live sign-in, cloud narration, membership purchase, Ask Echo, server inbox or library export. It makes no requests to paid narration APIs. Reading plans and local notices work without the server. Keep original copies of imported books: uninstalling this test app or clearing its data removes its local library.

## Install

1. Copy the latest test APK to the Android phone and open it from Files. Install it as an update over **EchoReader Test** to keep its library; do not uninstall the older test app first.
2. If Android asks, allow that file app to install this APK, then install **EchoReader Test**.
3. Open a sample, choose a phone voice, and tap Listen. Try Done while it reads, a word inside the book, imports and changing themes.

Android 8.0 or later is required. This is a locally signed test APK, not a Google Play release. Version 1.1-test adds a native foreground playback service and media session. Its full text queue continues independently of the web screen, and it pauses for audio focus loss and disconnected headphones. The playback notification is silent. System controls, locked-screen playback and battery behavior still need verification on a real phone; Android's presentation varies by phone.

## Rebuild on Windows

Prerequisites: Node 24, a JDK with `javac`, Android SDK Platform 34 and Build Tools 34.0.0. The tools already installed on this laptop are used; Gradle and a new framework are not needed for this small test wrapper.

From the repository folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File android-test/build-test-apk.ps1
```

The script bundles an explicit list of reader assets, compiles the native WebView/file picker/speech bridge, packages and aligns the APK, then signs and verifies it. The output is `.tmp/android-test/EchoReader-Test.apk`. The test signing key is local and ignored by Git; keep it to install future test updates over this build.

`-SdkRoot` and `-JavaHome` can override tool locations. Java configuration is changed only inside the build process. The first build downloads the pinned PDF.js parser, worker and license over verified HTTPS; subsequent builds reuse the local cache. The bundled parser has generated-code evaluation disabled.

Generated assets and binaries are ignored. The website and PHP services are not deployed or modified by this build command. Store signing, connected services and a production mobile build are separate work.
