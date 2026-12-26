package com.cofinance.app.capture;

import android.app.Notification;
import android.content.ComponentName;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.text.TextUtils;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import androidx.core.app.NotificationManagerCompat;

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
    private static final String RAPPI_PACKAGE = "com.grability.rappi";
    private static final Set<String> BANK_PACKAGES = new HashSet<>(Arrays.asList(
            "com.nu.production", "com.nequi.MobileApp", RAPPI_PACKAGE));
    private static final Set<String> SMS_PACKAGES = new HashSet<>(Arrays.asList(
            "com.google.android.apps.messaging", "com.samsung.android.messaging"));
    private static final Pattern AMOUNT = Pattern.compile("\\$[\\s\\u00a0]?\\d");
    /** La app de Rappi también manda publicidad con montos: solo pasan las compras con RappiCard. */
    private static final Pattern RAPPI_PURCHASE = Pattern.compile(
            "tu compra en .+ por \\$.+ fue exitosa", Pattern.CASE_INSENSITIVE);
    private static final Pattern BANCOLOMBIA_PAYMENT = Pattern.compile(
            "compraste|compra por|pagaste|transferiste|transferencia con qr|retiraste");
    private static final long DUPLICATE_WINDOW_MS = 120_000L;

    /** true mientras el sistema tiene enlazado este listener en el proceso actual. */
    private static volatile boolean connected = false;

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        connected = true;
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        connected = false;
        try {
            requestRebind(new ComponentName(this, PaymentNotificationListener.class));
        } catch (RuntimeException ignored) {
            // Permiso revocado: no hay nada que re-enlazar
        }
    }

    /**
     * Si el permiso está concedido pero el listener no está enlazado, fuerza al sistema
     * a re-enlazarlo. HyperOS puede bloquear el arranque del proceso cuando el sistema
     * intenta enlazarlo; el sistema no reintenta y el listener queda habilitado pero sordo.
     * requestRebind() no sirve aquí (solo revierte un requestUnbind()): lo que provoca el
     * re-enlace es un cambio de estado del componente (PACKAGE_CHANGED).
     */
    public static void ensureBound(Context ctx) {
        if (connected) return;
        if (!NotificationManagerCompat.getEnabledListenerPackages(ctx).contains(ctx.getPackageName())) return;
        ComponentName cn = new ComponentName(ctx, PaymentNotificationListener.class);
        PackageManager pm = ctx.getPackageManager();
        pm.setComponentEnabledSetting(cn,
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
        pm.setComponentEnabledSetting(cn,
                PackageManager.COMPONENT_ENABLED_STATE_DEFAULT, PackageManager.DONT_KILL_APP);
    }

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

    /**
     * Decisión pura del filtro (sin Android): paquete en la lista, SMS solo si es
     * de Bancoomeva o un pago de Bancolombia, Rappi solo si es una compra con RappiCard, y un monto "$<dígito>" en título o texto (igual que el parser TS).
     */
    static boolean passesFilter(String packageName, String title, String text) {
        if (packageName == null) return false;
        boolean isSms = SMS_PACKAGES.contains(packageName);
        if (!isSms && !BANK_PACKAGES.contains(packageName)) return false;
        String body = (title == null ? "" : title) + "\n" + (text == null ? "" : text);
        if (isSms && !isBankSms(text == null ? "" : text)) return false;
        if (RAPPI_PACKAGE.equals(packageName) && !RAPPI_PURCHASE.matcher(body).find()) return false;
        return AMOUNT.matcher(body).find();
    }

    /**
     * SMS de banco (se mira el texto, no el remitente): Bancoomeva, o Bancolombia solo con verbos de pago (deja fuera
     * ingresos "Recibiste" y la publicidad, que también trae montos).
     */
    private static boolean isBankSms(String text) {
        String lower = text.trim().toLowerCase(Locale.ROOT);
        // Igual que smsBank() en parsers.ts: Bancoomeva manda si el texto empieza por su nombre
        if (lower.startsWith("bancoomeva")) return true;
        if (lower.contains("bancolombia")) {
            return !lower.contains("recibiste") && BANCOLOMBIA_PAYMENT.matcher(lower).find();
        }
        return lower.contains("bancoomeva");
    }

    /** Aplica el filtro y encola. Devuelve true si se encoló. */
    static boolean handle(Context ctx, String packageName, String title, String text, long postTime) {
        if (title == null) title = "";
        if (text == null) text = "";
        if (!passesFilter(packageName, title, text)) return false;

        String key = packageName + "|" + title + "|" + text;
        String hash = sha256(key);
        synchronized (CaptureQueue.class) {
            // El mapa "recent" sobrevive al ack: una re-publicación tras confirmar no duplica
            if (CaptureQueue.isRecent(ctx, hash, postTime, DUPLICATE_WINDOW_MS)) return false;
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
            CaptureQueue.rememberRecent(ctx, hash, postTime, DUPLICATE_WINDOW_MS);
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
