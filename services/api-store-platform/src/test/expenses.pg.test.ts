import { randomUUID } from 'crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOne } from '../db/filterQuery'
import { AuthorizationError } from '../middleware/errorHandler'
import { DailyAction } from '../models/DailyAction'
import { Expense } from '../models/Expense'
import { ERROR_CODES } from '../shared/errorCodes'
import { DailyActionType } from '../shared/globalEnums'
import { SEE } from '../shared/seeCatalog'
import { ensureSeeIds } from '../shared/seePermissions'
import type { RequestContext } from '../shared/types'
import { buildDemoShopControllers } from './demoShopControllers'

// role rights come from the test context here; how roles resolve is tested elsewhere
vi.mock('../shared/tenant', async importOriginal => ({
	...(await importOriginal<typeof import('../shared/tenant')>()),
	ensureTenantAccess: vi.fn(),
}))

vi.mock('../shared/seePermissions', async importOriginal => ({
	...(await importOriginal<typeof import('../shared/seePermissions')>()),
	ensureSeeIds: vi.fn(),
}))

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

type TestContext = RequestContext & { see: string[] }

const ownerOf = (tenantId: string) =>
	({
		tenantId,
		role: 'owner',
		userId: 'u-1',
		see: Object.values(SEE),
	}) as TestContext

const employeeOfWarehouse1 = (tenantId: string) =>
	({
		tenantId,
		role: 'employee',
		userId: 'u-2',
		warehouseScope: ['wh-1'],
		see: Object.values(SEE),
	}) as TestContext

/** can record entries (and so create expense types), nothing on the Classifications page */
const entriesOnlyOf = (tenantId: string) =>
	({
		tenantId,
		role: 'employee',
		userId: 'u-3',
		user: { firstName: 'Sam', lastName: 'Lee', role: 'employee' },
		see: [SEE.sellingInvoicesEntriesButton],
	}) as TestContext

const addExpense = (
	tenantId: string,
	expenseId: string,
	name: string,
	internalCode?: string,
) =>
	insertDoc(Expense, {
		tenantId,
		_id: randomUUID(),
		expenseId,
		name,
		internalCode,
		createdBy: actor,
	})

const addEntry = (
	tenantId: string,
	{
		expenseKey,
		warehouseId,
		invoiceDate,
	}: { expenseKey: string; warehouseId: string; invoiceDate: string },
) =>
	insertDoc(DailyAction, {
		tenantId,
		actionId: randomUUID(),
		warehouseId,
		entryType: DailyActionType.EXPENSE_ENTRY,
		currencyId: 'USD',
		currencyName: 'USD',
		expenseId: expenseKey,
		expenseName: expenseKey,
		invoiceDate: new Date(invoiceDate),
		createdBy: actor,
	})

/**
 * rent (internal code RENT): an older entry in wh-1 that stored the internal code, and a new one in wh-2.
 * power: one entry in wh-2. water: unused.
 */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await addExpense(tenantId, 'rent', 'Rent', 'RENT')
	await addExpense(tenantId, 'power', 'Power')
	await addExpense(tenantId, 'water', 'Water')
	await addEntry(tenantId, {
		expenseKey: 'RENT',
		warehouseId: 'wh-1',
		invoiceDate: '2026-11-05',
	})

	await addEntry(tenantId, {
		expenseKey: 'rent',
		warehouseId: 'wh-2',
		invoiceDate: '2026-12-02',
	})

	await addEntry(tenantId, {
		expenseKey: 'power',
		warehouseId: 'wh-2',
		invoiceDate: '2026-12-02',
	})

	return tenantId
}

