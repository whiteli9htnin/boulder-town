package com.bouldertown.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.pm.PackageInstaller;
import android.database.Cursor;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28)
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#06070a"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("file".equals(u.getScheme())) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, u));
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        IntentFilter f = new IntentFilter(INSTALL_ACTION);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(installDone, f, Context.RECEIVER_NOT_EXPORTED); else registerReceiver(installDone, f);
        web.loadUrl("file:///android_asset/index.html");
    }

    private void hideBars() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }

    @Override
    public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) hideBars();
    }

    /* Self-update: the page checks GitHub Releases and calls Android.update(apkUrl).
       DownloadManager fetches the APK. Its progress is polled here (no reliance on the
       download-complete broadcast), then the APK is handed to the system installer
       through a PackageInstaller session, which asks the user to confirm. */
    private static final String INSTALL_ACTION = "com.bouldertown.app.INSTALL_DONE";
    private final Handler ui = new Handler(Looper.getMainLooper());
    private long dlId = -1;
    private File dlFile = null, pendingApk = null;

    private void js(String code) { runOnUiThread(() -> web.evaluateJavascript(code, null)); }

    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (dlId < 0) return;
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            Cursor c = dm.query(new DownloadManager.Query().setFilterById(dlId));
            if (c == null || !c.moveToFirst()) { if (c != null) c.close(); dlId = -1; js("updateFailed('The download was cancelled.')"); return; }
            int st = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long got = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long all = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            int reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
            c.close();
            if (st == DownloadManager.STATUS_SUCCESSFUL) { dlId = -1; js("updateProgress(100)"); install(dlFile); return; }
            if (st == DownloadManager.STATUS_FAILED) { dlId = -1; js("updateFailed('The download failed (code " + reason + ").')"); return; }
            if (all > 0) js("updateProgress(" + (int) (got*100/all) + ")");
            ui.postDelayed(this, 500);
        }
    };

    private void install(File apk) {
        if (apk == null || !apk.exists()) { js("updateFailed('The downloaded file is missing.')"); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
            // ask once for permission to install updates; the install continues when the user comes back
            pendingApk = apk;
            js("updateNeedsPermission()");
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        pendingApk = null;
        new Thread(() -> {
            try {
                PackageInstaller pi = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                p.setAppPackageName(getPackageName());
                int id = pi.createSession(p);
                PackageInstaller.Session ss = pi.openSession(id);
                try (InputStream in = new FileInputStream(apk); OutputStream out = ss.openWrite("app", 0, apk.length())) {
                    byte[] buf = new byte[65536]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n); ss.fsync(out);
                }
                Intent cb = new Intent(INSTALL_ACTION).setPackage(getPackageName());
                int fl = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
                ss.commit(PendingIntent.getBroadcast(MainActivity.this, id, cb, fl | PendingIntent.FLAG_UPDATE_CURRENT).getIntentSender());
                ss.close();
                js("updateInstalling()");
            } catch (Exception e) {
                js("updateFailed('Could not start the installer.')");
            }
        }).start();
    }

    private final BroadcastReceiver installDone = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
                if (confirm != null) { confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); startActivity(confirm); }
            } else if (st != PackageInstaller.STATUS_SUCCESS) {
                js("updateFailed('The update was not installed.')");
            }
        }
    };

    class Bridge {
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "0"; }
        }
        @JavascriptInterface public void update(String url) {
            if (!url.startsWith("https://github.com/whiteli9htnin/boulder-town/")) return;
            ui.post(() -> {
                if (dlId >= 0) return;   // already downloading
                File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir != null) { File[] old = dir.listFiles(); if (old != null) for (File o : old) o.delete(); }
                dlFile = new File(dir, "BoulderTown-" + System.currentTimeMillis() + ".apk");
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
                r.setTitle("Boulder Town update");
                r.setMimeType("application/vnd.android.package-archive");
                r.setDestinationUri(Uri.fromFile(dlFile));
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE);
                dlId = dm.enqueue(r);
                ui.postDelayed(poll, 500);
            });
        }
    }

    @Override
    protected void onPause() { super.onPause(); web.onPause(); web.pauseTimers(); }

    @Override
    protected void onResume() {
        super.onResume(); web.onResume(); web.resumeTimers(); hideBars();
        if (pendingApk != null && (Build.VERSION.SDK_INT < 26 || getPackageManager().canRequestPackageInstalls())) install(pendingApk);
        if (dlId >= 0) { ui.removeCallbacks(poll); ui.post(poll); }
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(installDone); } catch (Exception ignored) {}
        super.onDestroy();
    }
}
