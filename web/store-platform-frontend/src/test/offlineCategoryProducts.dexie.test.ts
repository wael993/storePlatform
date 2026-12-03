import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/store', () => ({
	default: { getState: () => ({ frontendResources: { see: [] } }) },
}))

import { NO_CATEGORY_FILTER_VALUE } from 'store-domain'
import { offlineDb, setSyncMeta, SYNC_META_KEYS } from '../offline/db'
import { handleOfflineQuery } from '../offline/localHandlers'
import { setWarehouseScopeIds } from '../shared/warehouseScope'

const addProduct = async (
	productId: string,
	categoryId: string | undefined,
	warehouseId: string,
) => {
	await offlineDb.products.put({
		productId,
		name: productId,
		categoryId,
		syncStatus: 'synced',
	} as never)
	await offlineDb.inventory.put({
		inventoryId: `${productId}-${warehouseId}`,
		productId,
		warehouseId,
		quantity: 1,
		syncStatus: 'synced',
	} as never)
}

describe('offline category products', () => {
	beforeEach(async () => {
		await offlineDb.delete()
		await offlineDb.open()
		await setSyncMeta(SYNC_META_KEYS.sessionTenantId, 'tenant-1')
		setWarehouseScopeIds(['w1'])
		await addProduct('tea', 'drinks', 'w1')
		await addProduct('juice', 'drinks', 'w2')
		await addProduct('bread', undefined, 'w1')
		await addProduct('salt', ' ', 'w1')
	})

	it('counts the products in scope per category, with missing and blank as no category', async () => {
		const result = await handleOfflineQuery({
			url: 'categories/product-counts',
			method: 'GET',
		})

		expect(result).toEqual({
			data: {
				data: expect.arrayContaining([
					{ categoryId: 'drinks', count: 1 },
					{ categoryId: null, count: 2 },
				]),
			},
		})
	})

	it('lists the products without a category for the no-category filter', async () => {
		const result = await handleOfflineQuery({
			url: 'products',
			method: 'GET',
			params: { category: [NO_CATEGORY_FILTER_VALUE] },
		})

		if (!('data' in result)) throw new Error('offline products failed')
		const { products } = result.data as { products: Product[] }

		expect(products.map(product => product.productId).sort()).toEqual([
			'bread',
			'salt',
		])
	})
})
