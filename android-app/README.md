# Lab Systems Android test wrapper

Android 12 (API 31) or newer. This debug-signed test APK opens `https://lab.smhnklvn.workers.dev/` in an Android WebView and requires a network connection on first use. Subsequent site UI updates are delivered by the website's normal update/cache mechanism, not by installing a new APK. Android app code and permissions require a new APK.

**Not yet a production release.** GitHub Actions generates a fresh debug signing key for each build. Do not install a later debug build over an existing one or uninstall an existing build to force an update: Android will reject a different signature, and uninstalling can erase app-only offline work. A durable release needs a privately managed, stable signing key and a secure release/update process. Never commit signing keys.

App storage is separate from Chrome and other installations. Existing browser-only records, passwords, queues, and private names are not automatically transferred. Do not delete browser data. Sync may run while the site is open; there is no Android background sync worker and no guarantee that sync runs while closed. Legacy role checks and access policies remain as deployed; this wrapper does not add server-enforced MFA or fix unfinished sysadmin login.

External HTTPS links open in a browser. Email recovery links may open in another browser rather than the app, which can prevent browser-local recovery from applying to the app. Downloads/printing and real-device offline behaviour require testing before relying on this build for laboratory work.

The GitHub Actions workflow uploads a zip containing the APK as a test artifact (retained 90 days). A GitHub account may be needed to download it. Install only after reviewing these limitations; Android may warn about installing an APK outside the Play Store.

The CI smoke test installs and launches the APK on a fresh Android 12 emulator, force-stops and relaunches it without clearing data. It does not establish that login, offline persistence, report loading, export or synchronization work on real devices. The APK artifact is the same build tested in that workflow run.

A manually dispatched Android APK workflow publishes its emulator-tested debug build as a public GitHub prerelease, with a direct APK asset. This remains a test: each manual run produces a different debug signature and cannot safely upgrade a previous installation. No release signing key is stored in this repository.
