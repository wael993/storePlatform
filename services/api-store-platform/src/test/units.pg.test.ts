import { randomUUID } from 'crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import CategoryController from '../apis/category/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOne, pgFindOneAndUpdate } from '../db/filterQuery'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import { AuthorizationError } from '../middleware/errorHandler'
import { Inventory } from '../models/Inventory'
import { Product } from '../models/Products'
import { Unit } from '../models/Unit'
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
	ensureProductPatchSee: vi.fn(),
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

const addUnit = (tenantId: string, unitId: string, name: string) =>
	insertDoc(Unit, { tenantId, unitId, name, createdBy: actor })

const addProduct = async (
	tenantId: string,
	{
		productId,
		unitId,
		warehouseId = 'wh-1',
	}: { productId: string; unitId?: string; warehouseId?: string },
) => {
	await insertDoc(Product, {
		tenantId,
		productId,
		name: productId,
		unitId,
		price: { retailPrice: 7, currency: 'USD' },
		createdBy: actor,
	})

	await getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			tenantId,
			productId,
			warehouseId,
			quantityDelta: 5,
			allowNegative: true,
			seedAverageCost: 3,
			actor,
		}),
	)
}

/** kg: rice (wh-1) + sugar (wh-2). piece: unused. Bread has no unit, salt a blank one. */
const seedTenant = async () => {
	const tenantId = `t-${randomUUID()}`

	await addUnit(tenantId, 'kg', 'Kg')
	await addUnit(tenantId, 'piece', 'Piece')
	await addProduct(tenantId, { productId: 'rice', unitId: 'kg' })
	await addProduct(tenantId, {
		productId: 'sugar',
		unitId: 'kg',
		warehouseId: 'wh-2',
	})

	await addProduct(tenantId, { productId: 'bread' })
	await addProduct(tenantId, { productId: 'salt', unitId: ' ' })

	return tenantId
}

describe.skipIf(!enabled)('units (Postgres)', () => {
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

	it('marks a unit in use as not deletable, and an unused one as deletable', async () => {
		const tenantId = await seedTenant()
		const { data } = await productController.getUnits(contextFor(tenantId))

		expect(
			Object.fromEntries(data.map(row => [row.unitId, row.isDeletable])),
		).toEqual({ kg: false, piece: true })
	})

	it('refuses to delete a unit a product uses, and deletes it once no product does', async () => {
		const tenantId = await seedTenant()
		const owner = contextFor(tenantId)

		await expect(productController.deleteUnit('kg', owner)).rejects.toThrow(
			'products',
		)

		for (const productId of ['rice', 'sugar']) {
			await pgFindOneAndUpdate(
				Product,
				tenantId,
				{ productId },
				{ $set: { unitId: 'piece' } },
			)
		}

		await productController.deleteUnit('kg', owner)

		expect(await pgFindOne(Unit, tenantId, { unitId: 'kg' })).toBeNull()
	})

	it('bulk delete removes the unused units and reports the used ones', async () => {
		const tenantId = await seedTenant()
		const result = await productController.bulkDeleteUnits(
			['kg', 'piece'],
			contextFor(tenantId),
		)

		expect(result).toEqual({
			deleted: ['piece'],
			blocked: [{ unitId: 'kg', reason: 'products' }],
		})
	})

	it('refuses rename and delete without the unit rights', async () => {
		const tenantId = await seedTenant()
		const productsOnly = contextFor(tenantId, { see: [SEE.products] })

		await expect(
			productController.renameUnit('piece', 'Pcs', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		await expect(
			productController.deleteUnit('piece', productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		await expect(
			productController.bulkDeleteUnits(['piece'], productsOnly),
		).rejects.toThrow('Role cannot see this resource.')

		expect(await pgFindOne(Unit, tenantId, { unitId: 'piece' })).not.toBeNull()
	})

	it('renames a unit, refusing an empty or taken name but allowing a case change', async () => {
		const tenantId = await seedTenant()
		const owner = contextFor(tenantId)

		await expect(
			productController.renameUnit('piece', ' ', owner),
		).rejects.toThrow('Name is required')

		await expect(
			productController.renameUnit('piece', 'KG', owner),
		).rejects.toThrow('Name already exists in this tenant.')

		await productController.renameUnit('piece', 'PIECE', owner)

		expect((await pgFindOne(Unit, tenantId, { unitId: 'piece' }))?.name).toBe(
			'PIECE',
		)
	})

	it('counts products per unit over what the user can see, missing and blank as no unit', async () => {
		const tenantId = await seedTenant()
		const countsOf = async (context: RequestContext) =>
			Object.fromEntries(
				(await productController.getUnitProductCounts(context)).data.map(
					row => [String(row.unitId), row.count],
				),
			)

		expect(await countsOf(contextFor(tenantId))).toEqual({ kg: 2, null: 2 })

		expect(
			await countsOf(contextFor(tenantId, { warehouseScope: ['wh-1'] })),
		).toEqual({ kg: 1, null: 2 })
	})

	it('lists products without a unit for the no-unit filter, and a unit’s products by id', async () => {
		const tenantId = await seedTenant()
		const productIdsFor = async (unit: string[]) =>
			(
				await productController.getProducts(contextFor(tenantId), { unit })
			).products
				.map(product => product.productId)
				.sort()

		expect(await productIdsFor([NO_VALUE_FILTER])).toEqual(['bread', 'salt'])
		expect(await productIdsFor(['kg'])).toEqual(['rice', 'sugar'])
	})

	it('reads products without running the brand and unit delete checks (they scan every product)', async () => {
		const tenantId = await seedTenant()
		const deleteChecks = productController as unknown as {
			findBrandDeleteBlocks: () => Promise<unknown>
			findUnitDeleteBlocks: () => Promise<unknown>
		}
		const brandCheck = vi.spyOn(deleteChecks, 'findBrandDeleteBlocks')
		const unitCheck = vi.spyOn(deleteChecks, 'findUnitDeleteBlocks')

		try {
			const { products } = await productController.getProducts(
				contextFor(tenantId),
				{ unit: ['kg'] },
			)

			expect(products.map(product => product.unitName)).toEqual(['Kg', 'Kg'])
			expect(brandCheck).not.toHaveBeenCalled()
			expect(unitCheck).not.toHaveBeenCalled()
		} finally {
			brandCheck.mockRestore()
			unitCheck.mockRestore()
		}
	})

	it('moves a product to another unit without converting its quantity, price or cost', async () => {
		const tenantId = await seedTenant()
		const inventoryOfRice = () =>
			pgFindOne(Inventory, tenantId, { productId: 'rice', warehouseId: 'wh-1' })
		const before = await inventoryOfRice()

		const result = await productController.bulkEditProducts(
			{ productIds: ['rice'], unitId: 'piece' },
			contextFor(tenantId),
		)

		expect(result.blocked).toEqual([])
		const rice = await pgFindOne(Product, tenantId, { productId: 'rice' })
		const after = await inventoryOfRice()

		expect(rice?.unitId).toBe('piece')
		expect(rice?.price?.retailPrice).toBe(7)
		expect(after?.quantity).toEqual(before?.quantity)
		expect(after?.averageCost).toEqual(before?.averageCost)
	})
})
