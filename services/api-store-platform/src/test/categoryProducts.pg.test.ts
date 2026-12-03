import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import CategoryController from '../apis/category/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { Product } from '../models/Products'
import DocumentController from '../shared/documents/documentController'
import { SEE } from '../shared/seeCatalog'
import { NO_CATEGORY_FILTER_VALUE } from '../shared/store-domain'
import type { RequestContext } from '../shared/types'
import { buildDemoShopControllers } from './demoShopControllers'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const addProduct = async (
	tenantId: string,
	{
		productId,
		categoryId,
		warehouseId,
	}: { productId: string; categoryId?: string; warehouseId: string },
) => {
	await insertDoc(Product, {
		tenantId,
		productId,
		name: productId,
		categoryId,
		price: { retailPrice: 1, currency: 'USD' },
		createdBy: actor,
	})

	await getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			tenantId,
			productId,
			warehouseId,
			quantityDelta: 1,
			allowNegative: true,
			seedAverageCost: 1,
			actor,
		}),
	)
}

/** drinks: tea + coffee in wh-1, juice in wh-2. Bread and salt have no category (salt blank). */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await addProduct(tenantId, {
		productId: 'tea',
		categoryId: 'drinks',
		warehouseId: 'wh-1',
	})

	await addProduct(tenantId, {
		productId: 'coffee',
		categoryId: 'drinks',
		warehouseId: 'wh-1',
	})

	await addProduct(tenantId, {
		productId: 'juice',
		categoryId: 'drinks',
		warehouseId: 'wh-2',
	})

	await addProduct(tenantId, { productId: 'bread', warehouseId: 'wh-1' })
	await addProduct(tenantId, {
		productId: 'salt',
		categoryId: ' ',
		warehouseId: 'wh-1',
	})

	await addProduct(`t-${randomUUID()}`, {
		productId: 'other-tenant',
		categoryId: 'drinks',
		warehouseId: 'wh-1',
	})

	return tenantId
}

const ownerContext = (tenantId: string): RequestContext =>
	({
		tenantId,
		role: 'owner',
		userId: 'u-1',
		see: Object.values(SEE),
	}) as RequestContext

const wh1EmployeeContext = (tenantId: string): RequestContext =>
	({
		tenantId,
		role: 'employee',
		userId: 'u-1',
		warehouseScope: ['wh-1'],
		see: Object.values(SEE),
	}) as RequestContext

const countsOf = (rows: Array<{ categoryId: string | null; count: number }>) =>
	Object.fromEntries(rows.map(row => [String(row.categoryId), row.count]))

describe.skipIf(!enabled)('category products (Postgres)', () => {
	afterAll(closeDb)

	const categories = new CategoryController(new DocumentController())
	const { productController } = buildDemoShopControllers()

	productController.setCategoryController(categories)

	it('counts products per category, with missing and blank as no category, for this tenant', async () => {
		const tenantId = await seedTenant()
		const result = await categories.getCategoryProductCounts(
			ownerContext(tenantId),
		)

		expect(countsOf(result.data)).toEqual({ drinks: 3, null: 2 })
	})

	it('counts only the products an employee can see in their warehouses', async () => {
		const tenantId = await seedTenant()
		const result = await categories.getCategoryProductCounts(
			wh1EmployeeContext(tenantId),
		)

		expect(countsOf(result.data)).toEqual({ drinks: 2, null: 2 })
	})

	it('lists products without a category for the no-category filter', async () => {
		const tenantId = await seedTenant()
		const result = await productController.getProducts(ownerContext(tenantId), {
			category: [NO_CATEGORY_FILTER_VALUE],
		})

		expect(result.products.map(product => product.productId).sort()).toEqual([
			'bread',
			'salt',
		])
	})
})
