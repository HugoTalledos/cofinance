package com.cofinance.app.capture;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class PaymentNotificationListenerTest {
    private static final String NU = "com.nu.production";
    private static final String NEQUI = "com.nequi.MobileApp";
    private static final String RAPPI = "com.grability.rappi";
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
    public void rappiCardCompra() {
        assertTrue(PaymentNotificationListener.passesFilter(RAPPI, "RappiCard | Compra exitosa",
                "Tu compra en ISHA MODA por $ 144.000 fue exitosa. Consulta los detalles de tu compra en tus transacciones."));
    }

    @Test
    public void rappiCardCompraConEspacioDuroEnElMonto() {
        assertTrue(PaymentNotificationListener.passesFilter(RAPPI, "RappiCard | Compra exitosa",
                "Tu compra en ISHA MODA por $\u00a0144.000 fue exitosa. Consulta los detalles de tu compra en tus transacciones."));
    }

    @Test
    public void rappiPublicidadSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter(RAPPI, "¡Cupón de $20.000!",
                "Úsalo hoy en tu compra en restaurantes desde $40.000"));
        assertFalse(PaymentNotificationListener.passesFilter(RAPPI, "Pide tu RappiCard",
                "Recibe $50.000 en tu primera compra"));
    }

    @Test
    public void smsBancoomeva() {
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "3009109898",
                "Bancoomeva informa compra recurrente con T.Credito Visa GD *4219 el 2026/11/22 a las 21:15:31 en GOPASS por $12,400.00. Mas info 3009109898 opc * 3"));
    }

    @Test
    public void smsBancoomevaQueMencionaBancolombia() {
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "3009109898",
                "Bancoomeva informa compra con T.Debito Visa *4219 el 2026/11/22 a las 21:15:31 en BANCOLOMBIA PSE por $12,400.00. Mas info 3009109898 opc * 3"));
    }

    @Test
    public void smsBancolombiaCompra() {
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "85540",
                "Bancolombia: Compraste $2.655.371,00 en RAPPIPAY con tu T.Deb *3113, el 02/11/2026 a las 09:32. Si tienes dudas, encuentranos aqui: 6045109095 o 018000931987. Estamos cerca."));
    }

    @Test
    public void smsBancolombiaTransferencia() {
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "85540",
                "Bancolombia: Transferiste $7,900.00 desde tu cuenta *5284 a la cuenta *3103309994 el 16/12/26 a las 12:31. ¿Dudas? Llamanos al 018000931987. Estamos cerca."));
        assertTrue(PaymentNotificationListener.passesFilter(SMS, "85540",
                "Realizaste una transferencia con QR por $15.000,00 desde cta 5284 a cta 2212. 10/05/2025 14:03. Dudas al 018000931987. Bancolombia"));
    }

    @Test
    public void smsBancolombiaRecibisteSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter(SMS, "85540",
                "Bancolombia: Recibiste un pago por $1,994,000.00 de EMPRESA a tu cuenta AHORROS, el 08:31 a las 18/12/2026. ¿Tienes dudas? Encuentranos aqui:018000931987. Estamos cerca"));
    }

    @Test
    public void smsBancolombiaPublicidadSeRechaza() {
        assertFalse(PaymentNotificationListener.passesFilter(SMS, "85540",
                "Bancolombia: tus gastos de 2026 sumaron $12.345.678 Todo en tu informe anual en tu app"));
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
