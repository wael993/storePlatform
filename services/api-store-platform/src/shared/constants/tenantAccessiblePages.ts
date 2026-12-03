export const TENANT_ACCESSIBLE_PAGE = {
	DASHBOARD: 'DASHBOARD',
	USERS: 'USERS',
	PRODUCTS: 'PRODUCTS',
	DAILY: 'DAILY',
	SUPPLIERS: 'SUPPLIERS',
	CUSTOMERS: 'CUSTOMERS',
	PARTNERS: 'PARTNERS',
	PROJECTS: 'PROJECTS',
	INVENTORY: 'INVENTORY',
	REPORTS: 'REPORTS',
	SETTINGS: 'SETTINGS',
	EMPLOYEES: 'EMPLOYEES',
	ADD_NEW_TENANT: 'ADD_NEW_TENANT',
	TENANTS_LIST: 'TENANTS_LIST',
	CATEGORIES: 'CATEGORIES',
	SELLING_INVOICES: 'SELLING_INVOICES',
	INVOICE_AI: 'INVOICE_AI',
	BACKUP: 'BACKUP',
	STOCK_COUNT: 'STOCK_COUNT',
} as const

export type TenantAccessiblePage =
	(typeof TENANT_ACCESSIBLE_PAGE)[keyof typeof TENANT_ACCESSIBLE_PAGE]

export const CONFIGURABLE_TENANT_PAGES: TenantAccessiblePage[] = [
	TENANT_ACCESSIBLE_PAGE.DASHBOARD,
	TENANT_ACCESSIBLE_PAGE.USERS,
	TENANT_ACCESSIBLE_PAGE.PRODUCTS,
	TENANT_ACCESSIBLE_PAGE.DAILY,
	TENANT_ACCESSIBLE_PAGE.SUPPLIERS,
	TENANT_ACCESSIBLE_PAGE.CUSTOMERS,
	TENANT_ACCESSIBLE_PAGE.PARTNERS,
	TENANT_ACCESSIBLE_PAGE.PROJECTS,
	TENANT_ACCESSIBLE_PAGE.SETTINGS,
	TENANT_ACCESSIBLE_PAGE.CATEGORIES,
	TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
	TENANT_ACCESSIBLE_PAGE.INVOICE_AI,
	TENANT_ACCESSIBLE_PAGE.BACKUP,
	TENANT_ACCESSIBLE_PAGE.REPORTS,
	TENANT_ACCESSIBLE_PAGE.EMPLOYEES,
	// off by default: a super admin turns it on per tenant
	TENANT_ACCESSIBLE_PAGE.STOCK_COUNT,
]

export const DEFAULT_TENANT_ACCESSIBLE_PAGES: TenantAccessiblePage[] = [
	TENANT_ACCESSIBLE_PAGE.DASHBOARD,
	TENANT_ACCESSIBLE_PAGE.USERS,
	TENANT_ACCESSIBLE_PAGE.SETTINGS,
	TENANT_ACCESSIBLE_PAGE.EMPLOYEES,
	TENANT_ACCESSIBLE_PAGE.PRODUCTS,
]

/** Pages a demo tenant may never get: they cost money (Invoice AI) or write outside the app (Backup). */
export const DEMO_EXCLUDED_PAGES: TenantAccessiblePage[] = [
	TENANT_ACCESSIBLE_PAGE.INVOICE_AI,
	TENANT_ACCESSIBLE_PAGE.BACKUP,
]

/** A demo shows the whole app, so the guide's sale and customer steps work; stock count stays off as for every new tenant. */
export const DEMO_ACCESSIBLE_PAGES: TenantAccessiblePage[] =
	CONFIGURABLE_TENANT_PAGES.filter(
		page =>
			!DEMO_EXCLUDED_PAGES.includes(page) &&
			page !== TENANT_ACCESSIBLE_PAGE.STOCK_COUNT,
	)

export const SUPER_ADMIN_TENANT_PAGES: TenantAccessiblePage[] = [
	TENANT_ACCESSIBLE_PAGE.ADD_NEW_TENANT,
	TENANT_ACCESSIBLE_PAGE.TENANTS_LIST,
]

const configurablePageSet = new Set<string>(CONFIGURABLE_TENANT_PAGES)

export const sanitizeAccessiblePages = (
	pages: string[] | undefined,
): TenantAccessiblePage[] => {
	if (!pages?.length) {
		return []
	}

	// stored tenants still say ORDERS; treat that token as PROJECTS
	return pages
		.map(page => (page === 'ORDERS' ? TENANT_ACCESSIBLE_PAGE.PROJECTS : page))
		.filter((page): page is TenantAccessiblePage =>
			configurablePageSet.has(page),
		)
}

export const resolveTenantAccessiblePages = (tenant: {
	accessiblePages?: string[]
}): TenantAccessiblePage[] => {
	const stored = sanitizeAccessiblePages(tenant.accessiblePages)

	if (!stored.length) {
		return [...DEFAULT_TENANT_ACCESSIBLE_PAGES]
	}

	return stored
}
