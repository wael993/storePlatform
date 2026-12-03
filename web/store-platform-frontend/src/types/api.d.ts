interface APIResponse<T> {
	totalCount: number
	data: T[]
}

interface CreateAPIResponse {
	_id: string
}

type CreateProductAPIResponse = CreateAPIResponse
type CreateSupplierAPIResponse = CreateAPIResponse & { supplierId?: string }
type CreatePartnerAPIResponse = CreateAPIResponse
type CreateCustomerAPIResponse = CreateAPIResponse
type CreateCategoryAPIResponse = CreateAPIResponse
type CreateBrandAPIResponse = CreateAPIResponse
type CreateShelfAPIResponse = CreateAPIResponse
type CreateWarehouseAPIResponse = CreateAPIResponse
type BrandsAPIResponse = APIResponse<Brand>
type ShelvesAPIResponse = APIResponse<Shelf>
type WarehousesAPIResponse = APIResponse<Warehouse>
type CreateExpenseAPIResponse = CreateAPIResponse
type CreateUnitAPIResponse = CreateAPIResponse
type UpdateExpenseAPIResponse = CreateAPIResponse
type SuppliersAPIResponse = APIResponse<Supplier>
/** `?view=names` rows: what party pickers need, without balances or entries. */
type CustomerName = Pick<Customer, 'customerId' | 'name' | 'internalCode'>
type SupplierName = Pick<Supplier, 'supplierId' | 'name' | 'internalCode'>
type PartnerName = Pick<Partner, 'partnerId' | 'name' | 'internalCode'>
type PartnersAPIResponse = APIResponse<Partner>
type CustomersAPIResponse = APIResponse<Customer>
type CategoriesAPIResponse = APIResponse<Category>
type ExpensesAPIResponse = APIResponse<Expense>
type UnitsAPIResponse = APIResponse<Unit>
type DailyActionsAPIResponse = APIResponse<DailyAction>

type accessLevel = 'admin' | 'editor' | 'customer'

//////////////////////////

interface OpeningBalance {
	currencyId: string
	currencyCode: string
	amount: number
	direction: 'owed_to_us' | 'we_owe'
}

interface Supplier {
	_id?: string
	supplierId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	totalPayable?: number
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	supplierEntries?: DailyAction[]
	invoices?: unknown[]
	sellingInvoices?: unknown[]
	isDeletable?: boolean
	deleteBlockReason?: string | null
	openingBalances?: OpeningBalance[]
	invoiceSummary?: {
		totalInvoiced: number
		totalPaid: number
		outstanding: number
	}
}

