package com.cofinance.app.capture;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Set;

/** Cola local de notificaciones capturadas, persistida en SharedPreferences. */
public final class CaptureQueue {
    static final String PREFS = "payment_capture";
    private static final String KEY = "queue";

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

    private static void write(Context ctx, JSONArray arr) {
        prefs(ctx).edit().putString(KEY, arr.toString()).apply();
    }

    public static synchronized void add(Context ctx, JSONObject item) {
        JSONArray arr = read(ctx);
        arr.put(item);
        write(ctx, arr);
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
}
