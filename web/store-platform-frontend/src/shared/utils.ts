import { config } from '../config'
import { Breakpoints, TargetType } from './globalEnums'
import { parseNumberValue, toDotDecimal } from './numberParse'
import { RoutePaths } from './routes'
import { SEE } from './seeFlags'
import {
	CONFIGURABLE_TENANT_PAGES,
	TenantAccessiblePage,
} from './tenantAccessiblePages'

export function compareBreakpoint(breakpoint: Breakpoints | undefined) {
	return {
		isMobile: breakpoint === Breakpoints.MOBILE || !breakpoint,
		isTablet: breakpoint === Breakpoints.TABLET || !breakpoint,
		isDesktop: breakpoint === Breakpoints.DESKTOP || !breakpoint,
		isLargeDesktop: breakpoint === Breakpoints.LARGE_DESKTOP || !breakpoint,
	}
}

export function compareTargetType(entryType: TargetType) {
	return {
		isCustomerTarget: entryType === TargetType.CUSTOMER,
		isSupplierTarget: entryType === TargetType.SUPPLIER,
		isPartnerTarget: entryType === TargetType.PARTNER,
		isProductTarget: entryType === TargetType.PRODUCT,
	}
}

export function compareLanguage(language?: string) {
	return {
		isArabic: language?.toLowerCase().startsWith('ar') ?? false,
		isEnglish: language?.toLowerCase().startsWith('en') ?? false,
		isGerman: language?.toLowerCase().startsWith('de') ?? false,
	}
}

export const getEnabledActions = () => {
	const enabledActions = new Set(config.actionsEnabled)

	return {
		isAddNewTenantEnabled: enabledActions.has('ADD_NEW_TENANT'),
		isTenantsListEnabled: enabledActions.has('TENANTS_LIST'),
		isProductsEnabled: enabledActions.has('PRODUCTS'),
		isProjectsEnabled: enabledActions.has('PROJECTS'),
		isSellingInvoicesEnabled: enabledActions.has('SELLING_INVOICES'),
		isInvoiceAiEnabled: enabledActions.has('INVOICE_AI'),
		isReportsEnabled: enabledActions.has('REPORTS'),
		isDashboardEnabled: enabledActions.has('DASHBOARD'),
		isCustomersEnabled: enabledActions.has('CUSTOMERS'),
		isCategoriesEnabled: enabledActions.has('CATEGORIES'),
		isSuppliersEnabled: enabledActions.has('SUPPLIERS'),
		isPartnersEnabled: enabledActions.has('PARTNERS'),
		isUsersEnabled: enabledActions.has('USERS'),
		isEmployeesEnabled: enabledActions.has('EMPLOYEES'),
		isSettingsEnabled: enabledActions.has('SETTINGS'),
		isChangePasswordEnabled: enabledActions.has('CHANGE_PASSWORD'),
	}
}

export const getGloballyEnabledTenantPages = (
	enabledActions: ReturnType<typeof getEnabledActions>,
): TenantAccessiblePage[] => {
	const pageFlags: Record<TenantAccessiblePage, boolean> = {
		DASHBOARD: enabledActions.isDashboardEnabled,
		USERS: enabledActions.isUsersEnabled,
		EMPLOYEES: enabledActions.isEmployeesEnabled,
		PRODUCTS: enabledActions.isProductsEnabled,
		SUPPLIERS: enabledActions.isSuppliersEnabled,
		CUSTOMERS: enabledActions.isCustomersEnabled,
		CATEGORIES: enabledActions.isCategoriesEnabled,
		PARTNERS: enabledActions.isPartnersEnabled,
		PROJECTS: enabledActions.isProjectsEnabled,
		SELLING_INVOICES: enabledActions.isSellingInvoicesEnabled,
		INVOICE_AI: enabledActions.isInvoiceAiEnabled,
		// backup lives under Settings; no separate deploy flag
		BACKUP: enabledActions.isSettingsEnabled,
		INVENTORY: enabledActions.isProductsEnabled,
		REPORTS: enabledActions.isReportsEnabled,
		SETTINGS: enabledActions.isSettingsEnabled,
		STOCK_COUNT: enabledActions.isProductsEnabled,
	}

	return CONFIGURABLE_TENANT_PAGES.filter(page => pageFlags[page])
}

