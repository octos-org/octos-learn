# Android test APK

This wrapper targets Android 8.0 (API 26). It serves the Vite build from the
APK under the virtual HTTPS origin `https://learn.pitun.cc/`; `/api/`,
`/private-asr/`, WebSocket, and health traffic continue to use the live server.
The Android Vite mode reads `.env.android`, which deliberately enables the same
private-ASR and hosted-TTS services as the public web build.

## Direct Android narration TTS

The APK does not contain the Volcengine App ID or access token. After the user
is authenticated, the packaged web app fetches `/api/learn/tts/native-config`
over the trusted HTTPS origin and hands the response to the native bridge. The
bridge encrypts the configuration with an app-owned Android Keystore AES key
before saving it to private preferences. A temporary refresh failure keeps the
last valid encrypted configuration; an explicit disabled response clears it.

The hosted-TTS service remains the source of truth for `VOLC_TTS_APPID`,
`VOLC_TTS_TOKEN`, `VOLC_TTS_CLUSTER`, and `VOLC_TTS_VOICE`. The native config
endpoint requires the same authenticated Octos session as synthesis, sends
`Cache-Control: no-store`, and is enabled only for profiles using the platform
voice while platform TTS is enabled.

The native bridge shares in-flight downloads, prefetches the next narration,
and stores completed clips in the application's private files directory so
course replay and app upgrades do not synthesize unchanged narration again.
The LRU is bounded to 512 clips or 512 MiB. Its key includes the platform app,
cluster, voice, encoding, speed, and normalized narration text, so a voice
configuration change cannot replay stale audio. Connect and read timeouts are
15 and 45 seconds. Cancelling or advancing a lesson also stops playback.

## Build

```bash
pnpm build:apk:debug
```

The APK is written to:

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

Install or replace it over ADB:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Useful device diagnostics:

```bash
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
adb shell getprop ro.product.cpu.abi
adb shell dumpsys webviewupdate
```

The debug APK enables WebView inspection. With the display connected over ADB,
open `chrome://inspect/#devices` on a development computer to inspect console
errors and network requests.

## Unit tests

Rules that need no Android classes, such as where native ink may start (`NativeInkRegions`), have JUnit tests under `android/app/src/test`:

```bash
./android/gradlew -p android testDebugUnitTest
```

## Side-by-side TV test build

`tvtest` builds a separate test app, **Octos Learn 测试** (`cc.pitun.learn.tvtest`; not `.test`, which is the instrumentation test package). It installs beside the released app and never replaces it, so the released app's data on the device stays untouched. Use it to try the current `main` on the TV before a release.

What it is:
- **The full Octos Learn**, opening on the usual home page (the course launcher), with the same features as the released app.
- **The Arcade place in the navigation** (游戏厅), turned on by `VITE_ARCADE_ENTRY=true`. It shows with or without an account, because the Arcade needs no login or server. The public web build leaves the flag off.
- **Debuggable** and signed with the local debug key, like `assembleDebug`, so WebView inspection works.

It uses the same local-first rules as the released app:
- **Without the server:** the home page, the embedded courses (no account needed) and the Arcade all work.
- **Needing the server:** signing in, blank whiteboards, generated lessons and the academy pages.

### Build

The build needs JDK 17 and the Android SDK (platform 35, build tools and platform tools):

```bash
brew install openjdk@17
brew install --cask android-commandlinetools
export JAVA_HOME=/opt/homebrew/opt/openjdk@17
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$PATH"
sdkmanager --sdk_root="$ANDROID_HOME" --licenses
sdkmanager --sdk_root="$ANDROID_HOME" "platform-tools" "platforms;android-35" "build-tools;34.0.0" "build-tools;35.0.0"

pnpm build:apk:tvtest
```

The APK is written to `android/app/build/outputs/apk/tvtest/app-tvtest.apk`.

**When the public server is down:** the embedded CoursePacks normally download from it. A release APK built from the same lock already holds the exact archives, so copy them into the build cache first. The build still checks every archive's SHA-256 and size against `embedded-course-packs.json`.

```bash
gh release download v0.1.5 -p "Octos-Learn-v0.1.5.apk" -D /tmp/octos-release
python3 - /tmp/octos-release/Octos-Learn-v0.1.5.apk <<'PY'
import hashlib, json, os, sys, zipfile
apk = zipfile.ZipFile(sys.argv[1])
lock = json.load(open("android/embedded-course-packs.json"))
out = "node_modules/.cache/course-packs"
os.makedirs(out, exist_ok=True)
for p in lock["packs"]:
    data = apk.read(f"assets/course-packs/embedded/{p['packId']}/{p['version']}/archive.ocpack")
    assert hashlib.sha256(data).hexdigest() == p["archiveSha256"] and len(data) == p["archiveBytes"], p["packId"]
    open(f"{out}/{p['packId']}-{p['version']}-{p['archiveSha256']}.ocpack", "wb").write(data)
PY
```

### Install and open

```bash
adb connect <tv-ip>:5555
adb -s <tv-ip>:5555 install -r android/app/build/outputs/apk/tvtest/app-tvtest.apk
adb -s <tv-ip>:5555 shell am start -n cc.pitun.learn.tvtest/cc.pitun.learn.MainActivity
```

**On a 4K screen, draw the app at 1080p.** The meeting TV (3840×2160 at 30 Hz, Mali-G52) otherwise draws every page layer at 4× the CSS size. At 1080p the Arcade's tap rounds ran at 28–30 fps instead of 24–30 (2026-12-01). Android's downscale switches can be set from adb because the test app is debuggable. They are saved for this package and survive reinstalls and reboots:

```bash
adb -s <tv-ip>:5555 shell am compat enable DOWNSCALED cc.pitun.learn.tvtest
adb -s <tv-ip>:5555 shell am compat enable DOWNSCALE_50 cc.pitun.learn.tvtest
# back to full resolution:
adb -s <tv-ip>:5555 shell am compat reset-all cc.pitun.learn.tvtest
```

Check: `devicePixelRatio` in the page is 2 instead of 4. The released app can't switch this on itself. `DO_NOT_DOWNSCALE_TO_1080P_ON_TV` doesn't apply on this TV, because it doesn't report the `android.software.leanback` feature.

To remove it:

```bash
adb -s <tv-ip>:5555 uninstall cc.pitun.learn.tvtest
```

## Embedded CoursePacks (Local-First)

All APK builds share the same package name (`cc.pitun.learn`) and codebase.
The build embeds a locked snapshot of reviewed CoursePacks defined in
`android/embedded-course-packs.json`. The build downloads those immutable
archives, validates their identities, SHA-256 digests, byte counts, and offline
narration audio, and embeds them directly in the APK assets.

Embedded course discovery and playback use the embedded catalog and archives
first (Local-First). They do not require an account or network access, and play
offline smoothly. Courses not embedded in the APK fall back to local IndexedDB
cache or are downloaded from the server on demand.

To pin a new course or update a course version in the embedded lockfile:

```bash
pnpm pin:embedded-course <packId> [version]
# or from a local archive:
pnpm pin:embedded-course --archive /path/to/course.ocpack
```
