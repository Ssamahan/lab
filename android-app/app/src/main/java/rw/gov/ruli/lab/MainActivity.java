package rw.gov.ruli.lab;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/** Minimal HTTPS-only wrapper. WebView storage is separate from Chrome. */
public class MainActivity extends Activity {
    private static final String HOME = "https://lab.smhnklvn.workers.dev/";
    private static final int PICK_FILE = 41;
    private static final String TAG = "LabSystemsActivity";
    private static final String WEB_STATE = "rw.gov.ruli.lab.WEB_STATE";
    private static final String WEB_URL = "rw.gov.ruli.lab.WEB_URL";
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Runnable backFallback;
    private boolean backCheckPending;

    private boolean isSite(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
                && "lab.smhnklvn.workers.dev".equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null;
    }
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (BuildConfig.DEBUG) Log.d(TAG, "onCreate");
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Only Android-granted document URIs are accessible.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isSite(uri)) return false;
                if (!request.isForMainFrame()) return true;
                if (!"https".equalsIgnoreCase(uri.getScheme())) return true;
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "No browser available", Toast.LENGTH_SHORT).show(); }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try { startActivityForResult(params.createIntent(), PICK_FILE); return true; }
                catch (ActivityNotFoundException e) { fileCallback = null; return false; }
            }
        });
        setContentView(web);
        boolean restored = false;
        if (state != null) {
            String savedUrl = state.getString(WEB_URL);
            Bundle webState = state.getBundle(WEB_STATE);
            // Only restore a WebView history whose saved top-level URL belongs to this app.
            if (savedUrl != null && isSite(Uri.parse(savedUrl)) && webState != null) {
                restored = web.restoreState(webState) != null;
                String restoredUrl = web.getUrl();
                restored = restored && restoredUrl != null && isSite(Uri.parse(restoredUrl));
            }
        }
        if (!restored) web.loadUrl(HOME);
        if (BuildConfig.DEBUG) Log.d(TAG, restored ? "Restored WebView state" : "Loaded home URL");
    }
    @Override protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) {
            String currentUrl = web.getUrl();
            if (currentUrl != null && isSite(Uri.parse(currentUrl))) {
                Bundle webState = new Bundle();
                if (web.saveState(webState) != null) {
                    outState.putBundle(WEB_STATE, webState);
                    outState.putString(WEB_URL, currentUrl);
                }
            }
        }
    }
    @Override public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (BuildConfig.DEBUG) Log.d(TAG, "onConfigurationChanged orientation=" + newConfig.orientation);
        if (web != null) {
            // The Activity and its WebView remain alive; normal view/layout dispatch
            // updates the web viewport without reloading the current route.
            web.requestLayout();
            web.invalidate();
        }
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        if (backCheckPending) return;
        backCheckPending = true;
        backFallback = () -> {
            if (!backCheckPending) return;
            backCheckPending = false;
            backFallback = null;
            defaultBack();
        };
        mainHandler.postDelayed(backFallback, 350);
        web.evaluateJavascript(
                "(function(){return !!(window.LS&&LS.ui&&typeof LS.ui.handleBack==='function'&&LS.ui.handleBack());})()",
                value -> {
                    if (!backCheckPending) return;
                    backCheckPending = false;
                    if (backFallback != null) mainHandler.removeCallbacks(backFallback);
                    backFallback = null;
                    if ("true".equals(value)) {
                        if (BuildConfig.DEBUG) Log.d(TAG, "Back closed the top UI layer");
                        return;
                    }
                    defaultBack();
                });
    }
    private void defaultBack() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
    @Override protected void onDestroy() {
        if (BuildConfig.DEBUG) Log.d(TAG, "onDestroy");
        if (backFallback != null) mainHandler.removeCallbacks(backFallback);
        backFallback = null;
        backCheckPending = false;
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = null;
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
