export const TENANT_ACCESSIBLE_PAGE = {
	USERS: 'USERS',
	PRODUCTS: 'PRODUCTS',
	DASHBOARD: 'DASHBOARD',
	SUPPLIERS: 'SUPPLIERS',
	CUSTOMERS: 'CUSTOMERS',
	CATEGORIES: 'CATEGORIES',
	PARTNERS: 'PARTNERS',
	PROJECTS: 'PROJECTS',
	SELLING_INVOICES: 'SELLING_INVOICES',
	INVOICE_AI: 'INVOICE_AI',
	BACKUP: 'BACKUP',
	INVENTORY: 'INVENTORY',
	REPORTS: 'REPORTS',
	SETTINGS: 'SETTINGS',
	EMPLOYEES: 'EMPLOYEES',
	STOCK_COUNT: 'STOCK_COUNT',
} as const

export type TenantAccessiblePage =
	(typeof TENANT_ACCESSIBLE_PAGE)[keyof typeof TENANT_ACCESSIBLE_PAGE]

export const CONFIGURABLE_TENANT_PAGES: TenantAccessiblePage[] = [
	TENANT_ACCESSIBLE_PAGE.USERS,
	TENANT_ACCESSIBLE_PAGE.PRODUCTS,
	TENANT_ACCESSIBLE_PAGE.DASHBOARD,
	TENANT_ACCESSIBLE_PAGE.SUPPLIERS,
	TENANT_ACCESSIBLE_PAGE.CUSTOMERS,
	TENANT_ACCESSIBLE_PAGE.CATEGORIES,
	TENANT_ACCESSIBLE_PAGE.PARTNERS,
	TENANT_ACCESSIBLE_PAGE.PROJECTS,
	TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
	TENANT_ACCESSIBLE_PAGE.INVOICE_AI,
	TENANT_ACCESSIBLE_PAGE.BACKUP,
	TENANT_ACCESSIBLE_PAGE.REPORTS,
	TENANT_ACCESSIBLE_PAGE.SETTINGS,
	TENANT_ACCESSIBLE_PAGE.EMPLOYEES,
	TENANT_ACCESSIBLE_PAGE.STOCK_COUNT,
]

export const TENANT_PAGE_LABEL_KEYS: Record<TenantAccessiblePage, string> = {
	[TENANT_ACCESSIBLE_PAGE.USERS]: 'components.pageHeaders.users',
	[TENANT_ACCESSIBLE_PAGE.PRODUCTS]: 'components.pageHeaders.products',
	[TENANT_ACCESSIBLE_PAGE.DASHBOARD]: 'components.pageHeaders.dashboard',
	[TENANT_ACCESSIBLE_PAGE.SUPPLIERS]: 'components.pageHeaders.suppliers',
	[TENANT_ACCESSIBLE_PAGE.CUSTOMERS]: 'components.pageHeaders.customers',
	[TENANT_ACCESSIBLE_PAGE.CATEGORIES]: 'components.pageHeaders.classifications',
	[TENANT_ACCESSIBLE_PAGE.PARTNERS]: 'components.pageHeaders.partners',
	[TENANT_ACCESSIBLE_PAGE.PROJECTS]: 'components.pageHeaders.projects',
	[TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES]:
		'components.pageHeaders.sellingInvoices',
	[TENANT_ACCESSIBLE_PAGE.INVOICE_AI]: 'tenants.accessiblePages.invoiceAi',
	[TENANT_ACCESSIBLE_PAGE.BACKUP]: 'tenants.accessiblePages.backup',
	[TENANT_ACCESSIBLE_PAGE.INVENTORY]: 'tenants.accessiblePages.inventory',
	[TENANT_ACCESSIBLE_PAGE.REPORTS]: 'components.pageHeaders.reports',
	[TENANT_ACCESSIBLE_PAGE.SETTINGS]: 'components.pageHeaders.settings',
	[TENANT_ACCESSIBLE_PAGE.EMPLOYEES]: 'components.pageHeaders.employees',
	[TENANT_ACCESSIBLE_PAGE.STOCK_COUNT]: 'stockCount.title',
}

export const TENANT_PAGE_DESCRIPTION_KEYS: Record<
	TenantAccessiblePage,
	string
> = {
	[TENANT_ACCESSIBLE_PAGE.USERS]: 'tenants.accessiblePages.usersDescription',
	[TENANT_ACCESSIBLE_PAGE.PRODUCTS]:
		'tenants.accessiblePages.productsDescription',
	[TENANT_ACCESSIBLE_PAGE.DASHBOARD]:
		'tenants.accessiblePages.dashboardDescription',
	[TENANT_ACCESSIBLE_PAGE.SUPPLIERS]:
		'tenants.accessiblePages.suppliersDescription',
	[TENANT_ACCESSIBLE_PAGE.CUSTOMERS]:
		'tenants.accessiblePages.customersDescription',
	[TENANT_ACCESSIBLE_PAGE.CATEGORIES]:
		'tenants.accessiblePages.categoriesDescription',
	[TENANT_ACCESSIBLE_PAGE.PARTNERS]:
		'tenants.accessiblePages.partnersDescription',
	[TENANT_ACCESSIBLE_PAGE.PROJECTS]:
		'tenants.accessiblePages.projectsDescription',
	[TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES]:
		'tenants.accessiblePages.sellingInvoicesDescription',
	[TENANT_ACCESSIBLE_PAGE.INVOICE_AI]:
		'tenants.accessiblePages.invoiceAiDescription',
	[TENANT_ACCESSIBLE_PAGE.BACKUP]: 'tenants.accessiblePages.backupDescription',
	[TENANT_ACCESSIBLE_PAGE.INVENTORY]:
		'tenants.accessiblePages.inventoryDescription',
	[TENANT_ACCESSIBLE_PAGE.REPORTS]:
		'tenants.accessiblePages.reportsDescription',
	[TENANT_ACCESSIBLE_PAGE.SETTINGS]:
		'tenants.accessiblePages.settingsDescription',
	[TENANT_ACCESSIBLE_PAGE.EMPLOYEES]:
		'tenants.accessiblePages.employeesDescription',
	[TENANT_ACCESSIBLE_PAGE.STOCK_COUNT]:
		'tenants.accessiblePages.stockCountDescription',
}
