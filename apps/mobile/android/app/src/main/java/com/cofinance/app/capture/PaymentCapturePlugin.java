package com.cofinance.app.capture;

import android.content.Intent;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.cofinance.app.BuildConfig;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;

import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(name = "PaymentCapture")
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
        ret.put("items", JSArray.from(CaptureQueue.list(getContext())));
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
}
