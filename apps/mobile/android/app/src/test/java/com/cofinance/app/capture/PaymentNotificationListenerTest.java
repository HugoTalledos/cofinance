package com.cofinance.app.capture;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PaymentNotificationListenerTest {
    private static final String NU = "com.nu.production";
    private static final String NEQUI = "com.nequi.MobileApp";
    private static final String SMS = "com.google.android.apps.messaging";

    @Test
    public void nuCompra() {
        assertTrue(PaymentNotificationListener.passesFilter(NU, "Compra aprobada por $2.950,00",
                "Tu compra en TIENDA D1 TUNJA CR 6 por $2.950,00 con tu tarjeta terminada en 8164 ha sido aprobada."));
    }

    @Test
    public void nuEnvioConMontoSoloEnElTitulo() {
        assertTrue(PaymentNotificationListener.passesFilter(NU, "Enviaste $7.000,00",
                "Le enviaste a ANA** YIB*** VEG*** BUS***** en su cuenta de Daviplata."));
    }

    @Test
    public void nequiEnvio() {
        assertTrue(PaymentNotificationListener.passesFilter(NEQUI, "Envío de plata exitoso",
                "Te contamos que el envío de plata por $1.000 fue exitoso. Puedes revisar en tus movimientos"));
    }

    @Test
    public void smsBancoomeva() {
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "3009109898",
                "Bancoomeva informa compra recurrente con T.Credito Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3"));
    }

    @Test
    public void smsSinBancoomevaSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter(SMS, "Mamá", "Me prestas $20.000?"));
    }

    @Test
    public void paqueteNoListadoSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter("com.whatsapp", "Compra aprobada por $2.950,00",
                "Tu compra en TIENDA D1 por $2.950,00"));
    }

    @Test
    public void sinMontoSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter(NU, "Hola", "Tienes una nueva oferta"));
        assertFalse(PaymentNotificationListener.passesFilter(null, "x", "$1"));
    }
}
