import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import CategoryController from '../apis/category/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { Product } from '../models/Products'
import { Supplier } from '../models/Supplier'
import DocumentController from '../shared/documents/documentController'
import { buildDemoShopControllers } from './demoShopControllers'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const setStock = (
	tenantId: string,
	{ warehouseId, quantity }: { warehouseId: string; quantity: number },
) =>
	getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			tenantId,
			productId: 'tea',
			warehouseId,
			quantityDelta: quantity,
			allowNegative: true,
			seedAverageCost: 2,
			actor,
		}),
	)

/** tea from supplier Sami, stocked in wh-1 (10) and wh-2 (4). */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await insertDoc(Supplier, {
		tenantId,
		supplierId: 'sami',
		name: 'Sami',
		createdBy: actor,
	})

	await insertDoc(Product, {
		tenantId,
		productId: 'tea',
		name: 'Tea',
		supplierId: 'sami',
		price: { retailPrice: 1, currency: 'USD' },
		createdBy: actor,
	})

	await setStock(tenantId, { warehouseId: 'wh-1', quantity: 10 })
	await setStock(tenantId, { warehouseId: 'wh-2', quantity: 4 })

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

describe.skipIf(!enabled)('product detail (Postgres)', () => {
	afterAll(closeDb)

	// the same wiring as createApp: the detail looks up category and supplier names
	const { productController: controller } = buildDemoShopControllers()

	controller.setCategoryController(
		new CategoryController(new DocumentController()),
	)

	it('shows the product with its supplier name and the stock of the scoped warehouse only, without entry history', async () => {
		const tenantId = await seedTenant()
		const result = await controller.getProduct('tea', contextFor(tenantId))

		expect(result?.supplierName).toBe('Sami')
		expect(result?.inventory).toMatchObject({
			warehouseId: 'wh-1',
			quantity: 10,
		})

		expect(result).not.toHaveProperty('relatedActions')
	})
})
