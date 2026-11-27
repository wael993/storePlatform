import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/store', () => ({
	default: { getState: () => ({ frontendResources: { see: [] } }) },
}))

import { splitPartyBalances } from 'store-domain'
import type { Customer, Supplier } from '../api/apiStore'
import { offlineDb, setSyncMeta, SYNC_META_KEYS } from '../offline/db'
import { handleOfflineQuery } from '../offline/localHandlers'
import { setWarehouseScopeIds } from '../shared/warehouseScope'

const dataOf = async <T>(url: string) => {
	const result = await handleOfflineQuery({ url, method: 'GET' })
	if (!('data' in result)) throw new Error(`offline ${url} failed`)
	return result.data as T
}

describe('offline dashboard party balances', () => {
	beforeEach(async () => {
		await offlineDb.delete()
		await offlineDb.open()
		await setSyncMeta(SYNC_META_KEYS.sessionTenantId, 'tenant-1')
		setWarehouseScopeIds(['w1'])
		await offlineDb.customers.bulkPut([
			{
				customerId: 'c-1',
				name: 'Owes us',
				createdAt: '2026-11-10T12:00:00.000Z',
			},
			{
				customerId: 'c-2',
				name: 'Old',
				createdAt: '2026-10-01T12:00:00.000Z',
			},
		] as never)
		await offlineDb.suppliers.bulkPut([
			{ supplierId: 's-1', name: 'Supplier' },
		] as never)
		await offlineDb.invoices.put({
			invoiceId: 'inv-1',
			customerId: 'c-1',
			warehouseId: 'w1',
			status: 'confirmed',
			paymentType: 'credit',
			issuedAt: '2026-11-05T12:00:00.000Z',
			currencyAmounts: [
				{
					currencyId: 'usd',
					name: 'USD',
					exchangeRate: 1,
					isPrimary: true,
					amount: 100,
					paidAmount: 60,
					remainingAmount: 40,
					subtotal: 100,
					tax: 0,
					discount: 0,
				},
			],
		} as never)
	})

	it('matches the offline customer and supplier lists', async () => {
		const balances = await dataOf<Record<string, number>>(
			'dashboard/party-balances',
		)
		const counts = await dataOf<Record<string, number>>(
			'dashboard/customer-counts?dateFrom=2026-11-01&dateTo=2026-11-30',
		)
		const customers = await dataOf<{ data: Customer[] }>('customers')
		const suppliers = await dataOf<{ data: Supplier[] }>('suppliers')

		expect(balances).toEqual(splitPartyBalances(customers.data, suppliers.data))
		expect(balances.owedToUs).toBe(40)
		expect(counts).toEqual({ registeredCustomers: 2, newCustomers: 1 })
	})
})
