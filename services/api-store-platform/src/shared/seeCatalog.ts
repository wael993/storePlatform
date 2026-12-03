import {
	TENANT_ACCESSIBLE_PAGE,
	TenantAccessiblePage,
} from './constants/tenantAccessiblePages'
import { TenantRole } from './tenant'

export const SEE = {
	welcome: 'welcome',
	projects: 'projects',
	projectsAdd: 'projects.add',
	projectsDelete: 'projects.delete',
	settings: 'settings',
	settingsProducts: 'settings.products',
	settingsLanguage: 'settings.language',
	settingsCurrencies: 'settings.currencies',
	settingsWorkMode: 'settings.workMode',
	settingsInvoice: 'settings.invoice',
	products: 'products',
	productsAdd: 'products.add',
	supplier: 'supplier',
	productsBuyingPrice: 'products.buyingPrice',
	productsWholesalePrice: 'products.wholesalePrice',
	productsSemiWholesalePrice: 'products.semiWholesalePrice',
	productsEdit: 'products.edit',
	productsEditName: 'products.edit.name',
	productsEditBarcode: 'products.edit.barcode',
	productsEditQuantity: 'products.edit.quantity',
	productsEditMinQuantity: 'products.edit.minQuantity',
	productsEditBuyingPrice: 'products.edit.buyingPrice',
	productsEditSellingPrice: 'products.edit.sellingPrice',
	productsEditDiscount: 'products.edit.discount',
	productsDelete: 'products.delete',
	productsPrintBarcode: 'products.printBarcode',
	productsNotifications: 'products.notifications',
	customers: 'customers',
	customersAdd: 'customers.add',
	customersDelete: 'customers.delete',
	customersTotalReceivable: 'customers.totalReceivable',
	suppliersAdd: 'suppliers.add',
	suppliersDelete: 'suppliers.delete',
	suppliersTotalPayable: 'suppliers.totalPayable',
	invoices: 'invoices',
	invoicesBuyingAdd: 'invoices.buying.add',
	invoicesBuyingDelete: 'invoices.buying.delete',
	invoicesBuyingEdit: 'invoices.buying.edit',
	invoicesEntriesAdd: 'invoices.entries.add',
	invoicesEntriesDelete: 'invoices.entries.delete',
	invoicesEntriesEdit: 'invoices.entries.edit',
	invoicesLinePrice: 'invoices.linePrice',
	invoicesLineDiscount: 'invoices.lineDiscount',
	invoicesLineTotal: 'invoices.lineTotal',
	invoicesInvoiceDiscount: 'invoices.invoiceDiscount',
	sellingInvoices: 'sellingInvoices',
	sellingInvoicesDelete: 'sellingInvoices.delete',
	sellingInvoicesEdit: 'sellingInvoices.edit',
	sellingInvoicesBuyingButton: 'sellingInvoices.buyingButton',
	sellingInvoicesSellingButton: 'sellingInvoices.sellingButton',
	sellingInvoicesEntriesButton: 'sellingInvoices.entriesButton',
	sellingInvoicesSummary: 'sellingInvoices.summary',
	sellingInvoicesAiRead: 'sellingInvoices.aiRead',
	reports: 'reports',
	dashboard: 'dashboard',
	dashboardDailyCash: 'dashboard.dailyCash',
	dashboardDailyCashClick: 'dashboard.dailyCash.click',
	dashboardCashReserve: 'dashboard.cashReserve',
	dashboardCashReserveClick: 'dashboard.cashReserve.click',
	dashboardOnline: 'dashboard.online',
	dashboardOnlineClick: 'dashboard.online.click',
	dashboardCashTotal: 'dashboard.cashTotal',
	dashboardCashTotalClick: 'dashboard.cashTotal.click',
	categories: 'categories',
	categoriesAdd: 'categories.add',
	categoriesDelete: 'categories.delete',
	brandsAdd: 'brands.add',
	brandsDelete: 'brands.delete',
	unitsAdd: 'units.add',
	unitsDelete: 'units.delete',
	expensesAdd: 'expenses.add',
	expensesDelete: 'expenses.delete',
	partners: 'partners',
	partnersAdd: 'partners.add',
	partnersDelete: 'partners.delete',
	employees: 'employees',
	employeesAdd: 'employees.add',
	usersInvite: 'users.invite',
	usersList: 'users.list',
} as const

export type SeeId = (typeof SEE)[keyof typeof SEE]

export type SeeCatalogNode = {
	id: SeeId
	tenantPage?: TenantAccessiblePage | null
	locked?: boolean
	children?: SeeCatalogNode[]
}