export const getTenantActions = (accessiblePages?: string[] | null) => {
	const globallyEnabled = new Set(config.tenantActions)
	const tenantPages = accessiblePages?.length
		? new Set(
				accessiblePages
					.map(page => (page === 'ORDERS' ? 'PROJECTS' : page))
					.filter(page => globallyEnabled.has(page)),
			)
		: globallyEnabled

	return {
		isTenantAddNewTenantEnabled: tenantPages.has('ADD_NEW_TENANT'),
		isTenantTenantsListEnabled: tenantPages.has('TENANTS_LIST'),
		isTenantProductsEnabled: tenantPages.has('PRODUCTS'),
		isTenantStockCountEnabled: tenantPages.has('STOCK_COUNT'),
		isTenantProjectsEnabled: tenantPages.has('PROJECTS'),
		isTenantUsersEnabled: tenantPages.has('USERS'),
		isTenantEmployeesEnabled: tenantPages.has('EMPLOYEES'),
		isTenantSettingsEnabled: tenantPages.has('SETTINGS'),
		isTenantSellingInvoicesEnabled: tenantPages.has('SELLING_INVOICES'),
		isTenantInvoiceAiEnabled: tenantPages.has('INVOICE_AI'),
		isTenantBackupEnabled: tenantPages.has('BACKUP'),
		isTenantReportsEnabled: tenantPages.has('REPORTS'),
		isTenantDashboardEnabled: tenantPages.has('DASHBOARD'),
		isTenantCustomersEnabled: tenantPages.has('CUSTOMERS'),
		isTenantCategoriesEnabled: tenantPages.has('CATEGORIES'),
		isTenantSuppliersEnabled: tenantPages.has('SUPPLIERS'),
		isTenantPartnersEnabled: tenantPages.has('PARTNERS'),
		isTenantChangePasswordEnabled: tenantPages.has('CHANGE_PASSWORD'),
	}
}

type TenantActionFlags = ReturnType<typeof getTenantActions>
type GlobalActionFlags = ReturnType<typeof getEnabledActions>