describe.skipIf(!enabled)('expenses (Postgres)', () => {
	afterAll(closeDb)

	const { productController } = buildDemoShopControllers()

	beforeEach(() => {
		vi.mocked(ensureSeeIds).mockImplementation(async (context, ids) => {
			const { see } = context as TestContext

			if (!ids.some(id => see.includes(id))) {
				throw new AuthorizationError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					'Role cannot see this resource.',
				)
			}
		})
	})

	it('keeps the internal code when a patch changes only the name', async () => {
		const tenantId = await seedTenant()

		await productController.patchExpense(
			'rent',
			{ name: 'Office rent' },
			ownerOf(tenantId),
		)

		const rent = await pgFindOne(Expense, tenantId, { expenseId: 'rent' })

		expect(rent?.name).toBe('Office rent')
		expect(rent?.internalCode).toBe('RENT')
	})

	it('refuses a patch that gives an expense type a name another one has', async () => {
		const tenantId = await seedTenant()

		await expect(
			productController.patchExpense(
				'water',
				{ name: ' power ' },
				ownerOf(tenantId),
			),
		).rejects.toThrow('Name already exists in this tenant.')

		expect(
			(await pgFindOne(Expense, tenantId, { expenseId: 'water' }))?.name,
		).toBe('Water')
	})

	it('changes the internal code when the patch sends one', async () => {
		const tenantId = await seedTenant()

		await productController.patchExpense(
			'rent',
			{ internalCode: ' rent2 ' },
			ownerOf(tenantId),
		)

		expect(
			(await pgFindOne(Expense, tenantId, { expenseId: 'rent' }))?.internalCode,
		).toBe('RENT2')
	})

	it('refuses to delete an expense type while an older entry stores its internal code', async () => {
		const tenantId = await seedTenant()

		await expect(
			productController.deleteExpense('rent', ownerOf(tenantId)),
		).rejects.toThrow('dailyAction')
	})

	it('renames an expense type, refusing an empty or taken name but allowing a case change', async () => {
		const tenantId = await seedTenant()
		const owner = ownerOf(tenantId)

		await expect(
			productController.renameExpense('water', ' ', owner),
		).rejects.toThrow('Name is required')

		await expect(
			productController.renameExpense('water', 'POWER', owner),
		).rejects.toThrow('Name already exists in this tenant.')

		await productController.renameExpense('water', 'WATER', owner)

		const water = await pgFindOne(Expense, tenantId, { expenseId: 'water' })

		expect(water?.name).toBe('WATER')
	})

	it('bulk delete removes unused expense types and reports used and unknown ones', async () => {
		const tenantId = await seedTenant()
		const result = await productController.bulkDeleteExpenses(
			['rent', 'water', 'gone'],
			ownerOf(tenantId),
		)

		expect(result).toEqual({
			deleted: ['water'],
			blocked: [
				{ expenseId: 'rent', reason: 'dailyAction' },
				{ expenseId: 'gone', reason: 'Expense not found.' },
			],
		})

		expect(
			await pgFindOne(Expense, tenantId, { expenseId: 'water' }),
		).toBeNull()
	})

	it('counts entries per expense type over what the user can see, internal-code entries included', async () => {
		const tenantId = await seedTenant()
		const countsOf = async (context: RequestContext) =>
			Object.fromEntries(
				(await productController.getExpenseEntryCounts(context)).data.map(
					row => [row.expenseId, row.count],
				),
			)

		expect(await countsOf(ownerOf(tenantId))).toEqual({ rent: 2, power: 1 })
		expect(await countsOf(employeeOfWarehouse1(tenantId))).toEqual({ rent: 1 })
	})

	it('lists an expense type’s entries for a period, internal-code entries included', async () => {
		const tenantId = await seedTenant()
		const storedExpenseKeysFrom = async (invoiceDateFrom: string) =>
			(
				await productController.getDailyActions(ownerOf(tenantId), {
					expense: ['rent'],
					invoiceDateFrom,
					invoiceDateTo: '2026-12-31',
				})
			).data
				.map(entry => String(entry.expenseId))
				.sort()

		expect(await storedExpenseKeysFrom('2026-11-01')).toEqual(['RENT', 'rent'])
		expect(await storedExpenseKeysFrom('2026-12-01')).toEqual(['rent'])
	})

	it('refuses rename, edit and delete without the expense rights', async () => {
		const tenantId = await seedTenant()
		const entriesOnly = entriesOnlyOf(tenantId)
		const refused = 'Role cannot see this resource.'

		await expect(
			productController.renameExpense('water', 'Gas', entriesOnly),
		).rejects.toThrow(refused)

		await expect(
			productController.patchExpense('water', { name: 'Gas' }, entriesOnly),
		).rejects.toThrow(refused)

		await expect(
			productController.deleteExpense('water', entriesOnly),
		).rejects.toThrow(refused)

		await expect(
			productController.bulkDeleteExpenses(['water'], entriesOnly),
		).rejects.toThrow(refused)

		const water = await pgFindOne(Expense, tenantId, { expenseId: 'water' })

		expect(water?.name).toBe('Water')
	})

	it('still lets a user with only the entries right create an expense type from the entry form', async () => {
		const tenantId = await seedTenant()

		await productController.postExpense(entriesOnlyOf(tenantId), {
			name: 'Internet',
		})

		expect(
			await pgFindOne(Expense, tenantId, { name: 'Internet' }),
		).not.toBeNull()
	})
})
