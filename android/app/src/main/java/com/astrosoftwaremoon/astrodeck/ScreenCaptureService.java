package com.astrosoftwaremoon.astrodeck;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.SystemClock;
import android.util.Base64;
import android.util.DisplayMetrics;
import android.view.WindowManager;

import androidx.core.app.NotificationCompat;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

/**
 * Comparte la pantalla de Android: MediaProjection -> ImageReader -> JPEG -> interfaz web (que lo envía por WebRTC).
 * Es un servicio en primer plano con notificación visible y botón para detenerlo en cualquier momento.
 */
public class ScreenCaptureService extends Service {

    public interface FrameListener {
        void onFrame(String jpegBase64, int width, int height);
        void onStopped(String reason);
    }

    public static final String EXTRA_CODE = "code";
    public static final String EXTRA_DATA = "data";
    public static final String EXTRA_MAX = "max";
    public static final String EXTRA_FPS = "fps";
    public static final String EXTRA_QUALITY = "quality";
    public static final String ACTION_STOP = "com.astrosoftwaremoon.astrodeck.STOP_SHARE";

    private static final String CHANNEL = "astrodeck_share";
    private static final int NOTIFICATION_ID = 4242;

    static volatile FrameListener listener;
    static volatile ScreenCaptureService running;
    /** La interfaz web confirma cada imagen: así nunca se acumulan si el móvil va justo. */
    static volatile boolean waitingAck = false;
    static volatile long sentAt = 0;