export const SEE_CATALOG: SeeCatalogNode[] = [
	{ id: SEE.welcome, tenantPage: null },
	{
		id: SEE.projects,
		tenantPage: TENANT_ACCESSIBLE_PAGE.PROJECTS,
		children: [{ id: SEE.projectsAdd }, { id: SEE.projectsDelete }],
	},
	{
		id: SEE.settings,
		tenantPage: TENANT_ACCESSIBLE_PAGE.SETTINGS,
		children: [
			{ id: SEE.settingsProducts },
			{ id: SEE.settingsLanguage },
			{ id: SEE.settingsCurrencies },
			{ id: SEE.settingsWorkMode },
			{ id: SEE.settingsInvoice },
		],
	},
	{
		id: SEE.products,
		tenantPage: TENANT_ACCESSIBLE_PAGE.PRODUCTS,
		locked: true,
		children: [
			{ id: SEE.productsAdd },
			{
				id: SEE.supplier,
				tenantPage: TENANT_ACCESSIBLE_PAGE.SUPPLIERS,
				children: [
					{ id: SEE.suppliersAdd },
					{ id: SEE.suppliersDelete },
					{ id: SEE.suppliersTotalPayable },
				],
			},
			{ id: SEE.productsBuyingPrice },
			{ id: SEE.productsWholesalePrice },
			{ id: SEE.productsSemiWholesalePrice },
			{
				id: SEE.productsEdit,
				children: [
					{ id: SEE.productsEditName },
					{ id: SEE.productsEditBarcode },
					{ id: SEE.productsEditQuantity },
					{ id: SEE.productsEditMinQuantity },
					{ id: SEE.productsEditBuyingPrice },
					{ id: SEE.productsEditSellingPrice },
					{ id: SEE.productsEditDiscount },
				],
			},
			{ id: SEE.productsDelete },
			{ id: SEE.productsPrintBarcode },
			{ id: SEE.productsNotifications },
		],
	},
	{
		id: SEE.customers,
		tenantPage: TENANT_ACCESSIBLE_PAGE.CUSTOMERS,
		children: [
			{ id: SEE.customersAdd },
			{ id: SEE.customersDelete },
			{ id: SEE.customersTotalReceivable },
		],
	},
	{
		id: SEE.invoices,
		tenantPage: TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
		children: [
			{
				id: SEE.sellingInvoicesBuyingButton,
				children: [
					{ id: SEE.invoicesBuyingAdd },
					{ id: SEE.invoicesBuyingEdit },
					{ id: SEE.invoicesBuyingDelete },
					{
						id: SEE.sellingInvoicesAiRead,
						tenantPage: TENANT_ACCESSIBLE_PAGE.INVOICE_AI,
					},
				],
			},
			{
				id: SEE.sellingInvoices,
				children: [
					{ id: SEE.sellingInvoicesSellingButton },
					{ id: SEE.sellingInvoicesEdit },
					{ id: SEE.sellingInvoicesDelete },
				],
			},
			{
				id: SEE.sellingInvoicesEntriesButton,
				children: [
					{ id: SEE.invoicesEntriesAdd },
					{ id: SEE.invoicesEntriesEdit },
					{ id: SEE.invoicesEntriesDelete },
				],
			},
			{ id: SEE.sellingInvoicesSummary },
			{ id: SEE.invoicesLinePrice },
			{ id: SEE.invoicesLineDiscount },
			{ id: SEE.invoicesLineTotal },
			{ id: SEE.invoicesInvoiceDiscount },
		],
	},
	{ id: SEE.reports, tenantPage: TENANT_ACCESSIBLE_PAGE.REPORTS },
	{
		id: SEE.dashboard,
		tenantPage: TENANT_ACCESSIBLE_PAGE.DASHBOARD,
		children: [
			{
				id: SEE.dashboardDailyCash,
				children: [{ id: SEE.dashboardDailyCashClick }],
			},
			{
				id: SEE.dashboardCashReserve,
				children: [{ id: SEE.dashboardCashReserveClick }],
			},
			{
				id: SEE.dashboardOnline,
				children: [{ id: SEE.dashboardOnlineClick }],
			},
			{
				id: SEE.dashboardCashTotal,
				children: [{ id: SEE.dashboardCashTotalClick }],
			},
		],
	},
	{
		id: SEE.categories,
		tenantPage: TENANT_ACCESSIBLE_PAGE.CATEGORIES,
		children: [
			{ id: SEE.categoriesAdd },
			{ id: SEE.categoriesDelete },
			// brands, units and expense types are tabs of the same page (Classifications)
			{ id: SEE.brandsAdd },
			{ id: SEE.brandsDelete },
			{ id: SEE.unitsAdd },
			{ id: SEE.unitsDelete },
			{ id: SEE.expensesAdd },
			{ id: SEE.expensesDelete },
		],
	},
	{
		id: SEE.partners,
		tenantPage: TENANT_ACCESSIBLE_PAGE.PARTNERS,
		children: [{ id: SEE.partnersAdd }, { id: SEE.partnersDelete }],
	},
	{
		id: SEE.employees,
		tenantPage: TENANT_ACCESSIBLE_PAGE.EMPLOYEES,
		children: [{ id: SEE.employeesAdd }],
	},
	{
		id: SEE.usersList,
		tenantPage: TENANT_ACCESSIBLE_PAGE.USERS,
		children: [{ id: SEE.usersInvite }],
	},
]

