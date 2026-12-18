import { ref, computed } from 'vue'
import { useAuth } from '~/composables/useLogin'
import { useRecurringExpenses } from '~/composables/useRecurringExpenses'
import { useTransactions } from '~/composables/useTransactions'
import { recurringPaymentFields, type RecurringExpense } from '@cofinance/core'

export const useRecurringList = (
  onPaid?: (expense: RecurringExpense, amount: number) => void
) => {
  const { user } = useAuth()
  const { expenses, isPaid, markPaid, unmarkPaid } = useRecurringExpenses()
  const { addTransaction } = useTransactions()

  const showAmountPopup = ref(false)
  const pendingExpenseId = ref<string | null>(null)
  const popupAmount = ref<number | null>(null)

  const pendingExpenseName = computed(() => {
    if (!pendingExpenseId.value) return ''
    return expenses.value.find(e => e.id === pendingExpenseId.value)?.name ?? ''
  })

  async function createTransactionFromExpense(expense: RecurringExpense, amount: number) {
    if (!user.value?.uid || amount <= 0) return
    const today = new Date().toISOString().split('T')[0]
    await addTransaction({
      ...recurringPaymentFields(expense),
      userId: user.value.uid,
      username: user.value.displayName || '',
      categoryId: expense.categoryId,
      categoryName: expense.categoryName,
      amount,
      description: expense.name,
      date: today,
      month: today.substring(0, 7),
    })
  }

  /** Lista de control: solo marca; el movimiento llega por el pago capturado */
  async function handleTap(expense: RecurringExpense) {
    if (isPaid.value(expense.id)) return
    await markPaid(expense.id)
  }

  async function handleUnmark(expense: RecurringExpense) {
    if (!isPaid.value(expense.id)) return
    await unmarkPaid(expense.id)
  }

  /**
   * Para pagos que no notifica el banco. Siempre pasa por la hoja de monto
   * (prellenada si es fijo): un toque accidental no debe crear un movimiento.
   */
  function registerMovement(expense: RecurringExpense) {
    if (isPaid.value(expense.id)) return
    pendingExpenseId.value = expense.id
    popupAmount.value = expense.fixedAmount
    showAmountPopup.value = true
  }

  async function confirmMovementAmount() {
    if (!pendingExpenseId.value || popupAmount.value === null || popupAmount.value <= 0) return
    const id = pendingExpenseId.value
    const amount = popupAmount.value
    const expense = expenses.value.find(e => e.id === id)
    pendingExpenseId.value = null
    showAmountPopup.value = false
    if (!await markPaid(id, amount)) return
    if (expense) {
      await createTransactionFromExpense(expense, amount)
      onPaid?.(expense, amount)
    }
  }

  function cancelAmountPopup() {
    pendingExpenseId.value = null
    showAmountPopup.value = false
  }

  return {
    showAmountPopup,
    popupAmount,
    pendingExpenseName,
    handleTap,
    handleUnmark,
    registerMovement,
    confirmMovementAmount,
    cancelAmountPopup,
  }
}
