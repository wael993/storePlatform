import { describe, expect, it } from 'vitest'

import { isOfflineCapableEndpoint } from '../offline/localHandlers'

describe('isOfflineCapableEndpoint', () => {
	it('serves cash balances and transfers offline and keeps the ledger online', () => {
		expect(isOfflineCapableEndpoint('cash-accounts/balances')).toBe(true)
		expect(isOfflineCapableEndpoint('cash-accounts/transfers')).toBe(true)
		expect(isOfflineCapableEndpoint('cash-accounts/exchanges')).toBe(true)
		expect(isOfflineCapableEndpoint('cash-accounts/ledger?page=1')).toBe(false)
		expect(isOfflineCapableEndpoint('daily-actions')).toBe(true)
		expect(isOfflineCapableEndpoint('newsroom/topics')).toBe(false)
		expect(isOfflineCapableEndpoint('newsroom/feed')).toBe(false)
		expect(isOfflineCapableEndpoint('newsroom/advertisements/ad-1/seen')).toBe(
			false,
		)
		expect(isOfflineCapableEndpoint('stock-count?page=1')).toBe(false)
		expect(isOfflineCapableEndpoint('stock-count/c1/close')).toBe(false)
		expect(isOfflineCapableEndpoint('products/p1/movements?page=2')).toBe(false)
		expect(isOfflineCapableEndpoint('products/p1')).toBe(true)
	})

	it('keeps party, category, brand and unit renames online while their other writes stay offline-capable', () => {
		expect(isOfflineCapableEndpoint('customers/c1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('suppliers/s1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('partners/p1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('categories/k1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('brands/b1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('units/u1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('expenses/e1/name')).toBe(false)
		expect(isOfflineCapableEndpoint('categories/k1/description')).toBe(false)
		expect(isOfflineCapableEndpoint('brands/b1/description')).toBe(false)
		expect(isOfflineCapableEndpoint('customers/c1')).toBe(true)
	})
})
