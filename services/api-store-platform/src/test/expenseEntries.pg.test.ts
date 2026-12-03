import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { DailyAction } from '../models/DailyAction'
import { Expense } from '../models/Expense'
import DocumentController from '../shared/documents/documentController'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const addExpense = (
	tenantId: string,
	expenseId: string,
	internalCode?: string,
) =>
	insertDoc(Expense, {
		_id: randomUUID(),
		tenantId,
		expenseId,
		name: `Expense ${expenseId}`,
		internalCode,
		createdBy: actor,
	})

const addEntry = (
	tenantId: string,
	fields: {
		actionId: string
		warehouseId: string
		entryType: string
		expenseId?: string
	},
) =>
	insertDoc(DailyAction, {
		tenantId,
		invoiceDate: new Date('2026-11-05T12:00:00.000Z'),
		totalPrice: '10',
		currencyId: 'usd',
		currencyName: 'USD',
		exchangeRateToPrimary: 1,
		createdBy: actor,
		...fields,
	})

/**
 * rent (code RENT) has one entry by id and one legacy entry by code in wh-1, one in wh-2;
 * power has no code. A sale has no expenseId. Another tenant uses the same expense id.
 */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`
	const otherTenantId = `t-${randomUUID()}`

	await addExpense(tenantId, 'rent', 'RENT')
	await addExpense(tenantId, 'power')
	await addEntry(tenantId, {
		actionId: 'rent-by-id',
		warehouseId: 'wh-1',
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'rent',
	})

	await addEntry(tenantId, {
		actionId: 'rent-by-code',
		warehouseId: 'wh-1',
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'RENT',
	})

	await addEntry(tenantId, {
		actionId: 'rent-wh-2',
		warehouseId: 'wh-2',
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'rent',
	})

	await addEntry(tenantId, {
		actionId: 'power-1',
		warehouseId: 'wh-1',
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'power',
	})

	await addEntry(tenantId, {
		actionId: 'sale-1',
		warehouseId: 'wh-1',
		entryType: 'SELLING_ENTRY',
	})

	await addEntry(otherTenantId, {
		actionId: 'other-rent',
		warehouseId: 'wh-1',
		entryType: 'EXPENSE_ENTRY',
		expenseId: 'rent',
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

const actionIdsOf = (actions: Array<{ actionId: string }> | undefined) =>
	(actions ?? []).map(action => action.actionId).sort()

describe.skipIf(!enabled)('expense entries (Postgres)', () => {
	afterAll(closeDb)

	const controller = new ProductController(
		{} as never,
		new DocumentController(),
	)

	it('lists expenses without their entries', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getExpenses(contextFor(tenantId))

		expect(result.data.map(expense => expense.expenseId).sort()).toEqual([
			'power',
			'rent',
		])

		for (const expense of result.data) {
			expect(expense).not.toHaveProperty('actions')
		}
	})

	it('shows an expense with only its entries in the scoped warehouse, by id and by legacy code', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getExpense('rent', contextFor(tenantId))

		expect(actionIdsOf(result?.actions)).toEqual(['rent-by-code', 'rent-by-id'])
	})

	it('shows no sales or other entries under an expense that has no internal code', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getExpense('power', contextFor(tenantId))

		expect(actionIdsOf(result?.actions)).toEqual(['power-1'])
	})
})
