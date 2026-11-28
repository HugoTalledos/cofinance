package com.cofinance.app.capture;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Set;

/**
 * Cola local de notificaciones capturadas, persistida en SharedPreferences.
 * La cola no tiene tope: descartar capturas perdería pagos en silencio.
 * Aparte guarda un mapa pequeño ("recent") de hash de notificación -> último postTime
 * para descartar re-publicaciones aunque la captura ya se haya confirmado (ack).
 */
public final class CaptureQueue {
    static final String PREFS = "payment_capture";
    private static final String KEY = "queue";
    private static final String RECENT_KEY = "recent";
    static final int RECENT_CAP = 500;

    private CaptureQueue() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context ctx) {
        String raw = prefs(ctx).getString(KEY, null);
        if (raw == null) return new JSONArray();
        try {
            return new JSONArray(raw);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private static boolean write(Context ctx, JSONArray arr) {
        // commit(): la captura debe quedar en disco antes de seguir (el proceso puede morir)
        return prefs(ctx).edit().putString(KEY, arr.toString()).commit();
    }

    public static synchronized boolean add(Context ctx, JSONObject item) {
        JSONArray arr = read(ctx);
        arr.put(item);
        return write(ctx, arr);
    }

    public static synchronized JSONArray list(Context ctx) {
        return read(ctx);
    }

    public static synchronized void remove(Context ctx, Set<String> ids) {
        JSONArray arr = read(ctx);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o != null && !ids.contains(o.optString("id"))) kept.put(o);
        }
        write(ctx, kept);
    }

    public static synchronized int size(Context ctx) {
        return read(ctx).length();
    }

    private static JSONObject readRecent(Context ctx) {
        String raw = prefs(ctx).getString(RECENT_KEY, null);
        if (raw == null) return new JSONObject();
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    /** true si la misma notificación (hash) se vio hace menos de windowMs. */
    public static synchronized boolean isRecent(Context ctx, String hash, long postTime, long windowMs) {
        JSONObject recent = readRecent(ctx);
        if (!recent.has(hash)) return false;
        long delta = postTime - recent.optLong(hash);
        return delta >= 0 && delta < windowMs;
    }

    /** Registra el hash y poda entradas más viejas que windowMs (y el exceso sobre RECENT_CAP). */
    public static synchronized void rememberRecent(Context ctx, String hash, long postTime, long windowMs) {
        JSONObject recent = readRecent(ctx);
        try {
            recent.put(hash, postTime);
        } catch (JSONException e) {
            return;
        }
        List<String> keys = new ArrayList<>();
        Iterator<String> it = recent.keys();
        while (it.hasNext()) keys.add(it.next());
        for (String k : keys) {
            if (postTime - recent.optLong(k) >= windowMs) recent.remove(k);
        }
        if (recent.length() > RECENT_CAP) {
            List<String> left = new ArrayList<>();
            Iterator<String> it2 = recent.keys();
            while (it2.hasNext()) left.add(it2.next());
            final JSONObject r = recent;
            Collections.sort(left, (a, b) -> Long.compare(r.optLong(a), r.optLong(b)));
            for (int i = 0; i < left.size() - RECENT_CAP; i++) recent.remove(left.get(i));
        }
        prefs(ctx).edit().putString(RECENT_KEY, recent.toString()).commit();
    }
}
