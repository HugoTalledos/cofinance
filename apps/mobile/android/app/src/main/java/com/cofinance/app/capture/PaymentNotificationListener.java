package com.cofinance.app.capture;

import android.app.Notification;
import android.content.Context;
import android.os.Bundle;
import android.text.TextUtils;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Filtra notificaciones de pagos y guarda el texto crudo en la cola local.
 * Privacidad: lo que no pasa el filtro se descarta sin guardar ni registrar en logs.
 * La lista de paquetes debe mantenerse igual que CAPTURE_SOURCES en TS.
 */
public class PaymentNotificationListener extends NotificationListenerService {
    private static final Set<String> BANK_PACKAGES = new HashSet<>(Arrays.asList(
            "com.nu.production", "com.nequi.MobileApp"));
    private static final Set<String> SMS_PACKAGES = new HashSet<>(Arrays.asList(
            "com.google.android.apps.messaging", "com.samsung.android.messaging"));
    private static final Pattern AMOUNT = Pattern.compile("\\$\\s?\\d");
    private static final long DUPLICATE_WINDOW_MS = 120_000L;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        String pkg = sbn.getPackageName();
        if (!BANK_PACKAGES.contains(pkg) && !SMS_PACKAGES.contains(pkg)) return;
        Notification n = sbn.getNotification();
        if (n == null || (n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
        Bundle extras = n.extras;
        if (extras == null) return;
        CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (TextUtils.isEmpty(text)) text = extras.getCharSequence(Notification.EXTRA_TEXT);
        handle(getApplicationContext(), pkg,
                title == null ? "" : title.toString(),
                text == null ? "" : text.toString(),
                sbn.getPostTime());
    }

    /** Aplica el filtro y encola. Devuelve true si se encoló. */
    static boolean handle(Context ctx, String packageName, String title, String text, long postTime) {
        if (packageName == null) return false;
        if (title == null) title = "";
        if (text == null) text = "";
        boolean isSms = SMS_PACKAGES.contains(packageName);
        if (!isSms && !BANK_PACKAGES.contains(packageName)) return false;
        if (isSms && !text.toLowerCase(Locale.ROOT).contains("bancoomeva")) return false;
        if (!AMOUNT.matcher(text).find()) return false;

        String key = packageName + "|" + title + "|" + text;
        synchronized (CaptureQueue.class) {
            JSONArray queue = CaptureQueue.list(ctx);
            for (int i = 0; i < queue.length(); i++) {
                JSONObject o = queue.optJSONObject(i);
                if (o == null) continue;
                String k = o.optString("packageName") + "|" + o.optString("title") + "|" + o.optString("text");
                long delta = postTime - o.optLong("postTime");
                if (k.equals(key) && delta >= 0 && delta < DUPLICATE_WINDOW_MS) return false;
            }
            try {
                JSONObject item = new JSONObject();
                item.put("id", sha256(key + "|" + postTime));
                item.put("packageName", packageName);
                item.put("title", title);
                item.put("text", text);
                item.put("postTime", postTime);
                CaptureQueue.add(ctx, item);
            } catch (JSONException e) {
                return false;
            }
        }
        ReminderScheduler.schedule(ctx);
        return true;
    }

    private static String sha256(String s) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
