import { EndpointBuilder } from '@reduxjs/toolkit/query'
import { FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query'
import { BaseQueryFn } from '@reduxjs/toolkit/query/react'
import { fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { storePlatformApi, TagType } from './storePlatformApi'
import { config } from '../config'
import {
	InvoicePaymentStatus,
	InvoicePaymentType,
	InvoicePrintFormat,
} from '../shared/globalEnums'
import { ApiSellingInvoice } from '../components/SellingInvoice/invoiceApiMappers'
import type { InvoiceCurrencyAmount } from '../components/SellingInvoice/currencyDisplay'
import { ApiBuyingInvoice } from '../components/BuyingInvoice/buyingInvoiceApiMappers'
import type { ScoredInvoiceExtraction } from '../shared/invoiceExtraction'
import type {
	ProductImportCommitResponse,
	ProductImportMapping,
	ProductImportParseResponse,
	ProductImportPreviewResponse,
	ProductImportStatusResponse,
} from '../shared/productImport'
import {
	getIsOnline,
	markOnline,
	setOnlineFromFetchResult,
} from '../offline/connectivity'
import { handleOfflineQuery } from '../offline/localHandlers'
import { hydrateWarehouseScopeForUser } from '../shared/warehouseScope'
import { isOfflineCapableForTenant } from '../offline/localStore'
import { RootState } from '../store/store'
import { LabelLayout, LabelTemplate } from '../shared/labelTemplate'
import {
	Employee,
	AttendanceDay,
	EmploymentType,
	SalaryType,
	TeamAttendanceDay,
	Weekday,
} from '../shared/employee'
import {
	applyOptimisticInventoryPatch,
	applyOptimisticProductPatch,
	runOptimistic,
} from './optimisticData'

const persistProductNotificationsCache = async (
	getState: () => unknown,
	data: ProductNotificationsResponse,
) => {
	const tenantId = (getState() as RootState).user?.user?.tenantId
	if (!tenantId) return
	const { setSyncMeta, SYNC_META_KEYS } = await import('../offline/db')
	await setSyncMeta(
		`${SYNC_META_KEYS.productNotifications}:${tenantId}`,
		JSON.stringify(data),
	)
}

const syncProductCatalogFromNetwork = async (api: {
	getState: () => unknown
}) => {
	const tenantId = (api.getState() as RootState).user?.user?.tenantId
	if (!tenantId) return

	const { syncFromNetwork } = await import('../offline/productCatalogStore')
	await syncFromNetwork(tenantId)
}

interface LoginData {
	email: string
	password: string
}
interface LoginRequestBody {
	body: LoginData
}

interface EditProductQueryArgument {
	id: string
	body: Partial<Omit<Product, 'id' | 'productId' | 'price'>> & {
		price?: Partial<Product['price']>
	}
}

export type ListColumnConfigType =
	'products' | 'suppliers' | 'customers' | 'categories' | 'partners'

export interface SavedColumnConfig {
	id: string
	listType: ListColumnConfigType
	name: string
	cols: string
	isDefault: boolean
}

export type ReportWatchItem =
	| { kind: 'lowStock'; count: number; names: string[]; truncated?: boolean }
	| {
			kind: 'salesChange' | 'profitChange'
			percent: number
			current: number
			previous: number
	  }
	| {
			kind: 'outstanding'
			count: number
			total: number
			topName: string | null
	  }

export type ReportWatchResponse = {
	period: {
		startDate: string
		endDate: string
		previousStartDate: string
		previousEndDate: string
	}
	items: ReportWatchItem[]
	partial?: boolean
}

export interface UserSettings {
	_id?: string
	tenantId: string
	userId: string
	productsPerPage: number
	displayLanguage: 'en' | 'de' | 'ar'
	defaultInvoiceCurrencyId?: string
	columnConfigs?: SavedColumnConfig[]
	createdAt?: string
	updatedAt?: string
}

export interface CurrencySettingItem {
	currencyId: string
	name: string
	internalCode?: string
	exchangeRate?: number
	exchangeRateUnitCurrencyId?: string
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

export interface CurrencySettings {
	_id?: string
	tenantId?: string
	primaryCurrency: CurrencySettingItem | null
	secondaryCurrencies: CurrencySettingItem[]
	createdAt?: string
	updatedAt?: string
}

export interface InvoiceSettings {
	_id?: string
	tenantId?: string
	noMergeInvoiceLines: boolean
	allowOversell: boolean
	displayName?: string
	address?: string
	phone?: string
	email?: string
	taxNumber?: string
	logoUrl?: string
	qrUrl?: string
	footerNote?: string
	printFormat?: InvoicePrintFormat
	createdAt?: string
	updatedAt?: string
}

export type BackupStatus =
	'PENDING' | 'PROCESSING' | 'UPLOADING' | 'COMPLETED' | 'FAILED'

export type BackupRecord = {
	backupId: string
	name: string
	provider: string
	kind: 'scheduled' | 'manual' | 'safety'
	status: BackupStatus
	size: number | null
	createdAt: string
	completedAt: string | null
	errorCode: string | null
}

export type BackupSettings = {
	enabled: boolean
	provider: string | null
	providers: string[]
	connections: { provider: string; accountLabel: string; connectedAt: string }[]
	retentionCount: number
	schedule: string
	timezone: string
	lastBackupAt: string | null
	lastBackupStatus: 'COMPLETED' | 'FAILED' | null
	restore: {
		status: 'RUNNING' | 'COMPLETED' | 'FAILED'
		backupId: string
		safetyBackupId?: string
		startedAt: string
		finishedAt?: string
		errorCode?: string | null
	} | null
}

export type StockCountStatus = 'open' | 'applied' | 'closed'

export type StockCountSummary = {
	countId: string
	warehouseId: string
	status: StockCountStatus
	createdAt: string
	closedAt: string | null
}

export type StockCountLine = {
	productId: string
	name: string | null
	barcode: string | null
	expectedQuantity: number
	countedQuantity: number
	createdAt: string
}

/** A product Apply would set to 0: not on the sheet, stock ≠ 0 here. */
export type StockCountUnscannedProduct = {
	productId: string
	name: string | null
	barcode: string | null
	quantity: number
}

/** A line plus this warehouse's stock now (after sales since the scan). */
export type StockCountListLine = StockCountLine & { currentQuantity: number }

export type StockCountTotals = {
	productCount: number
	/** null when the role may not see buying prices */
	costTotal: number | null
	costMissingCount: number
	/** Grouped by the product price currency (code as stored on the product). */
	sellTotals: Array<{ currencyId: string; amount: number }>
	sellMissingCount: number
}

export type StockCountPage = StockCountSummary & {
	lines: StockCountListLine[]
	page: number
	pageSize: number
	totals: StockCountTotals
}

export type StockCountResponse = {
	count: StockCountPage | null
	lastClosed: StockCountSummary | null
}

export type StockCountProductLookup = {
	line: StockCountLine | null
	currentQuantity: number
}

type StockCountLineArgs = { countId: string; productId: string }

const stockCountLineUrl = ({ countId, productId }: StockCountLineArgs) =>
	`stock-count/${encodeURIComponent(countId)}/lines/${encodeURIComponent(productId)}`

/** docs/reference/product-movements.md */
export type ProductMovementKind =
	'selling' | 'buying' | 'reversal' | 'transfer' | 'adjustment' | 'opening'

export type MovementInvoiceKind = 'selling' | 'buying'

export type ProductMovementRow = {
	stockMovingId: string
	movedAt: string
	movementKind: ProductMovementKind
	/** + stock in, − stock out */
	quantity: number
	stockAfter: number
	/** Primary currency; null = hidden for this role or stock at an unknown cost */
	stockValueAfter: number | null
	/** Primary currency as stored; shown in the invoice currency */
	unitPrice: number | null
	/** Only when the invoice still exists and this role may see it */
	invoiceId?: string
	invoiceKind?: MovementInvoiceKind
	/** Transfer rows: the warehouse transfer's referenceId */
	transferId?: string
	invoiceNumber?: string
	partyName?: string
	paymentType?: string
	/** Who made the moving; the stock's creator for the opening row */
	createdByName?: string
	warehouseName?: string
	invoiceCurrencyId?: string
	/** Saved on the invoice at create */
	currencyAmounts?: InvoiceCurrencyAmount[]
	lastUpdatedAt: string
}

export type ProductMovementsPage = {
	rows: ProductMovementRow[]
	page: number
	pageSize: number
	total: number
}

export type NewsroomTopic = {
	topicId: string
	name: string
	createdAt: string
	updatedAt: string
}

export type NewsroomChange = {
	changeId: string
	title: string
	type: string
	description: string
	image: string
	topicId: string
	topicName: string
	sortOrder: number
}

export type NewsroomReleaseNoteListItem = {
	releaseNoteId: string
	title: string
	status: string
	releaseDateTime: string | null
	topics: { topicId: string; name: string }[]
	createdAt: string
	updatedAt: string
}

export type NewsroomReleaseNote = NewsroomReleaseNoteListItem & {
	description: string
	version: string
	changes: NewsroomChange[]
}

export type NewsroomReleaseNoteWrite = {
	title: string
	description: string
	version: string
	releaseDateTime: string | null
	releaseDate: string | null
	changes: {
		changeId?: string
		title: string
		type: string
		description: string
		image: string
		topicId: string
	}[]
}

export type NewsroomReleaseNoteFilters = {
	title?: string
	status?: string
	releaseDate?: string
	topicId?: string
}

export type NewsroomFeedFilters = {
	title?: string
	topicId?: string
	pinned?: boolean
}

export type NewsroomFeedItem = {
	releaseNoteId: string
	title: string
	description: string
	releaseDateTime: string | null
	image: string
	topicName: string
	topics: { topicId: string; name: string }[]
	pinned: boolean
}

export type NewsroomFeedDetail = NewsroomFeedItem & {
	version: string
	changes: NewsroomChange[]
}

export type NewsroomAdvertisement = {
	advertisementId: string
	title: string
	body: string
	image: string
	status: 'draft' | 'live' | 'stopped'
	createdAt: string
	updatedAt: string
}

/** The list leaves out the image (up to 1.2 MB); load one advertisement to get it. */
export type NewsroomAdvertisementListItem = Omit<NewsroomAdvertisement, 'image'>

export type NewsroomAdvertisementWrite = {
	title: string
	body: string
	image: string
}

export type InvoiceSettingsUpdate = Pick<
	InvoiceSettings,
	| 'noMergeInvoiceLines'
	| 'allowOversell'
	| 'displayName'
	| 'address'
	| 'phone'
	| 'email'
	| 'taxNumber'
	| 'logoUrl'
	| 'qrUrl'
	| 'footerNote'
	| 'printFormat'
>

export interface ProductFiltersQueryParams {
	searchText?: string
	supplier?: string[]
	brand?: string[]
	state?: string[]
	category?: string[]
	unit?: string[]
}

/** `customers|suppliers|partners?view=names`: id, name and code only (no balances); served offline too. */
export const PARTY_LIST_VIEW_NAMES = 'names'

export const NEGATIVE_QUANTITY_DIGEST = 'NEGATIVE_QUANTITY_DIGEST'
export const MISSING_PURCHASE_PRICE_DIGEST = 'MISSING_PURCHASE_PRICE_DIGEST'
export const MISSING_RETAIL_PRICE_DIGEST = 'MISSING_RETAIL_PRICE_DIGEST'
export const RETAIL_BELOW_PURCHASE_DIGEST = 'RETAIL_BELOW_PURCHASE_DIGEST'
export const LOW_STOCK_DIGEST = 'LOW_STOCK_DIGEST'

export const PRODUCT_DIGEST_TYPES = [
	NEGATIVE_QUANTITY_DIGEST,
	MISSING_PURCHASE_PRICE_DIGEST,
	MISSING_RETAIL_PRICE_DIGEST,
	RETAIL_BELOW_PURCHASE_DIGEST,
	LOW_STOCK_DIGEST,
] as const

export type ProductDigestType = (typeof PRODUCT_DIGEST_TYPES)[number]

export const PRODUCT_DIGEST_I18N: Record<ProductDigestType, string> = {
	[NEGATIVE_QUANTITY_DIGEST]: 'negativeQuantityDigest',
	[MISSING_PURCHASE_PRICE_DIGEST]: 'missingPurchasePriceDigest',
	[MISSING_RETAIL_PRICE_DIGEST]: 'missingRetailPriceDigest',
	[RETAIL_BELOW_PURCHASE_DIGEST]: 'retailBelowPurchaseDigest',
	[LOW_STOCK_DIGEST]: 'lowStockDigest',
}

export type ProductNotification = {
	type: ProductDigestType
	runAt: string
	count: number
	productIds?: string[]
}

export type ProductNotificationsResponse = {
	items: ProductNotification[]
}

export type ProductNotificationDigestResponse = {
	runAt: string | null
	products: Product[]
}

export type MarkProductNotificationsReadBody =
	{ all: true } | { type: ProductDigestType }

const notificationKey = (
	tenantId: string,
	item: Pick<ProductNotification, 'type' | 'runAt'>,
) => `${tenantId}:${item.type}:${item.runAt}`

const dismissedNotificationKeys = new Set<string>()

const nextNotificationItems = (
	items: ProductNotification[],
	body: MarkProductNotificationsReadBody,
): ProductNotification[] =>
	'type' in body ? items.filter(item => item.type !== body.type) : []

const rememberDismissedNotifications = (
	tenantId: string,
	previous: ProductNotification[],
	next: ProductNotification[],
) => {
	const nextKeys = new Set(next.map(item => notificationKey(tenantId, item)))
	for (const item of previous) {
		if (!nextKeys.has(notificationKey(tenantId, item))) {
			dismissedNotificationKeys.add(notificationKey(tenantId, item))
		}
	}
}

const forgetAcknowledgedNotificationReads = (
	tenantId: string,
	serverItems: ProductNotification[],
) => {
	const prefix = `${tenantId}:`
	const serverKeys = new Set(
		serverItems.map(item => notificationKey(tenantId, item)),
	)
	for (const key of [...dismissedNotificationKeys]) {
		if (key.startsWith(prefix) && !serverKeys.has(key)) {
			dismissedNotificationKeys.delete(key)
		}
	}
}

export interface DailyActionFiltersQueryParams {
	searchText?: string
	entryType?: string[]
	productName?: string[]
	supplier?: string[]
	customer?: string[]
	/** expense type ids, plus the internal codes older entries stored instead */
	expense?: string[]
	/** employee ids: an employee's payouts */
	employee?: string[]
	invoiceDateFrom?: string
	invoiceDateTo?: string
}

export interface ProductPaginationParams {
	limit?: number
	offset?: number
}

/** The master lists shown as tabs on the Classifications page. */
export type ClassificationResource =
	'categories' | 'brands' | 'units' | 'expenses'

/** Per row: products (categories, brands, units) or entries (expense types). `groupId: null` = under none. */
export type ClassificationRowCount = { groupId: string | null; count: number }

type ClassificationCountsResponse = {
	data: Array<{
		categoryId?: string | null
		brandId?: string | null
		unitId?: string | null
		expenseId?: string | null
		count: number
	}>
}

const COUNTS_PATH: Record<ClassificationResource, string> = {
	categories: 'categories/product-counts',
	brands: 'brands/product-counts',
	units: 'units/product-counts',
	expenses: 'expenses/entry-counts',
}

const BULK_DELETE_BODY_KEY: Record<ClassificationResource, string> = {
	categories: 'categoryIds',
	brands: 'brandIds',
	units: 'unitIds',
	expenses: 'expenseIds',
}

export interface ProductsResponse {
	products: Product[]
	totalCount: number
}

export interface ProductCatalogItem {
	productId: string
	name: string
	latinName?: string
	barcode: string
	additionalBarcodes?: string[]
	internalCode?: string
	productFactoryCode?: string
	unitId?: string
	taxRate?: string
	price: {
		retailPrice: number
		purchasePrice?: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	averageCost?: number
	lastBuyingPrice?: number
	lastSellingPrice?: number
	images?: string[]
}

export interface ProductCatalogResponse {
	products: ProductCatalogItem[]
	totalCount: number
}

export interface ProductFilterValueOption {
	value: string
	label: string
}

export interface SellingInvoicesQueryParams {
	searchText?: string
	status?: string
	issuedDate?: string
	/** List range (business days, inclusive); issuedDate wins when both are sent. */
	issuedDateFrom?: string
	issuedDateTo?: string
	dateFrom?: string
	dateTo?: string
	customerId?: string
	/** Scopes best-seller / top-profit product lists to this product.supplierId. */
	supplierId?: string
	summaryOnly?: boolean
	/** Adds `summary.charts` for the Dashboard Sales & Profit section. */
	includeCharts?: boolean
}

/** Dashboard overview cards. `null` = this role may not see that number. */
export interface DashboardCustomerCounts {
	registeredCustomers: number | null
	newCustomers: number | null
}

export interface DashboardPartyBalances {
	owedToUs: number | null
	weOwe: number | null
}

export interface SalesProfitChartBucket {
	/** Business day `YYYY-MM-DD` or month `YYYY-MM`. Only buckets with sales. */
	bucket: string
	sales: number
	profit: number
	profitReliable: boolean
}

export interface SellingInvoicesCharts {
	days: SalesProfitChartBucket[]
	months: SalesProfitChartBucket[]
	/** `categoryId: null` = products with no (or a deleted) category. */
	categories: Array<{
		categoryId: string | null
		categoryName: string
		sales: number
	}>
}

export interface CustomerInvoiceSummary {
	totalInvoiced: number
	totalPaid: number
	totalReceivable: number
	paidCount: number
	unpaidCount: number
}

export interface PostSellingInvoiceBody {
	invoiceId?: string
	clientMutationId?: string
	invoiceNumber?: string
	customerId?: string
	customerName?: string
	salesPerson?: string
	paymentType?: `${InvoicePaymentType}`
	items: Array<{
		productId: string
		name: string
		barcode?: string
		quantity: number
		unit?: string
		unitPrice: number
		discount?: number
		discountIsPercent?: boolean
		taxRate?: number
		lineTotal?: number
		unitCost?: number
	}>
	status?: string
	paymentStatus?: `${InvoicePaymentStatus}`
	currencyAmounts: Array<{
		currencyId: string
		name: string
		internalCode?: string
		exchangeRate: number
		isPrimary: boolean
		amount: number
		paidAmount: number
		remainingAmount: number
		subtotal: number
		tax: number
		discount: number
	}>
	notes?: string
	issuedAt?: string
	invoiceDiscount?: number
	invoiceDiscountIsPercent?: boolean
	warehouseId: string
}

export interface SellingInvoicesApiResponse {
	invoices: ApiSellingInvoice[]
	summary: {
		todaySales: number
		paidInvoices: number
		creditInvoices: number
		totalReceivable: number
		averageOrder: number
		totalProfit: number
		profitReliable?: boolean
		bestSeller: {
			productId: string
			productName: string
			quantity?: number
			profit?: number
		} | null
		bestSellers?: Array<{
			productId: string
			productName: string
			quantity?: number
			profit?: number
		}>
		topProfitProduct: {
			productId: string
			productName: string
			quantity?: number
			profit?: number
		} | null
		topProfitProducts?: Array<{
			productId: string
			productName: string
			quantity?: number
			profit?: number
		}>
		charts?: SellingInvoicesCharts
	}
	customerSummary?: CustomerInvoiceSummary
	nextInvoiceNumber: number
	totalCount: number
}

export interface BuyingInvoicesQueryParams {
	searchText?: string
	status?: string
	issuedDate?: string
	/** List range (business days, inclusive); issuedDate wins when both are sent. */
	issuedDateFrom?: string
	issuedDateTo?: string
	supplierId?: string
}

export interface SupplierInvoiceSummary {
	totalInvoiced: number
	totalPaid: number
	totalPayable: number
	paidCount: number
	unpaidCount: number
}

export interface PostBuyingInvoiceBody {
	buyingInvoiceId?: string
	clientMutationId?: string
	invoiceNumber?: string
	supplierId?: string
	supplierName?: string
	supplierInvoiceNumber?: string
	sourceSupplierName?: string
	paymentType?: `${InvoicePaymentType}`
	items: Array<{
		productId: string
		name: string
		barcode?: string
		quantity: number
		unit?: string
		unitPrice: number
		discount?: number
		discountIsPercent?: boolean
		taxRate?: number
		lineTotal?: number
		sourceName?: string
	}>
	status?: string
	paymentStatus?: `${InvoicePaymentStatus}`
	currencyAmounts: Array<{
		currencyId: string
		name: string
		internalCode?: string
		exchangeRate: number
		isPrimary: boolean
		amount: number
		paidAmount: number
		remainingAmount: number
		subtotal: number
		tax: number
		discount: number
	}>
	notes?: string
	warehouseId: string
	issuedAt?: string
	invoiceDiscount?: number
	invoiceDiscountIsPercent?: boolean
}

export interface BuyingInvoicesApiResponse {
	invoices: ApiBuyingInvoice[]
	summary: {
		todayPurchases: number
		paidInvoices: number
		creditInvoices: number
		totalPayable: number
		averageOrder: number
	}
	supplierSummary?: SupplierInvoiceSummary
	nextInvoiceNumber: number
	totalCount: number
}

export interface InventoryItem {
	inventoryId: string
	productId: string
	warehouseId?: string
	shelfId?: string
	quantity?: number
	averageCost?: number
	minQuantity?: number
	availableQuantity?: number
	reservedQuantity?: number
}

interface EditInventoryQueryArgument {
	id: string
	body: Partial<
		Pick<
			InventoryItem,
			| 'productId'
			| 'warehouseId'
			| 'shelfId'
			| 'quantity'
			| 'minQuantity'
			| 'averageCost'
		>
	>
}

export interface ProductFilterValuesResponse {
	supplier: ProductFilterValueOption[]
	brand: ProductFilterValueOption[]
	state: ProductFilterValueOption[]
	category: ProductFilterValueOption[]
}

export interface AddDailyActionRequestBody {
	entryType: DailyAction['entryType']
	productId?: string
	productName?: string
	supplierId?: string
	supplierName?: string
	partnerId?: string
	partnerName?: string
	customerId?: string
	customerName?: string
	projectId?: string
	employeeId?: string
	employeeName?: string
	expenseId?: string
	expenseName?: string
	currencyId: string
	currencyName: string
	/** EMPLOYEE_COST in another currency: the salary currency's rate now, kept when an offline entry syncs */
	salaryRateToPrimary?: number
	cashAccountType?: string
	unitId?: string
	unitName?: string
	weight?: string
	singleUnitPrice?: string
	totalPrice?: string
	invoiceNumber?: string
	invoiceDate: string
	note?: string
}

const buildProductFilterQueryParams = (
	filters: ProductFiltersQueryParams,
	pagination?: ProductPaginationParams,
): Record<string, string | number> => {
	const params: Record<string, string | number> = {}

	const setArrayParam = (key: string, values?: string[]) => {
		if (!values || values.length === 0) return
		const normalizedValues = values.map(value => value.trim()).filter(Boolean)
		if (normalizedValues.length === 0) return
		params[key] = normalizedValues.join(',')
	}

	const normalizedSearchText = filters.searchText?.trim()
	if (normalizedSearchText) {
		params.searchText = normalizedSearchText
	}

	setArrayParam('supplier', filters.supplier)
	setArrayParam('brand', filters.brand)
	setArrayParam('state', filters.state)
	setArrayParam('category', filters.category)
	setArrayParam('unit', filters.unit)

	if (pagination?.limit !== undefined) {
		params.limit = pagination.limit
	}
	if (pagination?.offset !== undefined) {
		params.offset = pagination.offset
	}

	return params
}

const buildDailyActionFilterQueryParams = (
	filters: DailyActionFiltersQueryParams,
): Record<string, string> => {
	const params: Record<string, string> = {}

	const setArrayParam = (
		key: keyof Omit<
			DailyActionFiltersQueryParams,
			'searchText' | 'invoiceDateFrom' | 'invoiceDateTo'
		>,
		values?: string[],
	) => {
		if (!values || values.length === 0) return
		const normalizedValues = values.map(value => value.trim()).filter(Boolean)
		if (normalizedValues.length === 0) return
		params[key] = normalizedValues.join(',')
	}

	const normalizedSearchText = filters.searchText?.trim()
	if (normalizedSearchText) {
		params.searchText = normalizedSearchText
	}

	const invoiceDateFrom = filters.invoiceDateFrom?.trim()
	if (invoiceDateFrom) {
		params.invoiceDateFrom = invoiceDateFrom
	}

	const invoiceDateTo = filters.invoiceDateTo?.trim()
	if (invoiceDateTo) {
		params.invoiceDateTo = invoiceDateTo
	}

	setArrayParam('entryType', filters.entryType)
	setArrayParam('productName', filters.productName)
	setArrayParam('supplier', filters.supplier)
	setArrayParam('customer', filters.customer)
	setArrayParam('expense', filters.expense)
	setArrayParam('employee', filters.employee)

	return params
}

const persistenceBaseQuery = fetchBaseQuery({
	baseUrl: `${config.endpoints.persistenceServiceEndpoint}`,
	credentials: 'include',
	prepareHeaders: headers => {
		headers.set('Origin', document.location.origin)
		headers.set('Access-Control-Allow-Credentials', 'true')
		return headers
	},
})

const getQuery = (
	builder: EndpointBuilder<
		BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError>,
		TagType,
		'storePlatformAPI'
	>,
) => {
	return {
		getProducts: builder.query<
			ProductsResponse,
			ProductFiltersQueryParams & ProductPaginationParams
		>({
			query: (args = {}) => {
				const { limit, offset, ...filters } = args
				return {
					url: 'products',
					params: buildProductFilterQueryParams(
						filters as ProductFiltersQueryParams,
						{ limit, offset },
					),
				}
			},
			transformResponse: (response: ProductsResponse) => {
				return response
			},
			providesTags: ['products'],
			keepUnusedDataFor: 3600,
		}),

		getProductCatalog: builder.query<
			ProductCatalogResponse,
			{ all?: boolean } | void
		>({
			query: args => ({
				url: 'products/catalog',
				params: args?.all ? { all: '1' } : undefined,
			}),
			providesTags: ['products'],
			keepUnusedDataFor: 3600,
		}),

		getFilterValues: builder.query<ProductFilterValuesResponse, void>({
			query: () => ({
				url: 'filter-values',
				method: 'GET',
			}),
		}),

		getSuppliers: builder.query({
			query: () => {
				return {
					url: 'suppliers',
					method: 'GET',
				}
			},
			transformResponse: (response: SuppliersAPIResponse) => {
				return response.data
			},
			providesTags: ['suppliers'],
		}),

		getSupplierNames: builder.query<SupplierName[], void>({
			query: () => ({ url: `suppliers?view=${PARTY_LIST_VIEW_NAMES}` }),
			transformResponse: (response: APIResponse<SupplierName>) => response.data,
			providesTags: ['suppliers'],
		}),

		getSingleSupplier: builder.query<Supplier, string>({
			query: (supplierId: string) => ({
				url: `suppliers/${supplierId}`,
				method: 'GET',
			}),
			transformResponse: (response: Supplier) => {
				return response
			},
			providesTags: ['supplier'],
		}),

		getCustomers: builder.query<Customer[], void>({
			query: () => {
				return {
					url: 'customers',
					method: 'GET',
				}
			},
			transformResponse: (response: CustomersAPIResponse) => response.data,
			providesTags: ['customers'],
		}),

		getCustomerNames: builder.query<CustomerName[], void>({
			query: () => ({ url: `customers?view=${PARTY_LIST_VIEW_NAMES}` }),
			transformResponse: (response: APIResponse<CustomerName>) => response.data,
			providesTags: ['customers'],
		}),

		// No date input: one cached read; it follows invoices, entries, parties and rates.
		getDashboardPartyBalances: builder.query<DashboardPartyBalances, void>({
			query: () => ({ url: 'dashboard/party-balances' }),
			providesTags: [
				'customers',
				'suppliers',
				'selling-invoices',
				'buying-invoices',
				'daily-actions',
				'currency-settings',
			],
		}),

		getDashboardCustomerCounts: builder.query<
			DashboardCustomerCounts,
			{ dateFrom: string; dateTo: string }
		>({
			query: params => ({ url: 'dashboard/customer-counts', params }),
			providesTags: ['customers'],
		}),

		getProjects: builder.query<Project[], void>({
			query: () => ({
				url: 'projects',
				method: 'GET',
			}),
			transformResponse: (response: { data?: Project[] }) =>
				response.data ?? [],
			providesTags: ['projects'],
		}),

		createProject: builder.mutation<
			{ _id: string },
			Pick<Project, 'name' | 'internalCode'>
		>({
			query: body => ({
				url: 'projects',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['projects'],
		}),

		deleteProject: builder.mutation<void, string>({
			query: projectId => ({
				url: `projects/${projectId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['projects', 'project'],
		}),

		bulkDeleteProjects: builder.mutation<
			{
				deleted: string[]
				blocked: Array<{ projectId: string; reason: string }>
			},
			string[]
		>({
			query: projectIds => ({
				url: 'projects/bulk-delete',
				method: 'POST',
				body: { projectIds },
			}),
			invalidatesTags: ['projects', 'project'],
		}),

		getSingleProject: builder.query<Project, string>({
			query: (projectId: string) => ({
				url: `projects/${projectId}`,
				method: 'GET',
			}),
			providesTags: ['project'],
		}),

		updateProject: builder.mutation<
			Project,
			{ projectId: string; contractCost: number }
		>({
			query: ({ projectId, contractCost }) => ({
				url: `projects/${projectId}`,
				method: 'PATCH',
				body: { contractCost },
			}),
			invalidatesTags: ['project'],
		}),

		renameProject: builder.mutation<void, { projectId: string; name: string }>({
			query: ({ projectId, name }) => ({
				url: `projects/${projectId}`,
				method: 'PATCH',
				body: { name },
			}),
			invalidatesTags: ['projects', 'project'],
		}),

		getCategories: builder.query<Category[], void>({
			query: () => ({
				url: 'categories',
				method: 'GET',
			}),
			transformResponse: (response: CategoriesAPIResponse) => response.data,
			providesTags: ['categories'],
		}),

		// counted over the products this user may see; follows product and list changes
		getClassificationCounts: builder.query<
			ClassificationRowCount[],
			ClassificationResource
		>({
			query: resource => ({ url: COUNTS_PATH[resource] }),
			transformResponse: (response: ClassificationCountsResponse) =>
				response.data.map(row => ({
					groupId:
						row.categoryId ??
						row.brandId ??
						row.unitId ??
						row.expenseId ??
						null,
					count: row.count,
				})),
			// expense types count entries, the other lists count products
			providesTags: (_result, _error, resource) => [
				resource === 'expenses' ? 'daily-actions' : 'products',
				resource,
			],
		}),

		createCategory: builder.mutation<
			CreateCategoryAPIResponse,
			Pick<Category, 'name' | 'description' | 'parentCategoryId'>
		>({
			query: newCategory => ({
				url: 'categories',
				method: 'POST',
				body: newCategory,
			}),
			invalidatesTags: ['categories'],
		}),

		renameClassification: builder.mutation<
			void,
			{ resource: ClassificationResource; id: string; name: string }
		>({
			query: ({ resource, id, name }) => ({
				url: `${resource}/${id}/name`,
				method: 'PATCH',
				body: { name },
			}),
			// products show the group's current name (looked up on read); entries keep the name they saved
			invalidatesTags: (_result, _error, { resource }) =>
				resource === 'expenses'
					? [resource]
					: [resource, 'products', 'product'],
		}),

		updateClassificationDescription: builder.mutation<
			void,
			{ resource: ClassificationResource; id: string; description: string }
		>({
			query: ({ resource, id, description }) => ({
				url: `${resource}/${id}/description`,
				method: 'PATCH',
				body: { description },
			}),
			invalidatesTags: (_result, _error, { resource }) => [resource],
		}),

		deleteClassification: builder.mutation<
			void,
			{ resource: ClassificationResource; id: string }
		>({
			query: ({ resource, id }) => ({
				url: `${resource}/${id}`,
				method: 'DELETE',
			}),
			invalidatesTags: (_result, _error, { resource }) => [resource],
		}),

		bulkDeleteClassifications: builder.mutation<
			{ deleted: string[]; blocked: Array<{ reason: string }> },
			{ resource: ClassificationResource; ids: string[] }
		>({
			query: ({ resource, ids }) => ({
				url: `${resource}/bulk-delete`,
				method: 'POST',
				body: { [BULK_DELETE_BODY_KEY[resource]]: ids },
			}),
			invalidatesTags: (_result, _error, { resource }) => [resource],
		}),

		createBrand: builder.mutation<
			CreateBrandAPIResponse,
			Pick<Brand, 'name' | 'description'>
		>({
			query: newBrand => ({
				url: 'brands',
				method: 'POST',
				body: newBrand,
			}),
			invalidatesTags: ['brands'],
		}),

		createShelf: builder.mutation<
			CreateShelfAPIResponse,
			Pick<Shelf, 'shelfId' | 'name' | 'description'>
		>({
			query: newShelf => ({
				url: 'shelves',
				method: 'POST',
				body: newShelf,
			}),
			invalidatesTags: ['shelves'],
		}),

		createWarehouse: builder.mutation<
			CreateWarehouseAPIResponse,
			Pick<Warehouse, 'warehouseId' | 'name' | 'code'>
		>({
			query: newWarehouse => ({
				url: 'warehouses',
				method: 'POST',
				body: newWarehouse,
			}),
			invalidatesTags: ['warehouses'],
		}),

		getBrands: builder.query<Brand[], void>({
			query: () => ({
				url: 'brands',
				method: 'GET',
			}),
			transformResponse: (response: BrandsAPIResponse) => response.data,
			providesTags: ['brands'],
		}),

		getSingleBrand: builder.query<Brand, string>({
			query: (brandId: string) => ({
				url: `brands/${brandId}`,
				method: 'GET',
			}),
			transformResponse: (response: Brand) => response,
			providesTags: ['brand'],
		}),

		getShelves: builder.query<Shelf[], void>({
			query: () => ({
				url: 'shelves',
				method: 'GET',
			}),
			transformResponse: (response: ShelvesAPIResponse) => response.data,
			providesTags: ['shelves'],
		}),

		getSingleShelf: builder.query<Shelf, string>({
			query: (shelfId: string) => ({
				url: `shelves/${shelfId}`,
				method: 'GET',
			}),
			transformResponse: (response: Shelf) => response,
			providesTags: ['shelf'],
		}),

		getWarehouses: builder.query<Warehouse[], void>({
			query: () => ({
				url: 'warehouses',
				method: 'GET',
			}),
			transformResponse: (response: WarehousesAPIResponse) => response.data,
			providesTags: ['warehouses'],
		}),

		getSingleWarehouse: builder.query<Warehouse, string>({
			query: (warehouseId: string) => ({
				url: `warehouses/${warehouseId}`,
				method: 'GET',
			}),
			transformResponse: (response: Warehouse) => response,
			providesTags: ['warehouse'],
		}),

		getSingleCustomer: builder.query<Customer, string>({
			query: (customerId: string) => ({
				url: `customers/${customerId}`,
				method: 'GET',
			}),
			transformResponse: (response: Customer) => {
				return response
			},
			providesTags: ['customer'],
		}),

		getPartners: builder.query({
			query: () => {
				return {
					url: 'partners',
					method: 'GET',
				}
			},
			transformResponse: (response: PartnersAPIResponse) => {
				return response.data
			},
			providesTags: ['partners'],
		}),

		getPartnerNames: builder.query<PartnerName[], void>({
			query: () => ({ url: `partners?view=${PARTY_LIST_VIEW_NAMES}` }),
			transformResponse: (response: APIResponse<PartnerName>) => response.data,
			providesTags: ['partners'],
		}),

		getSinglePartner: builder.query<Partner, string>({
			query: (partnerId: string) => ({
				url: `partners/${partnerId}`,
				method: 'GET',
			}),
			transformResponse: (response: Partner) => {
				return response
			},
			providesTags: ['partner'],
		}),
		getCashAccountBalances: builder.query<
			{
				accounts: Array<{
					type: string
					name: string
					balances: Record<string, number>
				}>
				totals: Record<string, number>
			},
			void
		>({
			query: () => ({
				url: 'cash-accounts/balances',
				method: 'GET',
			}),
			providesTags: ['cash-accounts'],
		}),

		getCashAccountLedger: builder.query<
			{
				entries: Array<{
					ledgerEntryId: string
					warehouseId: string
					cashAccountId: string
					accountType: string
					currencyId?: string
					amount: number
					movementType: string
					referenceType: string
					referenceId: string
					referenceLabel?: string
					transferGroupId?: string
					reason?: string
					fromExchangeRateToPrimary?: number
					toExchangeRateToPrimary?: number
					exchangeCounterLeg?: { currencyId: string; amount: number }
					createdAt: string
					createdBy: {
						_id: string
						displayName: string
						role?: string
					}
				}>
				totalCount: number
				page: number
				limit: number
				totalsByCurrency?: Record<string, number>
			},
			{
				accountType?: string
				movementType?: string
				dateFrom?: string
				dateTo?: string
				page?: number
				limit?: number
			} | void
		>({
			query: (params = {}) => ({
				url: 'cash-accounts/ledger',
				method: 'GET',
				params: {
					...(params?.accountType ? { accountType: params.accountType } : {}),
					...(params?.movementType
						? { movementType: params.movementType }
						: {}),
					...(params?.dateFrom ? { dateFrom: params.dateFrom } : {}),
					...(params?.dateTo ? { dateTo: params.dateTo } : {}),
					...(params?.page ? { page: params.page } : {}),
					...(params?.limit ? { limit: params.limit } : {}),
				},
			}),
			providesTags: ['cash-accounts'],
		}),

		postCashTransfer: builder.mutation<
			{
				transferId: string
				warehouseId: string
				fromAccountType: string
				toAccountType: string
				amount: number
				currencyId?: string
				displayAmount?: number
			},
			{
				fromAccountType: string
				toAccountType: string
				amount: number
				currencyId: string
				reason?: string
			}
		>({
			query: body => ({
				url: 'cash-accounts/transfers',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['cash-accounts'],
		}),

		postCashExchange: builder.mutation<
			{
				exchangeId: string
				warehouseId: string
				accountType: string
				fromCurrencyId: string
				toCurrencyId: string
				fromAmount: number
				toAmount: number
			},
			{
				accountType: string
				fromCurrencyId: string
				toCurrencyId: string
				fromAmount: number
				toAmount: number
				fromExchangeRateToPrimary: number
				toExchangeRateToPrimary: number
				exchangeId: string
				reason?: string
			}
		>({
			query: body => ({
				url: 'cash-accounts/exchanges',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['cash-accounts'],
		}),

		getUnits: builder.query({
			query: () => {
				return {
					url: 'units',
					method: 'GET',
				}
			},
			transformResponse: (response: UnitsAPIResponse) => {
				return response.data
			},
			providesTags: ['units'],
		}),

		getSingleProduct: builder.query({
			query: (productId: string) => {
				return {
					url: `products/${productId}`,
				}
			},
			transformResponse: (response: Product) => {
				return response
			},
			providesTags: ['product'],
		}),
		editProduct: builder.mutation<void, EditProductQueryArgument>({
			query: ({ id, body }: EditProductQueryArgument) => {
				return {
					url: `products/${id}`,
					method: 'PATCH',
					body,
				}
			},
			async onQueryStarted(
				{ id, body },
				{ dispatch, queryFulfilled, getState },
			) {
				await runOptimistic(
					applyOptimisticProductPatch(dispatch, getState, id, body),
					queryFulfilled,
				)
				try {
					await queryFulfilled
					const { mergeProductEditIntoLocalCatalog } =
						await import('../offline/productCatalogStore')
					await mergeProductEditIntoLocalCatalog(id, body)
					await syncProductCatalogFromNetwork({ getState })
				} catch {
					// catalog sync is best-effort after a successful edit
				}
			},
		}),
		generateProductBarcode: builder.mutation<{ barcode: string }, string>({
			query: productId => ({
				url: `products/${productId}/barcode`,
				method: 'POST',
			}),
			async onQueryStarted(productId, { dispatch, queryFulfilled, getState }) {
				try {
					const { data } = await queryFulfilled
					applyOptimisticProductPatch(dispatch, getState, productId, {
						barcode: data.barcode,
					})
					const { mergeProductEditIntoLocalCatalog } =
						await import('../offline/productCatalogStore')
					await mergeProductEditIntoLocalCatalog(productId, {
						barcode: data.barcode,
					})
					await syncProductCatalogFromNetwork({ getState })
				} catch {
					// keep the list unchanged when generate fails
				}
			},
		}),
		deleteProduct: builder.mutation<void, string>({
			query: (productId: string) => {
				return {
					url: `products/${productId}`,
					method: 'DELETE',
				}
			},
			invalidatesTags: ['products', 'product', 'inventory', 'product-import'],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful delete
				}
			},
		}),
		bulkDeleteProducts: builder.mutation<
			{
				deleted: string[]
				blocked: Array<{ productId: string; reason: string }>
			},
			string[]
		>({
			query: productIds => ({
				url: 'products/bulk-delete',
				method: 'POST',
				body: { productIds },
			}),
			invalidatesTags: ['products', 'product', 'inventory', 'product-import'],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful delete
				}
			},
		}),
		bulkEditProducts: builder.mutation<
			{
				updated: string[]
				blocked: Array<{ productId: string; reason: string }>
			},
			{
				productIds: string[]
				categoryId?: string
				supplierId?: string
				unitId?: string
				brandId?: string
				discount?: number
				minQuantity?: number
				warehouseId?: string
			}
		>({
			query: body => ({
				url: 'products/bulk-edit',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['products', 'product', 'inventory', 'product-import'],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful edit
				}
			},
		}),
		postProduct: builder.mutation<CreateProductAPIResponse, CreateProductInput>(
			{
				query: (newProduct: CreateProductInput) => {
					return {
						url: 'product',
						method: 'POST',
						body: newProduct,
					}
				},
				invalidatesTags: ['products'],
				async onQueryStarted(_arg, { queryFulfilled, ...api }) {
					try {
						await queryFulfilled
						await syncProductCatalogFromNetwork(api)
					} catch {
						// catalog sync is best-effort after a successful create
					}
				},
			},
		),
		getExpenses: builder.query<Expense[], void>({
			query: () => ({
				url: 'expenses',
				method: 'GET',
			}),
			transformResponse: (response: ExpensesAPIResponse) => {
				return response.data
			},
			providesTags: ['expenses'],
		}),
		getSingleExpense: builder.query<Expense, string>({
			query: (expenseId: string) => ({
				url: `expenses/${expenseId}`,
				method: 'GET',
			}),
			transformResponse: (response: Expense) => {
				return response
			},
			providesTags: ['expenses'],
		}),
		createExpense: builder.mutation<
			CreateExpenseAPIResponse,
			Omit<Expense, 'expenseId'>
		>({
			query: (newExpense: Omit<Expense, 'expenseId'>) => ({
				url: 'expenses',
				method: 'POST',
				body: newExpense,
			}),
			invalidatesTags: ['expenses'],
		}),
		updateExpense: builder.mutation<
			UpdateExpenseAPIResponse,
			{ id: string; body: Partial<Omit<Expense, 'expenseId'>> }
		>({
			query: ({ id, body }) => ({
				url: `expenses/${id}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['expenses'],
		}),
		deleteExpense: builder.mutation<void, string>({
			query: (expenseId: string) => ({
				url: `expenses/${expenseId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['expenses'],
		}),
		createSupplier: builder.mutation<
			CreateSupplierAPIResponse,
			Omit<Supplier, 'supplierId'>
		>({
			query: (newSupplier: Omit<Supplier, 'supplierId'>) => ({
				url: 'suppliers',
				method: 'POST',
				body: newSupplier,
			}),
			invalidatesTags: ['suppliers'],
		}),

		updateSupplierOpeningBalance: builder.mutation<
			{ supplierId: string; openingBalances: OpeningBalance[] },
			{ supplierId: string; openingBalances: OpeningBalance[] }
		>({
			query: ({ supplierId, openingBalances }) => ({
				url: `suppliers/${supplierId}`,
				method: 'PATCH',
				body: { openingBalances },
			}),
			invalidatesTags: ['supplier', 'suppliers'],
		}),

		renameSupplier: builder.mutation<
			void,
			{ supplierId: string; name: string }
		>({
			query: ({ supplierId, name }) => ({
				url: `suppliers/${supplierId}/name`,
				method: 'PATCH',
				body: { name },
			}),
			invalidatesTags: ['suppliers', 'supplier'],
		}),

		deleteSupplier: builder.mutation<void, string>({
			query: supplierId => ({
				url: `suppliers/${supplierId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['suppliers'],
		}),

		bulkDeleteSuppliers: builder.mutation<
			{
				deleted: string[]
				blocked: Array<{ supplierId: string; reason: string }>
			},
			string[]
		>({
			query: supplierIds => ({
				url: 'suppliers/bulk-delete',
				method: 'POST',
				body: { supplierIds },
			}),
			invalidatesTags: ['suppliers'],
		}),

		createCustomer: builder.mutation<
			CreateCustomerAPIResponse,
			Pick<Customer, 'name' | 'internalCode'>
		>({
			query: (newCustomer: Pick<Customer, 'name' | 'internalCode'>) => ({
				url: 'customers',
				method: 'POST',
				body: newCustomer,
			}),
			invalidatesTags: ['customers'],
		}),

		updateCustomerOpeningBalance: builder.mutation<
			{ customerId: string; openingBalances: OpeningBalance[] },
			{ customerId: string; openingBalances: OpeningBalance[] }
		>({
			query: ({ customerId, openingBalances }) => ({
				url: `customers/${customerId}`,
				method: 'PATCH',
				body: { openingBalances },
			}),
			invalidatesTags: ['customer', 'customers'],
		}),

		renameCustomer: builder.mutation<
			void,
			{ customerId: string; name: string }
		>({
			query: ({ customerId, name }) => ({
				url: `customers/${customerId}/name`,
				method: 'PATCH',
				body: { name },
			}),
			invalidatesTags: ['customers', 'customer'],
		}),

		deleteCustomer: builder.mutation<void, string>({
			query: customerId => ({
				url: `customers/${customerId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['customers'],
		}),

		bulkDeleteCustomers: builder.mutation<
			{
				deleted: string[]
				blocked: Array<{ customerId: string; reason: string }>
			},
			string[]
		>({
			query: customerIds => ({
				url: 'customers/bulk-delete',
				method: 'POST',
				body: { customerIds },
			}),
			invalidatesTags: ['customers'],
		}),

		getEmployees: builder.query<Employee[], void>({
			query: () => ({ url: 'employees', method: 'GET' }),
			transformResponse: (response: { data: Employee[] }) => response.data,
			providesTags: ['employees'],
		}),
		getEmployee: builder.query<Employee, string>({
			query: employeeId => ({ url: `employees/${employeeId}`, method: 'GET' }),
			providesTags: ['employee'],
		}),
		createEmployee: builder.mutation<
			{ employeeId: string },
			{
				name: string
				employmentType: string
				startDate: string
				phone?: string
				address?: string
				workStart?: string
				workEnd?: string
				salary: {
					type: SalaryType | string
					amount: number
					currencyId: string
					overtimeRate?: number
				}
			}
		>({
			query: body => ({ url: 'employees', method: 'POST', body }),
			invalidatesTags: ['employees'],
		}),
		updateEmployee: builder.mutation<
			Employee,
			{
				employeeId: string
				body: Partial<{
					name: string
					phone: string
					address: string
					status: string
					employmentType: EmploymentType | string
					startDate: string
					endDate: string
					workingDays: Weekday[] | string[]
					workStart: string
					workEnd: string
					openingAmount: number
					countEarlyAsOvertime: boolean
				}>
			}
		>({
			query: ({ employeeId, body }) => ({
				url: `employees/${employeeId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['employees', 'employee'],
		}),
		addEmployeeSalary: builder.mutation<
			Employee,
			{
				employeeId: string
				body: {
					type: SalaryType | string
					amount: number
					currencyId: string
					effectiveDate: string
					overtimeRate?: number
				}
			}
		>({
			query: ({ employeeId, body }) => ({
				url: `employees/${employeeId}/salaries`,
				method: 'POST',
				body,
			}),
			invalidatesTags: ['employees', 'employee'],
		}),
		getEmployeeAttendance: builder.query<
			AttendanceDay[],
			{ employeeId: string; month: string }
		>({
			query: ({ employeeId, month }) => ({
				url: `employees/${employeeId}/attendance`,
				method: 'GET',
				params: { month },
			}),
			transformResponse: (response: { data: AttendanceDay[] }) => response.data,
			providesTags: ['employee-attendance'],
		}),
		getTeamAttendance: builder.query<TeamAttendanceDay[], string>({
			query: month => ({
				url: 'employees/attendance',
				method: 'GET',
				params: { month },
			}),
			transformResponse: (response: { data: TeamAttendanceDay[] }) =>
				response.data,
			providesTags: ['employee-attendance'],
		}),
		markAllEmployeesPresent: builder.mutation<
			{ data: TeamAttendanceDay[] },
			string
		>({
			query: date => ({
				url: `employees/attendance/${date}/all-present`,
				method: 'POST',
			}),
			invalidatesTags: ['employee-attendance', 'employees', 'employee'],
		}),
		saveEmployeeAttendanceDay: builder.mutation<
			AttendanceDay,
			{
				employeeId: string
				date: string
				body: {
					clockIn?: string
					clockOut?: string
					isWorked?: boolean
					leaveReason?: string
				}
			}
		>({
			query: ({ employeeId, date, body }) => ({
				url: `employees/${employeeId}/attendance/${date}`,
				method: 'PUT',
				body,
			}),
			invalidatesTags: ['employee-attendance', 'employees', 'employee'],
		}),
		deleteEmployeeAttendanceDay: builder.mutation<
			{ deleted: true },
			{ employeeId: string; date: string }
		>({
			query: ({ employeeId, date }) => ({
				url: `employees/${employeeId}/attendance/${date}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['employee-attendance', 'employees', 'employee'],
		}),

		createPartner: builder.mutation<
			CreatePartnerAPIResponse,
			Omit<Partner, 'partnerId'>
		>({
			query: (newPartner: Omit<Partner, 'partnerId'>) => ({
				url: 'partners',
				method: 'POST',
				body: newPartner,
			}),
			invalidatesTags: ['partners'],
		}),

		renamePartner: builder.mutation<void, { partnerId: string; name: string }>({
			query: ({ partnerId, name }) => ({
				url: `partners/${partnerId}/name`,
				method: 'PATCH',
				body: { name },
			}),
			invalidatesTags: ['partners', 'partner'],
		}),

		deletePartner: builder.mutation<void, string>({
			query: partnerId => ({
				url: `partners/${partnerId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['partners'],
		}),

		bulkDeletePartners: builder.mutation<
			{
				deleted: string[]
				blocked: Array<{ partnerId: string; reason: string }>
			},
			string[]
		>({
			query: partnerIds => ({
				url: 'partners/bulk-delete',
				method: 'POST',
				body: { partnerIds },
			}),
			invalidatesTags: ['partners'],
		}),

		createUnit: builder.mutation<CreateUnitAPIResponse, Omit<Unit, 'unitId'>>({
			query: (newUnit: Omit<Unit, 'unitId'>) => ({
				url: 'units',
				method: 'POST',
				body: newUnit,
			}),
			invalidatesTags: ['units'],
		}),

		login: builder.mutation<LoginAPI, LoginRequestBody>({
			query: ({ body }) => ({
				url: 'login',
				method: 'POST',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body,
			}),

			transformResponse: (response: LoginAPI) => {
				if (!response?.userId) {
					throw new Error('No userId returned from API')
				}

				return response
			},
			invalidatesTags: ['frontend-resources'],
		}),

		logoutCurrent: builder.mutation<void, void>({
			query: () => ({
				url: 'logout',
				method: 'POST',
				credentials: 'include',
			}),
			invalidatesTags: ['frontend-resources'],
		}),

		logoutAll: builder.mutation<{ sessionsRevoked: number }, void>({
			query: () => ({
				url: 'logout-all',
				method: 'POST',
				credentials: 'include',
			}),
		}),

		getTenantUsers: builder.query<TenantUser[], void>({
			query: () => ({
				url: 'users',
			}),
			providesTags: ['tenant-users'],
		}),

		inviteTenantUser: builder.mutation<
			InviteTenantUserResponse,
			InviteTenantUserRequest
		>({
			query: body => ({
				url: 'users/invite',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['tenant-users'],
		}),

		updateTenantUser: builder.mutation<
			TenantUser,
			{ userId: string; body: UpdateTenantUserRequest }
		>({
			query: ({ userId, body }) => ({
				url: `users/${userId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['tenant-users'],
		}),

		deleteTenantUser: builder.mutation<void, string>({
			query: userId => ({
				url: `users/${userId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['tenant-users'],
		}),

		addTenant: builder.mutation<AddTenantResponse, AddTenantRequest>({
			query: body => ({
				url: 'tenants',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['tenants'],
		}),

		getTenants: builder.query<TenantSummary[], void>({
			query: () => ({
				url: 'tenants',
			}),
			providesTags: ['tenants'],
		}),

		updateTenant: builder.mutation<
			TenantSummary,
			{ tenantId: string; body: UpdateTenantRequest }
		>({
			query: ({ tenantId, body }) => ({
				url: `tenants/${tenantId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['tenants'],
		}),

		deleteTenant: builder.mutation<void, string>({
			query: tenantId => ({
				url: `tenants/${tenantId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['tenants'],
		}),

		getDemoTenants: builder.query<DemoTenantSummary[], void>({
			query: () => ({ url: 'tenants/demos' }),
			providesTags: ['tenants'],
		}),

		createDemoTenant: builder.mutation<
			CreateDemoTenantResponse,
			CreateDemoTenantRequest
		>({
			query: body => ({ url: 'tenants/demos', method: 'POST', body }),
			invalidatesTags: ['tenants'],
		}),

		deleteDemoTenant: builder.mutation<void, string>({
			query: tenantId => ({
				url: `tenants/demos/${tenantId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['tenants'],
		}),

		getSubscription: builder.query<SubscriptionResponse, void>({
			query: () => ({
				url: 'subscription',
			}),
			providesTags: ['subscription'],
		}),

		getSubscriptionPaymentInfo: builder.query<
			SubscriptionPaymentSettings,
			void
		>({
			query: () => ({
				url: 'subscription/payment-info',
			}),
			providesTags: ['subscription-payment'],
		}),

		createRenewalRequest: builder.mutation<
			{ request: RenewalRequestView },
			void
		>({
			query: () => ({
				url: 'subscription/renewal-requests',
				method: 'POST',
			}),
			invalidatesTags: ['subscription', 'renewal-requests'],
		}),

		getRenewalRequests: builder.query<{ requests: RenewalRequestView[] }, void>(
			{
				query: () => ({
					url: 'tenants/renewal-requests',
				}),
				providesTags: ['renewal-requests'],
			},
		),

		approveRenewalRequest: builder.mutation<
			{ request: RenewalRequestView },
			string
		>({
			query: requestId => ({
				url: `tenants/renewal-requests/${requestId}/approve`,
				method: 'POST',
			}),
			invalidatesTags: ['renewal-requests', 'tenants', 'subscription'],
		}),

		rejectRenewalRequest: builder.mutation<
			{ request: RenewalRequestView },
			{ requestId: string; reason: string }
		>({
			query: ({ requestId, reason }) => ({
				url: `tenants/renewal-requests/${requestId}/reject`,
				method: 'POST',
				body: { reason },
			}),
			invalidatesTags: ['renewal-requests', 'tenants', 'subscription'],
		}),

		getSubscriptionPaymentSettings: builder.query<
			SubscriptionPaymentSettings,
			void
		>({
			query: () => ({
				url: 'tenants/subscription-payment',
			}),
			providesTags: ['subscription-payment'],
		}),

		updateSubscriptionPaymentSettings: builder.mutation<
			SubscriptionPaymentSettings,
			SubscriptionPaymentSettings
		>({
			query: body => ({
				url: 'tenants/subscription-payment',
				method: 'PUT',
				body,
			}),
			invalidatesTags: ['subscription-payment'],
		}),

		getUser: builder.query<User, void>({
			async queryFn(_arg, api, extraOptions, _baseQuery) {
				const result = await persistenceBaseQuery(
					{
						url: '/user',
					},
					api,
					extraOptions,
				)

				if (result.error) {
					return { error: result.error }
				}

				const response = result.data as { documents: User[] }
				return { data: response.documents[0] }
			},
		}),

		getUserFrontendResources: builder.query<FrontendResourcesResponse, string>({
			query: userId => ({
				url: `user/${userId}/frontend-resources`,
				method: 'GET',
			}),
			providesTags: ['frontend-resources'],
		}),
		getRoleSeeCatalog: builder.query<
			{
				catalog: SeeCatalogNode[]
				available: string[]
				defaults: Record<string, string[]>
			},
			void
		>({
			query: () => ({
				url: 'role-permissions/catalog',
			}),
		}),
		getRoleSee: builder.query<
			{ see: string[]; catalog: SeeCatalogNode[] },
			string
		>({
			query: role => ({
				url: `role-permissions/${role}`,
			}),
		}),
		putRoleSee: builder.mutation<
			{ role: string; see: string[] },
			{ role: string; see: string[] }
		>({
			query: ({ role, see }) => ({
				url: `role-permissions/${role}`,
				method: 'PUT',
				body: { see },
			}),
			invalidatesTags: ['frontend-resources'],
		}),
		changePassword: builder.mutation<
			void,
			{ currentPassword: string; newPassword: string }
		>({
			query: body => ({
				url: 'users/me/password',
				method: 'PATCH',
				body,
			}),
		}),
		getUserSettings: builder.query<UserSettings, void>({
			query: () => ({
				url: 'user-settings',
				method: 'GET',
			}),
			providesTags: ['user-settings'],
		}),
		updateUserSettings: builder.mutation<
			UserSettings,
			Partial<Omit<UserSettings, 'tenantId' | 'userId' | '_id'>>
		>({
			query: body => ({
				url: 'user-settings',
				method: 'PATCH',
				body,
			}),
			async onQueryStarted(_body, { dispatch, queryFulfilled }) {
				try {
					const { data } = await queryFulfilled
					dispatch(
						storeApi.util.updateQueryData(
							'getUserSettings',
							undefined,
							() => data,
						),
					)
				} catch {
					// invalidatesTags will refetch
				}
			},
			invalidatesTags: ['user-settings'],
		}),

		getCurrencySettings: builder.query<CurrencySettings, void>({
			query: () => ({
				url: 'currency-settings',
				method: 'GET',
			}),
			providesTags: ['currency-settings'],
		}),

		updateCurrencySettings: builder.mutation<
			CurrencySettings,
			Pick<CurrencySettings, 'primaryCurrency' | 'secondaryCurrencies'>
		>({
			query: body => ({
				url: 'currency-settings',
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['currency-settings'],
		}),

		getInvoiceSettings: builder.query<InvoiceSettings, void>({
			query: () => ({
				url: 'invoice-settings',
				method: 'GET',
			}),
			providesTags: ['invoice-settings'],
		}),

		updateInvoiceSettings: builder.mutation<
			InvoiceSettings,
			InvoiceSettingsUpdate
		>({
			query: body => ({
				url: 'invoice-settings',
				method: 'PATCH',
				body,
			}),
			async onQueryStarted(_body, { dispatch, queryFulfilled }) {
				try {
					const { data } = await queryFulfilled
					dispatch(
						storeApi.util.updateQueryData(
							'getInvoiceSettings',
							undefined,
							() => data,
						),
					)
					const { setSyncMeta, SYNC_META_KEYS } = await import('../offline/db')
					await setSyncMeta(
						SYNC_META_KEYS.invoiceSettings,
						JSON.stringify(data),
					)
				} catch {
					// invalidatesTags will refetch
				}
			},
			invalidatesTags: ['invoice-settings'],
		}),

		getLabelTemplates: builder.query<GetLabelTemplatesResponse, void>({
			query: () => ({
				url: 'label-templates',
				method: 'GET',
			}),
			providesTags: ['label-templates'],
		}),
		createLabelTemplate: builder.mutation<
			LabelTemplate,
			{ name: string; layout: LabelLayout }
		>({
			query: body => ({
				url: 'label-templates',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['label-templates'],
		}),
		updateLabelTemplate: builder.mutation<
			LabelTemplate,
			{ templateId: string; name?: string; layout?: LabelLayout }
		>({
			query: ({ templateId, ...body }) => ({
				url: `label-templates/${templateId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['label-templates'],
		}),
		deleteLabelTemplate: builder.mutation<void, string>({
			query: templateId => ({
				url: `label-templates/${templateId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['label-templates'],
		}),
		duplicateLabelTemplate: builder.mutation<LabelTemplate, string>({
			query: templateId => ({
				url: `label-templates/${templateId}/duplicate`,
				method: 'POST',
			}),
			invalidatesTags: ['label-templates'],
		}),
		setDefaultLabelTemplate: builder.mutation<
			{ templates: LabelTemplate[] },
			string
		>({
			query: templateId => ({
				url: `label-templates/${templateId}/default`,
				method: 'POST',
			}),
			invalidatesTags: ['label-templates'],
		}),

		getDailyActions: builder.query<
			DailyAction[],
			DailyActionFiltersQueryParams | void
		>({
			async queryFn(filters, api, _extraOptions, baseQuery) {
				const filterParams = filters ?? {}
				const user = (api.getState() as RootState).user?.user
				const tenantId = user?.tenantId
				const capable = await isOfflineCapableForTenant(tenantId)

				// the offline handler applies the warehouse scope and retention, like the server would
				const loadFromLocal = async () => {
					// an empty scope hides every entry: load the saved one first, as tryServeOfflineQuery does
					hydrateWarehouseScopeForUser(tenantId, user?.userId)
					const local = await handleOfflineQuery({
						url: 'daily-actions',
						method: 'GET',
						params: buildDailyActionFilterQueryParams(filterParams),
					})
					if ('error' in local) return { error: local.error }
					return { data: (local.data as { data: DailyAction[] }).data }
				}

				if (!getIsOnline() && capable) {
					return loadFromLocal()
				}

				const result = await baseQuery({
					url: 'daily-actions',
					method: 'GET',
					params: buildDailyActionFilterQueryParams(filterParams),
				})

				if (!result.error) {
					markOnline()
					const response = result.data as { data: DailyAction[] }
					return { data: response.data ?? [] }
				}

				if (result.error.status === 'FETCH_ERROR' && capable) {
					setOnlineFromFetchResult(true)
					return loadFromLocal()
				}

				return { error: result.error as FetchBaseQueryError }
			},
			providesTags: ['daily-actions'],
		}),

		postDailyAction: builder.mutation<void, AddDailyActionRequestBody>({
			query: (body: AddDailyActionRequestBody) => {
				return {
					url: 'daily-actions',
					method: 'POST',
					body,
				}
			},
			invalidatesTags: [
				'daily-actions',
				'customers',
				'customer',
				'suppliers',
				'supplier',
				'partners',
				'partner',
				'project',
				'projects',
				'selling-invoices',
				'buying-invoices',
				'cash-accounts',
				'employees',
				'employee',
			],
		}),

		updateDailyAction: builder.mutation<
			DailyActionsAPIResponse,
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			{ id: string; body: any }
		>({
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			query: ({ id, body }: { id: string; body: any }) => ({
				url: `daily-actions/${id}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: [
				'daily-actions',
				'daily-action',
				'customers',
				'customer',
				'suppliers',
				'supplier',
				'project',
				'projects',
				'selling-invoices',
				'buying-invoices',
				'cash-accounts',
				'employees',
				'employee',
			],
		}),

		deleteDailyAction: builder.mutation<void, string[]>({
			query: (actionIds: string[]) => ({
				url: 'daily-actions',
				method: 'DELETE',
				body: { actionIds },
			}),
			invalidatesTags: [
				'daily-actions',
				'customers',
				'customer',
				'suppliers',
				'supplier',
				'project',
				'projects',
				'selling-invoices',
				'buying-invoices',
				'cash-accounts',
				'employees',
				'employee',
			],
		}),

		getSellingInvoices: builder.query<
			SellingInvoicesApiResponse,
			SellingInvoicesQueryParams | undefined
		>({
			query: (params = {}) => ({
				url: 'selling-invoices',
				params,
			}),
			providesTags: ['selling-invoices'],
		}),

		getSellingInvoice: builder.query<ApiSellingInvoice, string>({
			query: (invoiceId: string) => ({
				url: `selling-invoices/${invoiceId}`,
			}),
			providesTags: ['selling-invoices'],
		}),

		postSellingInvoice: builder.mutation<
			{ _id: string; invoiceId: string; invoiceNumber: string },
			PostSellingInvoiceBody
		>({
			query: body => ({
				url: 'selling-invoices',
				method: 'POST',
				body,
			}),
			invalidatesTags: [
				'selling-invoices',
				'inventory',
				'products',
				'customers',
				'customer',
				'supplier',
				'partner',
				'project',
				'projects',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful sell
				}
			},
		}),

		updateSellingInvoice: builder.mutation<
			void,
			{ invoiceId: string; body: PostSellingInvoiceBody }
		>({
			query: ({ invoiceId, body }) => ({
				url: `selling-invoices/${invoiceId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: [
				'selling-invoices',
				'inventory',
				'products',
				'customers',
				'customer',
				'supplier',
				'partner',
				'project',
				'projects',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful sell
				}
			},
		}),

		deleteSellingInvoice: builder.mutation<void, string>({
			query: (invoiceId: string) => ({
				url: `selling-invoices/${invoiceId}`,
				method: 'DELETE',
			}),
			invalidatesTags: [
				'selling-invoices',
				'inventory',
				'products',
				'customers',
				'customer',
				'supplier',
				'partner',
				'project',
				'projects',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful sell
				}
			},
		}),

		getBuyingInvoices: builder.query<
			BuyingInvoicesApiResponse,
			BuyingInvoicesQueryParams | undefined
		>({
			query: (params = {}) => ({
				url: 'buying-invoices',
				params,
			}),
			providesTags: ['buying-invoices'],
		}),

		getBuyingInvoice: builder.query<ApiBuyingInvoice, string>({
			query: (buyingInvoiceId: string) => ({
				url: `buying-invoices/${buyingInvoiceId}`,
			}),
			providesTags: ['buying-invoices'],
		}),

		postBuyingInvoice: builder.mutation<
			{ _id: string; buyingInvoiceId: string; invoiceNumber: string },
			PostBuyingInvoiceBody
		>({
			query: body => ({
				url: 'buying-invoices',
				method: 'POST',
				body,
			}),
			invalidatesTags: [
				'buying-invoices',
				'inventory',
				'products',
				'suppliers',
				'customer',
				'supplier',
				'partner',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful buy
				}
			},
		}),

		updateBuyingInvoice: builder.mutation<
			void,
			{ buyingInvoiceId: string; body: PostBuyingInvoiceBody }
		>({
			query: ({ buyingInvoiceId, body }) => ({
				url: `buying-invoices/${buyingInvoiceId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: [
				'buying-invoices',
				'inventory',
				'products',
				'suppliers',
				'customer',
				'supplier',
				'partner',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful buy
				}
			},
		}),

		deleteBuyingInvoice: builder.mutation<void, string>({
			query: (buyingInvoiceId: string) => ({
				url: `buying-invoices/${buyingInvoiceId}`,
				method: 'DELETE',
			}),
			invalidatesTags: [
				'buying-invoices',
				'inventory',
				'products',
				'suppliers',
				'customer',
				'supplier',
				'partner',
				'cash-accounts',
			],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					await queryFulfilled
					await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful buy
				}
			},
		}),

		extractBuyingInvoice: builder.mutation<
			ScoredInvoiceExtraction,
			{ fileBase64: string; mimeType: string; fileName?: string }
		>({
			query: body => ({
				url: 'buying-invoices/extract',
				method: 'POST',
				body,
			}),
		}),

		getInvoiceAiUsage: builder.query<InvoiceAiUsage, void>({
			query: () => ({
				url: 'buying-invoices/invoice-ai-usage',
			}),
		}),

		postReportChat: builder.mutation<
			{ reply: string },
			{ messages: Array<{ role: 'user' | 'assistant'; content: string }> }
		>({
			query: body => ({
				url: 'reports/chat',
				method: 'POST',
				body,
			}),
		}),

		getReportWatch: builder.query<ReportWatchResponse, void>({
			query: () => ({ url: 'reports/watch' }),
		}),

		getProductImportStatus: builder.query<ProductImportStatusResponse, void>({
			query: () => ({ url: 'product-import/status' }),
			providesTags: ['product-import'],
		}),

		skipProductImport: builder.mutation<{ status: string }, void>({
			query: () => ({
				url: 'product-import/skip',
				method: 'POST',
			}),
			invalidatesTags: ['product-import'],
		}),

		parseProductImport: builder.mutation<
			ProductImportParseResponse,
			{
				files: Array<{
					fileBase64: string
					mimeType: string
					fileName: string
				}>
				currency: string
				selectedFields: string[]
			}
		>({
			query: body => ({
				url: 'product-import/parse',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['product-import'],
		}),

		prepareProductImportMasterData: builder.mutation<
			import('../shared/productImport').ProductImportMasterPrepareResponse,
			{ sessionId: string; mapping: ProductImportMapping }
		>({
			query: body => ({
				url: 'product-import/master-data/prepare',
				method: 'POST',
				body,
			}),
		}),

		confirmProductImportMasterData: builder.mutation<
			{
				sessionId: string
				createdCounts: {
					category: number
					supplier: number
					unit: number
				}
			},
			{
				sessionId: string
				decisions: import('../shared/productImport').MasterDataDecision[]
			}
		>({
			query: body => ({
				url: 'product-import/master-data/confirm',
				method: 'POST',
				body,
			}),
		}),

		previewProductImport: builder.mutation<
			ProductImportPreviewResponse,
			{ sessionId: string; mapping: ProductImportMapping; currency: string }
		>({
			query: body => ({
				url: 'product-import/preview',
				method: 'POST',
				body,
			}),
		}),

		commitProductImport: builder.mutation<
			ProductImportCommitResponse,
			{
				sessionId: string
				mapping: ProductImportMapping
				offset: number
				limit: number
				currency: string
			}
		>({
			query: body => ({
				url: 'product-import/commit',
				method: 'POST',
				body,
			}),
			invalidatesTags: result =>
				result?.done
					? ['products', 'product', 'inventory', 'product-import']
					: [],
			async onQueryStarted(_arg, { queryFulfilled, ...api }) {
				try {
					const { data } = await queryFulfilled

					if (data.done) await syncProductCatalogFromNetwork(api)
				} catch {
					// catalog sync is best-effort after a successful import
				}
			},
		}),

		confirmBuyingInvoiceMatch: builder.mutation<
			{ ok: boolean },
			{ kind: 'product' | 'supplier'; id: string; alias: string }
		>({
			query: body => ({
				url: 'buying-invoices/confirm-match',
				method: 'POST',
				body,
			}),
		}),

		getInventory: builder.query<InventoryItem[], void>({
			query: () => ({
				url: 'inventory',
			}),
			providesTags: ['inventory'],
		}),
		getInventoryByProduct: builder.query<
			Array<{
				warehouseId: string
				quantity: number
				availableQuantity: number
			}>,
			string
		>({
			query: productId => ({
				url: `inventory/by-product/${productId}`,
			}),
			transformResponse: (response: {
				data: Array<{
					warehouseId: string
					quantity: number
					availableQuantity: number
				}>
			}) => response.data ?? [],
			providesTags: ['inventory'],
		}),
		getWarehouseTransfers: builder.query<
			WarehouseTransferAction[],
			{ invoiceDateFrom?: string; invoiceDateTo?: string } | void
		>({
			query: filters => ({
				url: 'inventory/warehouse-transfers',
				params: filters ?? undefined,
			}),
			transformResponse: (response: { data: WarehouseTransferAction[] }) =>
				response.data ?? [],
			providesTags: ['inventory'],
		}),
		getWarehouseTransfer: builder.query<WarehouseTransferAction, string>({
			query: referenceId => ({
				url: `inventory/warehouse-transfers/${referenceId}`,
			}),
			providesTags: ['inventory'],
		}),
		postWarehouseTransfer: builder.mutation<
			{
				referenceId: string
				fromWarehouseId: string
				toWarehouseId: string
				items: Array<{ productId: string; quantity: number }>
			},
			{
				toWarehouseId: string
				fromWarehouseId?: string
				items: Array<{ productId: string; quantity: number }>
			}
		>({
			query: body => ({
				url: 'inventory/warehouse-transfer',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['products', 'product', 'inventory'],
		}),
		patchWarehouseTransfer: builder.mutation<
			{
				referenceId: string
				fromWarehouseId: string
				toWarehouseId: string
				items: Array<{ productId: string; quantity: number }>
			},
			{
				referenceId: string
				toWarehouseId: string
				items: Array<{ productId: string; quantity: number }>
			}
		>({
			query: ({ referenceId, ...body }) => ({
				url: `inventory/warehouse-transfers/${referenceId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['products', 'product', 'inventory'],
		}),
		deleteWarehouseTransfer: builder.mutation<void, string>({
			query: referenceId => ({
				url: `inventory/warehouse-transfers/${referenceId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['products', 'product', 'inventory'],
		}),
		getProductNotifications: builder.query<
			ProductNotificationsResponse,
			{ includeRead?: boolean } | void
		>({
			query: arg => ({
				url: 'products/notifications',
				...(arg?.includeRead ? { params: { includeRead: '1' } } : {}),
			}),
			providesTags: ['notifications'],
			async onQueryStarted(arg, { dispatch, queryFulfilled, getState }) {
				// Dashboard includeRead cache must keep marked-as-read digests.
				if (arg?.includeRead) return

				try {
					const { data } = await queryFulfilled
					const tenantId = (getState() as RootState).user?.user?.tenantId
					if (!tenantId) return
					dispatch(
						storeApi.util.updateQueryData(
							'getProductNotifications',
							undefined,
							draft => {
								draft.items = draft.items.filter(
									item =>
										!dismissedNotificationKeys.has(
											notificationKey(tenantId, item),
										),
								)
							},
						),
					)
					forgetAcknowledgedNotificationReads(tenantId, data.items)
					const current = storeApi.endpoints.getProductNotifications.select()(
						getState() as RootState,
					).data ?? { items: [] }
					await persistProductNotificationsCache(getState, current)
				} catch {
					// offline cache is best-effort
				}
			},
		}),
		markProductNotificationsRead: builder.mutation<
			void,
			MarkProductNotificationsReadBody
		>({
			query: body => ({
				url: 'products/notifications/read',
				method: 'POST',
				body,
			}),
			async onQueryStarted(body, { dispatch, queryFulfilled, getState }) {
				const previousItems =
					storeApi.endpoints.getProductNotifications.select()(
						getState() as RootState,
					).data?.items ?? []
				const nextItems = nextNotificationItems(previousItems, body)
				const patchResult = dispatch(
					storeApi.util.updateQueryData(
						'getProductNotifications',
						undefined,
						draft => {
							draft.items = nextItems
						},
					),
				)

				try {
					await queryFulfilled
					const tenantId = (getState() as RootState).user?.user?.tenantId
					if (tenantId) {
						rememberDismissedNotifications(tenantId, previousItems, nextItems)
					}
					dispatch(
						storeApi.util.updateQueryData(
							'getProductNotifications',
							undefined,
							draft => {
								draft.items = nextItems
							},
						),
					)
					try {
						await persistProductNotificationsCache(getState, {
							items: nextItems,
						})
					} catch {
						// offline cache is best-effort
					}
				} catch {
					patchResult.undo()
				}
			},
		}),
		getProductNotificationDigest: builder.query<
			ProductNotificationDigestResponse,
			ProductDigestType
		>({
			query: type => ({
				url: 'products/notifications/digest',
				params: { type },
			}),
			providesTags: ['notifications', 'product'],
			async onQueryStarted(type, { queryFulfilled, getState }) {
				try {
					const { data } = await queryFulfilled
					const tenantId = (getState() as RootState).user?.user?.tenantId
					if (!tenantId) return
					const { setSyncMeta, SYNC_META_KEYS } = await import('../offline/db')
					await setSyncMeta(
						`${SYNC_META_KEYS.productNotificationDigest}:${tenantId}:${type}`,
						JSON.stringify(data),
					)
				} catch {
					// offline cache is best-effort
				}
			},
		}),
		// Backup: online only (no offline handler), owner only on the server.
		getBackupSettings: builder.query<BackupSettings, void>({
			query: () => ({ url: 'backup' }),
			providesTags: ['backup'],
		}),
		updateBackupSettings: builder.mutation<
			BackupSettings,
			{ enabled?: boolean; provider?: string }
		>({
			query: body => ({ url: 'backup', method: 'PATCH', body }),
			invalidatesTags: ['backup'],
		}),
		getBackupHistory: builder.query<BackupRecord[], void>({
			query: () => ({ url: 'backup/history' }),
			providesTags: ['backup'],
		}),
		runBackup: builder.mutation<BackupRecord, void>({
			query: () => ({ url: 'backup/run', method: 'POST' }),
			invalidatesTags: ['backup'],
		}),
		connectBackupProvider: builder.mutation<{ url: string }, string>({
			query: provider => ({
				url: `backup/connections/${encodeURIComponent(provider)}`,
				method: 'POST',
			}),
		}),
		disconnectBackupProvider: builder.mutation<BackupSettings, string>({
			query: provider => ({
				url: `backup/connections/${encodeURIComponent(provider)}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['backup'],
		}),
		restoreBackup: builder.mutation<{ status: string }, string>({
			query: backupId => ({
				url: `backup/${encodeURIComponent(backupId)}/restore`,
				method: 'POST',
			}),
			invalidatesTags: ['backup'],
		}),
		// Stock count: online only (excluded in isOfflineCapableEndpoint).
		// warehouseId only keys the cache (the scope header picks the warehouse): another warehouse never reuses this page
		getProductMovements: builder.query<
			ProductMovementsPage,
			{ productId: string; page: number; warehouseKey: string }
		>({
			query: ({ productId, page }) => ({
				url: `products/${encodeURIComponent(productId)}/movements`,
				params: { page },
			}),
			providesTags: ['product'],
		}),
		getStockCount: builder.query<
			StockCountResponse,
			{ page: number; warehouseId: string | null }
		>({
			query: ({ page }) => ({ url: 'stock-count', params: { page } }),
			providesTags: ['stock-count'],
		}),
		getStockCountUnscanned: builder.query<
			{ products: StockCountUnscannedProduct[]; fingerprint: string },
			string
		>({
			query: countId => ({
				url: `stock-count/${encodeURIComponent(countId)}/unscanned`,
			}),
			providesTags: ['stock-count'],
		}),
		startStockCount: builder.mutation<StockCountSummary, void>({
			query: () => ({ url: 'stock-count', method: 'POST' }),
			invalidatesTags: ['stock-count'],
		}),
		getStockCountProduct: builder.query<
			StockCountProductLookup,
			StockCountLineArgs
		>({
			query: args => ({ url: stockCountLineUrl(args) }),
		}),
		saveStockCountLine: builder.mutation<
			StockCountLine,
			StockCountLineArgs & { countedQuantity: number; expectedQuantity: number }
		>({
			query: ({ countedQuantity, expectedQuantity, ...args }) => ({
				url: stockCountLineUrl(args),
				method: 'PUT',
				body: { countedQuantity, expectedQuantity },
			}),
			invalidatesTags: ['stock-count'],
		}),
		removeStockCountLine: builder.mutation<
			{ removed: true },
			StockCountLineArgs
		>({
			query: args => ({ url: stockCountLineUrl(args), method: 'DELETE' }),
			invalidatesTags: ['stock-count'],
		}),
		closeStockCount: builder.mutation<
			StockCountSummary,
			/** unscannedFingerprint = from the "will be set to 0" list the user saw; needed to apply */
			{ countId: string; apply: boolean; unscannedFingerprint?: string }
		>({
			query: ({ countId, apply, unscannedFingerprint }) => ({
				url: `stock-count/${encodeURIComponent(countId)}/close`,
				method: 'POST',
				body: { apply, unscannedFingerprint },
			}),
			// Applying changes stock, so product and inventory views refetch too.
			invalidatesTags: ['stock-count', 'products', 'product', 'inventory'],
		}),
		exportStockCountExcel: builder.mutation<
			Blob,
			{ countId: string; lang: string }
		>({
			query: ({ countId, lang }) => ({
				url: `stock-count/${encodeURIComponent(countId)}/excel`,
				params: { lang },
				responseHandler: response =>
					response.ok ? response.blob() : response.json(),
			}),
		}),
		getNewsroomTopics: builder.query<NewsroomTopic[], void>({
			query: () => ({
				url: 'newsroom/topics',
			}),
			transformResponse: (response: { data: NewsroomTopic[] }) => response.data,
			providesTags: ['newsroom-topics'],
		}),
		createNewsroomTopic: builder.mutation<NewsroomTopic, { name: string }>({
			query: body => ({
				url: 'newsroom/topics',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['newsroom-topics'],
		}),
		updateNewsroomTopic: builder.mutation<
			NewsroomTopic,
			{ topicId: string; name: string }
		>({
			query: ({ topicId, name }) => ({
				url: `newsroom/topics/${topicId}`,
				method: 'PATCH',
				body: { name },
			}),
			invalidatesTags: ['newsroom-topics'],
		}),
		deleteNewsroomTopic: builder.mutation<void, string>({
			query: topicId => ({
				url: `newsroom/topics/${topicId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['newsroom-topics'],
		}),
		getNewsroomReleaseNotes: builder.query<
			NewsroomReleaseNoteListItem[],
			NewsroomReleaseNoteFilters
		>({
			query: filters => ({
				url: 'newsroom/release-notes',
				params: filters,
			}),
			transformResponse: (response: { data: NewsroomReleaseNoteListItem[] }) =>
				response.data,
			providesTags: ['newsroom-release-notes'],
		}),
		getNewsroomReleaseNote: builder.query<NewsroomReleaseNote, string>({
			query: releaseNoteId => ({
				url: `newsroom/release-notes/${releaseNoteId}`,
			}),
			providesTags: ['newsroom-release-notes'],
		}),
		createNewsroomReleaseNote: builder.mutation<
			NewsroomReleaseNote,
			NewsroomReleaseNoteWrite
		>({
			query: body => ({
				url: 'newsroom/release-notes',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['newsroom-release-notes'],
		}),
		updateNewsroomReleaseNote: builder.mutation<
			NewsroomReleaseNote,
			{ releaseNoteId: string; body: NewsroomReleaseNoteWrite }
		>({
			query: ({ releaseNoteId, body }) => ({
				url: `newsroom/release-notes/${releaseNoteId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['newsroom-release-notes'],
		}),
		publishNewsroomReleaseNote: builder.mutation<NewsroomReleaseNote, string>({
			query: releaseNoteId => ({
				url: `newsroom/release-notes/${releaseNoteId}/publish`,
				method: 'POST',
			}),
			invalidatesTags: ['newsroom-release-notes'],
		}),
		unpublishNewsroomReleaseNote: builder.mutation<NewsroomReleaseNote, string>(
			{
				query: releaseNoteId => ({
					url: `newsroom/release-notes/${releaseNoteId}/unpublish`,
					method: 'POST',
				}),
				invalidatesTags: ['newsroom-release-notes'],
			},
		),
		duplicateNewsroomReleaseNote: builder.mutation<NewsroomReleaseNote, string>(
			{
				query: releaseNoteId => ({
					url: `newsroom/release-notes/${releaseNoteId}/duplicate`,
					method: 'POST',
				}),
				invalidatesTags: ['newsroom-release-notes'],
			},
		),
		deleteNewsroomReleaseNote: builder.mutation<void, string>({
			query: releaseNoteId => ({
				url: `newsroom/release-notes/${releaseNoteId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['newsroom-release-notes'],
		}),
		getNewsroomFeed: builder.query<NewsroomFeedItem[], NewsroomFeedFilters>({
			query: filters => ({
				url: 'newsroom/feed',
				params: filters,
			}),
			transformResponse: (response: { data: NewsroomFeedItem[] }) =>
				response.data,
			providesTags: ['newsroom-feed'],
		}),
		getNewsroomFeedItem: builder.query<NewsroomFeedDetail, string>({
			query: releaseNoteId => ({
				url: `newsroom/feed/${releaseNoteId}`,
			}),
			providesTags: ['newsroom-feed'],
		}),
		pinNewsroomItem: builder.mutation<{ pinned: boolean }, string>({
			query: releaseNoteId => ({
				url: `newsroom/feed/${releaseNoteId}/pin`,
				method: 'POST',
			}),
			invalidatesTags: ['newsroom-feed'],
		}),
		unpinNewsroomItem: builder.mutation<{ pinned: boolean }, string>({
			query: releaseNoteId => ({
				url: `newsroom/feed/${releaseNoteId}/unpin`,
				method: 'POST',
			}),
			invalidatesTags: ['newsroom-feed'],
		}),
		getNewsroomUnreadCount: builder.query<{ count: number }, void>({
			query: () => ({
				url: 'newsroom/unread-count',
			}),
			providesTags: ['newsroom-unread'],
		}),
		visitNewsroom: builder.mutation<{ lastVisitedAt: string }, void>({
			query: () => ({
				url: 'newsroom/visit',
				method: 'POST',
			}),
			invalidatesTags: ['newsroom-unread'],
		}),
		getNewsroomAdvertisements: builder.query<
			NewsroomAdvertisementListItem[],
			void
		>({
			query: () => ({ url: 'newsroom/advertisements' }),
			transformResponse: (response: {
				data: NewsroomAdvertisementListItem[]
			}) => response.data,
			providesTags: ['newsroom-advertisements'],
		}),
		getNewsroomAdvertisement: builder.query<NewsroomAdvertisement, string>({
			query: advertisementId => ({
				url: `newsroom/advertisements/${advertisementId}`,
			}),
			providesTags: ['newsroom-advertisements'],
		}),
		createNewsroomAdvertisement: builder.mutation<
			NewsroomAdvertisement,
			NewsroomAdvertisementWrite
		>({
			query: body => ({
				url: 'newsroom/advertisements',
				method: 'POST',
				body,
			}),
			invalidatesTags: ['newsroom-advertisements'],
		}),
		updateNewsroomAdvertisement: builder.mutation<
			NewsroomAdvertisement,
			{ advertisementId: string; body: NewsroomAdvertisementWrite }
		>({
			query: ({ advertisementId, body }) => ({
				url: `newsroom/advertisements/${advertisementId}`,
				method: 'PATCH',
				body,
			}),
			invalidatesTags: ['newsroom-advertisements'],
		}),
		runNewsroomAdvertisementAction: builder.mutation<
			NewsroomAdvertisement,
			{ advertisementId: string; action: 'send' | 'stop' | 'show-again' }
		>({
			query: ({ advertisementId, action }) => ({
				url: `newsroom/advertisements/${advertisementId}/${action}`,
				method: 'POST',
			}),
			invalidatesTags: ['newsroom-advertisements'],
		}),
		deleteNewsroomAdvertisement: builder.mutation<void, string>({
			query: advertisementId => ({
				url: `newsroom/advertisements/${advertisementId}`,
				method: 'DELETE',
			}),
			invalidatesTags: ['newsroom-advertisements'],
		}),
		getCurrentNewsroomAdvertisement: builder.query<
			{ advertisement: NewsroomAdvertisement | null },
			void
		>({
			query: () => ({ url: 'newsroom/advertisements/current' }),
		}),
		confirmNewsroomAdvertisementSeen: builder.mutation<
			{ acknowledged: boolean },
			string
		>({
			query: advertisementId => ({
				url: `newsroom/advertisements/${advertisementId}/seen`,
				method: 'POST',
			}),
		}),
		editInventory: builder.mutation<void, EditInventoryQueryArgument>({
			query: ({ id, body }: EditInventoryQueryArgument) => ({
				url: `inventory/by-product/${id}`,
				method: 'PATCH',
				body,
			}),
			async onQueryStarted(
				{ id, body },
				{ dispatch, queryFulfilled, getState },
			) {
				await runOptimistic(
					applyOptimisticInventoryPatch(dispatch, getState, id, body),
					queryFulfilled,
				)
			},
		}),
	}
}

export const storeApi = storePlatformApi.injectEndpoints({
	endpoints: builder => getQuery(builder),
	overrideExisting: true,
})

export const {
	useGetProductsQuery,
	useLazyGetProductsQuery,
	useGetProductCatalogQuery,
	usePrefetch,
	useGetFilterValuesQuery,
	useGetSuppliersQuery,
	useGetSupplierNamesQuery,
	useGetSingleSupplierQuery,
	useGetCustomersQuery,
	useGetCustomerNamesQuery,
	useGetDashboardCustomerCountsQuery,
	useGetDashboardPartyBalancesQuery,
	useGetProjectsQuery,
	useCreateProjectMutation,
	useDeleteProjectMutation,
	useBulkDeleteProjectsMutation,
	useGetSingleProjectQuery,
	useUpdateProjectMutation,
	useRenameCustomerMutation,
	useRenameSupplierMutation,
	useRenamePartnerMutation,
	useRenameClassificationMutation,
	useUpdateClassificationDescriptionMutation,
	useRenameProjectMutation,
	useGetCategoriesQuery,
	useGetClassificationCountsQuery,
	useCreateCategoryMutation,
	useDeleteClassificationMutation,
	useBulkDeleteClassificationsMutation,
	useCreateBrandMutation,
	useCreateShelfMutation,
	useCreateWarehouseMutation,
	useGetBrandsQuery,
	useGetSingleBrandQuery,
	useGetShelvesQuery,
	useGetSingleShelfQuery,
	useGetWarehousesQuery,
	useGetSingleWarehouseQuery,
	useGetSingleCustomerQuery,
	useGetPartnersQuery,
	useGetPartnerNamesQuery,
	useGetSinglePartnerQuery,
	useGetCashAccountBalancesQuery,
	useGetCashAccountLedgerQuery,
	usePostCashTransferMutation,
	usePostCashExchangeMutation,
	useGetUnitsQuery,
	useLazyGetUnitsQuery,
	useGetSingleProductQuery,
	useEditProductMutation,
	useGenerateProductBarcodeMutation,
	useDeleteProductMutation,
	usePostProductMutation,
	useCreateSupplierMutation,
	useUpdateSupplierOpeningBalanceMutation,
	useDeleteSupplierMutation,
	useBulkDeleteSuppliersMutation,
	useCreateCustomerMutation,
	useUpdateCustomerOpeningBalanceMutation,
	useDeleteCustomerMutation,
	useBulkDeleteCustomersMutation,
	useGetEmployeesQuery,
	useGetEmployeeQuery,
	useCreateEmployeeMutation,
	useUpdateEmployeeMutation,
	useAddEmployeeSalaryMutation,
	useGetEmployeeAttendanceQuery,
	useGetTeamAttendanceQuery,
	useMarkAllEmployeesPresentMutation,
	useSaveEmployeeAttendanceDayMutation,
	useDeleteEmployeeAttendanceDayMutation,
	useCreatePartnerMutation,
	useDeletePartnerMutation,
	useBulkDeletePartnersMutation,
	useCreateUnitMutation,
	useLoginMutation,
	useLogoutCurrentMutation,
	useLogoutAllMutation,
	useGetTenantUsersQuery,
	useInviteTenantUserMutation,
	useUpdateTenantUserMutation,
	useDeleteTenantUserMutation,
	useAddTenantMutation,
	useGetTenantsQuery,
	useGetNewsroomTopicsQuery,
	useGetBackupSettingsQuery,
	useUpdateBackupSettingsMutation,
	useGetBackupHistoryQuery,
	useRunBackupMutation,
	useConnectBackupProviderMutation,
	useDisconnectBackupProviderMutation,
	useRestoreBackupMutation,
	useGetStockCountQuery,
	useGetProductMovementsQuery,
	useGetStockCountUnscannedQuery,
	useStartStockCountMutation,
	useLazyGetStockCountProductQuery,
	useSaveStockCountLineMutation,
	useRemoveStockCountLineMutation,
	useCloseStockCountMutation,
	useExportStockCountExcelMutation,
	useCreateNewsroomTopicMutation,
	useUpdateNewsroomTopicMutation,
	useDeleteNewsroomTopicMutation,
	useGetNewsroomReleaseNotesQuery,
	useGetNewsroomReleaseNoteQuery,
	useCreateNewsroomReleaseNoteMutation,
	useUpdateNewsroomReleaseNoteMutation,
	usePublishNewsroomReleaseNoteMutation,
	useUnpublishNewsroomReleaseNoteMutation,
	useDuplicateNewsroomReleaseNoteMutation,
	useDeleteNewsroomReleaseNoteMutation,
	useGetNewsroomFeedQuery,
	useGetNewsroomFeedItemQuery,
	usePinNewsroomItemMutation,
	useUnpinNewsroomItemMutation,
	useGetNewsroomUnreadCountQuery,
	useVisitNewsroomMutation,
	useGetNewsroomAdvertisementsQuery,
	useLazyGetNewsroomAdvertisementQuery,
	useCreateNewsroomAdvertisementMutation,
	useUpdateNewsroomAdvertisementMutation,
	useRunNewsroomAdvertisementActionMutation,
	useDeleteNewsroomAdvertisementMutation,
	useGetCurrentNewsroomAdvertisementQuery,
	useConfirmNewsroomAdvertisementSeenMutation,
	useGetUserQuery,
	useGetUserFrontendResourcesQuery,
	useGetRoleSeeCatalogQuery,
	useGetRoleSeeQuery,
	usePutRoleSeeMutation,
	useUpdateTenantMutation,
	useDeleteTenantMutation,
	useGetDemoTenantsQuery,
	useCreateDemoTenantMutation,
	useDeleteDemoTenantMutation,
	useGetSubscriptionQuery,
	useGetSubscriptionPaymentInfoQuery,
	useCreateRenewalRequestMutation,
	useGetRenewalRequestsQuery,
	useApproveRenewalRequestMutation,
	useRejectRenewalRequestMutation,
	useGetSubscriptionPaymentSettingsQuery,
	useUpdateSubscriptionPaymentSettingsMutation,
	useChangePasswordMutation,
	useGetUserSettingsQuery,
	useLazyGetUserSettingsQuery,
	useUpdateUserSettingsMutation,
	useGetCurrencySettingsQuery,
	useLazyGetCurrencySettingsQuery,
	useUpdateCurrencySettingsMutation,
	useGetInvoiceSettingsQuery,
	useLazyGetInvoiceSettingsQuery,
	useUpdateInvoiceSettingsMutation,
	useGetLabelTemplatesQuery,
	useCreateLabelTemplateMutation,
	useUpdateLabelTemplateMutation,
	useDeleteLabelTemplateMutation,
	useDuplicateLabelTemplateMutation,
	useSetDefaultLabelTemplateMutation,
	useGetDailyActionsQuery,
	usePostDailyActionMutation,
	useUpdateDailyActionMutation,
	useDeleteDailyActionMutation,
	useGetExpensesQuery,
	useGetSingleExpenseQuery,
	useCreateExpenseMutation,
	useUpdateExpenseMutation,
	useDeleteExpenseMutation,
	useGetSellingInvoicesQuery,
	useGetSellingInvoiceQuery,
	useLazyGetSellingInvoiceQuery,
	usePostSellingInvoiceMutation,
	useUpdateSellingInvoiceMutation,
	useDeleteSellingInvoiceMutation,
	useGetBuyingInvoicesQuery,
	useGetBuyingInvoiceQuery,
	useLazyGetBuyingInvoiceQuery,
	usePostBuyingInvoiceMutation,
	useUpdateBuyingInvoiceMutation,
	useDeleteBuyingInvoiceMutation,
	useExtractBuyingInvoiceMutation,
	useGetInvoiceAiUsageQuery,
	usePostReportChatMutation,
	useGetReportWatchQuery,
	useConfirmBuyingInvoiceMatchMutation,
	useGetProductImportStatusQuery,
	useSkipProductImportMutation,
	useParseProductImportMutation,
	usePrepareProductImportMasterDataMutation,
	useConfirmProductImportMasterDataMutation,
	usePreviewProductImportMutation,
	useCommitProductImportMutation,
	useBulkDeleteProductsMutation,
	useBulkEditProductsMutation,
	useGetInventoryQuery,
	useGetInventoryByProductQuery,
	useGetWarehouseTransfersQuery,
	useGetWarehouseTransferQuery,
	useLazyGetWarehouseTransferQuery,
	usePostWarehouseTransferMutation,
	usePatchWarehouseTransferMutation,
	useDeleteWarehouseTransferMutation,
	useEditInventoryMutation,
	useGetProductNotificationsQuery,
	useMarkProductNotificationsReadMutation,
	useGetProductNotificationDigestQuery,
} = storeApi
