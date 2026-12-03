import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import CategoryController from '../apis/category/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { DailyAction } from '../models/DailyAction'
import { Product } from '../models/Products'
import { Supplier } from '../models/Supplier'
import DocumentController from '../shared/documents/documentController'
import { buildDemoShopControllers } from './demoShopControllers'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const addProduct = (
	tenantId: string,
	fields: {
		productId: string
		name: string
		internalCode?: string
		barcode?: string
		supplierId?: string
	},
) =>
	insertDoc(Product, {
		tenantId,
		price: { retailPrice: 1, currency: 'USD' },
		createdBy: actor,
		...fields,
	})

const addEntry = (
	tenantId: string,
	fields: {
		actionId: string
		entryType: string
		warehouseId?: string
		productId?: string
		productName?: string
	},
) =>
	insertDoc(DailyAction, {
		tenantId,
		warehouseId: 'wh-1',
		invoiceDate: new Date('2026-11-05T12:00:00.000Z'),
		totalPrice: '10',
		currencyId: 'usd',
		currencyName: 'USD',
		exchangeRateToPrimary: 1,
		createdBy: actor,
		...fields,
	})

const setStock = (
	tenantId: string,
	{
		productId,
		warehouseId,
		quantity,
	}: { productId: string; warehouseId: string; quantity: number },
) =>
	getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			tenantId,
			productId,
			warehouseId,
			quantityDelta: quantity,
			allowNegative: true,
			seedAverageCost: 2,
			actor,
		}),
	)

/**
 * tea has no internal code or barcode; coffee has both. Entries cover every match rule, an excluded
 * entry type, an entry without any product, another warehouse and another tenant.
 */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`
	const otherTenantId = `t-${randomUUID()}`

	await insertDoc(Supplier, {
		tenantId,
		supplierId: 'sami',
		name: 'Sami',
		createdBy: actor,
	})

	await addProduct(tenantId, {
		productId: 'tea',
		name: 'Tea',
		supplierId: 'sami',
	})

	await addProduct(tenantId, {
		productId: 'coffee',
		name: 'Coffee',
		internalCode: 'COF',
		barcode: '4001',
	})

	await setStock(tenantId, {
		productId: 'tea',
		warehouseId: 'wh-1',
		quantity: 10,
	})

	await setStock(tenantId, {
		productId: 'tea',
		warehouseId: 'wh-2',
		quantity: 4,
	})

	// an employee sees only products stocked in one of their warehouses
	await setStock(tenantId, {
		productId: 'coffee',
		warehouseId: 'wh-1',
		quantity: 1,
	})

	await addEntry(tenantId, {
		actionId: 'tea-sale',
		entryType: 'SELLING_ENTRY',
		productId: 'tea',
	})

	await addEntry(tenantId, {
		actionId: 'tea-buy-by-name',
		entryType: 'BUYING_ENTRY',
		productName: 'Tea',
	})

	await addEntry(tenantId, {
		actionId: 'tea-receipt',
		entryType: 'RECEIPT_ENTRY',
		productId: 'tea',
	})

	await addEntry(tenantId, {
		actionId: 'tea-sale-wh-2',
		entryType: 'SELLING_ENTRY',
		productId: 'tea',
		warehouseId: 'wh-2',
	})

	await addEntry(tenantId, {
		actionId: 'cost-without-product',
		entryType: 'OTHER_COST',
	})

	await addEntry(tenantId, {
		actionId: 'coffee-by-code',
		entryType: 'SELLING_ENTRY',
		productId: 'COF',
	})

	await addEntry(tenantId, {
		actionId: 'coffee-by-barcode',
		entryType: 'SELLING_ENTRY',
		productId: '4001',
	})

	await addEntry(otherTenantId, {
		actionId: 'other-tenant-tea',
		entryType: 'SELLING_ENTRY',
		productId: 'tea',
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

describe.skipIf(!enabled)('product detail (Postgres)', () => {
	afterAll(closeDb)

	// the same wiring as createApp: the detail looks up category and supplier names
	const { productController: controller } = buildDemoShopControllers()

	controller.setCategoryController(
		new CategoryController(new DocumentController()),
	)

	it('shows the product with its supplier name, its own entries and the stock of the scoped warehouse only', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getProduct('tea', contextFor(tenantId))

		expect(actionIdsOf(result?.relatedActions)).toEqual([
			'tea-buy-by-name',
			'tea-sale',
		])

		expect(result?.supplierName).toBe('Sami')
		expect(result?.inventory).toMatchObject({
			warehouseId: 'wh-1',
			quantity: 10,
		})
	})

	it('finds older entries stored under the internal code or the barcode', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getProduct('coffee', contextFor(tenantId))

		expect(actionIdsOf(result?.relatedActions)).toEqual([
			'coffee-by-barcode',
			'coffee-by-code',
		])
	})
})