interface Expense {
	expenseId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	relatedActions?: DailyAction[]
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

interface Partner {
	partnerId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	partnerEntries?: DailyAction[]
	sellingInvoices?: unknown[]
	buyingInvoices?: unknown[]
	isDeletable?: boolean
	deleteBlockReason?: string | null
	invoiceSummary?: {
		totalInvoiced: number
		totalPaid: number
		outstanding: number
	}
}
interface Project {
	projectId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	outstanding?: number
	isDeletable?: boolean
	deleteBlockReason?: string | null
	invoices?: unknown[]
	buyingInvoices?: unknown[]
	projectEntries?: DailyAction[]
	invoiceSummary?: {
		totalInvoiced: number
		totalPaid: number
		outstanding: number
		employeeCosts?: number
		otherCosts?: number
		receiptEntries?: number
		contractCost?: number | null
		profit?: number | null
	}
}
interface Customer {
	customerId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	totalReceivable?: number
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	customerEntries?: DailyAction[]
	invoices?: unknown[]
	buyingInvoices?: unknown[]
	isDeletable?: boolean
	deleteBlockReason?: string | null
	openingBalances?: OpeningBalance[]
	invoiceSummary?: {
		totalInvoiced: number
		totalPaid: number
		outstanding: number
	}
}

interface Category {
	categoryId: string
	name: string
	description?: string
	parentCategoryId?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

interface Brand {
	brandId: string
	name: string
	description?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

interface Shelf {
	shelfId: string
	name: string
	description?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
}

interface Warehouse {
	warehouseId: string
	name: string
	code?: string
	address?: string
	status?: 'active' | 'inactive'
	description?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
}

interface Currency {
	currencyId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
}

interface Unit {
	unitId: string
	name: string
	internalCode?: string
	createdAt?: string
	updatedAt?: string
	createdBy?: {
		_id: string
		displayName: string
		createdAt: string
	}
	updatedBy?: {
		_id: string
		displayName: string
		updatedAt: string
	}
	isDeletable?: boolean
	deleteBlockReason?: string | null
}

interface Product {
	productId: string
	name: string
	latinName?: string
	barcode?: string
	additionalBarcodes?: string[]
	internalCode?: string
	productFactoryCode?: string
	categoryId?: string
	categoryName?: string
	supplierId?: string
	supplierName?: string
	brandId?: string
	brandName?: string
	taxRate?: string
	unitId?: string
	unitName?: string
	price: {
		purchasePrice?: number
		retailPrice: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	status: 'active' | 'inactive'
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
	description?: string
	/** Most recent unit price from a confirmed selling invoice, if any. */
	lastSellingPrice?: number
	/** Most recent unit price from a confirmed buying invoice, if any. */
	lastBuyingPrice?: number
	inventory?: {
		inventoryId: string
		productId: string
		warehouseId?: string
		shelfId?: string
		quantity?: number
		averageCost?: number
		minQuantity?: number
		maxQuantity?: number
		reservedQuantity?: number
		availableQuantity?: number
		lastCountDate?: string
	}
	warehouseName?: string
	shelfName?: string
	lowStockWarehouses?: Array<{
		warehouseId: string
		warehouseName: string
		quantity: number
		minQuantity: number
	}>

	isDeletable?: boolean
	deleteBlockReason?: string | null
}

interface WarehouseTransferAction {
	referenceId: string
	fromWarehouseId: string
	fromWarehouseName: string
	toWarehouseId: string
	toWarehouseName: string
	createdAt: string
	createdByName?: string
	editable: boolean
	note?: string
	items: Array<{
		productId: string
		productName: string
		quantity: number
		unitName?: string
	}>
	totalQuantity: number
}

type CreateProductInput = Omit<Product, 'productId'> & {
	quantity: number
	minQuantity?: number
	warehouseId?: string
	shelfId?: string
}

interface LoginAPI {
	accessToken: string
	userId: string
	tenantId: string
	tenantName: string
	email: string
	firstName: string
	lastName: string
	role: UserRole
	accessiblePages?: string[]
	see?: string[]
	/** Tenant-level setting returned on login; stored in tenant offline config, not on user. */
	offlineEnabled?: boolean
	/** Set only for a demo shop: badge, banner and guide (docs/backlog/demo-tenant.md). */
	demo?: DemoSession | null
}

interface DemoSession {
	shopType: DemoShopType
	/** YYYY-MM-DD business day the demo ends */
	endsOn: string
}

interface TenantUser {
	_id: string
	userId: string
	displayName: string
	email: string
	role: UserRole
	firstName: string
	lastName: string
	warehouseIds: string[]

	createdAt: string
	updatedAt: string
}

type TenantUserRole = 'owner' | 'admin' | 'cashier' | 'employee'

interface InviteTenantUserRequest {
	firstName: string
	lastName: string
	email: string
	role: TenantUserRole
}

interface InviteTenantUserResponse {
	_id: string
	email: string
	tenantId: string
	role: UserRole
	temporaryPassword: string
}

interface UpdateTenantUserRequest {
	firstName?: string
	lastName?: string
	role?: UserRole
	warehouseIds?: string[]
	isInternal?: boolean
}

interface AddTenantRequest {
	tenantName: string
	tenantDomain: string
	ownerFirstName: string
	ownerLastName: string
	ownerEmail: string
	ownerPassword: string
}

interface AddTenantResponse {
	tenantId: string
	tenantName: string
	tenantDomain: string
	ownerUserId: string
}

type DemoShopType =
	'clothing' | 'smoking' | 'electronics' | 'cosmetics' | 'minimarket' | 'phones'

interface CreateDemoTenantRequest {
	name: string
	shopCode: string
	password: string
	shopType: DemoShopType
	/** YYYY-MM-DD, after today in the business time zone */
	endsOn: string
}

/** No password: the superadmin keeps the one typed in the form. */
interface CreateDemoTenantResponse {
	tenantId: string
	name: string
	email: string
	shopType: DemoShopType
	endsOn: string
}

interface DemoTenantSummary extends CreateDemoTenantResponse {
	/** Days until endsOn; 0 or less = writes are blocked */
	remainingDays: number
}
