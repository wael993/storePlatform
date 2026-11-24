import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { Invoice } from '../models/Invoice'
import { StockMoving } from '../models/StockMovings'
import { Warehouse } from '../models/Warehaus'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const addMoving = (
	tenantId: string,
	fields: {
		type: string
		quantity: number
		warehouseId: string
		referenceId: string
	},
) =>
	insertDoc(StockMoving, {
		tenantId,
		stockMovingId: randomUUID(),
		productId: 'p-1',
		unitCost: 2,
		referenceType: 'selling_invoice',
		createdBy: actor,
		...fields,
	})

const setStock = (tenantId: string, warehouseId: string, quantity: number) =>
	getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			tenantId,
			productId: 'p-1',
			warehouseId,
			quantityDelta: quantity,
			allowNegative: true,
			seedAverageCost: 2,
			actor,
		}),
	)

/** wh-1: sale of 3 then its reversal (+3) → stock 10 @ 2. wh-2: one sale nobody in wh-1 may see. */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await insertDoc(Warehouse, {
		tenantId,
		warehouseId: 'wh-1',
		name: 'Main',
		createdBy: actor,
	})

	await insertDoc(Invoice, {
		tenantId,
		invoiceId: 'inv-1',
		invoiceNumber: 'SI-1',
		customerName: 'Rami',
		salesPerson: 'Lina',
		paymentType: 'cash',
		warehouseId: 'wh-1',
		issuedAt: new Date(),
		status: 'cancelled',
		createdBy: actor,
		items: [{ productId: 'p-1', name: 'Tea', quantity: 3, unitPrice: 5 }],
		currencyAmounts: [
			{
				currencyId: 'usd',
				name: 'USD',
				exchangeRate: 1,
				isPrimary: true,
				amount: 15,
				paidAmount: 15,
				remainingAmount: 0,
				subtotal: 15,
				tax: 0,
				discount: 0,
			},
		],
	})

	await setStock(tenantId, 'wh-1', 10)
	await setStock(tenantId, 'wh-2', 4)
	await addMoving(tenantId, {
		type: 'sale',
		quantity: 3,
		warehouseId: 'wh-1',
		referenceId: 'inv-1',
	})

	await addMoving(tenantId, {
		type: 'return_in',
		quantity: 3,
		warehouseId: 'wh-1',
		referenceId: 'inv-1',
	})

	await addMoving(tenantId, {
		type: 'sale',
		quantity: 1,
		warehouseId: 'wh-2',
		referenceId: 'inv-2',
	})

	return tenantId
}

const contextFor = (tenantId: string, see: string[]): RequestContext =>
	({
		tenantId,
		role: 'employee',
		userId: 'u-1',
		warehouseScope: ['wh-1'],
		see,
	}) as RequestContext

describe.skipIf(!enabled)('product movements (Postgres)', () => {
	afterAll(closeDb)

	// The read uses no collaborators.
	const controller = new ProductController({} as never, {} as never)

	it('lists only the scoped warehouse, newest first, with stock after and invoice details', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getProductMovements(
			'p-1',
			1,
			contextFor(tenantId, Object.values(SEE)),
		)

		// reversal + sale + opening stock (10 set without a moving)
		expect(result.total).toBe(3)
		expect(result.rows).toMatchObject([
			{
				movementKind: 'reversal',
				quantity: 3,
				stockAfter: 10,
				stockValueAfter: 20,
				invoiceNumber: 'SI-1',
				partyName: 'Rami',
				createdByName: 'Ana',
				paymentType: 'cash',
				unitPrice: 5,
				warehouseName: 'Main',
			},
			{
				movementKind: 'selling',
				quantity: -3,
				stockAfter: 7,
				stockValueAfter: 14,
			},
			{
				movementKind: 'opening',
				quantity: 10,
				stockAfter: 10,
				stockValueAfter: 20,
				createdByName: 'Ana',
			},
		])
	})

	it('hides invoice details and stock value from a role without those permissions', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getProductMovements(
			'p-1',
			1,
			contextFor(tenantId, [SEE.products]),
		)

		expect(result.rows[0]).toMatchObject({
			movementKind: 'reversal',
			stockAfter: 10,
			stockValueAfter: null,
			unitPrice: null,
		})

		expect(result.rows[0].invoiceNumber).toBeUndefined()
		expect(result.rows[0].partyName).toBeUndefined()
	})

	it('shows nothing from another tenant', async () => {
		await seedTenant()
		const result = await controller.getProductMovements(
			'p-1',
			1,
			contextFor(`t-${randomUUID()}`, Object.values(SEE)),
		)

		expect(result).toMatchObject({ rows: [], total: 0 })
	})
})
