'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const java=fs.readFileSync('../android-app/app/src/main/java/rw/gov/ruli/lab/MainActivity.java','utf8'),manifest=fs.readFileSync('../android-app/app/src/main/AndroidManifest.xml','utf8'),gradle=fs.readFileSync('../android-app/app/build.gradle','utf8');
assert.match(gradle,/minSdk\s+31\b/);assert.match(gradle,/targetSdk\s+35\b/);assert.match(manifest,/usesCleartextTraffic="false"/);assert.match(manifest,/allowBackup="false"/);assert.match(java,/https:\/\/lab\.smhnklvn\.workers\.dev\//);assert.match(java,/MIXED_CONTENT_NEVER_ALLOW/);assert.match(java,/setAllowFileAccess\(false\)/);assert(!/addJavascriptInterface/.test(java));assert(!/clearCache\(|clearHistory\(|deleteDatabase\(/.test(java));assert.match(java,/isForMainFrame/);
console.log('android-wrapper218: Android 12, fixed HTTPS origin and conservative storage settings verified statically');