export const isTenantRouteAllowed = (
	pathname: string,
	globalActions: GlobalActionFlags,
	tenantActions: TenantActionFlags,
	canSee: (id: string) => boolean = () => true,
): boolean => {
	if (pathname === RoutePaths.ROOT || pathname === RoutePaths.STORE_PLATFORM) {
		return canSee(SEE.welcome)
	}

	if (pathname.startsWith(RoutePaths.LOGIN)) {
		return true
	}

	const routeChecks: Array<[string, boolean]> = [
		[
			RoutePaths.STOCK_COUNT,
			globalActions.isProductsEnabled &&
				tenantActions.isTenantProductsEnabled &&
				tenantActions.isTenantStockCountEnabled &&
				canSee(SEE.products) &&
				canSee(SEE.productsEditQuantity),
		],
		[
			RoutePaths.PRODUCTS,
			globalActions.isProductsEnabled &&
				tenantActions.isTenantProductsEnabled &&
				canSee(SEE.products),
		],
		[
			RoutePaths.PROJECTS,
			globalActions.isProjectsEnabled &&
				tenantActions.isTenantProjectsEnabled &&
				canSee(SEE.projects),
		],
		[
			RoutePaths.SELLING_INVOICES,
			globalActions.isSellingInvoicesEnabled &&
				tenantActions.isTenantSellingInvoicesEnabled &&
				canSee(SEE.invoices),
		],
		[
			RoutePaths.REPORTS,
			globalActions.isReportsEnabled &&
				tenantActions.isTenantReportsEnabled &&
				canSee(SEE.reports),
		],
		[
			RoutePaths.DASHBOARD,
			globalActions.isDashboardEnabled &&
				tenantActions.isTenantDashboardEnabled &&
				canSee(SEE.dashboard),
		],
		[
			RoutePaths.CUSTOMERS,
			globalActions.isCustomersEnabled &&
				tenantActions.isTenantCustomersEnabled &&
				canSee(SEE.customers),
		],
		[
			RoutePaths.CATEGORIES,
			globalActions.isCategoriesEnabled &&
				tenantActions.isTenantCategoriesEnabled &&
				canSee(SEE.categories),
		],
		[
			RoutePaths.SUPPLIERS,
			globalActions.isSuppliersEnabled &&
				tenantActions.isTenantSuppliersEnabled &&
				canSee(SEE.supplier),
		],
		[
			RoutePaths.PARTNERS,
			globalActions.isPartnersEnabled &&
				tenantActions.isTenantPartnersEnabled &&
				canSee(SEE.partners),
		],
		[
			RoutePaths.USERS,
			globalActions.isUsersEnabled &&
				tenantActions.isTenantUsersEnabled &&
				(canSee(SEE.usersInvite) || canSee(SEE.usersList)),
		],
		[
			RoutePaths.EMPLOYEES,
			globalActions.isEmployeesEnabled &&
				tenantActions.isTenantEmployeesEnabled &&
				canSee(SEE.employees),
		],
		[
			RoutePaths.SETTINGS,
			globalActions.isSettingsEnabled &&
				tenantActions.isTenantSettingsEnabled &&
				canSee(SEE.settings),
		],
		[
			RoutePaths.ADD_NEW_TENANT,
			globalActions.isAddNewTenantEnabled &&
				tenantActions.isTenantAddNewTenantEnabled,
		],
		[
			RoutePaths.TENANTS_LIST,
			globalActions.isTenantsListEnabled &&
				tenantActions.isTenantTenantsListEnabled,
		],
		[
			RoutePaths.RENEWAL_REQUESTS,
			globalActions.isTenantsListEnabled &&
				tenantActions.isTenantTenantsListEnabled,
		],
		[
			RoutePaths.DEMO_TENANTS,
			globalActions.isTenantsListEnabled &&
				tenantActions.isTenantTenantsListEnabled,
		],
	]

	for (const [routePath, isAllowed] of routeChecks) {
		if (pathname === routePath || pathname.startsWith(`${routePath}/`)) {
			return isAllowed
		}
	}

	return true
}

export const tenantHomePath = (canSee: (id: string) => boolean): string => {
	if (canSee(SEE.welcome)) return RoutePaths.ROOT
	if (canSee(SEE.products)) return RoutePaths.PRODUCTS
	if (canSee(SEE.invoices)) return RoutePaths.SELLING_INVOICES
	return RoutePaths.ROOT
}

export { parseNumberValue }

export const formatNumber = (
	value: string | number | null | undefined,
	options?: { minimumDecimals?: number; maximumDecimals?: number },
): string | undefined => {
	if (typeof value === 'string') {
		value = toDotDecimal(value)
	}
	if (
		value === undefined ||
		value === null ||
		value === '' ||
		isNaN(Number(value))
	) {
		return undefined
	}

	const valueAsNumber: number =
		typeof value === 'number' ? value : parseFloat(value)

	const formattedAmount: string = valueAsNumber.toLocaleString('en-US', {
		minimumFractionDigits: options?.minimumDecimals ?? 0,
		maximumFractionDigits: options?.maximumDecimals ?? 2,
	})
	return formattedAmount
}

export const withNoValueFallback = (
	value: string | number | null | undefined,
) => (value == null || value === '' ? '-' : String(value))

export const formatNumberForDb = (
	value: string | number | null | undefined,
	decimals = 2,
): string | undefined => {
	if (value === undefined || value === null || value === '') return undefined

	const normalizedValue =
		typeof value === 'number'
			? value.toString()
			: parseNumberValue(value, decimals)
	const numberValue = Number(normalizedValue)

	if (!Number.isFinite(numberValue)) return undefined

	return numberValue.toFixed(decimals)
}

/** Saves a file the browser built (Excel, PDF, HTML) through a temporary link. */
export const downloadBlob = (blob: Blob, fileName: string) => {
	const url = URL.createObjectURL(blob)
	const anchor = document.createElement('a')
	anchor.href = url
	anchor.download = fileName
	document.body.appendChild(anchor)
	anchor.click()
	anchor.remove()
	// Safari and Firefox cancel the download if the URL dies in the same task.
	window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
