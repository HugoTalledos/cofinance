<script setup lang="ts">
import AppShell from '~/components/AppShell/AppShell.vue'
import BottomSheet from '~/components/BottomSheet/BottomSheet.vue'
import CreateMovementForm from './modules/CreateMovementForm.vue'
import type { MovementFormValue } from './modules/CreateMovementForm.type'
import PendingTransactionItem from './modules/PendingTransactionItem.vue'
import CapturePermissionCard from './modules/CapturePermissionCard.vue'
import { useAuth } from '~/composables/useLogin'
import { useCategories } from '~/composables/useCategories'
import { useCreditCards } from '~/composables/useCreditCards'
import { usePockets } from '~/composables/usePockets'
import { useRecurringExpenses } from '~/composables/useRecurringExpenses'
import { useToast } from '~/components/Toast/useToast'
import { activeCategories } from '@cofinance/core'
import type { PendingTransaction, TransactionInput } from '@cofinance/core'

const { user } = useAuth()
const { showToast } = useToast()
const { sortedCategories, fetchCategories } = useCategories()
const { creditCards, fetchCreditCards } = useCreditCards()
const { pockets, balances, fetchPockets } = usePockets()
const pocketOptions = computed(() =>
  pockets.value.map(p => ({ id: p.id, name: p.name, balance: balances.value[p.id] ?? null }))
)
const { pending, available, permissionGranted, error, checkPermission, enable, fetchPending, confirm, discard, setRecurringLink } =
  usePendingTransactions()
const { expenses: recurringExpenses, fetchExpenses } = useRecurringExpenses()

function linkPending(p: PendingTransaction, recurringId: string | null) {
  setRecurringLink(p.id, recurringId ? recurringExpenses.value.find(e => e.id === recurringId) ?? null : null)
}

const editing = ref<PendingTransaction | null>(null)
const formRef = ref<InstanceType<typeof CreateMovementForm> | null>(null)
const saving = ref(false)

onMounted(async () => {
  await Promise.all([fetchPending(), fetchCategories(), fetchCreditCards(), fetchPockets(), fetchExpenses(), checkPermission()])
})

const initialValue = computed<MovementFormValue | undefined>(() => {
  const p = editing.value
  if (!p) return undefined
  return {
    categoryId: p.suggestedCategoryId ?? '',
    detail: p.description,
    value: p.amount,
    date: p.date,
    type: 'expense',
    ...(p.paymentMethod && { paymentMethod: p.paymentMethod }),
    ...(p.creditCardId && { creditCardId: p.creditCardId }),
  }
})

async function finish(p: PendingTransaction, input: TransactionInput) {
  saving.value = true
  const ok = await confirm(p, input)
  saving.value = false
  if (ok) {
    fetchPockets({ force: true })
    showToast('Pago confirmado')
    return true
  }
  showToast(error.value || 'No se pudo confirmar el pago', 'error')
  return false
}

function confirmDirect(p: PendingTransaction) {
  if (saving.value || !p.suggestedCategoryId || p.amount === null) return
  return finish(p, {
    userId: user.value?.uid || '',
    username: user.value?.displayName || '',
    categoryId: p.suggestedCategoryId,
    categoryName: p.suggestedCategoryName || '',
    amount: p.amount,
    description: p.description,
    date: p.date,
    month: '',
    type: 'expense',
    ...(p.paymentMethod && { paymentMethod: p.paymentMethod }),
    ...(p.creditCardId && { creditCardId: p.creditCardId }),
    ...(p.creditCardBank && { creditCardBank: p.creditCardBank }),
  })
}

async function saveEdit() {
  const p = editing.value
  if (!p || saving.value || !formRef.value) return
  const payload = formRef.value.submit()
  if (!payload) return
  if (await finish(p, movementToTransaction(payload, user.value, 'key'))) editing.value = null
}

async function discardPending(p: PendingTransaction) {
  if (await discard(p.id)) showToast('Pago descartado')
  else showToast(error.value || 'No se pudo descartar el pago', 'error')
}
</script>

<template>
  <app-shell>
    <template #header>
      <div class="flex items-center gap-2">
        <button
          type="button"
          aria-label="Volver"
          class="w-9 h-9 rounded-lg flex items-center justify-center text-on-surface hover:bg-surface-container active:scale-[0.98] transition-transform"
          @click="navigateTo('/')"
        >
          <app-icon name="close" />
        </button>
        <h1 class="font-display text-headline-sm font-bold tracking-tight">Por confirmar</h1>
      </div>
    </template>

    <div class="mt-4 pb-16 flex flex-col gap-3">
      <p v-if="!available" class="text-body-md text-on-surface-variant text-center py-8">
        Disponible solo en la app de Android
      </p>
      <template v-else>
        <capture-permission-card v-if="!permissionGranted" @enable="enable" />
        <p v-if="error" class="text-body-sm text-on-surface-variant text-center">
          No se pudieron cargar algunos pagos. Se reintentará al volver a abrir la app.
        </p>
        <p v-if="pending.length === 0" class="text-body-md text-on-surface-variant text-center py-8">
          No tienes pagos por confirmar
        </p>
        <pending-transaction-item
          v-for="item in pending"
          :key="item.id"
          :pending="item"
          :recurring="recurringExpenses"
          @link="id => linkPending(item, id)"
          @confirm="confirmDirect(item)"
          @edit="editing = item"
          @discard="discardPending(item)"
        />
      </template>
    </div>

    <bottom-sheet
      :visible="editing !== null"
      title="Editar pago"
      :allow-close="true"
      :show-action-buttons="true"
      :action-buttons="{
        closeButton: { label: 'Cancelar', icon: '', enabled: !saving, show: true },
        doneButton: { label: saving ? 'Guardando...' : 'Guardar', icon: '', enabled: !saving, show: true },
      }"
      @modal-close="editing = null"
      @modal-done="saveEdit"
    >
      <template #modal-content>
        <create-movement-form
          v-if="editing"
          ref="formRef"
          :key="editing.id"
          :categories="activeCategories(sortedCategories)"
          :credit-cards="creditCards"
        :pockets="pocketOptions"
          :initial-value="initialValue"
          lock-type
        />
      </template>
    </bottom-sheet>
  </app-shell>
</template>
