package rw.gov.ruli.lab;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import java.io.OutputStream;
import java.util.Locale;

/** Saves Blob exports made by the trusted Lab Systems page into the public Downloads folder. */
final class DownloadBridge {
    private final Context context;

    DownloadBridge(Context context) {
        this.context = context.getApplicationContext();
    }

    @JavascriptInterface
    public boolean saveBase64(String filename, String mimeType, String base64) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || base64 == null) return false;

        final byte[] bytes;
        try {
            bytes = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            return false;
        }

        ContentResolver resolver = context.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeFilename(filename));
        values.put(MediaStore.MediaColumns.MIME_TYPE, safeMimeType(mimeType));
        values.put(MediaStore.MediaColumns.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/Lab Systems");
        values.put(MediaStore.MediaColumns.IS_PENDING, 1);

        Uri file = null;
        try {
            file = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (file == null) return false;
            try (OutputStream output = resolver.openOutputStream(file, "w")) {
                if (output == null) throw new IllegalStateException("Downloads provider did not open the file");
                output.write(bytes);
                output.flush();
            }
            ContentValues ready = new ContentValues();
            ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
            if (resolver.update(file, ready, null, null) < 1) {
                throw new IllegalStateException("Downloads provider did not publish the file");
            }
            return true;
        } catch (Exception e) {
            if (file != null) {
                try { resolver.delete(file, null, null); } catch (Exception ignored) { }
            }
            return false;
        }
    }

    private static String safeFilename(String filename) {
        String safe = filename == null ? "" : filename.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        while (safe.startsWith(".")) safe = safe.substring(1);
        if (safe.length() > 180) safe = safe.substring(0, 180);
        return safe.isEmpty() ? "lab-export.bin" : safe;
    }

    private static String safeMimeType(String mimeType) {
        String type = mimeType == null ? "" : mimeType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        return type.matches("[a-z0-9!#$&^_.+-]+/[a-z0-9!#$&^_.+-]+")
                ? type : "application/octet-stream";
    }
}
