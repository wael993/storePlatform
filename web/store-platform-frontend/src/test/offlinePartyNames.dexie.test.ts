import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/store', () => ({
	default: { getState: () => ({ frontendResources: { see: [] } }) },
}))

import { PARTY_LIST_VIEW_NAMES } from '../api/apiStore'
import { offlineDb, setSyncMeta, SYNC_META_KEYS } from '../offline/db'
import { handleOfflineQuery } from '../offline/localHandlers'
import { setWarehouseScopeIds } from '../shared/warehouseScope'

const namesOf = async (party: 'customers' | 'suppliers' | 'partners') => {
	const result = await handleOfflineQuery({
		url: `${party}?view=${PARTY_LIST_VIEW_NAMES}`,
		method: 'GET',
	})
	if (!('data' in result)) throw new Error(`offline ${party} names failed`)
	return result.data
}

describe('offline party names', () => {
	beforeEach(async () => {
		await offlineDb.delete()
		await offlineDb.open()
		await setSyncMeta(SYNC_META_KEYS.sessionTenantId, 'tenant-1')
		setWarehouseScopeIds(['w1'])
		await offlineDb.customers.put({
			customerId: 'c-1',
			name: 'Rami',
			internalCode: 'R1',
			syncStatus: 'synced',
		} as never)
		await offlineDb.suppliers.put({
			supplierId: 's-1',
			name: 'Sami',
			syncStatus: 'pending',
		} as never)
		await offlineDb.partners.put({
			partnerId: 'p-1',
			name: 'Lina',
			syncStatus: 'synced',
		} as never)
	})

	it('answers names only, without balances or local sync fields', async () => {
		expect(await namesOf('customers')).toEqual({
			data: [{ customerId: 'c-1', name: 'Rami', internalCode: 'R1' }],
			totalCount: 1,
		})
		expect(await namesOf('suppliers')).toEqual({
			data: [{ supplierId: 's-1', name: 'Sami' }],
			totalCount: 1,
		})
		expect(await namesOf('partners')).toEqual({
			data: [{ partnerId: 'p-1', name: 'Lina' }],
			totalCount: 1,
		})
	})

	it('still answers the full customer list with balances', async () => {
		const result = await handleOfflineQuery({ url: 'customers', method: 'GET' })

		expect(result).toMatchObject({
			data: { data: [{ customerId: 'c-1', totalReceivable: 0 }] },
		})
	})
})
