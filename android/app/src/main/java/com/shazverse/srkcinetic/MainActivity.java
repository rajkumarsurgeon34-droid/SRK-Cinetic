package com.shazverse.srkcinetic;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * SRK Cinetic — Android shell. The whole studio (script, animation, music, recording) lives in
 * assets/www. This side adds: saving videos to Movies/SRK Cinetic, open/share, keeping the
 * screen on while a video records, "Share text to SRK Cinetic" and the back button.
 */
public class MainActivity extends AppCompatActivity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final String FOLDER = "SRK Cinetic";

    private WebView web;
    private boolean pageReady = false;
    private String pendingShare = null;

    /** Files being written in pieces, and finished files, by id. */
    private final Map<String, OutputStream> open = new HashMap<>();
    private final Map<String, Uri> uris = new HashMap<>();
    private final Map<String, String> mimes = new HashMap<>();
    private final Map<String, String> names = new HashMap<>();
    private int seq = 0;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(web, (v, insets) -> {
            Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false); // the film's music starts from the Play button

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                WebResourceResponse r = loader.shouldInterceptRequest(req.getUrl());
                String path = req.getUrl().getPath();
                if (r != null && path != null) {
                    if (path.endsWith(".mjs") || path.endsWith(".js")) r.setMimeType("text/javascript");
                    else if (path.endsWith(".ttf")) r.setMimeType("font/ttf");
                }
                return r;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                if (pendingShare != null) { deliverShare(pendingShare); pendingShare = null; }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                openExternal(u);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) { request.deny(); }
        });
        web.addJavascriptInterface(new Bridge(), "SRKNative");
        web.loadUrl(START);
        handleShare(getIntent());

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                web.evaluateJavascript("window.srkBack ? window.srkBack() : false", value -> {
                    if (!"true".equals(value)) {
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                });
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleShare(intent);
    }

    private void handleShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) return;
        if (pageReady) deliverShare(text); else pendingShare = text;
    }

    private void deliverShare(String text) {
        web.evaluateJavascript("window.srkSharedText && window.srkSharedText(" + JSONObject.quote(text) + ")", null);
    }

    private void openExternal(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
    }

    private class Bridge {
        @JavascriptInterface
        public String version() { return BuildConfig.VERSION_NAME; }

        /** Start a new video file. Returns an id, or "ERR message". */
        @JavascriptInterface
        public synchronized String beginFile(String name, String mime) {
            try {
                String id = "v" + (++seq);
                String type = mime == null || mime.isEmpty() ? "video/mp4" : mime;
                Uri uri;
                OutputStream os;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, type);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/" + FOLDER);
                    cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    uri = cr.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, cv);
                    if (uri == null) return "ERR Could not create the video file";
                    os = cr.openOutputStream(uri);
                } else {
                    File dir = new File(getExternalFilesDir(Environment.DIRECTORY_MOVIES), "");
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                    File f = new File(dir, name);
                    os = new FileOutputStream(f);
                    uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                }
                if (os == null) return "ERR Could not open the video file";
                open.put(id, os);
                uris.put(id, uri);
                mimes.put(id, type);
                names.put(id, name);
                return id;
            } catch (Exception e) {
                return "ERR " + e.getMessage();
            }
        }

        @JavascriptInterface
        public synchronized String writeChunk(String id, String base64) {
            OutputStream os = open.get(id);
            if (os == null) return "ERR File is not open";
            try { os.write(Base64.decode(base64, Base64.DEFAULT)); return "OK"; }
            catch (Exception e) { return "ERR " + e.getMessage(); }
        }

        @JavascriptInterface
        public synchronized String endFile(String id) {
            OutputStream os = open.remove(id);
            if (os == null) return "ERR File is not open";
            try {
                os.close();
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    getContentResolver().update(uris.get(id), cv, null, null);
                    return "Saved to Movies/" + FOLDER + "/" + names.get(id) + " — it is in your Gallery.";
                }
                return "Saved in the app's Movies folder. Use Share to send it.";
            } catch (Exception e) {
                return "ERR " + e.getMessage();
            }
        }

        @JavascriptInterface
        public void openFile(String id) {
            Uri uri = uris.get(id);
            if (uri == null) return;
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, mimes.get(id));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try { startActivity(i); }
                catch (ActivityNotFoundException e) { Toast.makeText(MainActivity.this, "No video player found", Toast.LENGTH_SHORT).show(); }
            });
        }

        @JavascriptInterface
        public void shareFile(String id) {
            Uri uri = uris.get(id);
            if (uri == null) return;
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType(mimes.get(id));
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(i, "Share video"));
            });
        }

        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public void openUrl(String url) {
            if (url != null && (url.startsWith("https://") || url.startsWith("http://"))) runOnUiThread(() -> openExternal(Uri.parse(url)));
        }
    }
}
