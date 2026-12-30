package com.powergenerationmur.brief;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;

/** Shows the bundled index.html. The page is served from inside the app, so it opens with no connection. */
public class Main extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/";
    private static final int PICK = 1, SAVE = 2, MIC = 3;
    private WebView web;
    private ValueCallback<Uri[]> picking;
    private String saving;
    private PermissionRequest hearing;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xff212428);
        /* Android 15 draws apps under the status and navigation bars and the keyboard; keep the page clear of them */
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets i) {
                v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
                return i.consumeSystemWindowInsets();
            }
        });
        web = new WebView(this);
        web.setBackgroundColor(0xff212428);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); /* the opening plays its few notes by itself */
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Phone(), "BriefAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    /* the page adds a history entry for every open sheet, so Back closes the sheet first */
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            /* no app on this phone can open it */
        }
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            if ("/".equals(u.getPath()) || "/index.html".equals(u.getPath())) {
                try {
                    return new WebResourceResponse("text/html", "utf-8", getAssets().open("index.html"));
                } catch (IOException e) {
                    /* falls through to not found */
                }
            }
            String p = u.getPath() == null ? "" : u.getPath();
            if (p.matches("/(f/[a-z0-9-]+\\.(woff2|png|json|webp)|icon\\.png)")) {
                try {
                    return new WebResourceResponse(p.endsWith("png") ? "image/png" : p.endsWith("webp") ? "image/webp" : p.endsWith("json") ? "application/json" : "font/woff2", null, getAssets().open(p.substring(1)));
                } catch (IOException e) {
                    /* falls through to not found */
                }
            }
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
        }

        /* links to other sites open in the browser, where the address can be seen */
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, String url) {
            Uri u = Uri.parse(url);
            if (HOST.equals(u.getHost())) return false;
            if ("https".equals(u.getScheme()) || "http".equals(u.getScheme())) open(new Intent(Intent.ACTION_VIEW, u));
            else if ("tel".equals(u.getScheme())) open(new Intent(Intent.ACTION_DIAL, u));
            else if ("mailto".equals(u.getScheme())) open(new Intent(Intent.ACTION_SENDTO, u));
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        /* the microphone alone, and only for the page inside the app; the phone asks the reader the first time */
        @Override
        public void onPermissionRequest(final PermissionRequest r) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    String[] w = r.getResources();
                    if (!HOST.equals(r.getOrigin().getHost()) || w.length != 1 || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(w[0])) {
                        r.deny();
                    } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        r.grant(w);
                    } else {
                        if (hearing != null) hearing.deny();
                        hearing = r;
                        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC);
                    }
                }
            });
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest r) {
            if (r == hearing) hearing = null;
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = cb;
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            try {
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                picking = null;
                return false;
            }
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] got) {
        if (code != MIC || hearing == null) return;
        if (got.length > 0 && got[0] == PackageManager.PERMISSION_GRANTED) hearing.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        else hearing.deny();
        hearing = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        Uri u = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK && picking != null) {
            picking.onReceiveValue(u == null ? null : new Uri[] {u});
            picking = null;
        } else if (code == SAVE) {
            if (u != null && saving != null) {
                try {
                    OutputStream o = getContentResolver().openOutputStream(u);
                    try {
                        o.write(saving.getBytes("UTF-8"));
                    } finally {
                        o.close();
                    }
                    web.evaluateJavascript("window.briefSaved&&briefSaved(true)", null);
                } catch (Exception e) {
                    web.evaluateJavascript("window.briefSaved&&briefSaved(false)", null);
                }
            }
            saving = null;
        }
    }

    /** What the page may ask the phone to do. Every action shows the phone's own screen except copying. */
    private class Phone {
        @JavascriptInterface
        public void share(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    open(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null));
                }
            });
        }

        /** Opens a broker's own app when it is installed, or its store page. Only packages named in the manifest can be seen. */
        @JavascriptInterface
        public void openApp(final String pkg, final String page) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent i = getPackageManager().getLaunchIntentForPackage(pkg);
                    if (i == null && page != null && page.startsWith("https://")) i = new Intent(Intent.ACTION_VIEW, Uri.parse(page));
                    if (i != null) open(i);
                }
            });
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ((ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Brief", text));
                }
            });
        }

        @JavascriptInterface
        public void save(final String name, final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    saving = text;
                    try {
                        startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE);
                    } catch (ActivityNotFoundException e) {
                        saving = null;
                    }
                }
            });
        }
    }
}
