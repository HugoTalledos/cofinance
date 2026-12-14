package com.cofinance.app.capture;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.cofinance.app.MainActivity;
import com.cofinance.app.R;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Publica el aviso diario si hay pagos pendientes y aún no se avisó hoy. */
public class DailyReminderReceiver extends BroadcastReceiver {
    static final String CHANNEL_ID = "pending_reminder";
    private static final int NOTIFICATION_ID = 2100;

    @Override
    public void onReceive(Context context, Intent intent) {
        PaymentNotificationListener.ensureBound(context);
        SharedPreferences prefs = context.getSharedPreferences(CaptureQueue.PREFS, Context.MODE_PRIVATE);
        int count = CaptureQueue.size(context) + prefs.getInt("pendingCount", 0);
        if (count <= 0) return;

        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        if (!today.equals(prefs.getString("lastReminderDate", null))) {
            if (notifyPending(context, count)) {
                prefs.edit().putString("lastReminderDate", today).apply();
            }
        }
        ReminderScheduler.scheduleTomorrow(context);
    }

    private static boolean notifyPending(Context context, int count) {
        if (Build.VERSION.SDK_INT >= 33
                && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel(
                    CHANNEL_ID, "Pagos por confirmar", NotificationManager.IMPORTANCE_DEFAULT));
        }
        Intent open = new Intent(context, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("launchTarget", "pendientes");
        PendingIntent pi = PendingIntent.getActivity(context, NOTIFICATION_ID, open,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String text = count == 1
                ? "Tienes 1 pago por confirmar"
                : "Tienes " + count + " pagos por confirmar";
        NotificationCompat.Builder b = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Pagos por confirmar")
                .setContentText(text)
                .setContentIntent(pi)
                .setAutoCancel(true);
        try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, b.build());
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }
}
