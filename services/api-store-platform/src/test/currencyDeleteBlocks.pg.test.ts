import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { BuyingInvoice } from '../models/BuyingInvoices'
import { CashLedgerEntry } from '../models/CashLedgerEntry'
import { DailyAction } from '../models/DailyAction'
import { Employee } from '../models/Employee'
import { Invoice } from '../models/Invoice'
import { findCurrencyDeleteBlocks } from '../shared/deleteBlock'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const amountIn = (currencyId: string) => ({
	currencyId,
	name: currencyId,
	exchangeRate: 1,
	isPrimary: false,
	amount: 10,
	paidAmount: 10,
	remainingAmount: 0,
	subtotal: 10,
	tax: 0,
	discount: 0,
})

const invoiceFields = (tenantId: string, extra: Record<string, unknown>) => ({
	tenantId,
	invoiceId: randomUUID(),
	buyingInvoiceId: randomUUID(),
	invoiceNumber: randomUUID(),
	warehouseId: 'wh-1',
	issuedAt: new Date('2026-11-05T12:00:00.000Z'),
	status: 'confirmed',
	paymentType: 'cash',
	amount: 10,
	paidAmount: 10,
	createdBy: actor,
	invoiceCurrencyId: 'usd',
	currencyAmounts: [amountIn('usd')],
	...extra,
})

const dailyAction = (tenantId: string, currencyId: string) =>
	insertDoc(DailyAction, {
		tenantId,
		actionId: randomUUID(),
		entryType: 'EXPENSE_ENTRY',
		warehouseId: 'wh-1',
		invoiceDate: new Date('2026-11-05T12:00:00.000Z'),
		currencyId,
		currencyName: currencyId,
		amount: 5,
		createdBy: actor,
	})

const cashLedgerEntry = (tenantId: string, currencyId: string) =>
	insertDoc(CashLedgerEntry, {
		tenantId,
		ledgerEntryId: randomUUID(),
		warehouseId: 'wh-1',
		cashAccountId: 'cash-1',
		accountType: 'cash',
		currencyId,
		amount: 5,
		movementType: 'deposit',
		referenceType: 'manual',
		referenceId: randomUUID(),
		idempotencyKey: randomUUID(),
		createdBy: actor,
	})

const employeePaidIn = (tenantId: string, currencyId: string) => {
	const employeeId = randomUUID()

	return insertDoc(Employee, {
		tenantId,
		_id: employeeId,
		employeeId,
		name: 'Sam',
		employmentType: 'full_time',
		startDate: '2026-01-01',
		openingDate: '2026-12-01',
		createdBy: actor,
		salaries: [
			{
				salaryId: randomUUID(),
				type: 'monthly',
				amount: 100,
				currencyId,
				currencyName: currencyId,
				effectiveDate: '2026-01-01',
			},
		],
	})
}

describe.skipIf(!enabled)('currency delete blocks (Postgres)', () => {
	afterAll(closeDb)

	it('names the first place a currency is used, in a fixed order, and ignores other tenants', async () => {
		const tenantId = `t-${randomUUID()}`
		const otherTenantId = `t-${randomUUID()}`

		// invoice beats every later source for the same currency
		await insertDoc(
			Invoice,
			invoiceFields(tenantId, {
				tenders: [
					{
						currencyId: 'eur',
						tenderedAmount: 10,
						appliedAmount: 10,
						changeAmount: 0,
					},
				],
			}),
		)

		await dailyAction(tenantId, 'eur')
		await insertDoc(
			BuyingInvoice,
			invoiceFields(tenantId, {
				currencyAmounts: [amountIn('usd'), amountIn('try')],
			}),
		)

		await dailyAction(tenantId, 'syp')
		await cashLedgerEntry(tenantId, 'aed')
		await employeePaidIn(tenantId, 'sar')
		await dailyAction(otherTenantId, 'gbp')

		const blocked = await findCurrencyDeleteBlocks(tenantId, [
			'eur',
			'try',
			'syp',
			'aed',
			'sar',
			'gbp',
			'unused',
		])

		expect(Object.fromEntries(blocked)).toMatchObject({
			eur: 'invoice',
			try: 'buyingInvoice',
			syp: 'dailyAction',
			aed: 'cashLedger',
			sar: 'employee',
		})

		expect(blocked.has('gbp')).toBe(false)
		expect(blocked.has('unused')).toBe(false)
	})

	it('blocks nothing for an empty list', async () => {
		expect((await findCurrencyDeleteBlocks(`t-${randomUUID()}`, [])).size).toBe(
			0,
		)
	})
})