    private MediaProjection projection;
    private VirtualDisplay display;
    private ImageReader reader;
    private HandlerThread thread;
    private Handler handler;
    private int maxSize = 1280;
    private int quality = 60;
    private long minInterval = 1000 / 12;
    private long lastFrame = 0;
    private long lastSent = 0;
    private int lastHash = 0;
    private int width;
    private int height;
    private int dpi;
    private String stopReason = "stopped";

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            stopReason = "user";
            stopSelf();
            return START_NOT_STICKY;
        }
        // Android 14+: hay que estar en primer plano ANTES de pedir la proyección.
        startInForeground();
        if (projection != null) { applyOptions(intent); return START_NOT_STICKY; }

        int code = intent.getIntExtra(EXTRA_CODE, 0);
        Intent data;
        if (Build.VERSION.SDK_INT >= 33) data = intent.getParcelableExtra(EXTRA_DATA, Intent.class);
        else data = intent.getParcelableExtra(EXTRA_DATA);
        applyOptions(intent);

        thread = new HandlerThread("astrodeck-capture");
        thread.start();
        handler = new Handler(thread.getLooper());

        try {
            MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE);
            projection = mpm.getMediaProjection(code, data);
        } catch (Exception e) {
            projection = null;
        }
        if (projection == null) {
            stopReason = "denied";
            stopSelf();
            return START_NOT_STICKY;
        }
        projection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                stopReason = "system";
                stopSelf();
            }
        }, handler);

        computeSize();
        reader = newReader();
        display = projection.createVirtualDisplay("AstroDeck", width, height, dpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.getSurface(), null, handler);
        running = this;
        waitingAck = false;
        return START_NOT_STICKY;
    }

    private void applyOptions(Intent intent) {
        maxSize = clamp(intent.getIntExtra(EXTRA_MAX, maxSize), 480, 2560);
        quality = clamp(intent.getIntExtra(EXTRA_QUALITY, quality), 30, 90);
        int fps = clamp(intent.getIntExtra(EXTRA_FPS, 12), 2, 30);
        minInterval = 1000 / fps;
    }

    void setOptions(int max, int fps, int q) {
        maxSize = clamp(max, 480, 2560);
        quality = clamp(q, 30, 90);
        minInterval = 1000 / clamp(fps, 2, 30);
        if (handler != null) handler.post(this::resizeIfNeeded);
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    private void computeSize() {
        int w;
        int h;
        WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (Build.VERSION.SDK_INT >= 30) {
            Rect b = wm.getMaximumWindowMetrics().getBounds();
            w = b.width();
            h = b.height();
        } else {
            DisplayMetrics m = new DisplayMetrics();
            wm.getDefaultDisplay().getRealMetrics(m);
            w = m.widthPixels;
            h = m.heightPixels;
        }
        dpi = getResources().getDisplayMetrics().densityDpi;
        float scale = Math.min(1f, (float) maxSize / Math.max(w, h));
        width = Math.max(2, Math.round(w * scale) & ~1);
        height = Math.max(2, Math.round(h * scale) & ~1);
    }

    private ImageReader newReader() {
        ImageReader r = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        r.setOnImageAvailableListener(this::onImage, handler);
        return r;
    }

    /** Al girar el móvil cambia la forma de la pantalla: rehacemos el lienzo (la misma proyección). */
    private void resizeIfNeeded() {
        if (display == null) return;
        int ow = width;
        int oh = height;
        computeSize();
        if (ow == width && oh == height) return;
        ImageReader old = reader;
        reader = newReader();
        display.resize(width, height, dpi);
        display.setSurface(reader.getSurface());
        if (old != null) old.close();
        lastHash = 0;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (handler != null) handler.postDelayed(this::resizeIfNeeded, 250);
    }

    private void onImage(ImageReader r) {
        Image img = null;
        try {
            img = r.acquireLatestImage();
            if (img == null) return;
            long now = SystemClock.uptimeMillis();
            if (waitingAck && now - sentAt < 600) return;
            if (now - lastFrame < minInterval) return;
            lastFrame = now;

            Image.Plane plane = img.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            int w = img.getWidth();
            int h = img.getHeight();

            // Si nada ha cambiado no hace falta enviar (salvo una imagen por segundo para mantener vivo el vídeo).
            int hash = sample(buf);
            if (hash == lastHash && now - lastSent < 1000) return;
            lastHash = hash;

            int padded = rowStride / pixelStride;
            Bitmap full = Bitmap.createBitmap(padded, h, Bitmap.Config.ARGB_8888);
            buf.rewind();
            full.copyPixelsFromBuffer(buf);
            Bitmap frame = padded == w ? full : Bitmap.createBitmap(full, 0, 0, w, h);
            ByteArrayOutputStream out = new ByteArrayOutputStream(64 * 1024);
            frame.compress(Bitmap.CompressFormat.JPEG, quality, out);
            if (frame != full) frame.recycle();
            full.recycle();

            FrameListener l = listener;
            if (l != null) {
                waitingAck = true;
                sentAt = now;
                lastSent = now;
                l.onFrame(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP), w, h);
            }
        } catch (Exception ignored) {
            // Una imagen perdida no es grave: llegará la siguiente.
        } finally {
            if (img != null) img.close();
        }
    }

    private static int sample(ByteBuffer buf) {
        int n = buf.limit();
        int step = Math.max(4, (n / 4096) & ~3);
        int hsh = 17;
        for (int i = 0; i + 3 < n; i += step) hsh = hsh * 31 + buf.getInt(i);
        return hsh;
    }

    private void startInForeground() {
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, getString(R.string.share_channel), NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, ScreenCaptureService.class).setAction(ACTION_STOP), piFlags);
        PendingIntent open = PendingIntent.getActivity(this, 2, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), piFlags);
        Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_astrodeck)
            .setContentTitle(getString(R.string.share_title))
            .setContentText(getString(R.string.share_text))
            .setOngoing(true)
            .setColor(0xFFC400F0)
            .setContentIntent(open)
            .addAction(0, getString(R.string.share_stop), stop)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(NOTIFICATION_ID, n);
    }

    @Override
    public void onDestroy() {
        running = null;
        try { if (display != null) display.release(); } catch (Exception ignored) { }
        try { if (projection != null) projection.stop(); } catch (Exception ignored) { }
        try { if (reader != null) reader.close(); } catch (Exception ignored) { }
        if (thread != null) thread.quitSafely();
        display = null;
        projection = null;
        reader = null;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        FrameListener l = listener;
        if (l != null) l.onStopped(stopReason);
        super.onDestroy();
    }
}
