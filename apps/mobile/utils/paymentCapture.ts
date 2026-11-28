import { Capacitor, registerPlugin } from '@capacitor/core'
import type { CapturedNotification } from '@cofinance/core'

export interface PaymentCapturePlugin {
  isPermissionGranted(): Promise<{ granted: boolean }>
  openPermissionSettings(): Promise<void>
  requestNotificationPermission(): Promise<{ granted: boolean }>
  /** `items` puede faltar si el lado nativo falla al serializar */
  drainQueue(): Promise<{ items?: CapturedNotification[] }>
  ackQueue(options: { ids: string[] }): Promise<void>
  setPendingCount(options: { count: number }): Promise<void>
  consumeLaunchTarget(): Promise<{ target: string | null }>
  /** Solo disponible en builds debug */
  simulateCapture(options: {
    packageName: string
    title: string
    text: string
  }): Promise<{ queued: boolean }>
}

export const paymentCapture = registerPlugin<PaymentCapturePlugin>('PaymentCapture')

export const isCaptureAvailable = () => Capacitor.getPlatform() === 'android'
