import { AuthorizedUser } from './authorization'
import { TenantRole, UserRole } from '../tenant'
import { CustomerDailyAction, ProductDailyAction } from './api'
import {
	InvoicePaymentStatus,
	InvoicePaymentType,
	InvoiceStatus,
} from '../globalEnums'

interface RequestContext {
	authorization?: string
	cookie?: string
	userId?: string
	tenantId?: string
	tenantName?: string
	role?: UserRole
	user?: AuthorizedUser
	allowedFields: string[]
	see?: string[]
	/** Working warehouse scope from `x-warehouse-scope` (ACL ∩ selection). `null` = unrestricted. */
	warehouseScope?: string[] | null
}

interface HttpError {
	httpStatus: number
	message: string
	errorCode: import('../errorCodes').ErrorCodes
	hint?: string
	fields?: Record<string, string>
}
interface RequestError {
	message: string
	errorCode: string
	hint?: string
	fields?: Record<string, string>
}

type PartnerRequestBody = {
	partnerId: string
	name: string
	internalCode?: string
}
type SupplierRequestBody = {
	supplierId: string
	name: string
	internalCode?: string
}

type CustomerRequestBody = {
	customerId: string
	name: string
	internalCode?: string
	relatedActions?: CustomerDailyAction[]
	createdAt?: string
	updatedAt?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
}
type ExpenseRequestBody = {
	expenseId: string
	name: string
	internalCode?: string
}
type CurrencyRequestBody = {
	currencyId: string
	name: string
	internalCode?: string
}

type UnitRequestBody = {
	unitId: string
	name: string
	internalCode?: string
}

