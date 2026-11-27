import { DEFAULT_BUSINESS_TIME_ZONE, isValidTimeZone } from 'store-domain'

const splitByComma = (value: string): string[] =>
	value
		.split(',')
		.map(item => item.trim().replace(/^['"]|['"]$/g, ''))
		.filter(Boolean)

const resolveApiEndpoint = (): string => {
	if (import.meta.env.DEV) {
		return (
			import.meta.env.VITE_BUSINESS_PLATFORM_ENDPOINT ??
			'http://localhost:3001/api/data'
		)
	}

	// Same-origin path proxied to Render via vercel.ts rewrite (first-party cookies).
	return '/api/data'
}

const apiEndpoint = resolveApiEndpoint()

// Must match the API's BUSINESS_TIME_ZONE. A typo must not take the app down, so log and use the default.
const resolveBusinessTimeZone = (): string => {
	const configured = import.meta.env.VITE_BUSINESS_TIME_ZONE?.trim()
	if (!configured) return DEFAULT_BUSINESS_TIME_ZONE
	if (isValidTimeZone(configured)) return configured

	console.error(
		`Invalid VITE_BUSINESS_TIME_ZONE "${configured}", using ${DEFAULT_BUSINESS_TIME_ZONE}.`,
	)
	return DEFAULT_BUSINESS_TIME_ZONE
}

export const config = {
	environment:
		import.meta.env.VITE_ENVIRONMENT ??
		(import.meta.env.DEV ? 'local' : undefined),
	serviceId: import.meta.env.VITE_SERVICE_ID || 'store-platform-frontend',
	/** Which calendar day an instant belongs to; see packages/store-domain/src/businessDay.ts. */
	businessTimeZone: resolveBusinessTimeZone(),
	endpoints: {
		storePlatformEndpoint: apiEndpoint,
		persistenceServiceEndpoint:
			import.meta.env.VITE_PERSISTENCE_SERVICE_ENDPOINT ?? apiEndpoint,
	},
	actionsEnabled: splitByComma(
		import.meta.env.VITE_ACTIONS_ENABLED ??
			'PRODUCTS,ADD_NEW_TENANT,TENANTS_LIST,CUSTOMERS,CATEGORIES,SUPPLIERS,PARTNERS,SETTINGS,USERS,EMPLOYEES,SELLING_INVOICES,INVOICE_AI,BACKUP,REPORTS,DASHBOARD,CHANGE_PASSWORD,PROJECTS',
	),
	tenantActions: splitByComma(
		import.meta.env.VITE_TENANT_ACTIONS_ENABLED ??
			'PRODUCTS,ADD_NEW_TENANT,TENANTS_LIST,CUSTOMERS,CATEGORIES,SUPPLIERS,PARTNERS,SETTINGS,USERS,EMPLOYEES,SELLING_INVOICES,INVOICE_AI,BACKUP,REPORTS,DASHBOARD,CHANGE_PASSWORD,PROJECTS,STOCK_COUNT',
	),
}
