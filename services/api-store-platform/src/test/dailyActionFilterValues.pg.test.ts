import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { DailyAction } from '../models/DailyAction'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const addEntry = (tenantId: string, fields: Record<string, string>) =>
	insertDoc(DailyAction, {
		tenantId,
		actionId: randomUUID(),
		warehouseId: 'wh-1',
		invoiceDate: new Date('2026-11-05T12:00:00.000Z'),
		totalPrice: '10',
		currencyId: 'usd',
		currencyName: 'USD',
		exchangeRateToPrimary: 1,
		createdBy: actor,
		...fields,
	})

/** Repeats, a name-only party, an expense without a product, another warehouse and another tenant. */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`
	const sale = {
		entryType: 'SELLING_ENTRY',
		productId: 'tea',
		productName: 'Tea',
		customerId: 'rami',
		customerName: 'Rami',
	}

	await addEntry(tenantId, sale)
	await addEntry(tenantId, sale)
	await addEntry(tenantId, {
		entryType: 'BUYING_ENTRY',
		productName: 'Coffee',
		supplierName: 'Sami',
	})

	await addEntry(tenantId, {
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'rent',
		expenseName: 'Rent',
	})

	await addEntry(tenantId, {
		entryType: 'PAYMENT_ENTRY',
		partnerId: 'lina',
		partnerName: 'Lina',
	})

	await addEntry(tenantId, {
		entryType: 'SELLING_ENTRY',
		warehouseId: 'wh-2',
		productName: 'Hidden in wh-2',
		customerName: 'Hidden customer',
	})

	await addEntry(`t-${randomUUID()}`, {
		entryType: 'RECEIPT_ENTRY',
		productName: 'Other tenant',
	})

	return tenantId
}

const contextFor = (tenantId: string): RequestContext =>
	({
		tenantId,
		role: 'employee',
		userId: 'u-1',
		warehouseScope: ['wh-1'],
		see: Object.values(SEE),
	}) as RequestContext

describe.skipIf(!enabled)('daily action filter values (Postgres)', () => {
	afterAll(closeDb)

	const controller = new ProductController({} as never, {} as never)

	it('lists each value once, sorted, from the scoped warehouse of this tenant only', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getDailyActionFilterValues(
			contextFor(tenantId),
		)

		expect(result).toEqual({
			entryType: [
				{ value: 'BUYING_ENTRY', label: 'BUYING_ENTRY' },
				{ value: 'EXPENSE_ENTRY', label: 'EXPENSE_ENTRY' },
				{ value: 'PAYMENT_ENTRY', label: 'PAYMENT_ENTRY' },
				{ value: 'SELLING_ENTRY', label: 'SELLING_ENTRY' },
			],
			productName: [
				{ value: 'Coffee', label: 'Coffee' },
				{ value: 'Rent', label: 'Rent' },
				{ value: 'Tea', label: 'Tea' },
			],
			supplier: [{ value: 'Sami', label: 'Sami' }],
			customer: [{ value: 'rami', label: 'Rami' }],
			expense: [{ value: 'rent', label: 'Rent' }],
			partner: [{ value: 'lina', label: 'Lina' }],
		})
	})
})