export type ProductRequestBody = {
	productId: string
	internalCode?: string
	productFactoryCode?: string
	name: string
	latinName?: string
	barcode: string
	additionalBarcodes?: string[]
	categoryId?: string
	categoryName?: string
	brandId?: string
	brandName?: string
	supplierId?: string
	supplierName?: string
	images?: string[]
	unitId?: string
	unitName?: string
	taxRate?: string
	price: {
		purchasePrice?: number
		retailPrice: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	attributes?: {
		color?: string
		size?: string
		weight?: string
		length?: string
		width?: string
		height?: string
		flavor?: string
		expiryDate?: string
	}
	status: 'active' | 'inactive'
	description?: string
	quantity?: number
	minQuantity?: number
	warehouseId?: string
	shelfId?: string
	inventory?: InventoryDocument
	warehouseName?: string
	shelfName?: string
	lowStockWarehouses?: Array<{
		warehouseId: string
		warehouseName: string
		quantity: number
		minQuantity: number
	}>
	relatedActions?: ProductDailyAction[]
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

export type ProductCatalogItem = {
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

export type ProductCatalogResponse = {
	products: ProductCatalogItem[]
	totalCount: number
}

export type ProjectRequestBody = {
	projectId: string
	name: string
	internalCode?: string
	contractCost?: number
}
export type InvoiceRequestBody = {
	invoiceId?: string
	clientMutationId?: string
	invoiceNumber?: string
	projectId?: string
	customerId?: string
	customerName?: string
	salesPerson?: string
	paymentType?: `${InvoicePaymentType}`
	items?: Array<{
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
	}>
	status?: `${InvoiceStatus}`
	paymentStatus?: `${InvoicePaymentStatus}`
	invoiceCurrencyId?: string
	cashAccountType?: string
	tenders?: Array<{
		currencyId: string
		tenderedAmount: number
	}>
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
	printAfterPayment?: boolean
	warehouseId: string
	issuedAt?: Date | string
	invoiceDiscount?: number
	invoiceDiscountIsPercent?: boolean
}

export type SellingInvoicesQueryParams = {
	searchText?: string
	status?: string
	issuedDate?: string
	/** List range (business days, inclusive); issuedDate wins when both are sent. */
	issuedDateFrom?: string
	issuedDateTo?: string
	/** Summary / chart range only (summaryOnly). */
	dateFrom?: string
	dateTo?: string
	customerId?: string
	/** Scopes best-seller / top-profit product lists to this product.supplierId. */
	supplierId?: string
	/** Dashboard reads `summary` only. Omit the invoice rows from the response. */
	summaryOnly?: boolean
	/** Dashboard charts: add `summary.charts` (per day, month, category). */
	includeCharts?: boolean
}

export type CustomerInvoiceSummary = {
	totalInvoiced: number
	totalPaid: number
	totalReceivable: number
	paidCount: number
	unpaidCount: number
}

export type SellingInvoicesSummaryProduct = {
	productId: string
	productName: string
	quantity?: number
	profit?: number
}

export type SellingInvoicesSummary = {
	todaySales: number
	paidInvoices: number
	creditInvoices: number
	totalReceivable: number
	averageOrder: number
	totalProfit: number
	profitReliable?: boolean
	bestSeller: SellingInvoicesSummaryProduct | null
	bestSellers: SellingInvoicesSummaryProduct[]
	topProfitProduct: SellingInvoicesSummaryProduct | null
	topProfitProducts: SellingInvoicesSummaryProduct[]
	charts?: SellingInvoicesCharts
}

export type SalesProfitChartBucket = {
	/** Business day `YYYY-MM-DD` or month `YYYY-MM`. Only buckets with sales. */
	bucket: string
	sales: number
	profit: number
	profitReliable: boolean
}

export type SellingInvoicesCharts = {
	days: SalesProfitChartBucket[]
	months: SalesProfitChartBucket[]
	/** Net sales per product category; `categoryId: null` = no or deleted category. */
	categories: Array<{
		categoryId: string | null
		categoryName: string
		sales: number
	}>
}

/** Dashboard overview cards. `null` = this role may not see that number. */
export type DashboardCustomerCounts = {
	registeredCustomers: number | null
	/** Customers created on the business days `dateFrom`…`dateTo`. */
	newCustomers: number | null
}

export type DashboardPartyBalances = {
	owedToUs: number | null
	weOwe: number | null
}

export type SellingInvoicesListResponse = {
	invoices: Array<Record<string, unknown>>
	summary?: SellingInvoicesSummary
	customerSummary?: CustomerInvoiceSummary
	nextInvoiceNumber: number
	totalCount: number
}

export type BuyingInvoiceRequestBody = {
	buyingInvoiceId?: string
	clientMutationId?: string
	invoiceNumber?: string
	supplierId?: string
	supplierName?: string
	supplierInvoiceNumber?: string
	sourceSupplierName?: string
	paymentType?: `${InvoicePaymentType}`
	items?: Array<{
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
	status?: `${InvoiceStatus}`
	paymentStatus?: `${InvoicePaymentStatus}`
	invoiceCurrencyId?: string
	cashAccountType?: string
	tenders?: Array<{
		currencyId: string
		tenderedAmount: number
	}>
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
	issuedAt?: Date | string
	invoiceDiscount?: number
	invoiceDiscountIsPercent?: boolean
}

export type BuyingInvoicesQueryParams = {
	searchText?: string
	status?: string
	issuedDate?: string
	/** List range (business days, inclusive); issuedDate wins when both are sent. */
	issuedDateFrom?: string
	issuedDateTo?: string
	supplierId?: string
}

export type SupplierInvoiceSummary = {
	totalInvoiced: number
	totalPaid: number
	totalPayable: number
	paidCount: number
	unpaidCount: number
}

export type BuyingInvoicesSummary = {
	todayPurchases: number
	paidInvoices: number
	creditInvoices: number
	totalPayable: number
	averageOrder: number
}

export type BuyingInvoicesListResponse = {
	invoices: Array<Record<string, unknown>>
	summary: BuyingInvoicesSummary
	supplierSummary?: SupplierInvoiceSummary
	nextInvoiceNumber: number
	totalCount: number
}

export type SyncPushEntry = {
	clientMutationId: string
	entity: string
	operation: string
	url: string
	method: string
	payload: Record<string, unknown>
}

export type SyncPushRequestBody = {
	entries: SyncPushEntry[]
	retryClientMutationIds?: string[]
}

export type SyncPushResult = {
	clientMutationId: string
	success: boolean
	error?: string
	data?: Record<string, unknown>
}

export type SyncPushResponse = {
	results: SyncPushResult[]
	serverTime: string
}

export type SyncBootstrapResponse = {
	products: Array<Record<string, unknown>>
	inventory: Array<Record<string, unknown>>
	customers: Array<Record<string, unknown>>
	suppliers: Array<Record<string, unknown>>
	partners: Array<Record<string, unknown>>
	categories: Array<Record<string, unknown>>
	brands: Array<Record<string, unknown>>
	shelves: Array<Record<string, unknown>>
	warehouses: Array<Record<string, unknown>>
	currencies: Array<Record<string, unknown>>
	units: Array<Record<string, unknown>>
	expenses: Array<Record<string, unknown>>
	dailyActions: Array<Record<string, unknown>>
	invoices: Array<Record<string, unknown>>
	buyingInvoices?: Array<Record<string, unknown>>
	currencySettings?: Record<string, unknown>
	invoiceSettings?: Record<string, unknown>
	userSettings?: Record<string, unknown>
	frontendResources?: Array<{
		path: string
		access: boolean
		allowedActions: string[]
	}>
	nextInvoiceNumber: number
	invoiceNumberBlockEnd: number
	nextBuyingInvoiceNumber?: number
	buyingInvoiceNumberBlockEnd?: number
	serverTime: string
	offlineRetentionDays?: number
	warehouseScopeKey?: string
}

export type CategoryRequestBody = {
	categoryId: string
	name: string
	description?: string
	parentCategoryId?: string
}
export type BrandRequestBody = {
	brandId?: string
	name: string
	description?: string
}
export type ShelfRequestBody = {
	shelfId: string
	name: string
	description?: string
}
export type WarehouseRequestBody = {
	warehouseId?: string
	name: string
	code?: string
	address?: string
	status?: 'active' | 'inactive'
	description?: string
}
export type InventoryRequestBody = {
	productId: string
	warehouseId?: string
	shelfId?: string
	quantity?: number
	minQuantity?: number
	availableQuantity?: number
}
export type ReportRequestBody = {
	name: string
	type: 'sales' | 'inventory' | 'finance' | 'operations'
	periodStart: Date
	periodEnd: Date
	data: Record<string, unknown>
}
export type InviteTenantUserRequestBody = {
	firstName: string
	lastName: string
	email: string
	role: TenantRole
	// isInternal?: boolean
}
export type UpdateTenantUserRequestBody = {
	firstName?: string
	lastName?: string
	role?: TenantRole
	warehouseIds?: string[]
	// isInternal?: boolean
}
export type AddTenantRequestBody = {
	tenantName: string
	tenantDomain: string
	ownerFirstName: string
	ownerLastName: string
	ownerEmail: string
	ownerPassword: string
}
export type UpdateTenantRequestBody = {
	tenantName?: string
	status?: 'active' | 'inactive'
	accessiblePages?: string[]
	offlineEnabled?: boolean
	invoiceAiMonthlyLimit?: number
	backupRetentionCount?: number
}
export type CreateProductResponse = {
	_id: string
	productId?: string
}
export type CreateSupplierResponse = {
	_id: string
	supplierId?: string
}
export type CreatePartnerResponse = {
	_id: string
	partnerId?: string
}
export type CreateCustomerResponse = {
	_id: string
	customerId?: string
}
export type CreateExpenseResponse = {
	_id: string
	expenseId?: string
}
export type CreateCurrencyResponse = {
	_id: string
	currencyId?: string
}
export type CreateUnitResponse = {
	_id: string
	unitId?: string
}
export type CreateBrandResponse = {
	_id: string
}
export type CreateShelfResponse = {
	_id: string
}
export type CreateWarehouseResponse = {
	_id: string
	warehouseId?: string
}
export type CategoryAPI = {
	categoryId: string
	name: string
	description?: string
	parentCategoryId?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	isDeletable?: boolean
	deleteBlockReason?: string | null
}
export type CategoriesResponse = {
	data: CategoryAPI[]
	totalCount: number
}
export type InviteTenantUserResponse = {
	_id: string
	email: string
	tenantId: string
	role: TenantRole
	temporaryPassword: string
}
export type TenantUserSummary = {
	_id: string
	userId: string
	displayName: string
	email: string
	role: UserRole
	firstName: string
	lastName: string
	warehouseIds: string[]
}
export type AddTenantResponse = {
	tenantId: string
	tenantName: string
	tenantDomain: string
	ownerUserId: string
}
export type CreateDemoTenantRequestBody = {
	name: string
	shopCode: string
	password: string
	shopType: string
	/** `YYYY-MM-DD`, a business day after today; omitted = today + DEMO_TRIAL_DAYS. */
	endsOn?: string
}
export type DemoTenantSummary = {
	tenantId: string
	name: string
	email: string
	shopType: string
	endsOn: string
	/** Business days until `endsOn`; 0 or less = writes are blocked. */
	remainingDays: number
}
/** No password: the superadmin typed it and keeps it from the form. */
export type CreateDemoTenantResponse = {
	tenantId: string
	name: string
	email: string
	shopType: string
	endsOn: string
}
export type TenantSummary = {
	tenantId: string
	name: string
	domain: string
	status: 'active' | 'inactive'
	accessiblePages: string[]
	offlineEnabled: boolean
	invoiceAiMonthlyLimit: number | null
	backupRetentionCount: number
	subscription: {
		startDate: string
		renewalDate: string
		lastRenewalDate: string | null
		status: 'active' | 'expired'
		renewalEnabled: boolean
		remainingDays: number
		warning: boolean
		urgent: boolean
		expired: boolean
	} | null
	createdAt: Date
	updatedAt: Date
	permissions: {
		canChangeTenantSettings: boolean
		canUpdate: boolean
		canDelete: boolean
		canToggleStatus: boolean
		reason?: string
	}
}
export type InvoiceAiUsageResponse = {
	available: number
	monthlyLimit: number
	nextPeriodStartsAt: string
}
interface CustomerDocument {
	tenantId: string
	_id?: string
	customerId: string
	name: string
	internalCode?: string
	createdBy: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	openingBalances?: OpeningBalanceLine[]
	createdAt: Date
	updatedAt: Date
}

type OpeningBalanceLine = {
	currencyId: string
	currencyCode: string
	amount: number
	direction: 'owed_to_us' | 'we_owe'
}

interface CurrencyDocument {
	tenantId: string
	_id?: string
	currencyId: string
	name: string
	internalCode?: string
	createdBy: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt: Date
	updatedAt: Date
}

interface ExpenseDocument {
	tenantId: string
	_id?: string
	expenseId: string
	name: string
	internalCode?: string
	createdBy: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt: Date
	updatedAt: Date
}

interface UnitDocument {
	unitId: string
	name: string
	internalCode?: string
}

interface PartnerDocument {
	tenantId: string
	_id?: string
	name: string
	partnerId: string
	internalCode?: string
	createdBy: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt: Date
	updatedAt: Date
}
interface SupplierDocument {
	tenantId: string
	_id?: string
	name: string
	supplierId: string
	internalCode?: string
	createdBy: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	openingBalances?: OpeningBalanceLine[]
	createdAt: Date
	updatedAt: Date
}

interface BrandDocument {
	tenantId: string
	_id?: string
	brandId?: string
	name: string
	description?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt?: Date
	updatedAt?: Date
}

interface ShelfDocument {
	tenantId: string
	_id?: string
	shelfId: string
	name: string
	description?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt?: Date
	updatedAt?: Date
}

interface WarehouseDocument {
	tenantId: string
	_id?: string
	warehouseId: string
	name: string
	code?: string
	address?: string
	status?: 'active' | 'inactive'
	description?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt?: Date
	updatedAt?: Date
}

export interface InventoryDocument {
	inventoryId: string
	productId: string
	warehouseId: string
	shelfId?: string
	quantity?: number
	averageCost?: number // weighted moving average cost, updated on each purchase
	minQuantity?: number // low stock alert
	maxQuantity?: number // overstock alert
	reservedQuantity?: number // reserved for pending projects
	availableQuantity?: number // quantity - reserved
	lastCountDate?: Date
}
interface CategoryDocument {
	categoryId: string
	name: string
	description?: string
	parentCategoryId?: string
	createdBy?: UserAPIFormat
	updatedBy?: UserAPIFormat & { updatedAt: Date }
	createdAt?: Date
	updatedAt?: Date
}
interface ProductDocument {
	productId: string
	internalCode?: string
	productFactoryCode?: string
	name: string
	latinName?: string
	categoryId?: string
	supplierId?: string
	brandId?: string
	barcode?: string
	additionalBarcodes?: string[]
	taxRate?: string
	unitId?: string
	price: {
		purchasePrice?: number
		retailPrice: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	status: 'active' | 'inactive'
	description?: string
	attributes?: {
		color?: string
		size?: string
		weight?: string
		length?: string
		width?: string
		height?: string
		flavor?: string
		expiryDate?: string
	}
	images?: string[]
}
interface UserAPIFormat {
	_id: string
	displayName: string
	avatarColorId?: number
	role: TenantRole
	createdAt?: Date
}

interface ProductAPI {
	tenantId: string
	// _id: string
	productId: string
	internalCode?: string
	productFactoryCode?: string
	name: string
	latinName?: string
	categoryId?: string
	supplierId?: string
	brandId?: string
	barcode?: string
	additionalBarcodes?: string[]
	taxRate?: string
	unitId?: string
	price: {
		purchasePrice?: number
		retailPrice: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	status: 'active' | 'inactive'
	description?: string
	attributes?: {
		color?: string
		size?: string
		weight?: string
		length?: string
		width?: string
		height?: string
		flavor?: string
		expiryDate?: string
	}
	images?: string[]
	createdBy: {
		_id: string
		displayName: string
		role?: TenantRole
		createdAt: Date
	}
	updatedBy?: {
		_id: string
		displayName: string
		role?: TenantRole
		updatedAt: Date
	}
	createdAt: Date
	updatedAt: Date
	relatedActions?: ProductDailyAction[]
}
