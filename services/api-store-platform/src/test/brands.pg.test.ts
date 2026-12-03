import { randomUUID } from 'crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import CategoryController from '../apis/category/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOne, pgFindOneAndUpdate } from '../db/filterQuery'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { AuthorizationError } from '../middleware/errorHandler'
import { Brand } from '../models/Brand'
import { Product } from '../models/Products'
import DocumentController from '../shared/documents/documentController'
import { ERROR_CODES } from '../shared/errorCodes'
import { SEE } from '../shared/seeCatalog'
import { ensureSeeIds } from '../shared/seePermissions'
import { NO_VALUE_FILTER } from '../shared/store-domain'
import type { RequestContext } from '../shared/types'
import { buildDemoShopControllers } from './demoShopControllers'

// role rights come from the test context here; how roles resolve is tested elsewhere
vi.mock('../shared/seePermissions', async importOriginal => ({
	...(await importOriginal<typeof import('../shared/seePermissions')>()),
	ensureSeeIds: vi.fn(),
}))

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

type TestContext = RequestContext & { see: string[] }

const contextFor = (
	tenantId: string,
	{ see = Object.values(SEE), warehouseScope }: Partial<TestContext> = {},
): TestContext =>
	({
		tenantId,
		role: warehouseScope ? 'employee' : 'owner',
		userId: 'u-1',
		warehouseScope,
		see,
	}) as TestContext

const addBrand = (tenantId: string, brandId: string, name: string) =>
	insertDoc(Brand, { tenantId, brandId, name, createdBy: actor })

const addProduct = async (
	tenantId: string,
	{
		productId,
		brandId,
		warehouseId = 'wh-1',
	}: { productId: string; brandId?: string; warehouseId?: string },
) => {
	await insertDoc(Product, {
		tenantId,
		productId,
		name: productId,
		brandId,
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

/** acme: tea (wh-1) + juice (wh-2). nova: unused. Bread has no brand, salt a blank one. */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await addBrand(tenantId, 'acme', 'Acme')
	await addBrand(tenantId, 'nova', 'Nova')
	await addProduct(tenantId, { productId: 'tea', brandId: 'acme' })
	await addProduct(tenantId, {
		productId: 'juice',
		brandId: 'acme',
		warehouseId: 'wh-2',
	})

	await addProduct(tenantId, { productId: 'bread' })
	await addProduct(tenantId, { productId: 'salt', brandId: ' ' })

	return tenantId
}

describe.skipIf(!enabled)('brands (Postgres)', () => {
	afterAll(closeDb)

	const { productController } = buildDemoShopControllers()

	productController.setCategoryController(
		new CategoryController(new DocumentController()),
	)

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

	it('marks a brand in use as not deletable, and an unused one as deletable', async () => {
		const tenantId = await seedTenant()
		const { data } = await productController.getBrands(contextFor(tenantId))

		expect(
			Object.fromEntries(data.map(row => [row.brandId, row.isDeletable])),
		).toEqual({ acme: false, nova: true })
	})

	it('refuses to delete a brand a product uses, and deletes it once no product does', async () => {
		const tenantId = await seedTenant()
		const owner = contextFor(tenantId)

		await expect(productController.deleteBrand('acme', owner)).rejects.toThrow(
			'products',
		)

		// move both products away (bulk edit has its own role check, tested elsewhere)
		for (const productId of ['tea', 'juice']) {
			await pgFindOneAndUpdate(
				Product,
				tenantId,
				{ productId },
				{ $set: { brandId: 'nova' } },
			)
		}

		await productController.deleteBrand('acme', owner)

		expect(await pgFindOne(Brand, tenantId, { brandId: 'acme' })).toBeNull()
	})

	it('bulk delete removes the unused brands and reports the used ones', async () => {
		const tenantId = await seedTenant()
		const result = await productController.bulkDeleteBrands(
			['acme', 'nova'],
			contextFor(tenantId),
		)

		expect(result).toEqual({
			deleted: ['nova'],
			blocked: [{ brandId: 'acme', reason: 'products' }],
		})
	})

	it('refuses rename and delete without the brand rights', async () => {
		const tenantId = await seedTenant()
		const productsOnly = contextFor(tenantId, { see: [SEE.products] })

		await expect(
			productController.renameBrand('nova', 'Nova 2', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		await expect(
			productController.deleteBrand('nova', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		await expect(
			productController.bulkDeleteBrands(['nova'], productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		expect(await pgFindOne(Brand, tenantId, { brandId: 'nova' })).not.toBeNull()
	})

	it('renames a brand, refusing an empty or taken name but allowing a case change', async () => {
		const tenantId = await seedTenant()
		const owner = contextFor(tenantId)

		await expect(
			productController.renameBrand('nova', ' ', owner),
		).rejects.toThrow('Name is required')

		await expect(
			productController.renameBrand('nova', 'ACME', owner),
		).rejects.toThrow('Name already exists in this tenant.')

		await productController.renameBrand('nova', 'NOVA', owner)

		expect((await pgFindOne(Brand, tenantId, { brandId: 'nova' }))?.name).toBe(
			'NOVA',
		)
	})

	it('counts products per brand over what the user can see, missing and blank as no brand', async () => {
		const tenantId = await seedTenant()
		const countsOf = async (context: RequestContext) =>
			Object.fromEntries(
				(await productController.getBrandProductCounts(context)).data.map(
					row => [String(row.brandId), row.count],
				),
			)

		expect(await countsOf(contextFor(tenantId))).toEqual({
			acme: 2,
			null: 2,
		})

		expect(
			await countsOf(contextFor(tenantId, { warehouseScope: ['wh-1'] })),
		).toEqual({ acme: 1, null: 2 })
	})

	it('lists products without a brand for the no-brand filter', async () => {
		const tenantId = await seedTenant()
		const result = await productController.getProducts(contextFor(tenantId), {
			brand: [NO_VALUE_FILTER],
		})

		expect(result.products.map(product => product.productId).sort()).toEqual([
			'bread',
			'salt',
		])
	})

	it('sets a brand description trimmed, clears it when empty, and refuses anything but text', async () => {
		const tenantId = await seedTenant()
		const owner = contextFor(tenantId)
		const descriptionOf = async () =>
			(await pgFindOne(Brand, tenantId, { brandId: 'nova' }))?.description

		await productController.updateBrandDescription('nova', '  Shoes  ', owner)
		expect(await descriptionOf()).toBe('Shoes')

		await productController.updateBrandDescription('nova', ' ', owner)
		expect(await descriptionOf()).toBeFalsy()

		await expect(
			productController.updateBrandDescription('nova', 42, owner),
		).rejects.toThrow('Description must be text.')
	})

	it('needs the add right to edit a description (brands.add, categories.add)', async () => {
		const tenantId = await seedTenant()
		const productsOnly = contextFor(tenantId, { see: [SEE.products] })
		const categories = new CategoryController(new DocumentController())

		await expect(
			productController.updateBrandDescription('nova', 'x', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		await expect(
			categories.updateCategoryDescription('drinks', 'x', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')
	})
})
