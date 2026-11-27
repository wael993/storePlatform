import { renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useInventoryByProductId } from '../components/SellingInvoice/useInventoryByProductId'

vi.mock('../api/apiStore', () => ({
	// skipped query (view mode): no data
	useGetInventoryQuery: () => ({ data: undefined }),
}))

vi.mock('../shared/hooks/useUser', () => ({
	useUser: () => ({ user: { tenantId: undefined } }),
}))

vi.mock('../offline/db', () => ({
	offlineDb: { inventory: { toArray: () => Promise.resolve([]) } },
}))

describe('useInventoryByProductId', () => {
	it('settles after a few renders when the inventory query is skipped and no tenant is known', () => {
		let renderCount = 0

		renderHook(() => {
			renderCount += 1
			return useInventoryByProductId(false)
		})

		expect(renderCount).toBeLessThan(5)
	})
})
