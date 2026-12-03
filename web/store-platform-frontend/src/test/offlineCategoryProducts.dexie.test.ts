import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/store', () => ({
	default: { getState: () => ({ frontendResources: { see: [] } }) },
}))
// the device is offline, so queries read Dexie the way the screens do
vi.mock('../offline/connectivity', async importOriginal => ({
	...(await importOriginal<typeof import('../offline/connectivity')>()),
	getIsOnline: () => false,
}))
vi.mock('../offline/localStore', async importOriginal => ({
	...(await importOriginal<typeof import('../offline/localStore')>()),
	isOfflineCapableForTenant: async () => true,
}))

import { NO_VALUE_FILTER } from 'store-domain'
import { storeApi } from '../api/apiStore'
import { offlineDb, setSyncMeta, SYNC_META_KEYS } from '../offline/db'
import { handleOfflineQuery } from '../offline/localHandlers'
import { setWarehouseScopeIds } from '../shared/warehouseScope'
import { setCredentials } from '../store/user/reducer'
import { createTestStore } from './createTestStore'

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
			params: { category: [NO_VALUE_FILTER] },
		})

		if (!('data' in result)) throw new Error('offline products failed')
		const { products } = result.data as { products: Product[] }

		expect(products.map(product => product.productId).sort()).toEqual([
			'bread',
			'salt',
		])
	})

	it('counts brands the same way, and refuses to delete a brand offline without queueing it', async () => {
		await offlineDb.products.update('tea', { brandId: 'acme' } as never)

		expect(
			await handleOfflineQuery({ url: 'brands/product-counts', method: 'GET' }),
		).toEqual({
			data: {
				data: expect.arrayContaining([
					{ brandId: 'acme', count: 1 },
					{ brandId: null, count: 2 },
				]),
			},
		})

		const deleteResult = await handleOfflineQuery({
			url: 'brands/acme',
			method: 'DELETE',
		})

		expect(deleteResult).toHaveProperty('error')
		expect(await offlineDb.outbox.count()).toBe(0)
	})

	it('counts and filters units the same way, and refuses to delete a unit offline without queueing it', async () => {
		await offlineDb.products.update('tea', { unitId: 'kg' } as never)
		await offlineDb.products.update('bread', { unitId: 'kg' } as never)

		expect(
			await handleOfflineQuery({ url: 'units/product-counts', method: 'GET' }),
		).toEqual({
			data: {
				data: expect.arrayContaining([
					{ unitId: 'kg', count: 2 },
					{ unitId: null, count: 1 },
				]),
			},
		})

		const noUnit = await handleOfflineQuery({
			url: 'products',
			method: 'GET',
			params: { unit: [NO_VALUE_FILTER] },
		})
		if (!('data' in noUnit)) throw new Error('offline products failed')
		expect(
			(noUnit.data as { products: Product[] }).products.map(
				product => product.productId,
			),
		).toEqual(['salt'])

		const bulkDeleteResult = await handleOfflineQuery({
			url: 'units/bulk-delete',
			method: 'POST',
			body: { unitIds: ['kg'] },
		})

		expect(bulkDeleteResult).toHaveProperty('error')
		expect(await offlineDb.outbox.count()).toBe(0)
	})

	it('counts and lists an expense type’s entries in scope, including older entries that stored its internal code', async () => {
		await offlineDb.expenses.put({
			expenseId: 'rent',
			name: 'Rent',
			internalCode: 'RENT',
		} as never)
		const addEntry = (
			actionId: string,
			expenseId: string,
			warehouseId: string,
		) =>
			offlineDb.dailyActions.put({
				actionId,
				expenseId,
				warehouseId,
				invoiceDate: new Date().toISOString(),
				syncStatus: 'synced',
			} as never)
		await addEntry('a1', 'rent', 'w1')
		await addEntry('a2', 'RENT', 'w1')
		await addEntry('a3', 'rent', 'w2')

		expect(
			await handleOfflineQuery({ url: 'expenses/entry-counts', method: 'GET' }),
		).toEqual({ data: { data: [{ expenseId: 'rent', count: 2 }] } })

		// the same query the expense type page runs, right after a page load: the scope is only
		// saved for the user, not yet in memory
		window.localStorage.setItem(
			'store-platform-warehouse-scope:v2:tenant-1:u1',
			JSON.stringify(['w1']),
		)
		setWarehouseScopeIds([])
		const store = createTestStore()
		store.dispatch(
			setCredentials({
				accessToken: 'token',
				tenantId: 'tenant-1',
				userId: 'u1',
			} as never),
		)
		const entries = await store.dispatch(
			storeApi.endpoints.getDailyActions.initiate({
				expense: ['rent', 'RENT'],
			}),
		)
		expect(entries.data?.map(entry => entry.actionId).sort()).toEqual([
			'a1',
			'a2',
		])
	})
})
