package rw.gov.ruli.lab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

@RunWith(AndroidJUnit4.class)
public class DownloadBridgeTest {
    @Test public void writesBlobBytesAndMimeToDownloads() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        ContentResolver resolver = context.getContentResolver();
        String filename = "lab-systems-export-test-" + System.currentTimeMillis() + ".xlsx";
        byte[] expected = new byte[]{0, 1, 2, 10, 13, 127, (byte) 0x80, (byte) 0xff};
        DownloadBridge bridge = new DownloadBridge(context);
        Uri saved = null;

        try {
            assertTrue("the native bridge should save a valid Blob payload",
                    bridge.saveBase64(filename,
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                            Base64.encodeToString(expected, Base64.NO_WRAP)));

            String[] columns = {
                    MediaStore.MediaColumns._ID,
                    MediaStore.MediaColumns.DISPLAY_NAME,
                    MediaStore.MediaColumns.MIME_TYPE,
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    MediaStore.MediaColumns.IS_PENDING
            };
            try (Cursor cursor = resolver.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    columns,
                    MediaStore.MediaColumns.DISPLAY_NAME + "=?",
                    new String[]{filename},
                    null)) {
                assertNotNull("Downloads should be queryable", cursor);
                assertTrue("the exported file should be visible in Downloads", cursor.moveToFirst());
                assertEquals(filename, cursor.getString(1));
                assertEquals("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", cursor.getString(2));
                assertTrue("the file should be in the Lab Systems Downloads folder", cursor.getString(3).contains("Lab Systems"));
                assertEquals("the file should be published, not left pending", 0, cursor.getInt(4));
                saved = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cursor.getLong(0));
            }

            byte[] actual;
            try (InputStream input = resolver.openInputStream(saved);
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                assertNotNull("the published export should be readable", input);
                byte[] buffer = new byte[1024];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                actual = output.toByteArray();
            }
            assertArrayEquals("the binary payload must be unchanged", expected, actual);
        } finally {
            if (saved != null) resolver.delete(saved, null, null);
        }
    }
}
