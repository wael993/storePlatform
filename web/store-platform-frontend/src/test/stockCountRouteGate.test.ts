import { describe, expect, it } from 'vitest'

import { RoutePaths } from '../shared/routes'
import {
	getEnabledActions,
	getTenantActions,
	isTenantRouteAllowed,
} from '../shared/utils'

const canStockCount = (accessiblePages: string[]) =>
	isTenantRouteAllowed(
		RoutePaths.STOCK_COUNT,
		getEnabledActions(),
		getTenantActions(accessiblePages),
	)

describe('stock count route', () => {
	it('stays closed until a super admin enables the Stock count page', () => {
		expect(canStockCount(['PRODUCTS', 'DASHBOARD'])).toBe(false)
	})
})
