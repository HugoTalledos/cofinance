package com.cofinance.app;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import com.cofinance.app.capture.PaymentCapturePlugin;
import com.cofinance.app.capture.PaymentNotificationListener;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PaymentCapturePlugin.class);
        super.onCreate(savedInstanceState);
        storeLaunchTarget(getIntent());
    }

    @Override
    public void onResume() {
        super.onResume();
        PaymentNotificationListener.ensureBound(this);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        storeLaunchTarget(intent);
    }

    private void storeLaunchTarget(Intent intent) {
        if (intent == null) return;
        String target = intent.getStringExtra("launchTarget");
        if (target == null) return;
        getSharedPreferences("payment_capture", Context.MODE_PRIVATE)
                .edit().putString("launchTarget", target).apply();
        intent.removeExtra("launchTarget");
    }
}