const ROLE_DEFAULTS: SeeId[] = [
	SEE.welcome,
	SEE.products,
	SEE.invoices,
	SEE.sellingInvoices,
	SEE.sellingInvoicesSellingButton,
]

const walk = (
	nodes: SeeCatalogNode[],
	visit: (node: SeeCatalogNode, parent?: SeeCatalogNode) => void,
	parent?: SeeCatalogNode,
) => {
	for (const node of nodes) {
		visit(node, parent)
		if (node.children) walk(node.children, visit, node)
	}
}

export const tenantHasPage = (
	pages: readonly string[],
	page: TenantAccessiblePage | null | undefined,
): boolean => {
	if (page === undefined || page === null) return true

	return pages.includes(page)
}

export const filterCatalogForTenant = (
	pages: readonly string[],
): SeeCatalogNode[] => {
	const filterNodes = (nodes: SeeCatalogNode[]): SeeCatalogNode[] =>
		nodes.flatMap(node => {
			if (!tenantHasPage(pages, node.tenantPage)) return []

			const children = node.children ? filterNodes(node.children) : undefined

			return [{ ...node, children }]
		})

	return filterNodes(SEE_CATALOG)
}

export const availableSeeIds = (pages: readonly string[]): SeeId[] => {
	const ids: SeeId[] = []

	walk(filterCatalogForTenant(pages), node => {
		ids.push(node.id)
	})

	return ids
}

export const lockedSeeIds = (pages: readonly string[]): SeeId[] => {
	const ids: SeeId[] = []

	walk(filterCatalogForTenant(pages), node => {
		if (node.locked) ids.push(node.id)
	})

	return ids
}

export const defaultSeeIds = (
	role: TenantRole,
	pages: readonly string[],
): SeeId[] => {
	const available = new Set(availableSeeIds(pages))
	const locked = lockedSeeIds(pages)

	if (role === 'owner') {
		return [...available]
	}

	return [...new Set([...ROLE_DEFAULTS, ...locked])].filter(id =>
		available.has(id),
	)
}

export const resolveSeeIds = (
	role: TenantRole,
	pages: readonly string[],
	stored: string[] | null | undefined,
): SeeId[] => {
	const available = new Set(availableSeeIds(pages))
	const locked = lockedSeeIds(pages)

	if (role === 'owner') {
		return [...available]
	}

	const base =
		stored == null
			? defaultSeeIds(role, pages)
			: stored
					// stored roles still say orders; treat that id as projects
					.map(id => (id === 'orders' ? SEE.projects : id))
					.filter((id): id is SeeId => available.has(id as SeeId))

	if (
		stored != null &&
		base.includes(SEE.sellingInvoices) &&
		!base.includes(SEE.invoices) &&
		available.has(SEE.invoices)
	) {
		base.push(SEE.invoices)
	}

	// note: roles saved before projects.add / projects.delete only store "projects". Grant both until those roles are saved again.
	if (stored != null && base.includes(SEE.projects)) {
		if (available.has(SEE.projectsAdd) && !base.includes(SEE.projectsAdd)) {
			base.push(SEE.projectsAdd)
		}

		if (
			available.has(SEE.projectsDelete) &&
			!base.includes(SEE.projectsDelete)
		) {
			base.push(SEE.projectsDelete)
		}
	}

	return [...new Set([...base, ...locked])]
}

export const sanitizeSeeIdsForSave = (
	pages: readonly string[],
	incoming: unknown,
): SeeId[] => {
	if (!Array.isArray(incoming)) {
		return lockedSeeIds(pages)
	}

	const available = new Set(availableSeeIds(pages))
	const keep = new Set(
		incoming.filter((id): id is SeeId => available.has(id as SeeId)),
	)
	const catalog = filterCatalogForTenant(pages)
	const visit = (nodes: SeeCatalogNode[], parentOn: boolean) => {
		for (const node of nodes) {
			const on = parentOn && (Boolean(node.locked) || keep.has(node.id))

			if (!on) keep.delete(node.id)

			if (node.children) visit(node.children, on)
		}
	}

	visit(catalog, true)

	return [...new Set([...keep, ...lockedSeeIds(pages)])]
}

export const stripProductSeeFields = (product: any, see: Set<SeeId>): any => {
	const next = { ...product }

	if (!see.has(SEE.supplier)) {
		next.supplierId = undefined
		next.supplierName = undefined
	}

	if (!see.has(SEE.productsBuyingPrice) && next.price) {
		next.price = { ...next.price, purchasePrice: undefined }
		next.averageCost = undefined
		next.lastBuyingPrice = undefined
		if (next.inventory) {
			next.inventory = { ...next.inventory, averageCost: undefined }
		}
	}

	if (!see.has(SEE.productsWholesalePrice) && next.price) {
		next.price = { ...next.price, wholesalePrice: undefined }
	}

	if (!see.has(SEE.productsSemiWholesalePrice) && next.price) {
		next.price = { ...next.price, semiWholesalePrice: undefined }
	}

	return next
}
