import { BuyingInvoice } from '../models/BuyingInvoices'
import { pgFind } from '../db/filterQuery'
import { CashLedgerEntry } from '../models/CashLedgerEntry'
import { DailyAction } from '../models/DailyAction'
import { Employee } from '../models/Employee'
import { Invoice } from '../models/Invoice'

export const DeleteBlockReason = {
	invoice: 'invoice',
	buyingInvoice: 'buyingInvoice',
	project: 'project',
	stockMoving: 'stockMoving',
	dailyAction: 'dailyAction',
	products: 'products',
	primaryCurrency: 'primaryCurrency',
	cashLedger: 'cashLedger',
	employee: 'employee',
	offline: 'offline',
} as const

export type DeleteBlockReasonCode =
	(typeof DeleteBlockReason)[keyof typeof DeleteBlockReason]

export const stampDeleteAvailability = <T extends object>(
	rows: T[],
	idOf: (row: T) => string,
	blocked: Map<string, string>,
) =>
	rows.map(row => {
		const reason = blocked.get(idOf(row)) ?? null

		return {
			...row,
			isDeletable: reason == null,
			deleteBlockReason: reason,
		}
	})

const invoiceInCurrency = (currencyId: string) => ({
	$or: [
		{ invoiceCurrencyId: currencyId },
		{ 'currencyAmounts.currencyId': currencyId },
		{ 'tenders.currencyId': currencyId },
	],
})

// Checked in this order; the first source that uses the currency is the reason shown.
const CURRENCY_USES = [
	{
		model: Invoice,
		filter: invoiceInCurrency,
		reason: DeleteBlockReason.invoice,
	},
	{
		model: BuyingInvoice,
		filter: invoiceInCurrency,
		reason: DeleteBlockReason.buyingInvoice,
	},
	{
		model: DailyAction,
		filter: (currencyId: string) => ({ currencyId }),
		reason: DeleteBlockReason.dailyAction,
	},
	{
		model: CashLedgerEntry,
		filter: (currencyId: string) => ({ currencyId }),
		reason: DeleteBlockReason.cashLedger,
	},
	{
		model: Employee,
		filter: (currencyId: string) => ({
			$or: [
				{ 'salaries.currencyId': currencyId },
				{ 'payouts.currencyId': currencyId },
			],
		}),
		reason: DeleteBlockReason.employee,
	},
]

const findCurrencyUse = async (tenantId: string, currencyId: string) => {
	for (const use of CURRENCY_USES) {
		// one id, no child rows: "is it used at all", not the whole history (PERF-BAL-1)
		const [row] = await pgFind(use.model, tenantId, use.filter(currencyId), {
			select: '_id',
			limit: 1,
		})

		if (row) return use.reason
	}

	return null
}

export const findCurrencyDeleteBlocks = async (
	tenantId: string,
	currencyIds: string[],
) => {
	const ids = [...new Set(currencyIds.filter(Boolean))]
	const blocked = new Map<string, string>()

	for (const currencyId of ids) {
		const reason = await findCurrencyUse(tenantId, currencyId)

		if (reason) blocked.set(currencyId, reason)
	}

	return blocked
}

export const findExpenseDeleteBlocks = async (
	tenantId: string,
	expenses: Array<{ expenseId: string; internalCode?: string }>,
) => {
	const blocked = new Map<string, string>()
	const keys = [
		...new Set(
			expenses.flatMap(expense =>
				[expense.expenseId, expense.internalCode].filter(Boolean),
			),
		),
	] as string[]

	if (keys.length === 0) return blocked

	const actions = await pgFind(
		DailyAction,
		tenantId,
		{ expenseId: { $in: keys } },
		{ select: { expenseId: 1 } },
	)
	const used = new Set(
		actions
			.map(action => action.expenseId)
			.filter((id): id is string => Boolean(id)),
	)

	for (const expense of expenses) {
		if (
			used.has(expense.expenseId) ||
			(expense.internalCode && used.has(expense.internalCode))
		) {
			blocked.set(expense.expenseId, DeleteBlockReason.dailyAction)
		}
	}

	return blocked
}
