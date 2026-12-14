package com.cofinance.app.capture;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;

/** Programa el aviso diario de las 21:00 locales (una alarma inexacta, sin permiso especial). */
public final class ReminderScheduler {
    static final int REQUEST_CODE = 2100;
    private static final int HOUR = 21;

    private ReminderScheduler() {}

    /** Programa la próxima 21:00 (hoy si aún no pasó, si no mañana). */
    public static void schedule(Context ctx) {
        schedule(ctx, false);
    }

    /** Programa las 21:00 de mañana (usado tras disparar el aviso). */
    static void scheduleTomorrow(Context ctx) {
        schedule(ctx, true);
    }

    private static void schedule(Context ctx, boolean forceTomorrow) {
        Context app = ctx.getApplicationContext();
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar when = Calendar.getInstance();
        when.set(Calendar.HOUR_OF_DAY, HOUR);
        when.set(Calendar.MINUTE, 0);
        when.set(Calendar.SECOND, 0);
        when.set(Calendar.MILLISECOND, 0);
        if (forceTomorrow || when.getTimeInMillis() <= System.currentTimeMillis()) {
            when.add(Calendar.DAY_OF_YEAR, 1);
        }
        Intent intent = new Intent(app, DailyReminderReceiver.class);
        PendingIntent pi = PendingIntent.getBroadcast(app, REQUEST_CODE, intent,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when.getTimeInMillis(), pi);
    }
}
