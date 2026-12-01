package com.astrosoftwaremoon.astrodeck;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.DisplayMetrics;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Control remoto de Android: convierte los clics, arrastres, la rueda y el texto que llegan del otro
 * equipo en gestos y acciones de accesibilidad. Solo funciona si el usuario activa el servicio
 * en Ajustes > Accesibilidad, y solo actúa mientras hay una sesión con permiso de control.
 */
public class ControlService extends AccessibilityService {

    static volatile ControlService instance;

    private float[] down;          // x, y del dedo al pulsar (píxeles)
    private long downAt;
    private final List<float[]> path = new ArrayList<>();
    private float lastX = -1;
    private float lastY = -1;
    private float scrollRest = 0;

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        super.onDestroy();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) { }

    @Override
    public void onInterrupt() { }

    private int[] screen() {
        WindowManager wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (Build.VERSION.SDK_INT >= 30) {
            Rect b = wm.getMaximumWindowMetrics().getBounds();
            return new int[] { b.width(), b.height() };
        }
        DisplayMetrics m = new DisplayMetrics();
        wm.getDefaultDisplay().getRealMetrics(m);
        return new int[] { m.widthPixels, m.heightPixels };
    }

    private float[] toPx(JSONObject msg) {
        int[] s = screen();
        double x = Math.max(0, Math.min(1, msg.optDouble("x", 0.5)));
        double y = Math.max(0, Math.min(1, msg.optDouble("y", 0.5)));
        return new float[] { (float) (x * (s[0] - 1)), (float) (y * (s[1] - 1)) };
    }

    /** Mensajes con el mismo formato que en escritorio: mm, md, mu, wh, kd, type, combo, reset. */
    void handle(JSONObject msg) {
        String t = msg.optString("t");
        switch (t) {
            case "mm": {
                float[] p = toPx(msg);
                lastX = p[0];
                lastY = p[1];
                if (down != null && path.size() < 400) path.add(p);
                break;
            }
            case "md": {
                down = toPx(msg);
                downAt = SystemClock.uptimeMillis();
                path.clear();
                path.add(down);
                break;
            }
            case "mu": {
                if (down == null) break;
                float[] up = toPx(msg);
                path.add(up);
                long dur = Math.max(1, SystemClock.uptimeMillis() - downAt);
                boolean moved = Math.hypot(up[0] - down[0], up[1] - down[1]) > 24;
                String button = msg.optString("b", "left");
                if ("right".equals(button)) {
                    stroke(singlePoint(down), 650);                 // clic derecho = pulsación larga
                } else if (!moved) {
                    stroke(singlePoint(down), dur >= 450 ? Math.min(dur, 3000) : 60);
                } else {
                    stroke(polyline(path), Math.max(120, Math.min(dur, 3000)));
                }
                down = null;
                path.clear();
                break;
            }
            case "wh": {
                scrollRest += (float) msg.optDouble("dy", 0);
                if (Math.abs(scrollRest) < 1) break;
                int[] s = screen();
                float steps = Math.max(-6, Math.min(6, scrollRest));
                scrollRest = 0;
                float cx = lastX >= 0 ? lastX : s[0] / 2f;
                float cy = lastY >= 0 ? lastY : s[1] / 2f;
                float dist = Math.min(s[1] * 0.4f, Math.abs(steps) * s[1] * 0.08f);
                // Rueda hacia abajo = el contenido sube = el dedo se desliza hacia arriba.
                float y0 = clampY(cy + (steps > 0 ? dist / 2 : -dist / 2), s[1]);
                float y1 = clampY(cy - (steps > 0 ? dist / 2 : -dist / 2), s[1]);
                Path p = new Path();
                p.moveTo(cx, y0);
                p.lineTo(cx, y1);
                stroke(p, 160);
                break;
            }
            case "kd": {
                String code = msg.optString("code");
                if ("Escape".equals(code) || "BrowserBack".equals(code)) performGlobalAction(GLOBAL_ACTION_BACK);
                else if ("Backspace".equals(code)) backspace();
                else if ("Enter".equals(code) || "NumpadEnter".equals(code)) enter();
                else if ("MetaLeft".equals(code) || "MetaRight".equals(code)) performGlobalAction(GLOBAL_ACTION_HOME);
                break;
            }
            case "type":
                typeText(msg.optString("text", ""));
                break;
            case "combo":
                combo(msg.optJSONArray("keys"));
                break;
            default:
                break;
        }
    }

    private static float clampY(float y, int h) { return Math.max(1, Math.min(h - 2, y)); }

    private Path singlePoint(float[] p) {
        Path path = new Path();
        path.moveTo(p[0], p[1]);
        return path;
    }

    private Path polyline(List<float[]> pts) {
        Path p = new Path();
        p.moveTo(pts.get(0)[0], pts.get(0)[1]);
        for (int i = 1; i < pts.size(); i++) p.lineTo(pts.get(i)[0], pts.get(i)[1]);
        return p;
    }

    private void stroke(Path p, long duration) {
        try {
            GestureDescription g = new GestureDescription.Builder()
                .addStroke(new GestureDescription.StrokeDescription(p, 0, Math.max(1, duration)))
                .build();
            dispatchGesture(g, null, null);
        } catch (Exception ignored) { }
    }

    private void combo(JSONArray keys) {
        if (keys == null || keys.length() == 0) return;
        List<String> k = new ArrayList<>();
        for (int i = 0; i < keys.length(); i++) k.add(keys.optString(i));
        String last = k.get(k.size() - 1);
        if (k.contains("alt") && "tab".equals(last)) { performGlobalAction(GLOBAL_ACTION_RECENTS); return; }
        switch (last) {
            case "escape": case "android_back": performGlobalAction(GLOBAL_ACTION_BACK); break;
            case "command": case "android_home": performGlobalAction(GLOBAL_ACTION_HOME); break;
            case "android_recents": performGlobalAction(GLOBAL_ACTION_RECENTS); break;
            case "android_notifications": performGlobalAction(GLOBAL_ACTION_NOTIFICATIONS); break;
            case "android_quick": performGlobalAction(GLOBAL_ACTION_QUICK_SETTINGS); break;
            case "android_lock": if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN); break;
            case "printscreen": case "android_screenshot": if (Build.VERSION.SDK_INT >= 28) performGlobalAction(GLOBAL_ACTION_TAKE_SCREENSHOT); break;
            case "backspace": backspace(); break;
            case "enter": enter(); break;
            default: break;
        }
    }

    private AccessibilityNodeInfo focusedInput() {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return null;
        AccessibilityNodeInfo n = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        return n != null && n.isEditable() ? n : null;
    }

    private CharSequence currentText(AccessibilityNodeInfo n) {
        if (Build.VERSION.SDK_INT >= 26 && n.isShowingHintText()) return "";
        CharSequence t = n.getText();
        return t == null ? "" : t;
    }

    private void setText(AccessibilityNodeInfo n, String text) {
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, text.length());
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, text.length());
        n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }

    private void typeText(String text) {
        if (text.isEmpty() || text.length() > 64) return;
        AccessibilityNodeInfo n = focusedInput();
        if (n == null) return;
        String cur = currentText(n).toString();
        int start = n.getTextSelectionStart();
        int end = n.getTextSelectionEnd();
        if (start < 0 || end < 0 || start > cur.length() || end > cur.length()) { start = cur.length(); end = start; }
        String next = cur.substring(0, Math.min(start, end)) + text + cur.substring(Math.max(start, end));
        setText(n, next);
        int caret = Math.min(start, end) + text.length();
        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, caret);
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, caret);
        n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }

    private void backspace() {
        AccessibilityNodeInfo n = focusedInput();
        if (n == null) return;
        String cur = currentText(n).toString();
        if (cur.isEmpty()) return;
        int start = n.getTextSelectionStart();
        int end = n.getTextSelectionEnd();
        if (start < 0 || end < 0 || end > cur.length()) { start = cur.length(); end = start; }
        String next;
        int caret;
        if (start != end) { next = cur.substring(0, Math.min(start, end)) + cur.substring(Math.max(start, end)); caret = Math.min(start, end); }
        else if (start > 0) { next = cur.substring(0, start - 1) + cur.substring(start); caret = start - 1; }
        else return;
        setText(n, next);
        Bundle sel = new Bundle();
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_START_INT, caret);
        sel.putInt(AccessibilityNodeInfo.ACTION_ARGUMENT_SELECTION_END_INT, caret);
        n.performAction(AccessibilityNodeInfo.ACTION_SET_SELECTION, sel);
    }

    private void enter() {
        AccessibilityNodeInfo n = focusedInput();
        if (n == null) return;
        if (Build.VERSION.SDK_INT >= 30) {
            n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
        } else {
            typeText("\n");
        }
    }
}
