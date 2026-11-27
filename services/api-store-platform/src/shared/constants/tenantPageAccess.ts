import { isSuperAdminTenant } from '../Permissions'
import { ITenant } from '../../models/Tenant'
import {
	resolveTenantAccessiblePages,
	SUPER_ADMIN_TENANT_PAGES,
	TENANT_ACCESSIBLE_PAGE,
	TenantAccessiblePage,
} from './tenantAccessiblePages'

const API_BASE_PATH = '/api/data'

const ENTITY_TYPE_TO_PAGE: Record<string, TenantAccessiblePage> = {
	customer: TENANT_ACCESSIBLE_PAGE.CUSTOMERS,
	customers: TENANT_ACCESSIBLE_PAGE.CUSTOMERS,
	supplier: TENANT_ACCESSIBLE_PAGE.SUPPLIERS,
	suppliers: TENANT_ACCESSIBLE_PAGE.SUPPLIERS,
	partner: TENANT_ACCESSIBLE_PAGE.PARTNERS,
	partners: TENANT_ACCESSIBLE_PAGE.PARTNERS,
}

const API_SEGMENT_TO_PAGES: Record<string, TenantAccessiblePage[]> = {
	products: [TENANT_ACCESSIBLE_PAGE.PRODUCTS],
	product: [TENANT_ACCESSIBLE_PAGE.PRODUCTS],
	'product-import': [TENANT_ACCESSIBLE_PAGE.PRODUCTS],
	'stock-count': [TENANT_ACCESSIBLE_PAGE.STOCK_COUNT],
	'filter-values': [TENANT_ACCESSIBLE_PAGE.PRODUCTS],
	projects: [TENANT_ACCESSIBLE_PAGE.PROJECTS],
	invoices: [TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES],
	'selling-invoices': [TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES],
	'buying-invoices': [TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES],
	inventory: [
		TENANT_ACCESSIBLE_PAGE.INVENTORY,
		TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
	],
	reports: [TENANT_ACCESSIBLE_PAGE.REPORTS],
	'daily-actions': [
		TENANT_ACCESSIBLE_PAGE.DAILY,
		TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
	],
	suppliers: [TENANT_ACCESSIBLE_PAGE.SUPPLIERS],
	customers: [TENANT_ACCESSIBLE_PAGE.CUSTOMERS],
	categories: [TENANT_ACCESSIBLE_PAGE.CATEGORIES],
	partners: [TENANT_ACCESSIBLE_PAGE.PARTNERS],
	users: [TENANT_ACCESSIBLE_PAGE.USERS],
	user: [TENANT_ACCESSIBLE_PAGE.USERS],
	'role-permissions': [TENANT_ACCESSIBLE_PAGE.USERS],
	'cash-accounts': [
		TENANT_ACCESSIBLE_PAGE.DASHBOARD,
		TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
		TENANT_ACCESSIBLE_PAGE.DAILY,
	],
	expenses: [
		TENANT_ACCESSIBLE_PAGE.DAILY,
		TENANT_ACCESSIBLE_PAGE.SELLING_INVOICES,
	],
	currencies: [TENANT_ACCESSIBLE_PAGE.SETTINGS],
	'currency-settings': [TENANT_ACCESSIBLE_PAGE.SETTINGS],
	units: [TENANT_ACCESSIBLE_PAGE.SETTINGS],
	'user-settings': [TENANT_ACCESSIBLE_PAGE.SETTINGS],
	'invoice-settings': [TENANT_ACCESSIBLE_PAGE.SETTINGS],
	'label-templates': [
		TENANT_ACCESSIBLE_PAGE.SETTINGS,
		TENANT_ACCESSIBLE_PAGE.PRODUCTS,
	],
	employees: [TENANT_ACCESSIBLE_PAGE.EMPLOYEES],
	backup: [TENANT_ACCESSIBLE_PAGE.BACKUP],
	tenants: [
		TENANT_ACCESSIBLE_PAGE.TENANTS_LIST,
		TENANT_ACCESSIBLE_PAGE.ADD_NEW_TENANT,
	],
}

const UNRESTRICTED_API_SEGMENTS = new Set([
	'login',
	'refresh',
	'logout',
	'logout-all',
])

export const resolveAccessiblePagesForTenant = (
	tenant: Pick<ITenant, 'tenantId' | 'name' | 'domain' | 'accessiblePages'>,
): TenantAccessiblePage[] => {
	const pages = resolveTenantAccessiblePages(tenant)

	if (isSuperAdminTenant(tenant)) {
		return [...new Set([...pages, ...SUPER_ADMIN_TENANT_PAGES])]
	}

	return pages
}

const requestSegments = (requestPath: string): string[] => {
	const normalizedPath = requestPath.split('?')[0]

	const relativePath = normalizedPath.startsWith(API_BASE_PATH)
		? normalizedPath.slice(API_BASE_PATH.length)
		: normalizedPath

	return relativePath.split('/').filter(Boolean)
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export const isWriteBlockedWhileExpired = (
	requestPath: string,
	method: string,
): boolean => {
	if (!WRITE_METHODS.has(method.toUpperCase())) {
		return false
	}

	const [firstSegment] = requestSegments(requestPath)

	if (!firstSegment || UNRESTRICTED_API_SEGMENTS.has(firstSegment)) {
		return false
	}

	return firstSegment !== 'subscription'
}

export const getRequiredAccessiblePages = (
	requestPath: string,
	method: string,
): TenantAccessiblePage[] | null => {
	const segments = requestSegments(requestPath)
	const [firstSegment, secondSegment, thirdSegment] = segments

	if (!firstSegment || UNRESTRICTED_API_SEGMENTS.has(firstSegment)) {
		return null
	}

	if (
		firstSegment === 'users' &&
		secondSegment === 'me' &&
		thirdSegment === 'password'
	) {
		return null
	}

	if (firstSegment === 'budget-overview') {
		const entityPage = ENTITY_TYPE_TO_PAGE[secondSegment?.toLowerCase() ?? '']

		return entityPage ? [entityPage] : null
	}

	if (firstSegment === 'invoice-settings' && method.toUpperCase() === 'GET') {
		return [TENANT_ACCESSIBLE_PAGE.SETTINGS, TENANT_ACCESSIBLE_PAGE.PRODUCTS]
	}

	if (
		firstSegment === 'buying-invoices' &&
		(secondSegment === 'extract' ||
			secondSegment === 'confirm-match' ||
			secondSegment === 'invoice-ai-usage')
	) {
		return [TENANT_ACCESSIBLE_PAGE.INVOICE_AI]
	}

	if (firstSegment === 'subscription') {
		return null
	}

	if (firstSegment === 'tenants' && method === 'POST' && !secondSegment) {
		return [TENANT_ACCESSIBLE_PAGE.ADD_NEW_TENANT]
	}

	if (firstSegment === 'tenants') {
		return [TENANT_ACCESSIBLE_PAGE.TENANTS_LIST]
	}

	return API_SEGMENT_TO_PAGES[firstSegment] ?? null
}

export const tenantHasRequiredPageAccess = (
	accessiblePages: TenantAccessiblePage[],
	requiredPages: TenantAccessiblePage[] | null,
): boolean => {
	if (!requiredPages?.length) {
		return true
	}

	const enabledPages = new Set(accessiblePages)

	return requiredPages.some(page => enabledPages.has(page))
}
