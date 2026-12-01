package com.astrosoftwaremoon.astrodeck;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/** Funciones nativas de AstroDeck para Android: compartir pantalla, control y actualizaciones. */
@CapacitorPlugin(name = "AstroNative")
public class AstroNativePlugin extends Plugin {

    private static final String UPDATE_PREFIX = "https://github.com/AstroSoftwareMoon/AstroDeck/releases/";
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean downloading = false;

    // ---------- Compartir pantalla ----------

    @PluginMethod
    public void startCapture(PluginCall call) {
        if (ScreenCaptureService.running != null) {
            ScreenCaptureService.running.setOptions(call.getInt("maxSize", 1280), call.getInt("fps", 12), call.getInt("quality", 60));
            call.resolve();
            return;
        }
        MediaProjectionManager mpm = (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        startActivityForResult(call, mpm.createScreenCaptureIntent(), "onProjectionResult");
    }

    @ActivityCallback
    private void onProjectionResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("denied");
            return;
        }
        ScreenCaptureService.listener = new ScreenCaptureService.FrameListener() {
            @Override
            public void onFrame(String jpegBase64, int width, int height) {
                JSObject o = new JSObject();
                o.put("data", jpegBase64);
                o.put("width", width);
                o.put("height", height);
                main.post(() -> notifyListeners("frame", o));
            }

            @Override
            public void onStopped(String reason) {
                JSObject o = new JSObject();
                o.put("reason", reason);
                main.post(() -> notifyListeners("captureStopped", o));
            }
        };
        Intent i = new Intent(getContext(), ScreenCaptureService.class);
        i.putExtra(ScreenCaptureService.EXTRA_CODE, result.getResultCode());
        i.putExtra(ScreenCaptureService.EXTRA_DATA, result.getData());
        i.putExtra(ScreenCaptureService.EXTRA_MAX, call.getInt("maxSize", 1280));
        i.putExtra(ScreenCaptureService.EXTRA_FPS, call.getInt("fps", 12));
        i.putExtra(ScreenCaptureService.EXTRA_QUALITY, call.getInt("quality", 60));
        try {
            ContextCompat.startForegroundService(getContext(), i);
            call.resolve();
        } catch (Exception e) {
            call.reject("service: " + e.getMessage());
        }
    }

    /** La web ya ha pintado la última imagen: se puede mandar la siguiente. */
    @PluginMethod
    public void frameAck(PluginCall call) {
        ScreenCaptureService.waitingAck = false;
        call.resolve();
    }

    @PluginMethod
    public void setCaptureOptions(PluginCall call) {
        ScreenCaptureService s = ScreenCaptureService.running;
        if (s != null) s.setOptions(call.getInt("maxSize", 1280), call.getInt("fps", 12), call.getInt("quality", 60));
        call.resolve();
    }

    @PluginMethod
    public void stopCapture(PluginCall call) {
        getContext().stopService(new Intent(getContext(), ScreenCaptureService.class));
        call.resolve();
    }

    // ---------- Control (servicio de accesibilidad) ----------

    @PluginMethod
    public void controlStatus(PluginCall call) {
        JSObject o = new JSObject();
        o.put("enabled", ControlService.instance != null);
        o.put("sharing", ScreenCaptureService.running != null);
        call.resolve(o);
    }

    @PluginMethod
    public void openControlSettings(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }

    @PluginMethod
    public void input(PluginCall call) {
        ControlService svc = ControlService.instance;
        if (svc == null) { call.reject("control-disabled"); return; }
        JSObject msg = call.getData();
        main.post(() -> svc.handle(msg));
        call.resolve();
    }

    // ---------- Actualizaciones ----------

    @PluginMethod
    public void canInstallUpdates(PluginCall call) {
        JSObject o = new JSObject();
        o.put("allowed", Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls());
        call.resolve(o);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 26) {
            Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    /** Descarga el APK de la nueva versión (solo desde las Releases oficiales) y abre el instalador del sistema. */
    @PluginMethod
    public void installUpdate(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith(UPDATE_PREFIX) || !url.endsWith(".apk")) { call.reject("bad-url"); return; }
        if (downloading) { call.reject("busy"); return; }
        downloading = true;
        new Thread(() -> {
            HttpURLConnection con = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("cache");
                File apk = new File(dir, "AstroDeck-update.apk");
                URL u = new URL(url);
                int redirects = 0;
                while (true) {
                    con = (HttpURLConnection) u.openConnection();
                    con.setInstanceFollowRedirects(false);
                    con.setConnectTimeout(15000);
                    con.setReadTimeout(30000);
                    int code = con.getResponseCode();
                    if (code >= 300 && code < 400 && redirects++ < 5) {
                        String loc = con.getHeaderField("Location");
                        con.disconnect();
                        u = new URL(u, loc);
                        if (!"https".equals(u.getProtocol())) throw new Exception("insecure redirect");
                        continue;
                    }
                    if (code != 200) throw new Exception("HTTP " + code);
                    break;
                }
                long total = con.getContentLengthLong();
                long done = 0;
                long lastEmit = 0;
                try (InputStream in = con.getInputStream(); OutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 250) {
                            lastEmit = now;
                            JSObject p = new JSObject();
                            p.put("done", done);
                            p.put("total", total);
                            main.post(() -> notifyListeners("updateProgress", p));
                        }
                    }
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                main.post(() -> {
                    try {
                        getContext().startActivity(i);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("installer: " + e.getMessage());
                    }
                });
            } catch (Exception e) {
                call.reject("download: " + e.getMessage());
            } finally {
                if (con != null) con.disconnect();
                downloading = false;
            }
        }).start();
    }
}
