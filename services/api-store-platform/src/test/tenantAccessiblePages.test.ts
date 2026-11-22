import { describe, expect, it } from 'vitest'

import {
	resolveTenantAccessiblePages,
	TENANT_ACCESSIBLE_PAGE,
} from '../shared/constants/tenantAccessiblePages'
import { getRequiredAccessiblePages } from '../shared/constants/tenantPageAccess'

describe('resolveTenantAccessiblePages', () => {
	it('keeps Dashboard off when the super admin unchecked it', () => {
		const pages = resolveTenantAccessiblePages({
			accessiblePages: [
				TENANT_ACCESSIBLE_PAGE.PRODUCTS,
				TENANT_ACCESSIBLE_PAGE.SETTINGS,
			],
		})

		expect(pages).not.toContain(TENANT_ACCESSIBLE_PAGE.DASHBOARD)
		expect(pages).toContain(TENANT_ACCESSIBLE_PAGE.PRODUCTS)
	})

	it('keeps Stock count off for a new tenant until a super admin enables it', () => {
		expect(resolveTenantAccessiblePages({})).not.toContain(
			TENANT_ACCESSIBLE_PAGE.STOCK_COUNT,
		)

		expect(
			resolveTenantAccessiblePages({
				accessiblePages: [TENANT_ACCESSIBLE_PAGE.STOCK_COUNT],
			}),
		).toContain(TENANT_ACCESSIBLE_PAGE.STOCK_COUNT)
	})

	it('keeps Dashboard when already stored', () => {
		const pages = resolveTenantAccessiblePages({
			accessiblePages: [
				TENANT_ACCESSIBLE_PAGE.DASHBOARD,
				TENANT_ACCESSIBLE_PAGE.PRODUCTS,
			],
		})

		expect(
			pages.filter(page => page === TENANT_ACCESSIBLE_PAGE.DASHBOARD),
		).toHaveLength(1)
	})
})

describe('getRequiredAccessiblePages', () => {
	it('needs the Stock count page for every stock count call', () => {
		expect(
			getRequiredAccessiblePages('/api/data/stock-count/c-1/close', 'POST'),
		).toEqual([TENANT_ACCESSIBLE_PAGE.STOCK_COUNT])
	})
})
