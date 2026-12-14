package com.cofinance.app.capture;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.cofinance.app.BuildConfig;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(
        name = "PaymentCapture",
        permissions = {
                @Permission(strings = {Manifest.permission.POST_NOTIFICATIONS}, alias = "notifications")
        })
public class PaymentCapturePlugin extends Plugin {

    @PluginMethod
    public void isPermissionGranted(PluginCall call) {
        boolean granted = NotificationManagerCompat
                .getEnabledListenerPackages(getContext())
                .contains(getContext().getPackageName());
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openPermissionSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    @PluginMethod
    public void drainQueue(PluginCall call) {
        JSObject ret = new JSObject();
        // JSArray.from() espera un arreglo Java y devuelve null con un JSONArray
        try {
            ret.put("items", new JSArray(CaptureQueue.list(getContext()).toString()));
        } catch (org.json.JSONException e) {
            call.reject("No se pudo leer la cola");
            return;
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void ackQueue(PluginCall call) {
        JSArray arr = call.getArray("ids");
        if (arr == null) {
            call.reject("ids requerido");
            return;
        }
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < arr.length(); i++) ids.add(arr.optString(i));
        CaptureQueue.remove(getContext(), ids);
        call.resolve();
    }

    @PluginMethod
    public void simulateCapture(PluginCall call) {
        if (!BuildConfig.DEBUG) {
            call.reject("no disponible");
            return;
        }
        boolean queued = PaymentNotificationListener.handle(
                getContext(),
                call.getString("packageName"),
                call.getString("title", ""),
                call.getString("text", ""),
                System.currentTimeMillis());
        JSObject ret = new JSObject();
        ret.put("queued", queued);
        call.resolve(ret);
    }

    @PluginMethod
    public void setPendingCount(PluginCall call) {
        Integer count = call.getInt("count");
        if (count == null) {
            call.reject("count requerido");
            return;
        }
        getContext().getSharedPreferences(CaptureQueue.PREFS, Context.MODE_PRIVATE)
                .edit().putInt("pendingCount", Math.max(0, count)).apply();
        ReminderScheduler.schedule(getContext());
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            resolveGranted(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        resolveGranted(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    private static void resolveGranted(PluginCall call, boolean granted) {
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumeLaunchTarget(PluginCall call) {
        android.content.SharedPreferences prefs =
                getContext().getSharedPreferences(CaptureQueue.PREFS, Context.MODE_PRIVATE);
        String target = prefs.getString("launchTarget", null);
        if (target != null) prefs.edit().remove("launchTarget").apply();
        JSObject ret = new JSObject();
        ret.put("target", target == null ? JSObject.NULL : target);
        call.resolve(ret);
    }
}
