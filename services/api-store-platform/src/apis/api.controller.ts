import jwt from 'jsonwebtoken'
import crypto from 'crypto'
import { ALL_TENANTS, DbTx, inTransaction } from '../db'
import { findDocs, insertDoc } from '../db/docs'
import * as t from '../db/schema'
import { sql } from 'drizzle-orm'
import {
	pgCount,
	pgDeleteMany,
	pgFind,
	pgFindOne,
	pgFindOneAndDelete,
	pgFindOneAndUpdate,
	pgUpdateMany,
	whereOf,
} from '../db/filterQuery'
import {
	adjustInventoryQuantity,
	claimWarehouseTransferLegs as claimTransferLegs,
	purchaseInventoryAdjustment,
} from '../db/repos/inventory'
import {
	allocateInvoiceNumber,
	allocateOfflineBlock,
	lastUnitPricesByProduct,
	latestInvoiceSequence,
	nextInvoiceSequence,
} from '../db/repos/invoices'
import {
	countEntriesByExpenseKey,
	findDailyActionFilterValueRows,
} from '../db/repos/dailyActions'
import { recordSyncMutation as pgRecordSyncMutation } from '../db/repos/sync'
import { getBackupState, RestoreState } from '../db/repos/backups'
import {
	isRestoreLockLive,
	restoreChangedSince,
} from '../shared/backup/constants'
import bcrypt from 'bcrypt'
import express from 'express'
import { isAfter } from 'date-fns'
import { v4 as uuidv4 } from 'uuid'
import { isObjectId } from '../db/modelSchema'

import { config } from '../config/config'
import {
	businessDayEnd,
	businessDayStart,
	isDayKey,
	NO_VALUE_FILTER,
} from '../shared/store-domain'
import {
	BusinessLogicError,
	AuthenticationError,
	AuthorizationError,
} from '../middleware/errorHandler'
import { Product } from '../models/Products'
import { Supplier } from '../models/Supplier'
import { Customer } from '../models/Customer'
import { Currency } from '../models/Currency'
import { Unit } from '../models/Unit'
import { Expense } from '../models/Expense'
import User, { IUser } from '../models/User'
import RefreshToken, { IRefreshToken } from '../models/RefreshToken'
import Tenant, { ITenant } from '../models/Tenant'
import UserSettings, { IUserSettings } from '../models/UserSettings'
import CurrencySettings, {
	ICurrencySettingItem,
	ICurrencySettings,
} from '../models/CurrencySettings'
import InvoiceSettings from '../models/InvoiceSettings'
import { IInvoice, Invoice } from '../models/Invoice'
import { BuyingInvoice, IBuyingInvoice } from '../models/BuyingInvoices'
import { Inventory } from '../models/Inventory'
import { DailyAction } from '../models/DailyAction'
import {
	ensureCashAccountsForWarehouse,
	buildActor,
	getCashBalancesForWarehouses,
	listCashLedgerEntries,
	postInternalCashExchange,
	postInternalCashTransfer,
} from '../shared/cashAccounts/ledgerService'
import {
	loadCashCurrencyRates,
	syncDailyActionCashLedger,
} from '../shared/cashAccounts/posting'
import { resolveCashAccountType } from '../shared/cashAccounts/types'
import { ERROR_CODES } from '../shared/errorCodes'
import logger, { EntityType } from '../shared/logger/logger'
import DocumentController from '../shared/documents/documentController'
import {
	ESTABLISHED_COST_MOVING_TYPES,
	establishedWarehouseIdsFromMovings,
	amountToPrimaryWithSnapshot,
	aggregateInventoryByProductId,
	availableQuantityFromStock,
	catalogCostToPrimary,
	finiteCost,
	mergeQtyWeightedAverageCost,
	ratesFromCurrencySettings,
	type CostCurrencyRate,
} from '../shared/inventoryCost'
import { resolveDailyActionRate } from '../shared/dailyActionRate'
import { resolveSyncClientId } from '../shared/uuid'
import {
	ensureWarehouseAccess,
	ensureWarehouseAcl,
	filterByAccessibleProductIds,
	filterByWarehouseAcl,
	getEffectiveWarehouseIds,
	loadAccessibleProductIds,
	requireOperationalWarehouseId,
	requireWarehouseId,
	warehouseAclFilter,
	warehouseFilter,
	warehouseScopeKey,
} from '../shared/warehouseAccess'
import { groupWarehouseTransferMovings } from '../shared/warehouseTransfer'
import { StockMoving } from '../models/StockMovings'
import {
	assertProductNameMaxLength,
	mergeProductPricePatch,
	normalizeInventoryPatchRequest,
	normalizeProductPatchRequest,
} from './productHelper/productPatchNormalize'
import { parseBulkEditProductsBody } from './productHelper/productBulkEdit'
import { withSnapshot } from '../db/repos/backups'
import {
	BUYING_INVOICE_REFERENCE,
	PRODUCT_MOVEMENTS_PAGE_SIZE,
	SELLING_INVOICE_REFERENCE,
	pageMovingsWithStockAfter,
	toProductMovementRow,
	type MovementInvoice,
	type MovementLookups,
	type ProductMovementsPage,
	type ProductStockMoving,
} from './productHelper/productMovements'
import { partyEntryQuery } from './mappings/mapper'
import { loadPartyNames } from './mappings/partyNames'
import CustomerController from './customer/api.controller'
import SupplierController from './supplier/api.controller'
import CategoryController from './category/api.controller'
import PartnerController from './partner/api.controller'
import SettingController, {
	type InvoiceSettingsUpdateBody,
} from './setting/api.controller'
import SellingInvoiceController from './selling-invoice/api.controller'
import BuyingInvoiceController from './buying-invoice/api.controller'
import ProjectController from './project/api.controller'
import {
	CreateProductResponse,
	InventoryRequestBody,
	InvoiceRequestBody,
	ProductDocument,
	ProductRequestBody,
	ProductCatalogItem,
	ProductCatalogResponse,
	RequestContext,
	ProductAPI,
	SupplierRequestBody,
	CustomerRequestBody,
	ExpenseRequestBody,
	CreateExpenseResponse,
	ExpenseDocument,
	CurrencyRequestBody,
	CurrencyDocument,
	CreateCurrencyResponse,
	UnitRequestBody,
	UnitDocument,
	CreateUnitResponse,
	PartnerRequestBody,
	InventoryDocument,
	CategoryRequestBody,
	CategoryDocument,
	CustomerInvoiceSummary,
	SupplierInvoiceSummary,
	BuyingInvoiceRequestBody,
	BrandRequestBody,
	ShelfRequestBody,
	WarehouseRequestBody,
	BrandDocument,
	ShelfDocument,
	WarehouseDocument,
	CreateBrandResponse,
	CreateShelfResponse,
	CreateWarehouseResponse,
	SyncBootstrapResponse,
	SyncPushRequestBody,
	SyncPushResponse,
	SyncPushResult,
} from '../shared/types'
import {
	CreateDailyActionResponse,
	CurrenciesResponse,
	DailyActionRequestBody,
	DailyActionResponse,
	EntryType,
	ExpensesResponse,
	LoginData,
	UnitsResponse,
	BrandsResponse,
	ShelvesResponse,
	WarehousesResponse,
} from '../shared/types/api'
import ProductsMapper, {
	ProductRelationLookups,
} from './mappings/ProductsMapper'
import { TenantAccessiblePage } from '../shared/constants/tenantAccessiblePages'
import { resolveAccessiblePagesForTenant } from '../shared/constants/tenantPageAccess'
import {
	validateEmail,
	validatePasswordStrength,
} from '../utils/authValidation'
import {
	ensureTenantAccess,
	getEmailDomain,
	getTenantContext,
	assertPersistedUserMayAuthenticate,
	TenantRole,
} from '../shared/tenant'
import {
	canSeeResource,
	ensureSeeIds,
	ensureProductPatchSee,
	ensureInventoryPatchSee,
	getSeeSet,
	getSeeSetForContext,
} from '../shared/seePermissions'
import { SEE, SeeId, stripProductSeeFields } from '../shared/seeCatalog'
import { COLLECTION_NAMES } from '../shared/general'
import { searchProducts, type SearchableProduct } from '../shared/productSearch'
import {
	allBarcodes,
	ensurePrintableProductBarcode,
	normalizeProductBarcodes,
} from '../shared/productBarcode'
import { assertNoTenantBarcodeCollision } from '../shared/productBarcodeCollision'
import {
	assertProductDeletable,
	deleteProductInventory,
	findProductDeleteBlocks,
} from '../shared/productImport/service'
import {
	DeleteBlockReason,
	findExpenseDeleteBlocks,
	stampDeleteAvailability,
} from '../shared/deleteBlock'
import {
	renameRecord,
	requireFreeName,
	updateRecordDescription,
} from '../shared/renameRecord'
import {
	countProductsByField,
	findUsedGroupIds,
	type ProductGroupField,
} from '../db/repos/products'
import { redisCache } from '../shared/cache/redisCache'
import {
	getSubscriptionConfig,
	syncTenantSubscription,
	tenantMaySignIn,
} from '../shared/subscription/persist'
import { DemoSession, demoSessionOf } from './tenant/demoShop'
import { getPrimaryInvoiceCurrencyAmounts } from '../shared/invoiceCurrency'
import {
	BALANCE_EXCLUDED_INVOICE_STATUSES,
	mapInvoiceFiltersToUiStatus,
} from '../shared/constants'
import { type InvoiceNumberPrefix } from '../shared/invoiceNumbering'
import type { Workbook } from 'exceljs'
import { generateDailyActionsExcel } from '../shared/files/excel'
import { Partner } from '../models/Partner'
import {
	DailyActionType,
	InvoicePaymentStatus,
	InvoicePaymentType,
	InvoicePrintFormat,
	InvoiceStatus,
	InvoiceUiStatus,
} from '../shared/globalEnums'
import { Category } from '../models/Category'
import { Brand } from '../models/Brand'
import { Shelf } from '../models/Shelf'
import { Warehouse } from '../models/Warehaus'
import { SyncMutation } from '../models/SyncMutation'
import { Employee, IEmployee } from '../models/Employee'
import { salaryCurrencyId } from './employee/employeeBalance'

const OFFLINE_INVOICE_NUMBER_BLOCK = 500

const oldOfflinePayoutError = () =>
	new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_PAYOUT_OLD_OFFLINE_ENTRY,
		'Employee payout queued by an older app version: enter it again',
	)

/** createdBy for rows the stock writes create (same fields as before). */
export const inventoryActor = (requestContext: RequestContext) => ({
	_id: requestContext.userId ?? '',
	displayName:
		`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim(),
	role: requestContext.user?.role ?? requestContext.role,
	createdAt: new Date(),
})

const MAX_WAREHOUSE_TRANSFER_ITEMS = 200

type TokenPayload = {
	userId: string
	tenantId: string
	tenantName: string
	role: RequestContext['role']
	tokenVersion: number
}

type ProductFilterQuery = {
	searchText?: string
	supplier?: string[]
	brand?: string[]
	state?: string[]
	category?: string[]
	unit?: string[]
}

type DailyActionFilterQuery = {
	searchText?: string
	entryType?: string[]
	productName?: string[]
	supplier?: string[]
	partner?: string[]
	customer?: string[]
	/** exact match on `expenseId` (expense id or legacy internal code) */
	expenseIds?: string[]
	/** expense type ids; entries that store the type's internal code match too */
	expense?: string[]
	/** employee ids (the employee profile's payouts) */
	employee?: string[]
	invoiceDateFrom?: string
	invoiceDateTo?: string
}

type FilterValueOption = {
	value: string
	label: string
}

type ProductFilterValuesResponse = {
	supplier: FilterValueOption[]
	brand: FilterValueOption[]
	state: FilterValueOption[]
	category: FilterValueOption[]
}

type DailyActionFilterValuesResponse = {
	entryType: FilterValueOption[]
	productName: FilterValueOption[]
	supplier: FilterValueOption[]
	partner: FilterValueOption[]
	customer: FilterValueOption[]
	expense: FilterValueOption[]
}

type ProductFilterValueSource = {
	supplierId?: string
	brandId?: string
	categoryId?: string
	status?: string
}

const getInvoiceDateBoundary = (
	dateValue: string | undefined,
	boundary: 'start' | 'end',
): Date | undefined => {
	const trimmedDateValue = dateValue?.trim()

	if (!trimmedDateValue) return undefined

	// A date-only value is a business day, not a server-local (UTC on Render) day.
	if (isDayKey(trimmedDateValue)) {
		return boundary === 'start'
			? businessDayStart(trimmedDateValue, config.businessTimeZone)
			: businessDayEnd(trimmedDateValue, config.businessTimeZone)
	}

	const date = new Date(trimmedDateValue)

	return Number.isNaN(date.getTime()) ? undefined : date
}

export default class ProductController {
	private customerController?: CustomerController
	private supplierController?: SupplierController
	private categoryController?: CategoryController
	private partnerController?: PartnerController
	private settingController?: SettingController
	private sellingInvoiceController?: SellingInvoiceController
	private buyingInvoiceController?: BuyingInvoiceController
	private projectController?: ProjectController

	constructor(
		private productsMapper: ProductsMapper,
		private documentController: DocumentController,
	) {}

	public setCustomerController(customerController: CustomerController): void {
		this.customerController = customerController
	}

	public setSupplierController(supplierController: SupplierController): void {
		this.supplierController = supplierController
	}

	public setCategoryController(categoryController: CategoryController): void {
		this.categoryController = categoryController
	}

	public setPartnerController(partnerController: PartnerController): void {
		this.partnerController = partnerController
	}

	public setSettingController(settingController: SettingController): void {
		this.settingController = settingController
	}

	public setSellingInvoiceController(
		sellingInvoiceController: SellingInvoiceController,
	): void {
		this.sellingInvoiceController = sellingInvoiceController
	}

	public setBuyingInvoiceController(
		buyingInvoiceController: BuyingInvoiceController,
	): void {
		this.buyingInvoiceController = buyingInvoiceController
	}

	public setProjectController(projectController: ProjectController): void {
		this.projectController = projectController
	}

	private requireCustomerController(): CustomerController {
		if (!this.customerController) {
			throw new Error('CustomerController is not set')
		}

		return this.customerController
	}

	private requireSupplierController(): SupplierController {
		if (!this.supplierController) {
			throw new Error('SupplierController is not set')
		}

		return this.supplierController
	}

	private requireCategoryController(): CategoryController {
		if (!this.categoryController) {
			throw new Error('CategoryController is not set')
		}

		return this.categoryController
	}

	private requirePartnerController(): PartnerController {
		if (!this.partnerController) {
			throw new Error('PartnerController is not set')
		}

		return this.partnerController
	}

	private requireSettingController(): SettingController {
		if (!this.settingController) {
			throw new Error('SettingController is not set')
		}

		return this.settingController
	}

	private requireSellingInvoiceController(): SellingInvoiceController {
		if (!this.sellingInvoiceController) {
			throw new Error('SellingInvoiceController is not set')
		}

		return this.sellingInvoiceController
	}

	private requireBuyingInvoiceController(): BuyingInvoiceController {
		if (!this.buyingInvoiceController) {
			throw new Error('BuyingInvoiceController is not set')
		}

		return this.buyingInvoiceController
	}

	private requireProjectController(): ProjectController {
		if (!this.projectController) {
			throw new Error('ProjectController is not set')
		}

		return this.projectController
	}

	private getTenantId(requestContext: RequestContext): string {
		return requestContext.tenantId || 'global'
	}

	private async getProductRelationLookups(
		requestContext: RequestContext,
	): Promise<ProductRelationLookups> {
		const emptyNamed = {
			data: [] as Array<{
				categoryId: string
				supplierId: string
				name: string
			}>,
		}
		const [
			categoriesResponse,
			suppliersResponse,
			brandsResponse,
			unitsResponse,
			shelvesResponse,
			warehousesResponse,
		] = await Promise.all([
			(await canSeeResource(requestContext, COLLECTION_NAMES.CATEGORIES))
				? this.requireCategoryController().getCategories(requestContext)
				: emptyNamed,
			(await canSeeResource(requestContext, COLLECTION_NAMES.SUPPLIERS))
				? loadPartyNames(requestContext, 'supplier')
				: emptyNamed,
			this.loadBrands(requestContext),
			this.loadUnits(requestContext),
			this.getShelves(requestContext),
			this.getWarehouses(requestContext),
		])

		return {
			categoryNameById: new Map(
				categoriesResponse.data.map(category => [
					category.categoryId,
					category.name,
				]),
			),
			supplierNameById: new Map(
				suppliersResponse.data.map(supplier => [
					supplier.supplierId,
					supplier.name,
				]),
			),
			brandNameById: new Map(
				brandsResponse.data.map(brand => [brand.brandId, brand.name]),
			),
			unitNameById: new Map(
				unitsResponse.data.map(unit => [unit.unitId, unit.name]),
			),
			shelfNameById: new Map(
				shelvesResponse.data.map(shelf => [shelf.shelfId, shelf.name]),
			),
			warehouseNameById: new Map(
				warehousesResponse.data.map(warehouse => [
					warehouse.warehouseId,
					warehouse.name,
				]),
			),
		}
	}

	/** Drops the tenant's cached master lists (product catalog included). */
	public async invalidateEntityCache(
		requestContext: RequestContext,
	): Promise<void> {
		await redisCache.invalidate(this.getTenantId(requestContext))
	}

	private hashToken(token: string): string {
		return crypto.createHash('sha256').update(token).digest('hex')
	}

	private escapeRegex(value: string): string {
		return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	}

	/** `field` is one of `values`; `NO_VALUE_FILTER` among them also matches products without the field. */
	private buildIdFilterClause(
		field: ProductGroupField,
		values?: string[],
	): Record<string, unknown> | null {
		const includesNone = values?.includes(NO_VALUE_FILTER) ?? false
		const regexList = this.buildCaseInsensitiveRegexList(
			values?.filter(value => value !== NO_VALUE_FILTER),
		)
		const alternatives = [
			...(regexList.length > 0 ? [{ [field]: { $in: regexList } }] : []),
			// same rule as isBlankId: missing, empty or only spaces
			...(includesNone ? [{ [field]: null }, { [field]: /^\s*$/ }] : []),
		]

		return alternatives.length > 0 ? { $or: alternatives } : null
	}

	private buildCaseInsensitiveRegexList(values?: string[]): RegExp[] {
		if (!values || values.length === 0) {
			return []
		}

		return values
			.map(value => value.trim())
			.filter(Boolean)
			.map(value => new RegExp(`^${this.escapeRegex(value)}$`, 'i'))
	}

	private normalizeFilterOptionValue(
		value?: string | null,
	): string | undefined {
		const normalizedValue = value?.trim()

		return normalizedValue ? normalizedValue : undefined
	}

	private addFilterOption(
		optionsMap: Map<string, FilterValueOption>,
		value?: string | null,
		label?: string | null,
	): void {
		const normalizedValue = this.normalizeFilterOptionValue(value)

		if (!normalizedValue) {
			return
		}

		const normalizedLabel =
			this.normalizeFilterOptionValue(label) ?? normalizedValue
		const optionKey = normalizedValue.toLowerCase()

		if (!optionsMap.has(optionKey)) {
			optionsMap.set(optionKey, {
				value: normalizedValue,
				label: normalizedLabel,
			})
		}
	}

	private buildSortedFilterOptions(
		optionsMap: Map<string, FilterValueOption>,
	): FilterValueOption[] {
		return Array.from(optionsMap.values()).sort((a, b) =>
			a.label.localeCompare(b.label),
		)
	}

	private getClientInfo(req: express.Request): {
		ip: string
		userAgent: string
	} {
		const ip =
			(req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
			req.socket.remoteAddress ||
			'unknown'
		const userAgent = req.headers['user-agent'] || 'unknown'

		return { ip, userAgent }
	}

	private generateAccessToken(
		user: {
			userId: string
			role: RequestContext['role']
			tokenVersion: number
			tenantId: string
		},
		tenantName: string,
	): string {
		return jwt.sign(
			{
				userId: user.userId,
				role: user.role,
				tokenVersion: user.tokenVersion,
				tenantId: user.tenantId,
				tenantName,
			},
			config.jwtSecret,
			{ expiresIn: '15m' },
		)
	}

	private async createAndStoreRefreshToken(
		userId: string,
		tenantId: string,
		ip: string,
		userAgent: string,
	): Promise<string> {
		const rawToken = crypto.randomBytes(64).toString('hex')
		const tokenHash = this.hashToken(rawToken)
		const expiresAt = new Date(
			Date.now() + config.refreshTokenTTLDays * 24 * 60 * 60 * 1000,
		)

		await insertDoc(RefreshToken, {
			tenantId,
			userId,
			tokenHash,
			ip,
			userAgent,
			expiresAt,
		})

		return rawToken
	}

	private async requireTenantByEmail(email: string) {
		const domain = getEmailDomain(email)
		const tenant = await pgFindOne<ITenant>(Tenant, ALL_TENANTS, { domain })

		if (!tenant) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'No tenant found for this email domain.',
			)
		}

		const { tenant: synced } = await syncTenantSubscription(tenant)

		if (!tenantMaySignIn(synced)) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INACTIVE_TENANT,
				'Tenant is inactive. Contact the platform admin.',
			)
		}

		return synced
	}

	private resolveAccessiblePagesForAuth(tenant: ITenant): string[] {
		return resolveAccessiblePagesForTenant(tenant)
	}

	private resolveOfflineEnabledForAuth(tenant: ITenant): boolean {
		return tenant.offlineEnabled !== false
	}

	private resolveDemoForAuth(tenant: ITenant): DemoSession | null {
		return demoSessionOf(tenant, getSubscriptionConfig().timeZone)
	}

	private async ensureOfflineEnabledForSync(
		requestContext: RequestContext,
	): Promise<void> {
		const tenantId = this.getTenantId(requestContext)
		const tenant = await pgFindOne<ITenant>(Tenant, tenantId)

		if (!tenant || !this.resolveOfflineEnabledForAuth(tenant)) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Offline mode is not enabled for this tenant.',
			)
		}
	}

	public async getTenantRequestAccess(tenantId: string): Promise<{
		accessiblePages: TenantAccessiblePage[]
		subscriptionExpired: boolean
		restoreInProgress: boolean
		isDemo: boolean
	}> {
		const tenant = await pgFindOne<ITenant>(Tenant, tenantId)

		if (!tenant) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Tenant is not active.',
			)
		}

		const { tenant: synced, view } = await syncTenantSubscription(tenant)
		const subscriptionExpired = Boolean(view?.expired)

		// An expired subscription deactivates the tenant, but it stays readable so it can renew.
		if (synced.status !== 'active' && !subscriptionExpired) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Tenant is not active.',
			)
		}

		return {
			accessiblePages: resolveAccessiblePagesForTenant(synced),
			subscriptionExpired,
			restoreInProgress: isRestoreLockLive(tenant.backupRestoreHeartbeatAt),
			isDemo: tenant.isDemo === true,
		}
	}

	public async ensureProjectBelongsToTenant(
		requestContext: RequestContext,
		projectId?: string,
	) {
		return this.requireProjectController().ensureProjectBelongsToTenant(
			requestContext,
			projectId,
		)
	}

	private async ensureInventoryProductBelongsToTenant(
		requestContext: RequestContext,
		productId: string,
	) {
		const product = await this.documentController.getDocumentByField(
			requestContext,
			COLLECTION_NAMES.PRODUCTS,
			Product,
			{ fieldName: 'productId', fieldValue: productId },
		)

		if (!product) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Inventory must reference a product from the same tenant.',
			)
		}
	}

	public async validateUser(request: any, token: string) {
		const decoded = jwt.verify(token, config.jwtSecret) as TokenPayload

		// other JWTs share this secret (backup OAuth state); without a userId the lookup
		// below would drop the filter and match any user of the tenant
		if (typeof decoded.userId !== 'string' || !decoded.userId) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'Invalid token.',
			)
		}

		const user = await pgFindOne<IUser>(User, decoded.tenantId, {
			userId: decoded.userId,
		})

		if (!user) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'User not found.',
			)
		}

		if (decoded.tokenVersion !== user.tokenVersion) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.TOKEN_EXPIRED,
				'Token has been revoked. Please log in again.',
			)
		}

		assertPersistedUserMayAuthenticate(user)

		request.user = {
			userId: user.userId,
			tenantId: user.tenantId,
			tenantName: decoded.tenantName,
			firstName: user.user.firstName,
			lastName: user.user.lastName,
			email: user.email,
			role: user.role,
			permissions: {},
			warehouseIds: user.warehouseIds ?? [],
		}

		return request.user
	}

	public async login(requestBody: LoginData, req: express.Request) {
		const { email: loginEmail, password: loginPassword } = requestBody
		const { ip, userAgent } = this.getClientInfo(req)

		if (!loginEmail || !loginPassword) {
			logger.warn('Login attempt with missing fields', { ip })

			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Email and password are required.',
			)
		}

		const emailError = validateEmail(loginEmail)

		if (emailError) {
			logger.warn('Login attempt with invalid email format', {
				ip,
				email: loginEmail,
			})

			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.INVALID_EMAIL_FORMAT,
				emailError,
			)
		}

		const tenant = await this.requireTenantByEmail(loginEmail)
		const user = await pgFindOne<IUser>(User, tenant.tenantId, {
			email: loginEmail.toLowerCase(),
		})

		if (!user) {
			logger.warn('Failed login: user not found', {
				ip,
				email: loginEmail,
				tenantId: tenant.tenantId,
			})

			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'Invalid email or password.',
			)
		}

		const isValid = await bcrypt.compare(loginPassword, user.password)

		if (!isValid) {
			logger.warn('Failed login: wrong password', {
				ip,
				userId: user._id,
				tenantId: tenant.tenantId,
			})

			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'Invalid email or password.',
			)
		}

		assertPersistedUserMayAuthenticate(user)

		const accessToken = this.generateAccessToken(user, tenant.name)
		const refreshToken = await this.createAndStoreRefreshToken(
			String(user._id),
			user.tenantId,
			ip,
			userAgent,
		)

		logger.info('Successful login', {
			userId: user._id,
			tenantId: tenant.tenantId,
			ip,
			userAgent,
		})

		return {
			accessToken,
			refreshToken,
			userId: user.userId,
			tenantId: user.tenantId,
			tenantName: tenant.name,
			email: user.email,
			role: user.role,
			firstName: user.user.firstName,
			lastName: user.user.lastName,
			accessiblePages: this.resolveAccessiblePagesForAuth(tenant),
			offlineEnabled: this.resolveOfflineEnabledForAuth(tenant),
			demo: this.resolveDemoForAuth(tenant),
			see: [...(await getSeeSet(user.tenantId, user.role))],
		}
	}

	public async refresh(req: express.Request) {
		const rawToken = req.cookies?.refreshToken
		const { ip, userAgent } = this.getClientInfo(req)

		if (!rawToken) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_REFRESH_TOKEN,
				'No refresh token provided.',
			)
		}

		const tokenHash = this.hashToken(rawToken)
		// row lock: of two parallel refreshes with one token only one wins
		const storedToken = (await pgFindOneAndDelete(RefreshToken, ALL_TENANTS, {
			tokenHash,
		})) as IRefreshToken | null

		if (!storedToken) {
			// unknown token: already used (rotated), logged out or cleaned up; nothing is revoked here
			logger.warn(
				'Refresh token not found (already used or revoked) — refresh refused',
				{
					ip,
				},
			)

			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_REFRESH_TOKEN,
				'Invalid refresh token. Please log in again.',
			)
		}

		if (isAfter(new Date(), storedToken.expiresAt)) {
			logger.warn('Expired refresh token used', {
				userId: storedToken.userId,
				tenantId: storedToken.tenantId,
				ip,
			})

			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.TOKEN_EXPIRED,
				'Refresh token has expired. Please log in again.',
			)
		}

		const user = await pgFindOne<IUser>(User, storedToken.tenantId, {
			_id: String(storedToken.userId),
		})

		if (!user) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'User not found.',
			)
		}

		assertPersistedUserMayAuthenticate(user)

		const tenant = await pgFindOne<ITenant>(Tenant, storedToken.tenantId)

		if (!tenant) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INACTIVE_TENANT,
				'Tenant is inactive. Contact the platform admin.',
			)
		}

		const { tenant: synced } = await syncTenantSubscription(tenant)

		if (!tenantMaySignIn(synced)) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INACTIVE_TENANT,
				'Tenant is inactive. Contact the platform admin.',
			)
		}

		if (storedToken.ip !== ip) {
			logger.warn('IP address changed during refresh', {
				userId: user._id,
				tenantId: user.tenantId,
				previousIp: storedToken.ip,
				newIp: ip,
			})
		}

		const accessToken = this.generateAccessToken(user, tenant.name)
		const newRefreshToken = await this.createAndStoreRefreshToken(
			String(user._id),
			user.tenantId,
			ip,
			userAgent,
		)

		logger.info('Token refreshed', {
			userId: user._id,
			tenantId: user.tenantId,
			ip,
		})

		return {
			accessToken,
			refreshToken: newRefreshToken,
			tenantId: user.tenantId,
			tenantName: tenant.name,
			role: user.role,
			accessiblePages: this.resolveAccessiblePagesForAuth(tenant),
			offlineEnabled: this.resolveOfflineEnabledForAuth(tenant),
			demo: this.resolveDemoForAuth(tenant),
			see: [...(await getSeeSet(user.tenantId, user.role))],
		}
	}

	public async logout(req: express.Request) {
		const rawToken = req.cookies?.refreshToken

		if (!rawToken) {
			return
		}

		const tokenHash = this.hashToken(rawToken)
		const deleted = await pgFindOneAndDelete(RefreshToken, ALL_TENANTS, {
			tokenHash,
		})

		if (deleted) {
			logger.info('User logged out (current device)', {
				userId: deleted.userId,
				tenantId: deleted.tenantId,
			})
		}
	}

	public async logoutAll(req: express.Request) {
		const rawToken = req.cookies?.refreshToken

		if (!rawToken) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_REFRESH_TOKEN,
				'No refresh token provided.',
			)
		}

		const tokenHash = this.hashToken(rawToken)
		const storedToken = await pgFindOne<IRefreshToken>(
			RefreshToken,
			ALL_TENANTS,
			{ tokenHash },
		)

		if (!storedToken) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_REFRESH_TOKEN,
				'Invalid refresh token.',
			)
		}

		const userId = String(storedToken.userId)
		const result = await inTransaction(undefined, async tx => {
			// Like a password change: access tokens already handed out (15 min) stop
			// working at once, not only the refresh tokens (S-4).
			await tx
				.update(t.users)
				.set({ tokenVersion: sql`coalesce(${t.users.tokenVersion}, 0) + 1` })
				.where(
					sql`${t.users.tenantId} = ${storedToken.tenantId} and ${t.users.id} = ${userId}`,
				)

			return pgDeleteMany(RefreshToken, storedToken.tenantId, { userId }, tx)
		})

		logger.info('User logged out from all devices', {
			userId: storedToken.userId,
			tenantId: storedToken.tenantId,
			sessionsRevoked: result.deletedCount,
		})

		return { sessionsRevoked: result.deletedCount }
	}

	public async getProducts(
		requestContext: RequestContext,
		filters: ProductFilterQuery = {},
		pagination?: { limit?: number; offset?: number },
	) {
		const tenantId = this.getTenantId(requestContext)
		const limit = Math.min(pagination?.limit || 20, 100)
		const offset = pagination?.offset || 0

		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			tenantId,
		)

		if (accessibleProductIds !== null && accessibleProductIds.length === 0) {
			return { products: [], totalCount: 0 }
		}

		const searchText = filters.searchText?.trim()
		const supplierRegexList = this.buildCaseInsensitiveRegexList(
			filters.supplier,
		)
		const statuses = (filters.state ?? [])
			.map(state => state.trim())
			.filter(Boolean)

		const productQueryClauses: Record<string, unknown>[] = []

		if (accessibleProductIds !== null) {
			productQueryClauses.push({
				productId: { $in: accessibleProductIds },
			})
		}

		if (supplierRegexList.length > 0) {
			productQueryClauses.push({
				supplierId: { $in: supplierRegexList },
			})
		}

		for (const idFilter of [
			this.buildIdFilterClause('brandId', filters.brand),
			this.buildIdFilterClause('categoryId', filters.category),
			this.buildIdFilterClause('unitId', filters.unit),
		]) {
			if (idFilter) productQueryClauses.push(idFilter)
		}

		if (statuses.length > 0) {
			productQueryClauses.push({
				status: { $in: statuses },
			})
		}

		const filterQuery =
			productQueryClauses.length > 0 ? { $and: productQueryClauses } : {}

		let products: ProductAPI[]
		let totalCount: number
		let relationLookups: ProductRelationLookups

		if (searchText) {
			// note: in-memory scan of search fields for tenant products matching other filters; upgrade to Atlas Search at 100k
			const searchDocs = await (pgFind(Product, tenantId, filterQuery, {
				select:
					'productId name latinName barcode additionalBarcodes internalCode productFactoryCode status',
			}) as unknown as Promise<(SearchableProduct & { status?: string })[]>)
			const matched = searchProducts(searchDocs, searchText).sort((a, b) => {
				const inactiveLast = (status?: string) =>
					status === 'inactive' ? 1 : 0

				return (
					inactiveLast(a.status) - inactiveLast(b.status) ||
					(a.name ?? '').localeCompare(b.name ?? '')
				)
			})
			const pageIds = matched
				.slice(offset, offset + limit)
				.map(product => product.productId)
				.filter((productId): productId is string => Boolean(productId))

			totalCount = matched.length

			const [page, lookups] = await Promise.all([
				pageIds.length === 0
					? Promise.resolve([] as ProductAPI[])
					: (pgFind(Product, tenantId, {
							productId: { $in: pageIds },
						}) as unknown as Promise<ProductAPI[]>),
				this.getProductRelationLookups(requestContext),
			])
			const productById = new Map(
				page.map(product => [product.productId, product]),
			)

			products = pageIds
				.map(productId => productById.get(productId))
				.filter((product): product is ProductAPI => Boolean(product))

			relationLookups = lookups
		} else {
			const [page, count, lookups] = await Promise.all([
				// note: inactive last, then name in Mongo's byte order ("C" collation)
				findDocs(t.products, tenantId, {
					where: whereOf(t.products, filterQuery),
					order: [
						sql`coalesce(${t.products.status} = 'inactive', false)`,
						sql`${t.products.name} collate "C" asc nulls first`,
						sql`${t.products.seq} asc`,
					],
					offset,
					limit,
				}) as unknown as Promise<ProductAPI[]>,
				pgCount(Product, tenantId, filterQuery),
				this.getProductRelationLookups(requestContext),
			])

			products = page
			totalCount = count
			relationLookups = lookups
		}

		const productIds = products.map(product => product.productId)
		const inventory =
			productIds.length === 0
				? []
				: ((await pgFind(Inventory, tenantId, {
						productId: { $in: productIds },
						...(warehouseFilter(requestContext) ?? {}),
					})) as unknown as InventoryDocument[])
		const inventoryByProductId = aggregateInventoryByProductId(inventory)

		const productSee = new Set((requestContext.see || []) as SeeId[])
		const mappedProducts = products
			.map(product =>
				stripProductSeeFields(
					this.productsMapper.mapProduct(
						product,
						inventoryByProductId.get(product.productId),
						relationLookups,
					),
					productSee,
				),
			)
			.filter(Boolean) as ProductRequestBody[]

		logger.debug(
			`Finally ${mappedProducts.length} products (of ${totalCount} total) after mappings and filters. Page: offset=${offset}, limit=${limit}`,
			{
				entity: EntityType.PRODUCTS,
			},
		)

		const blocked = await findProductDeleteBlocks(
			tenantId,
			mappedProducts.map(product => product.productId),
		)

		return {
			products: stampDeleteAvailability(
				mappedProducts,
				product => product.productId,
				blocked,
			),
			totalCount,
		}
	}

	public async getProductCatalog(
		requestContext: RequestContext,
		options: { all?: boolean } = {},
	): Promise<ProductCatalogResponse> {
		const tenantId = this.getTenantId(requestContext)
		// note: tenant-wide product master only. Qty / averageCost / location are
		// warehouse-scoped (attached below); names are not sent, so no relation lookups.
		const fullProducts = await redisCache.readThrough(
			redisCache.buildProductListKey(tenantId),
			tenantId,
			async () =>
				(
					(await pgFind(
						Product,
						tenantId,
						{},
						{ sort: { name: 1 } },
					)) as unknown as ProductAPI[]
				)
					.map(product => this.productsMapper.mapProduct(product, undefined))
					.filter(Boolean) as ProductRequestBody[],
		)

		// note: all=true skips warehouse-stock filter (buying invoice search).
		const visibleProducts = options.all
			? fullProducts
			: filterByAccessibleProductIds(
					fullProducts,
					await loadAccessibleProductIds(requestContext, tenantId),
				)

		const lastSellingByProductId =
			await this.resolveLastSellingPricesByProductId(tenantId)
		const lastBuyingByProductId =
			await this.resolveLastBuyingPricesByProductId(tenantId)

		const seeBuying = (requestContext.see || []).includes(
			SEE.productsBuyingPrice,
		)
		const seeWholesale = (requestContext.see || []).includes(
			SEE.productsWholesalePrice,
		)
		const seeSemiWholesale = (requestContext.see || []).includes(
			SEE.productsSemiWholesalePrice,
		)

		const averageCostByProductId = new Map<string, number>()

		if (seeBuying && visibleProducts.length > 0) {
			const scopedInventory = (await pgFind(Inventory, tenantId, {
				productId: {
					$in: visibleProducts.map(product => product.productId),
				},
				...(warehouseFilter(requestContext) ?? {}),
			})) as unknown as InventoryDocument[]

			// note: qty-weighted averageCost across scoped warehouses.
			const totals = new Map<
				string,
				{ cost: number | undefined; costQty: number }
			>()

			for (const row of scopedInventory) {
				const qty = Number(row.quantity ?? 0)
				const unitCost = finiteCost(row.averageCost)
				const current = totals.get(row.productId) ?? {
					cost: undefined,
					costQty: 0,
				}

				totals.set(row.productId, {
					cost: mergeQtyWeightedAverageCost(
						current.cost,
						current.costQty,
						unitCost,
						qty,
					),
					costQty: current.costQty + (unitCost != null ? qty : 0),
				})
			}

			for (const [productId, { cost }] of totals) {
				if (cost != null) averageCostByProductId.set(productId, cost)
			}
		}

		const catalogProducts = visibleProducts.map(product =>
			this.mapProductCatalogItem(
				product,
				lastSellingByProductId.get(product.productId),
				lastBuyingByProductId.get(product.productId),
				seeBuying,
				averageCostByProductId.get(product.productId),
				seeWholesale,
				seeSemiWholesale,
			),
		)

		return {
			products: catalogProducts,
			totalCount: catalogProducts.length,
		}
	}

	private async resolveLastSellingPricesByProductId(
		tenantId: string,
	): Promise<Map<string, number>> {
		return lastUnitPricesByProduct(tenantId, 'selling')
	}

	private async resolveLastBuyingPricesByProductId(
		tenantId: string,
	): Promise<Map<string, number>> {
		return lastUnitPricesByProduct(tenantId, 'buying')
	}

	private mapProductCatalogItem(
		product: ProductRequestBody,
		lastSellingPrice?: number,
		lastBuyingPrice?: number,
		seeBuying = false,
		scopedAverageCost?: number,
		seeWholesale = false,
		seeSemiWholesale = false,
	): ProductCatalogItem {
		return {
			productId: product.productId,
			name: product.name,
			latinName: product.latinName,
			barcode: product.barcode,
			additionalBarcodes: product.additionalBarcodes ?? [],
			internalCode: product.internalCode,
			productFactoryCode: product.productFactoryCode,
			unitId: product.unitId,
			taxRate: product.taxRate,
			price: {
				retailPrice: product.price.retailPrice,
				...(seeBuying ? { purchasePrice: product.price.purchasePrice } : {}),
				...(seeWholesale
					? { wholesalePrice: product.price.wholesalePrice }
					: {}),
				...(seeSemiWholesale
					? { semiWholesalePrice: product.price.semiWholesalePrice }
					: {}),
				discount: product.price.discount,
				currency: product.price.currency,
			},
			// note: no tenant-wide fallback — that cache aggregates every warehouse and
			// would leak cost from warehouses outside the caller's scope.
			averageCost: seeBuying ? scopedAverageCost : undefined,
			lastBuyingPrice: seeBuying ? lastBuyingPrice : undefined,
			lastSellingPrice,
			images: product.images?.length ? [product.images[0]] : undefined,
		}
	}

	public async getProductFilterValues(
		requestContext: RequestContext,
	): Promise<ProductFilterValuesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const canAccessSupplierFilter = (
			await getSeeSetForContext(requestContext)
		).has(SEE.supplier)
		const canAccessCategoryFilter = await canSeeResource(
			requestContext,
			COLLECTION_NAMES.CATEGORIES,
		)

		const [products, categoriesResponse, brandsResponse, suppliersResponse] =
			await Promise.all([
				pgFind(
					Product,
					tenantId,
					{},
					{ select: 'supplierId brandId categoryId status' },
				) as unknown as Promise<ProductFilterValueSource[]>,
				canAccessCategoryFilter
					? this.requireCategoryController().getCategories(requestContext)
					: Promise.resolve({
							data: [] as Array<{ categoryId: string; name: string }>,
						}),
				this.loadBrands(requestContext),
				canAccessSupplierFilter
					? loadPartyNames(requestContext, 'supplier')
					: Promise.resolve({
							data: [] as Array<{ supplierId: string; name: string }>,
						}),
			])
		const supplierNameById = new Map(
			suppliersResponse.data.map(supplier => [
				supplier.supplierId,
				supplier.name,
			]),
		)
		const brandNameById = new Map(
			brandsResponse.data.map(brand => [brand.brandId, brand.name]),
		)
		const categoryNameById = new Map(
			categoriesResponse.data.map(category => [
				category.categoryId,
				category.name,
			]),
		)

		const supplierMap = new Map<string, FilterValueOption>()
		const brandMap = new Map<string, FilterValueOption>()
		const categoryMap = new Map<string, FilterValueOption>()
		const stateMap = new Map<string, FilterValueOption>()

		for (const product of products) {
			if (canAccessSupplierFilter) {
				this.addFilterOption(
					supplierMap,
					product.supplierId,
					supplierNameById.get(product.supplierId ?? ''),
				)
			}

			this.addFilterOption(
				brandMap,
				product.brandId,
				brandNameById.get(product.brandId ?? ''),
			)

			if (canAccessCategoryFilter) {
				this.addFilterOption(
					categoryMap,
					product.categoryId,
					categoryNameById.get(product.categoryId ?? ''),
				)
			}

			const status = product.status === 'inactive' ? 'inactive' : 'active'

			this.addFilterOption(stateMap, status, status)
		}

		return {
			supplier: this.buildSortedFilterOptions(supplierMap),
			brand: this.buildSortedFilterOptions(brandMap),
			state: this.buildSortedFilterOptions(stateMap),
			category: this.buildSortedFilterOptions(categoryMap),
		}
	}

	public async getProduct(
		productId: string,
		requestContext: RequestContext,
	): Promise<ProductRequestBody | null> {
		const tenantId = this.getTenantId(requestContext)
		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			tenantId,
		)

		if (
			accessibleProductIds !== null &&
			!accessibleProductIds.includes(productId)
		) {
			return null
		}

		// not cached: stock depends on the caller's warehouse scope
		const productSee = new Set((requestContext.see || []) as SeeId[])

		const scopedInventoryForProduct = async () => {
			await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)
			const rows = await pgFind<InventoryDocument>(Inventory, tenantId, {
				productId,
				...(warehouseFilter(requestContext) ?? {}),
			})

			return aggregateInventoryByProductId(rows).get(productId)
		}

		const product =
			await this.documentController.getDocumentByField<ProductAPI>(
				requestContext,
				COLLECTION_NAMES.PRODUCTS,
				Product,
				{ fieldName: 'productId', fieldValue: productId },
			)

		if (!product) {
			return null
		}

		const inventoryItem = await scopedInventoryForProduct()
		const relationLookups = await this.getProductRelationLookups(requestContext)

		const mappedProduct: ProductRequestBody = this.productsMapper.mapProduct(
			product,
			inventoryItem,
			relationLookups,
		)

		return stripProductSeeFields(mappedProduct, productSee)
	}

	/** Read-only stock history of one product in the caller's warehouse scope (docs/reference/product-movements.md). */
	public async getProductMovements(
		productId: string,
		page: number,
		requestContext: RequestContext,
	): Promise<ProductMovementsPage> {
		const tenantId = this.getTenantId(requestContext)
		const emptyPage = {
			rows: [],
			page,
			pageSize: PRODUCT_MOVEMENTS_PAGE_SIZE,
			total: 0,
		}
		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			tenantId,
		)

		if (
			accessibleProductIds !== null &&
			!accessibleProductIds.includes(productId)
		) {
			return emptyPage
		}

		const scope = { productId, ...(warehouseFilter(requestContext) ?? {}) }
		// one snapshot: a sale committing between the two reads would shift every stock-after
		const [movings, inventoryRows] = await withSnapshot(tx =>
			Promise.all([
				// shortcut: loads every moving of the product in scope for the running balance; use a SQL window function if one product reaches tens of thousands
				pgFind<ProductStockMoving>(StockMoving, tenantId, scope, {
					// seq breaks createdAt ties (an invoice edit writes reversal + new sale in one transaction)
					sort: { createdAt: -1, seq: -1 },
					db: tx,
				}),
				pgFind<
					InventoryDocument & {
						createdAt: Date
						createdBy?: { displayName?: string }
					}
				>(Inventory, tenantId, scope, { db: tx }),
			]),
		)
		const firstInventoryRow = [...inventoryRows].sort(
			(a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
		)[0]
		const { rows: pageMovings, total } = pageMovingsWithStockAfter({
			movingsNewestFirst: movings.map(moving => ({
				...moving,
				quantity: Number(moving.quantity),
			})),
			currentStock: inventoryRows.map(row => ({
				warehouseId: row.warehouseId,
				quantity: Number(row.quantity ?? 0),
				averageCost: finiteCost(row.averageCost),
			})),
			page,
			opening: {
				createdAt: firstInventoryRow?.createdAt ?? new Date(),
				createdByName: firstInventoryRow?.createdBy?.displayName,
				// combined view: the opening is a sum over warehouses, so no single warehouse
				warehouseId:
					inventoryRows.length === 1 ? firstInventoryRow.warehouseId : '',
			},
		})
		const lookups = await this.loadProductMovementLookups(
			requestContext,
			pageMovings,
		)

		return {
			rows: pageMovings.map(moving =>
				toProductMovementRow(moving, productId, lookups),
			),
			page,
			pageSize: PRODUCT_MOVEMENTS_PAGE_SIZE,
			total,
		}
	}

	/** Invoices and warehouse names for one page only; invoice details stay hidden without that invoice SEE. */
	private async loadProductMovementLookups(
		requestContext: RequestContext,
		movings: ProductStockMoving[],
	): Promise<MovementLookups> {
		const tenantId = this.getTenantId(requestContext)
		const referenceIdsOf = (referenceType: string) => [
			...new Set(
				movings
					.filter(moving => moving.referenceType === referenceType)
					.map(moving => moving.referenceId),
			),
		]
		const sellingIds = referenceIdsOf(SELLING_INVOICE_REFERENCE)
		const buyingIds = referenceIdsOf(BUYING_INVOICE_REFERENCE)
		const warehouseIds = [
			...new Set(movings.map(moving => moving.warehouseId).filter(Boolean)),
		]
		const [canSeeSelling, canSeeBuying] = await Promise.all([
			canSeeResource(requestContext, COLLECTION_NAMES.INVOICES),
			canSeeResource(requestContext, COLLECTION_NAMES.BUYING_INVOICES),
		])

		const [sellingInvoices, buyingInvoices, warehouses] = await Promise.all([
			canSeeSelling && sellingIds.length
				? pgFind<IInvoice & { updatedAt: Date }>(Invoice, tenantId, {
						invoiceId: { $in: sellingIds },
					})
				: [],
			canSeeBuying && buyingIds.length
				? pgFind<IBuyingInvoice & { updatedAt: Date }>(
						BuyingInvoice,
						tenantId,
						{ buyingInvoiceId: { $in: buyingIds } },
					)
				: [],
			warehouseIds.length
				? pgFind<{ warehouseId: string; name: string }>(
						Warehouse,
						tenantId,
						{ warehouseId: { $in: warehouseIds } },
						{ select: { warehouseId: 1, name: 1 } },
					)
				: [],
		])

		const toMovementInvoice = (
			invoice: (IInvoice | IBuyingInvoice) & { updatedAt: Date },
			partyName: string | undefined,
		): MovementInvoice => ({
			invoiceNumber: invoice.invoiceNumber,
			status: invoice.status,
			partyName,
			paymentType: invoice.paymentType,
			invoiceCurrencyId: invoice.invoiceCurrencyId,
			currencyAmounts: (invoice.currencyAmounts ?? []).map(amount => ({
				currencyId: amount.currencyId,
				name: amount.name,
				internalCode: amount.internalCode,
				isPrimary: amount.isPrimary,
				exchangeRate: Number(amount.exchangeRate),
				amount: Number(amount.amount),
				paidAmount: Number(amount.paidAmount),
				remainingAmount: Number(amount.remainingAmount),
				subtotal: Number(amount.subtotal),
				tax: Number(amount.tax),
				discount: Number(amount.discount),
			})),
			items: (invoice.items ?? []).map(item => ({
				productId: item.productId,
				quantity: Number(item.quantity),
				unitPrice: Number(item.unitPrice),
			})),
			updatedAt: invoice.updatedAt,
		})

		return {
			sellingInvoicesById: new Map(
				sellingInvoices.map(invoice => [
					invoice.invoiceId,
					toMovementInvoice(invoice, invoice.customerName),
				]),
			),
			buyingInvoicesById: new Map(
				buyingInvoices.map(invoice => [
					invoice.buyingInvoiceId,
					toMovementInvoice(invoice, invoice.supplierName),
				]),
			),
			warehouseNamesById: new Map(
				warehouses.map(warehouse => [warehouse.warehouseId, warehouse.name]),
			),
			canSeeCost: (requestContext.see ?? []).includes(SEE.productsBuyingPrice),
		}
	}

	public async postProduct(
		requestBody: ProductRequestBody,
		requestContext: RequestContext,
	): Promise<CreateProductResponse | null> {
		await ensureSeeIds(requestContext, [SEE.productsAdd])
		const tenantContext = getTenantContext(requestContext)

		const {
			name,
			latinName,
			barcode,
			additionalBarcodes,
			internalCode,
			productFactoryCode,
			categoryId,
			supplierId,
			brandId,
			taxRate,
			unitId,
			price,
			status,
			attributes,
			images,
			description,
			quantity,
			minQuantity,
			warehouseId,
			shelfId,
		} = requestBody

		if (!name?.trim() && !latinName?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Product name or latin name is required',
			)
		}

		assertProductNameMaxLength(name, 'name')
		assertProductNameMaxLength(latinName, 'latinName')

		if (!price?.retailPrice && price?.retailPrice !== 0) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Product retail price is required',
			)
		}

		if (quantity === undefined || quantity === null || quantity < 0) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Product quantity is required',
			)
		}

		const productId = resolveSyncClientId(requestBody.productId)
		const normalizedBarcodes = normalizeProductBarcodes(
			productId,
			barcode,
			additionalBarcodes,
		)

		await assertNoTenantBarcodeCollision(
			tenantContext.tenantId,
			allBarcodes({ productId, ...normalizedBarcodes }),
			productId,
		)

		const existingById = await pgFindOne(Product, tenantContext.tenantId, {
			productId,
		})

		if (existingById) {
			return {
				_id: String(existingById._id),
				productId: existingById.productId,
			}
		}

		const scopedWarehouseId = requireWarehouseId(warehouseId)
		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (scopedWarehouseId !== operationalWarehouseId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Inventory warehouseId must match the selected operational warehouse.',
			)
		}

		ensureWarehouseAccess(requestContext, scopedWarehouseId)

		const currencySettings = await pgFindOne(
			CurrencySettings,
			tenantContext.tenantId,
			{
				tenantId: tenantContext.tenantId,
			},
			{ select: 'primaryCurrency secondaryCurrencies' },
		)
		const openingAverageCost = catalogCostToPrimary(
			price.purchasePrice,
			price.currency,
			ratesFromCurrencySettings(currencySettings),
		)

		const productData: ProductDocument = {
			productId,
			name,
			latinName,
			barcode: normalizedBarcodes.barcode,
			additionalBarcodes: normalizedBarcodes.additionalBarcodes,
			internalCode: internalCode?.trim(),
			productFactoryCode: productFactoryCode?.trim(),
			categoryId,
			supplierId,
			brandId,
			taxRate:
				taxRate !== undefined && taxRate !== null ? String(taxRate) : undefined,
			unitId,
			price: {
				purchasePrice: price.purchasePrice,
				retailPrice: price.retailPrice,
				wholesalePrice: price.wholesalePrice,
				semiWholesalePrice: price.semiWholesalePrice,
				discount: price.discount,
				currency: price.currency.trim(),
			},
			status: status ?? 'active',
			attributes,
			images,
			description: description?.trim(),
		}

		const inventoryData: InventoryDocument = {
			inventoryId: uuidv4(),
			productId: productData.productId,
			warehouseId: scopedWarehouseId,
			shelfId,
			quantity,
			minQuantity,
			...(openingAverageCost != null
				? { averageCost: openingAverageCost }
				: {}),
		}

		logger.info('Saving product to database....', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			productId: productData.productId,
			name: productData.name,
		})

		await this.runInTransaction(async session => {
			await this.documentController.createDocument(
				{
					collectionName: COLLECTION_NAMES.INVENTORY,
					data: inventoryData,
					session,
				},
				Inventory,
				requestContext,
			)

			await this.documentController.createDocument(
				{
					collectionName: COLLECTION_NAMES.PRODUCTS,
					data: productData,
					session,
				},
				Product,
				requestContext,
			)
		})

		logger.info('Product and inventory created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			productId: productData.productId,
			inventoryId: inventoryData.inventoryId,
			quantity,
		})

		await this.invalidateEntityCache(requestContext)

		return { _id: productData.productId }
	}

	public async patchProduct(
		productId: string,
		requestBody: ProductDocument,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.productsEdit])
		const allowedUpdates = normalizeProductPatchRequest(requestBody)
		const tenantContext = getTenantContext(requestContext)
		const existingProduct = await pgFindOne(Product, tenantContext.tenantId, {
			productId,
		})

		if (
			allowedUpdates.barcode !== undefined ||
			allowedUpdates.additionalBarcodes !== undefined
		) {
			const normalizedBarcodes = normalizeProductBarcodes(
				productId,
				allowedUpdates.barcode !== undefined
					? allowedUpdates.barcode
					: existingProduct?.barcode,
				allowedUpdates.additionalBarcodes !== undefined
					? allowedUpdates.additionalBarcodes
					: existingProduct?.additionalBarcodes,
			)

			allowedUpdates.barcode = normalizedBarcodes.barcode ?? ''
			allowedUpdates.additionalBarcodes = normalizedBarcodes.additionalBarcodes

			await assertNoTenantBarcodeCollision(
				tenantContext.tenantId,
				allBarcodes({ productId, ...normalizedBarcodes }),
				productId,
			)
		}

		await ensureProductPatchSee(requestContext, allowedUpdates, existingProduct)

		if (allowedUpdates.price) {
			if (!existingProduct) {
				throw new BusinessLogicError(
					ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
					'products not found.',
				)
			}

			allowedUpdates.price = mergeProductPricePatch(
				existingProduct.price,
				allowedUpdates.price,
			)
		}

		const previousPurchasePrice = existingProduct?.price?.purchasePrice
		const nextPurchasePrice = allowedUpdates.price?.purchasePrice
		const nextCurrency =
			allowedUpdates.price?.currency ?? existingProduct?.price?.currency
		const shouldSyncOpeningCost =
			nextPurchasePrice != null &&
			Number.isFinite(nextPurchasePrice) &&
			Number(previousPurchasePrice) !== Number(nextPurchasePrice)

		const persistProduct = (session?: DbTx) =>
			this.documentController.updateDocument(
				{
					collectionName: COLLECTION_NAMES.PRODUCTS,
					id: productId,
					session,
				},
				requestContext,
				Product,
				allowedUpdates,
			)

		const updateResponse = shouldSyncOpeningCost
			? await this.runInTransaction(async session => {
					await this.syncOpeningAverageCostOnPurchasePriceEdit(
						requestContext,
						productId,
						previousPurchasePrice,
						nextPurchasePrice,
						session,
						nextCurrency,
					)

					return persistProduct(session)
				})
			: await persistProduct()

		await this.invalidateEntityCache(requestContext)

		return updateResponse
	}

	/**
	 * Opening stock has no purchase history; catalog purchasePrice (converted to
	 * primary at edit time) is its cost basis. Purchase and transfer_in establish
	 * WAC per warehouse and must not be overwritten. Cancelled purchases
	 * (return_out on the same reference) do not lock the warehouse.
	 */
	private async syncOpeningAverageCostOnPurchasePriceEdit(
		requestContext: RequestContext,
		productId: string,
		previousPurchasePrice: number | undefined,
		nextPurchasePrice: number | undefined,
		session: DbTx,
		currencyCode?: string,
	) {
		const tenantContext = getTenantContext(requestContext)
		const currencySettings = await pgFindOne(
			CurrencySettings,
			tenantContext.tenantId,
			{
				tenantId: tenantContext.tenantId,
			},
			{ select: 'primaryCurrency secondaryCurrencies' },
		)
		const openingCost = catalogCostToPrimary(
			nextPurchasePrice,
			currencyCode,
			ratesFromCurrencySettings(currencySettings),
		)

		if (
			openingCost == null ||
			Number(previousPurchasePrice) === Number(nextPurchasePrice)
		) {
			return
		}

		const movings = (await pgFind(
			StockMoving,
			tenantContext.tenantId,
			{
				productId,
				type: { $in: [...ESTABLISHED_COST_MOVING_TYPES, 'return_out'] },
			},
			{ select: 'warehouseId type referenceId referenceType', db: session },
		)) as Array<{
			warehouseId: string
			type?: string
			referenceId: string
			referenceType?: string
		}>
		const establishedWarehouseIds = [
			...establishedWarehouseIdsFromMovings(movings),
		]

		await pgUpdateMany(
			Inventory,
			tenantContext.tenantId,
			{
				productId,
				...(establishedWarehouseIds.length
					? { warehouseId: { $nin: establishedWarehouseIds } }
					: {}),
			},
			{ $set: { averageCost: openingCost } },
			session,
		)
	}

	public async generateProductBarcode(
		productId: string,
		requestContext: RequestContext,
	) {
		const { tenantId } = getTenantContext(requestContext)

		return ensurePrintableProductBarcode(productId, requestContext, {
			findProduct: (id, scopeTenantId) =>
				pgFindOne(Product, scopeTenantId, { productId: id }),
			assertBarcodeAvailable: barcode =>
				assertNoTenantBarcodeCollision(tenantId, [barcode], productId),
			persistBarcode: async (id, barcode) => {
				await this.documentController.updateDocument(
					{
						collectionName: COLLECTION_NAMES.PRODUCTS,
						id,
					},
					requestContext,
					Product,
					{ barcode },
				)

				await this.invalidateEntityCache(requestContext)
			},
		})
	}

	public async deleteProduct(
		productId: string,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.productsDelete])

		const tenantContext = getTenantContext(requestContext)

		await assertProductDeletable(tenantContext.tenantId, productId)

		const deleteResponse = await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.PRODUCTS, id: productId },
			requestContext,
			Product,
		)

		await deleteProductInventory(tenantContext.tenantId, [productId])
		await this.invalidateEntityCache(requestContext)

		return deleteResponse
	}

	public async bulkDeleteProducts(
		productIds: string[],
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.productsDelete])

		const tenantContext = getTenantContext(requestContext)
		const ids = [...new Set(productIds.filter(Boolean))]
		const blocked = await findProductDeleteBlocks(tenantContext.tenantId, ids)
		const deleted: string[] = []
		const blockedRows: Array<{ productId: string; reason: string }> = []

		for (const productId of ids) {
			const reason = blocked.get(productId)

			if (reason) {
				blockedRows.push({ productId, reason })

				continue
			}

			try {
				await this.documentController.deleteDocument(
					{ collectionName: COLLECTION_NAMES.PRODUCTS, id: productId },
					requestContext,
					Product,
				)

				deleted.push(productId)
			} catch {
				blockedRows.push({
					productId,
					reason: 'Product could not be deleted.',
				})
			}
		}

		if (deleted.length) {
			await deleteProductInventory(tenantContext.tenantId, deleted)

			await this.invalidateEntityCache(requestContext)
		}

		return { deleted, blocked: blockedRows }
	}

	public async bulkEditProducts(
		requestBody: unknown,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.productsEdit])

		const { productIds, productPatch, minQuantity, warehouseId } =
			parseBulkEditProductsBody(requestBody)

		const updated: string[] = []
		const blocked: Array<{ productId: string; reason: string }> = []

		for (const productId of productIds) {
			try {
				if (productPatch) {
					await this.patchProduct(
						productId,
						productPatch as ProductDocument,
						requestContext,
					)
				}

				if (minQuantity !== undefined && warehouseId) {
					await this.patchInventoryByProductId(
						productId,
						{ warehouseId, minQuantity },
						requestContext,
					)
				}

				updated.push(productId)
			} catch (error) {
				// note: product patch may already have applied if inventory step fails;
				// upgrade: one txn per product covering both writes.
				blocked.push({
					productId,
					reason:
						error instanceof Error
							? error.message
							: 'Product could not be updated.',
				})
			}
		}

		return { updated, blocked }
	}

	public async getDailyActionsExcel(
		requestContext: RequestContext,
		dailyActionFilterQuery: DailyActionFilterQuery,
	): Promise<Workbook> {
		const { data: dailyActions } = await this.getDailyActions(
			requestContext,
			dailyActionFilterQuery,
		)

		return generateDailyActionsExcel(dailyActions)
	}

	public async getInventoryByProductId(
		requestContext: RequestContext,
		productId: string,
		warehouseId: string,
		session?: DbTx,
	): Promise<InventoryDocument | null> {
		const tenantId = this.getTenantId(requestContext)
		const scopedWarehouseId = requireWarehouseId(warehouseId)

		ensureWarehouseAccess(requestContext, scopedWarehouseId)

		return (await pgFindOne(
			Inventory,
			tenantId,
			{ productId, warehouseId: scopedWarehouseId },
			{ db: session },
		)) as unknown as InventoryDocument | null
	}

	/** Group 1 (money + stock) lives in Postgres: one Postgres transaction. */
	public async runInTransaction<T>(
		work: (session: DbTx) => Promise<T>,
	): Promise<T> {
		return inTransaction(undefined, work)
	}

	/**
	 * Atomically adjusts Inventory.quantity and recomputes availableQuantity as
	 * max(0, quantity - reservedQuantity). Upserts on first write.
	 * Permission: inventory update (or create via invoice/buyingInvoice implicit write).
	 */
	public async atomicAdjustInventoryQuantity(
		requestContext: RequestContext,
		params: {
			productId: string
			warehouseId: string
			quantityDelta: number
			/** ACL-only: destination leg of warehouse transfer (outside working scope). */
			accessMode?: 'operational' | 'acl'
			/** Seed averageCost on upsert when missing (warehouse transfer in). */
			seedAverageCost?: number
			/**
			 * Skip the stock gate. Reversals (cancelling a posted purchase) must always
			 * be able to unwind a document, even when the goods have since been sold and
			 * the row goes negative.
			 */
			allowNegative?: boolean
		},
		session: DbTx,
	): Promise<InventoryDocument> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const tenantContext = getTenantContext(requestContext)
		const warehouseId = requireWarehouseId(params.warehouseId)

		if (params.accessMode === 'acl') {
			ensureWarehouseAcl(requestContext, warehouseId)
		} else {
			ensureWarehouseAccess(requestContext, warehouseId)
			const operationalWarehouseId =
				requireOperationalWarehouseId(requestContext)

			if (warehouseId !== operationalWarehouseId) {
				throw new AuthorizationError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					'Stock changes require the operational warehouse to match warehouseId.',
				)
			}
		}

		return (await adjustInventoryQuantity(session, {
			tenantId: tenantContext.tenantId,
			productId: params.productId,
			warehouseId,
			quantityDelta: params.quantityDelta,
			allowNegative: params.allowNegative,
			seedAverageCost: params.seedAverageCost,
			actor: inventoryActor(requestContext),
		})) as unknown as InventoryDocument
	}

	/**
	 * Purchase adjust: qty + weighted moving averageCost in one pipeline update so
	 * concurrent purchases cannot race on averageCost. availableQuantity =
	 * max(0, newQuantity - reservedQuantity).
	 */
	public async atomicPurchaseInventoryAdjustment(
		requestContext: RequestContext,
		params: {
			productId: string
			warehouseId: string
			purchaseQuantity: number
			purchaseUnitPrice: number
		},
		session: DbTx,
	): Promise<InventoryDocument> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const tenantContext = getTenantContext(requestContext)
		const warehouseId = requireWarehouseId(params.warehouseId)

		ensureWarehouseAccess(requestContext, warehouseId)
		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (warehouseId !== operationalWarehouseId) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Stock changes require the operational warehouse to match warehouseId.',
			)
		}

		return (await purchaseInventoryAdjustment(session, {
			tenantId: tenantContext.tenantId,
			productId: params.productId,
			warehouseId,
			purchaseQuantity: params.purchaseQuantity,
			purchaseUnitPrice: params.purchaseUnitPrice,
			actor: inventoryActor(requestContext),
		})) as unknown as InventoryDocument
	}

	public async getInventoryByProductAcrossAcl(
		productId: string,
		requestContext: RequestContext,
	): Promise<
		Array<{
			warehouseId: string
			quantity: number
			availableQuantity: number
		}>
	> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const tenantId = this.getTenantId(requestContext)
		const rows = (await pgFind(
			Inventory,
			tenantId,
			{ productId, ...(warehouseAclFilter(requestContext) ?? {}) },
			{ select: 'warehouseId quantity availableQuantity' },
		)) as Array<{
			warehouseId?: string
			quantity?: number
			availableQuantity?: number
		}>

		return rows
			.filter(row => Boolean(row.warehouseId))
			.map(row => ({
				warehouseId: row.warehouseId as string,
				quantity: Number(row.quantity ?? 0),
				availableQuantity: Number(row.availableQuantity ?? 0),
			}))
	}

	public async postWarehouseTransfer(
		requestBody: {
			productId?: string
			toWarehouseId?: string
			fromWarehouseId?: string
			quantity?: number
			items?: Array<{ productId?: string; quantity?: number }>
		},
		requestContext: RequestContext,
	): Promise<{
		referenceId: string
		fromWarehouseId: string
		toWarehouseId: string
		items: Array<{ productId: string; quantity: number }>
	}> {
		await ensureSeeIds(requestContext, [SEE.productsEditQuantity])
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const items = this.normalizeWarehouseTransferItems(requestBody)
		const toWarehouseId = requireWarehouseId(requestBody.toWarehouseId)
		const fromWarehouseId = requireOperationalWarehouseId(requestContext)

		if (
			requestBody.fromWarehouseId &&
			requireWarehouseId(requestBody.fromWarehouseId) !== fromWarehouseId
		) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'fromWarehouseId must match the selected operational warehouse.',
			)
		}

		if (fromWarehouseId === toWarehouseId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Source and destination warehouses must be different.',
			)
		}

		ensureWarehouseAcl(requestContext, fromWarehouseId)
		ensureWarehouseAcl(requestContext, toWarehouseId)

		const tenantId = this.getTenantId(requestContext)
		const { fromName, toName } = await this.resolveWarehouseTransferNames(
			tenantId,
			fromWarehouseId,
			toWarehouseId,
		)

		await this.ensureWarehouseTransferProductsExist(
			tenantId,
			items.map(item => item.productId),
		)

		const referenceId = uuidv4()

		await this.runInTransaction(async session => {
			await this.applyWarehouseTransferItems(
				requestContext,
				{
					referenceId,
					fromWarehouseId,
					toWarehouseId,
					fromName,
					toName,
					items,
				},
				session,
			)
		})

		return {
			referenceId,
			fromWarehouseId,
			toWarehouseId,
			items,
		}
	}

	public async getWarehouseTransfer(
		referenceId: string,
		requestContext: RequestContext,
	) {
		const detail = await this.loadWarehouseTransferDetail(
			referenceId.trim(),
			requestContext,
		)

		if (!detail) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Warehouse transfer not found.',
			)
		}

		return detail
	}

	public async patchWarehouseTransfer(
		referenceId: string,
		requestBody: {
			toWarehouseId?: string
			items?: Array<{ productId?: string; quantity?: number }>
		},
		requestContext: RequestContext,
	): Promise<{
		referenceId: string
		fromWarehouseId: string
		toWarehouseId: string
		items: Array<{ productId: string; quantity: number }>
	}> {
		await ensureSeeIds(requestContext, [SEE.productsEditQuantity])
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const existing = await this.loadWarehouseTransferDetail(
			referenceId.trim(),
			requestContext,
		)

		if (!existing) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Warehouse transfer not found.',
			)
		}

		if (!existing.editable) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'This warehouse transfer cannot be edited in the current warehouse scope.',
			)
		}

		const items = this.normalizeWarehouseTransferItems({
			items: requestBody.items ?? existing.items,
		})
		const fromWarehouseId = existing.fromWarehouseId
		const toWarehouseId = requireWarehouseId(
			requestBody.toWarehouseId ?? existing.toWarehouseId,
		)
		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (operationalWarehouseId !== fromWarehouseId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Editing requires the operational warehouse to match the transfer source.',
			)
		}

		if (fromWarehouseId === toWarehouseId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Source and destination warehouses must be different.',
			)
		}

		ensureWarehouseAcl(requestContext, fromWarehouseId)
		ensureWarehouseAcl(requestContext, toWarehouseId)

		const tenantId = this.getTenantId(requestContext)
		const { fromName, toName } = await this.resolveWarehouseTransferNames(
			tenantId,
			fromWarehouseId,
			toWarehouseId,
		)

		await this.ensureWarehouseTransferProductsExist(
			tenantId,
			items.map(item => item.productId),
		)

		await this.runInTransaction(async session => {
			await this.claimWarehouseTransferLegs(tenantId, existing, session)

			await this.reverseWarehouseTransferItems(
				requestContext,
				existing,
				session,
			)

			await this.applyWarehouseTransferItems(
				requestContext,
				{
					referenceId: existing.referenceId,
					fromWarehouseId,
					toWarehouseId,
					fromName,
					toName,
					items,
				},
				session,
			)
		})

		return {
			referenceId: existing.referenceId,
			fromWarehouseId,
			toWarehouseId,
			items,
		}
	}

	public async deleteWarehouseTransfer(
		referenceId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.productsEditQuantity])
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const existing = await this.loadWarehouseTransferDetail(
			referenceId.trim(),
			requestContext,
		)

		if (!existing) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Warehouse transfer not found.',
			)
		}

		if (!existing.editable) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'This warehouse transfer cannot be deleted in the current warehouse scope.',
			)
		}

		const fromWarehouseId = existing.fromWarehouseId
		const toWarehouseId = existing.toWarehouseId
		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (operationalWarehouseId !== fromWarehouseId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Deleting requires the operational warehouse to match the transfer source.',
			)
		}

		ensureWarehouseAcl(requestContext, fromWarehouseId)
		ensureWarehouseAcl(requestContext, toWarehouseId)

		const tenantId = this.getTenantId(requestContext)

		await this.runInTransaction(async session => {
			await this.claimWarehouseTransferLegs(tenantId, existing, session)

			await this.reverseWarehouseTransferItems(
				requestContext,
				existing,
				session,
			)
		})
	}

	public async getWarehouseTransfers(
		requestContext: RequestContext,
		filters: { invoiceDateFrom?: string; invoiceDateTo?: string } = {},
	): Promise<{
		data: Array<{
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
		}>
		totalCount: number
	}> {
		const tenantId = this.getTenantId(requestContext)
		const invoiceDateFrom = getInvoiceDateBoundary(
			filters.invoiceDateFrom,
			'start',
		)
		const invoiceDateTo = getInvoiceDateBoundary(filters.invoiceDateTo, 'end')
		const createdAtFilter =
			invoiceDateFrom || invoiceDateTo
				? {
						'createdBy.createdAt': {
							...(invoiceDateFrom ? { $gte: invoiceDateFrom } : {}),
							...(invoiceDateTo ? { $lte: invoiceDateTo } : {}),
						},
					}
				: {}

		const movings = (await pgFind(
			StockMoving,
			tenantId,
			{
				referenceType: 'warehouse_transfer',
				type: { $in: ['transfer_out', 'transfer_in'] },
				...createdAtFilter,
			},
			{ sort: { 'createdBy.createdAt': 'desc' } },
		)) as unknown as Array<{
			referenceId: string
			referenceType?: string
			type?: string
			productId: string
			warehouseId: string
			quantity: number
			createdAt?: Date
			createdBy?: {
				_id?: string
				displayName?: string
				createdAt?: Date
			}
			note?: string
		}>

		const grouped = groupWarehouseTransferMovings(
			movings.map(moving => ({
				...moving,
				createdAt: moving.createdBy?.createdAt ?? moving.createdAt,
			})),
		)
		const effective = getEffectiveWarehouseIds(requestContext)
		const scoped =
			effective === null
				? grouped
				: grouped.filter(
						row =>
							effective.includes(row.fromWarehouseId) ||
							effective.includes(row.toWarehouseId),
					)

		const mapped = await this.mapGroupedWarehouseTransfers(
			requestContext,
			tenantId,
			scoped,
		)

		return { data: mapped, totalCount: mapped.length }
	}

	private normalizeWarehouseTransferItems(requestBody: {
		productId?: string
		quantity?: number
		items?: Array<{ productId?: string; quantity?: number }>
	}): Array<{ productId: string; quantity: number }> {
		const rawItems =
			requestBody.items && requestBody.items.length > 0
				? requestBody.items
				: [
						{
							productId: requestBody.productId,
							quantity: requestBody.quantity,
						},
					]

		// Every item costs four writes inside one transaction; cap it so a single
		// request cannot hold a transaction open indefinitely.
		if (rawItems.length > MAX_WAREHOUSE_TRANSFER_ITEMS) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				`A warehouse transfer cannot contain more than ${MAX_WAREHOUSE_TRANSFER_ITEMS} products.`,
			)
		}

		const byProduct = new Map<string, number>()

		for (const raw of rawItems) {
			const productId = raw.productId?.trim()
			const quantity = Number(raw.quantity)

			if (!productId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'productId is required.',
				)
			}

			if (!Number.isFinite(quantity) || quantity <= 0) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'quantity must be greater than 0.',
				)
			}

			byProduct.set(productId, (byProduct.get(productId) ?? 0) + quantity)
		}

		const items = [...byProduct.entries()].map(([productId, quantity]) => ({
			productId,
			quantity,
		}))

		if (items.length === 0) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'At least one product is required.',
			)
		}

		return items
	}

	private async resolveWarehouseTransferNames(
		tenantId: string,
		fromWarehouseId: string,
		toWarehouseId: string,
	) {
		const warehouses = await (pgFind(
			Warehouse,
			tenantId,
			{
				warehouseId: { $in: [fromWarehouseId, toWarehouseId] },
			},
			{ select: 'warehouseId name' },
		) as unknown as Promise<Array<{ warehouseId: string; name?: string }>>)

		const warehouseNameById = new Map(
			warehouses.map(row => [
				row.warehouseId,
				row.name?.trim() || row.warehouseId,
			]),
		)

		if (
			!warehouseNameById.has(fromWarehouseId) ||
			!warehouseNameById.has(toWarehouseId)
		) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Warehouse not found.',
			)
		}

		return {
			fromName: warehouseNameById.get(fromWarehouseId)!,
			toName: warehouseNameById.get(toWarehouseId)!,
		}
	}

	private async ensureWarehouseTransferProductsExist(
		tenantId: string,
		productIds: string[],
	) {
		const products = await (pgFind(
			Product,
			tenantId,
			{ productId: { $in: productIds } },
			{ select: 'productId' },
		) as unknown as Promise<Array<{ productId: string }>>)

		const found = new Set(products.map(product => product.productId))
		const missing = productIds.filter(productId => !found.has(productId))

		if (missing.length > 0) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				`Product not found: ${missing[0]}.`,
			)
		}
	}

	private async applyWarehouseTransferItems(
		requestContext: RequestContext,
		params: {
			referenceId: string
			fromWarehouseId: string
			toWarehouseId: string
			fromName: string
			toName: string
			items: Array<{ productId: string; quantity: number }>
		},
		session: DbTx,
	) {
		const note = `${params.fromName} → ${params.toName}`

		for (const item of params.items) {
			const sourceInventory = await this.getInventoryByProductId(
				requestContext,
				item.productId,
				params.fromWarehouseId,
				session,
			)

			if (!sourceInventory) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					`No inventory record found for product ${item.productId}.`,
				)
			}

			// note: reserved/availableQuantity is unused; gate on quantity. Upgrade when reservations are written.
			const sourceQty = Number(sourceInventory.quantity ?? 0)

			if (sourceQty < item.quantity) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					`Insufficient stock for ${item.productId}. Available: ${Math.max(0, sourceQty)}, requested: ${item.quantity}.`,
				)
			}

			const unitCost = finiteCost(sourceInventory.averageCost)

			await this.atomicAdjustInventoryQuantity(
				requestContext,
				{
					productId: item.productId,
					warehouseId: params.fromWarehouseId,
					quantityDelta: -item.quantity,
				},
				session,
			)

			await this.atomicAdjustInventoryQuantity(
				requestContext,
				{
					productId: item.productId,
					warehouseId: params.toWarehouseId,
					quantityDelta: item.quantity,
					accessMode: 'acl',
					// note: an uncosted source row must not dilute the destination's
					// averageCost towards zero, so only seed a real cost.
					seedAverageCost: unitCost,
				},
				session,
			)

			await this.documentController.createDocument(
				{
					collectionName: COLLECTION_NAMES.STOCK_MOVINGS,
					data: {
						stockMovingId: uuidv4(),
						productId: item.productId,
						warehouseId: params.fromWarehouseId,
						type: 'transfer_out',
						quantity: item.quantity,
						...(unitCost != null ? { unitCost } : {}),
						referenceType: 'warehouse_transfer',
						referenceId: params.referenceId,
						note,
					},
					session,
				},
				StockMoving,
				requestContext,
			)

			await this.documentController.createDocument(
				{
					collectionName: COLLECTION_NAMES.STOCK_MOVINGS,
					data: {
						stockMovingId: uuidv4(),
						productId: item.productId,
						warehouseId: params.toWarehouseId,
						type: 'transfer_in',
						quantity: item.quantity,
						...(unitCost != null ? { unitCost } : {}),
						referenceType: 'warehouse_transfer',
						referenceId: params.referenceId,
						note,
					},
					session,
				},
				StockMoving,
				requestContext,
			)
		}
	}

	/**
	 * Removes the transfer's legs inside the caller's transaction and fails unless
	 * this call is the one that removed them. The transfer was loaded before the
	 * transaction opened, so this is what stops a concurrent edit or a double-clicked
	 * delete from reversing the same transfer twice and inventing stock.
	 */
	/**
	 * Removes the transfer's legs inside the caller's transaction and fails unless
	 * this call is the one that removed them (see db/repos/inventory.ts).
	 */
	private async claimWarehouseTransferLegs(
		tenantId: string,
		existing: {
			referenceId: string
			fromWarehouseId: string
			toWarehouseId: string
			items: Array<{ productId: string; quantity: number }>
		},
		session: DbTx,
	): Promise<void> {
		await claimTransferLegs(session, tenantId, existing)
	}

	private async reverseWarehouseTransferItems(
		requestContext: RequestContext,
		existing: {
			fromWarehouseId: string
			toWarehouseId: string
			items: Array<{ productId: string; quantity: number }>
		},
		session: DbTx,
	) {
		for (const item of existing.items) {
			try {
				await this.atomicAdjustInventoryQuantity(
					requestContext,
					{
						productId: item.productId,
						warehouseId: existing.toWarehouseId,
						quantityDelta: -item.quantity,
						accessMode: 'acl',
					},
					session,
				)
			} catch (error) {
				if (
					error instanceof BusinessLogicError &&
					error.message.startsWith('Insufficient stock')
				) {
					throw new BusinessLogicError(
						ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
						`Cannot reverse transfer: destination stock for ${item.productId} is insufficient.`,
					)
				}

				throw error
			}

			// Keep source averageCost; do not seed from dest (avoids clobbering COGS).
			await this.atomicAdjustInventoryQuantity(
				requestContext,
				{
					productId: item.productId,
					warehouseId: existing.fromWarehouseId,
					quantityDelta: item.quantity,
				},
				session,
			)
		}
	}

	private isWarehouseTransferEditable(
		requestContext: RequestContext,
		fromWarehouseId: string,
		toWarehouseId: string,
	) {
		try {
			ensureWarehouseAcl(requestContext, fromWarehouseId)
			ensureWarehouseAcl(requestContext, toWarehouseId)

			return requireOperationalWarehouseId(requestContext) === fromWarehouseId
		} catch {
			return false
		}
	}

	private async mapGroupedWarehouseTransfers(
		requestContext: RequestContext,
		tenantId: string,
		scoped: ReturnType<typeof groupWarehouseTransferMovings>,
	) {
		const productIds = [
			...new Set(scoped.flatMap(row => row.items.map(item => item.productId))),
		]
		const warehouseIds = [
			...new Set(
				scoped.flatMap(row => [row.fromWarehouseId, row.toWarehouseId]),
			),
		]

		const [products, warehouses] = await Promise.all([
			productIds.length === 0
				? Promise.resolve([])
				: (pgFind(
						Product,
						tenantId,
						{ productId: { $in: productIds } },
						{ select: 'productId name unitId' },
					) as unknown as Promise<
						Array<{ productId: string; name?: string; unitId?: string }>
					>),
			warehouseIds.length === 0
				? Promise.resolve([])
				: (pgFind(
						Warehouse,
						tenantId,
						{ warehouseId: { $in: warehouseIds } },
						{ select: 'warehouseId name' },
					) as unknown as Promise<
						Array<{ warehouseId: string; name?: string }>
					>),
		])

		const unitIds = [
			...new Set(
				products
					.map(product => product.unitId)
					.filter((id): id is string => Boolean(id)),
			),
		]
		const units =
			unitIds.length === 0
				? []
				: await (pgFind(
						Unit,
						tenantId,
						{ unitId: { $in: unitIds } },
						{ select: 'unitId name' },
					) as unknown as Promise<Array<{ unitId: string; name?: string }>>)

		const productById = new Map(products.map(row => [row.productId, row]))
		const warehouseById = new Map(
			warehouses.map(row => [
				row.warehouseId,
				row.name?.trim() || row.warehouseId,
			]),
		)
		const unitById = new Map(
			units.map(row => [row.unitId, row.name?.trim() || undefined]),
		)

		return scoped.map(row => {
			const createdAtDate = new Date(row.createdAt)
			const createdAt = Number.isNaN(createdAtDate.getTime())
				? new Date(0).toISOString()
				: createdAtDate.toISOString()
			const items = row.items.map(item => {
				const product = productById.get(item.productId)

				return {
					productId: item.productId,
					productName: product?.name?.trim() || item.productId,
					quantity: item.quantity,
					unitName: product?.unitId ? unitById.get(product.unitId) : undefined,
				}
			})

			return {
				referenceId: row.referenceId,
				fromWarehouseId: row.fromWarehouseId,
				fromWarehouseName:
					warehouseById.get(row.fromWarehouseId) || row.fromWarehouseId,
				toWarehouseId: row.toWarehouseId,
				toWarehouseName:
					warehouseById.get(row.toWarehouseId) || row.toWarehouseId,
				createdAt,
				createdByName: row.createdBy?.displayName?.trim() || undefined,
				editable: this.isWarehouseTransferEditable(
					requestContext,
					row.fromWarehouseId,
					row.toWarehouseId,
				),
				note: row.note,
				items,
				totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
			}
		})
	}

	private async loadWarehouseTransferDetail(
		referenceId: string,
		requestContext: RequestContext,
	) {
		if (!referenceId) return null

		const tenantId = this.getTenantId(requestContext)
		const movings = (await pgFind(StockMoving, tenantId, {
			referenceType: 'warehouse_transfer',
			referenceId,
			type: { $in: ['transfer_out', 'transfer_in'] },
		})) as unknown as Array<{
			referenceId: string
			referenceType?: string
			type?: string
			productId: string
			warehouseId: string
			quantity: number
			createdAt?: Date
			createdBy?: {
				_id?: string
				displayName?: string
				createdAt?: Date
			}
			note?: string
		}>

		if (movings.length === 0) return null

		const grouped = groupWarehouseTransferMovings(
			movings.map(moving => ({
				...moving,
				createdAt: moving.createdBy?.createdAt ?? moving.createdAt,
			})),
		)

		if (grouped.length === 0) {
			// note: mismatched transfer_out/in legs are omitted by groupWarehouseTransferMovings.
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Warehouse transfer data is incomplete or corrupt and cannot be opened.',
			)
		}

		const [detail] = await this.mapGroupedWarehouseTransfers(
			requestContext,
			tenantId,
			grouped,
		)

		const effective = getEffectiveWarehouseIds(requestContext)

		if (
			effective !== null &&
			!effective.includes(detail.fromWarehouseId) &&
			!effective.includes(detail.toWarehouseId)
		) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'You do not have access to this warehouse transfer.',
			)
		}

		return detail
	}

	private async resolveLatestInvoiceNumber(
		requestContext: RequestContext,
	): Promise<number> {
		return latestInvoiceSequence(this.getTenantId(requestContext), 'selling')
	}

	public async resolveNextInvoiceNumber(
		requestContext: RequestContext,
	): Promise<number> {
		return nextInvoiceSequence(this.getTenantId(requestContext), 'selling')
	}

	/**
	 * Server-side allocation as SI-000001 / BI-000001.
	 * Accepts a client-prefixed number only when unused (offline reserved blocks).
	 * Ignores bare numeric client drafts that caused "already in use" races.
	 * Serialized per tenant by a transaction lock (INV-NUM-1); pass the create's tx.
	 */
	public async allocateInvoiceNumberForCreate(
		requestContext: RequestContext,
		prefix: InvoiceNumberPrefix,
		requestedNumber: string | undefined,
		_model: typeof Invoice | typeof BuyingInvoice,
		session?: DbTx,
	): Promise<string> {
		return allocateInvoiceNumber(
			getTenantContext(requestContext).tenantId,
			prefix,
			requestedNumber,
			session,
		)
	}

	private async allocateOfflineInvoiceBlock(
		requestContext: RequestContext,
	): Promise<{ nextInvoiceNumber: number; invoiceNumberBlockEnd: number }> {
		const { blockStart, blockEnd } = await allocateOfflineBlock(
			this.getTenantId(requestContext),
			'selling',
			OFFLINE_INVOICE_NUMBER_BLOCK,
		)

		return { nextInvoiceNumber: blockStart, invoiceNumberBlockEnd: blockEnd }
	}

	private async allocateOfflineBuyingInvoiceBlock(
		requestContext: RequestContext,
	): Promise<{
		nextBuyingInvoiceNumber: number
		buyingInvoiceNumberBlockEnd: number
	}> {
		const { blockStart, blockEnd } = await allocateOfflineBlock(
			this.getTenantId(requestContext),
			'buying',
			OFFLINE_INVOICE_NUMBER_BLOCK,
		)

		return {
			nextBuyingInvoiceNumber: blockStart,
			buyingInvoiceNumberBlockEnd: blockEnd,
		}
	}

	public buildCustomerInvoiceSummary(
		invoices: Array<Record<string, any>>,
		customerEntries: DailyActionResponse['data'] = [],
		rates: readonly CostCurrencyRate[] = [],
	): CustomerInvoiceSummary {
		let totalInvoiced = 0
		let totalPaid = 0
		let paidCount = 0
		let unpaidCount = 0

		for (const invoice of invoices) {
			const status = String(invoice.status ?? InvoiceStatus.CONFIRMED)

			if (BALANCE_EXCLUDED_INVOICE_STATUSES.includes(status)) continue

			const { grandTotal, paidAmount } =
				getPrimaryInvoiceCurrencyAmounts(invoice)

			totalInvoiced += grandTotal
			totalPaid += paidAmount

			const uiStatus = mapInvoiceFiltersToUiStatus(invoice)

			if (uiStatus === InvoiceUiStatus.PAID) {
				paidCount += 1
			} else if (
				uiStatus === InvoiceUiStatus.CREDIT ||
				uiStatus === InvoiceUiStatus.PARTIAL
			) {
				unpaidCount += 1
			}
		}

		totalInvoiced += this.sumActionAmounts(
			customerEntries,
			DailyActionType.SELLING_ENTRY,
			rates,
		)

		totalInvoiced += this.sumActionAmounts(
			customerEntries,
			DailyActionType.PAYMENT_ENTRY,
			rates,
		)

		totalPaid += this.sumActionAmounts(
			customerEntries,
			DailyActionType.RECEIPT_ENTRY,
			rates,
		)

		const totalReceivable = totalInvoiced - totalPaid

		return {
			totalInvoiced,
			totalPaid,
			totalReceivable,
			paidCount,
			unpaidCount,
		}
	}

	public buildSupplierInvoiceSummary(
		invoices: Array<Record<string, any>>,
		supplierEntries: DailyActionResponse['data'] = [],
		rates: readonly CostCurrencyRate[] = [],
	): SupplierInvoiceSummary {
		let totalInvoiced = 0
		let totalPaid = 0
		let paidCount = 0
		let unpaidCount = 0

		for (const invoice of invoices) {
			const status = String(invoice.status ?? InvoiceStatus.CONFIRMED)

			if (BALANCE_EXCLUDED_INVOICE_STATUSES.includes(status)) continue

			const { grandTotal, paidAmount } =
				getPrimaryInvoiceCurrencyAmounts(invoice)

			totalInvoiced += grandTotal
			totalPaid += paidAmount

			const uiStatus = mapInvoiceFiltersToUiStatus(invoice)

			if (uiStatus === InvoiceUiStatus.PAID) {
				paidCount += 1
			} else if (
				uiStatus === InvoiceUiStatus.CREDIT ||
				uiStatus === InvoiceUiStatus.PARTIAL
			) {
				unpaidCount += 1
			}
		}

		totalInvoiced += this.sumActionAmounts(
			supplierEntries,
			DailyActionType.BUYING_ENTRY,
			rates,
		)

		// Same direction as the activity row: a supplier receipt adds, a payment subtracts.
		totalInvoiced += this.sumActionAmounts(
			supplierEntries,
			DailyActionType.RECEIPT_ENTRY,
			rates,
		)

		totalPaid += this.sumActionAmounts(
			supplierEntries,
			DailyActionType.PAYMENT_ENTRY,
			rates,
		)

		const totalPayable = totalInvoiced - totalPaid

		return {
			totalInvoiced,
			totalPaid,
			totalPayable,
			paidCount,
			unpaidCount,
		}
	}

	public async buildInvoiceCurrencyAmounts(
		tenantId: string,
		totals: {
			grandTotal: number
			paidAmount: number
			remainingAmount: number
			subtotal: number
			tax: number
			discount: number
		},
	) {
		const settings = await pgFindOne<ICurrencySettings>(
			CurrencySettings,
			tenantId,
			{ tenantId },
		)

		if (!settings?.primaryCurrency) {
			return []
		}

		const currencies: Array<
			ICurrencySettingItem & { exchangeRate: number; isPrimary: boolean }
		> = [
			{
				...settings.primaryCurrency,
				exchangeRate: 1,
				isPrimary: true,
			},
			...(settings.secondaryCurrencies ?? []).map(secondary => ({
				...secondary,
				exchangeRate: secondary.exchangeRate ?? 1,
				isPrimary: false,
			})),
		]

		return currencies.map(currency => ({
			currencyId: currency.currencyId,
			name: currency.name,
			internalCode: currency.internalCode,
			exchangeRate: currency.exchangeRate,
			isPrimary: currency.isPrimary,
			amount: totals.grandTotal * currency.exchangeRate,
			paidAmount: totals.paidAmount * currency.exchangeRate,
			remainingAmount: totals.remainingAmount * currency.exchangeRate,
			subtotal: totals.subtotal * currency.exchangeRate,
			tax: totals.tax * currency.exchangeRate,
			discount: totals.discount * currency.exchangeRate,
		}))
	}

	public async resolveNextBuyingInvoiceNumber(
		requestContext: RequestContext,
	): Promise<number> {
		return nextInvoiceSequence(this.getTenantId(requestContext), 'buying')
	}

	public async getInventory(
		requestContext: RequestContext,
	): Promise<InventoryDocument[]> {
		const tenantId = this.getTenantId(requestContext)
		const warehouse = warehouseFilter(requestContext)

		if (warehouse === null) {
			const { documents: inventory } =
				await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.INVENTORY,
					model: Inventory,
					sort: { createdAt: 'desc' },
				})

			return inventory as InventoryDocument[]
		}

		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		return pgFind(Inventory, tenantId, warehouse, {
			sort: { createdAt: -1 },
		}) as unknown as Promise<InventoryDocument[]>
	}

	public async getInventoryItem(
		inventoryId: string,
		requestContext: RequestContext,
	) {
		const inventoryItem = await this.documentController.getDocumentByField(
			requestContext,
			COLLECTION_NAMES.INVENTORY,
			Inventory,
			{ fieldName: 'inventoryId', fieldValue: inventoryId },
		)

		if (!inventoryItem) {
			return null
		}

		ensureWarehouseAccess(
			requestContext,
			(inventoryItem as InventoryDocument).warehouseId,
		)

		return inventoryItem
	}

	public async postInventory(
		requestBody: InventoryRequestBody,
		requestContext: RequestContext,
	) {
		await this.ensureInventoryProductBelongsToTenant(
			requestContext,
			requestBody.productId,
		)

		const warehouseId = requireWarehouseId(requestBody.warehouseId)

		ensureWarehouseAccess(requestContext, warehouseId)

		const inventoryData: InventoryDocument = {
			inventoryId: uuidv4(),
			productId: requestBody.productId,
			warehouseId,
			shelfId: requestBody.shelfId,
			quantity: requestBody.quantity,
		}

		logger.info('saving inventory to database.....', {
			entity: EntityType.DATABASE,
			inventoryId: inventoryData.inventoryId,
			productId: inventoryData.productId,
		})

		const createInventoryResponse =
			await this.documentController.createDocument(
				{ collectionName: COLLECTION_NAMES.INVENTORY, data: inventoryData },
				Inventory,
				requestContext,
			)

		logger.info('inventory created successfully.....', {
			entity: EntityType.DATABASE,
			inventoryId: createInventoryResponse._id,
		})

		return { _id: createInventoryResponse._id }
	}

	public async patchInventoryByProductId(
		productId: string,
		requestBody: Partial<InventoryRequestBody>,
		requestContext: RequestContext,
	) {
		const warehouseId = requireWarehouseId(requestBody.warehouseId)
		const inventory = await this.getInventoryByProductId(
			requestContext,
			productId,
			warehouseId,
		)

		if (!inventory) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Inventory not found for product.',
			)
		}

		return this.patchInventory(
			inventory.inventoryId,
			requestBody,
			requestContext,
		)
	}

	public async patchInventory(
		inventoryId: string,
		requestBody: Partial<InventoryRequestBody>,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.productsEdit])
		const allowedUpdates = normalizeInventoryPatchRequest(requestBody)
		const tenantContext = getTenantContext(requestContext)
		const existingInventory = await pgFindOne(
			Inventory,
			tenantContext.tenantId,
			{ inventoryId },
		)

		if (!existingInventory) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Inventory not found.',
			)
		}

		const existingWarehouseId = requireWarehouseId(
			(existingInventory as unknown as InventoryDocument).warehouseId,
		)

		ensureWarehouseAccess(requestContext, existingWarehouseId)

		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (existingWarehouseId !== operationalWarehouseId) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Stock changes require the operational warehouse to match warehouseId.',
			)
		}

		if (allowedUpdates.warehouseId !== undefined) {
			const nextWarehouseId = requireWarehouseId(allowedUpdates.warehouseId)

			if (nextWarehouseId !== existingWarehouseId) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					'Inventory warehouseId cannot be changed. Use warehouse transfer.',
				)
			}

			delete allowedUpdates.warehouseId
		}

		await ensureInventoryPatchSee(
			requestContext,
			allowedUpdates,
			existingInventory,
		)

		if (allowedUpdates.productId) {
			await this.ensureInventoryProductBelongsToTenant(
				requestContext,
				allowedUpdates.productId,
			)
		}

		if (allowedUpdates.quantity !== undefined) {
			allowedUpdates.availableQuantity = availableQuantityFromStock(
				allowedUpdates.quantity,
				Number(
					(existingInventory as unknown as InventoryDocument)
						.reservedQuantity ?? 0,
				),
			)
		}

		const updateResponse = await this.documentController.updateDocument(
			{ collectionName: COLLECTION_NAMES.INVENTORY, id: inventoryId },
			requestContext,
			Inventory,
			allowedUpdates,
		)

		return updateResponse
	}

	public async deleteInventory(
		inventoryId: string,
		requestContext: RequestContext,
	) {
		const tenantContext = getTenantContext(requestContext)
		const existingInventory = await pgFindOne(
			Inventory,
			tenantContext.tenantId,
			{ inventoryId },
		)

		if (!existingInventory) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR,
				'Inventory not found.',
			)
		}

		const existingWarehouseId = requireWarehouseId(
			(existingInventory as unknown as InventoryDocument).warehouseId,
		)

		ensureWarehouseAccess(requestContext, existingWarehouseId)

		const operationalWarehouseId = requireOperationalWarehouseId(requestContext)

		if (existingWarehouseId !== operationalWarehouseId) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Stock changes require the operational warehouse to match warehouseId.',
			)
		}

		const deleteResponse = await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.INVENTORY, id: inventoryId },
			requestContext,
			Inventory,
		)

		return deleteResponse
	}

	public async getPartyEntries(
		requestContext: RequestContext,
		ids: string[],
		fields: Array<'customerId' | 'supplierId' | 'partnerId'>,
	): Promise<DailyActionResponse['data']> {
		const uniqueIds = [...new Set(ids.filter(Boolean))]

		if (uniqueIds.length === 0 || fields.length === 0) return []

		const rows = await (pgFind(
			DailyAction,
			this.getTenantId(requestContext),
			{
				...partyEntryQuery(uniqueIds, fields),
				...(warehouseAclFilter(requestContext) ?? {}),
			},
			{
				sort: {
					createdAt: 'desc',
				},
			},
		) as unknown as Promise<DailyActionResponse['data']>)

		return rows
	}

	public async getDailyActions(
		requestContext: RequestContext,
		filters: DailyActionFilterQuery = {},
		warehouseScope: 'working' | 'acl' = 'working',
	): Promise<DailyActionResponse> {
		const tenantId = this.getTenantId(requestContext)
		const warehouse =
			warehouseScope === 'acl'
				? warehouseAclFilter(requestContext)
				: warehouseFilter(requestContext)
		const searchText = filters.searchText?.trim()
		const entryTypeRegexList = this.buildCaseInsensitiveRegexList(
			filters.entryType,
		)
		const productNameRegexList = this.buildCaseInsensitiveRegexList(
			filters.productName,
		)
		const partnerRegexList = this.buildCaseInsensitiveRegexList(filters.partner)
		const supplierRegexList = this.buildCaseInsensitiveRegexList(
			filters.supplier,
		)
		const customerRegexList = this.buildCaseInsensitiveRegexList(
			filters.customer,
		)
		const invoiceDateFrom = getInvoiceDateBoundary(
			filters.invoiceDateFrom,
			'start',
		)
		const invoiceDateTo = getInvoiceDateBoundary(filters.invoiceDateTo, 'end')
		const dailyActionQueryClauses: Record<string, unknown>[] = []

		if (searchText) {
			const searchRegex = new RegExp(this.escapeRegex(searchText), 'i')

			dailyActionQueryClauses.push({
				$or: [{ invoiceNumber: searchRegex }],
			})
		}

		if (entryTypeRegexList.length > 0) {
			dailyActionQueryClauses.push({
				entryType: { $in: entryTypeRegexList },
			})
		}

		if (productNameRegexList.length > 0) {
			dailyActionQueryClauses.push({
				$or: [
					{ productId: { $in: productNameRegexList } },
					{ productName: { $in: productNameRegexList } },
				],
			})
		}

		if (supplierRegexList.length > 0) {
			dailyActionQueryClauses.push({
				$or: [
					{ supplierId: { $in: supplierRegexList } },
					{ supplierName: { $in: supplierRegexList } },
				],
			})
		}

		if (partnerRegexList.length > 0) {
			dailyActionQueryClauses.push({
				$or: [
					{ partnerId: { $in: partnerRegexList } },
					{ partnerName: { $in: partnerRegexList } },
				],
			})
		}

		if (customerRegexList.length > 0) {
			dailyActionQueryClauses.push({
				$or: [
					{ customerId: { $in: customerRegexList } },
					{ customerName: { $in: customerRegexList } },
				],
			})
		}

		if (filters.expenseIds) {
			dailyActionQueryClauses.push({
				expenseId: { $in: filters.expenseIds },
			})
		}

		if (filters.expense?.length) {
			dailyActionQueryClauses.push({
				expenseId: {
					$in: await this.findExpenseKeys(tenantId, filters.expense),
				},
			})
		}

		if (filters.employee?.length) {
			dailyActionQueryClauses.push({ employeeId: { $in: filters.employee } })
		}

		if (invoiceDateFrom || invoiceDateTo) {
			dailyActionQueryClauses.push({
				invoiceDate: {
					...(invoiceDateFrom ? { $gte: invoiceDateFrom } : {}),
					...(invoiceDateTo ? { $lte: invoiceDateTo } : {}),
				},
			})
		}

		if (warehouse !== null) {
			dailyActionQueryClauses.push(warehouse)
		}

		const filterQuery =
			dailyActionQueryClauses.length > 0
				? { $and: dailyActionQueryClauses }
				: {}
		const dailyActions = await (pgFind(DailyAction, tenantId, filterQuery, {
			sort: { createdAt: 'desc' },
		}) as unknown as Promise<DailyActionResponse['data']>)

		return { data: dailyActions, totalCount: dailyActions.length }
	}

	public async getDailyActionFilterValues(
		requestContext: RequestContext,
	): Promise<DailyActionFilterValuesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const dailyActions = await findDailyActionFilterValueRows(
			tenantId,
			warehouseFilter(requestContext),
		)

		const entryTypeMap = new Map<string, FilterValueOption>()
		const productNameMap = new Map<string, FilterValueOption>()
		const supplierMap = new Map<string, FilterValueOption>()
		const customerMap = new Map<string, FilterValueOption>()
		const expenseMap = new Map<string, FilterValueOption>()
		const partnerMap = new Map<string, FilterValueOption>()

		for (const dailyAction of dailyActions) {
			this.addFilterOption(
				entryTypeMap,
				dailyAction.entryType,
				dailyAction.entryType,
			)

			this.addFilterOption(
				productNameMap,
				dailyAction.productName ||
					dailyAction.productId ||
					dailyAction.expenseName ||
					dailyAction.expenseId,
				dailyAction.productName ||
					dailyAction.productId ||
					dailyAction.expenseName ||
					dailyAction.expenseId,
			)

			this.addFilterOption(
				supplierMap,
				dailyAction.supplierId || dailyAction.supplierName,
				dailyAction.supplierName || dailyAction.supplierId,
			)

			this.addFilterOption(
				customerMap,
				dailyAction.customerId || dailyAction.customerName,
				dailyAction.customerName || dailyAction.customerId,
			)

			this.addFilterOption(
				expenseMap,
				dailyAction.expenseId || dailyAction.expenseName,
				dailyAction.expenseName || dailyAction.expenseId,
			)

			this.addFilterOption(
				partnerMap,
				dailyAction.partnerId || dailyAction.partnerName,
				dailyAction.partnerName || dailyAction.partnerId,
			)
		}

		return {
			entryType: this.buildSortedFilterOptions(entryTypeMap),
			productName: this.buildSortedFilterOptions(productNameMap),
			supplier: this.buildSortedFilterOptions(supplierMap),
			customer: this.buildSortedFilterOptions(customerMap),
			expense: this.buildSortedFilterOptions(expenseMap),
			partner: this.buildSortedFilterOptions(partnerMap),
		}
	}

	public async getDailyAction(
		actionId: string,
		requestContext: RequestContext,
	) {
		const dailyAction = await this.documentController.getDocumentByField(
			requestContext,
			COLLECTION_NAMES.DAILY_ACTIONS,
			DailyAction,
			{ fieldName: 'actionId', fieldValue: actionId },
		)

		if (!dailyAction) {
			return null
		}

		ensureWarehouseAccess(
			requestContext,
			(dailyAction as { warehouseId?: string }).warehouseId,
		)

		return { data: [dailyAction], totalCount: 1 }
	}

	public async getCashAccountBalances(requestContext: RequestContext) {
		const tenantId = this.getTenantId(requestContext)
		const warehouseIds =
			await this.resolveCashAccountWarehouseIds(requestContext)

		if (warehouseIds.length === 0) {
			return { accounts: [], total: 0 }
		}

		return getCashBalancesForWarehouses(tenantId, warehouseIds)
	}

	private async resolveCashAccountWarehouseIds(
		requestContext: RequestContext,
	): Promise<string[]> {
		const tenantId = this.getTenantId(requestContext)
		let warehouseIds = getEffectiveWarehouseIds(requestContext)

		if (warehouseIds === null) {
			const warehouses = await (pgFind(
				Warehouse,
				tenantId,
				{},
				{ select: 'warehouseId' },
			) as unknown as Promise<Array<{ warehouseId: string }>>)

			warehouseIds = warehouses.map(row => row.warehouseId)
		}

		return warehouseIds
	}

	public async getCashAccountLedger(
		query: {
			accountType?: string
			movementType?: string
			dateFrom?: string
			dateTo?: string
			page?: string
			limit?: string
		},
		requestContext: RequestContext,
	) {
		const tenantId = this.getTenantId(requestContext)
		const warehouseIds =
			await this.resolveCashAccountWarehouseIds(requestContext)

		return listCashLedgerEntries({
			tenantId,
			warehouseIds,
			accountType: query.accountType,
			movementType: query.movementType,
			dateFrom: query.dateFrom,
			dateTo: query.dateTo,
			page: query.page,
			limit: query.limit,
		})
	}

	public async postCashTransfer(
		requestBody: {
			fromAccountType?: string
			toAccountType?: string
			amount?: number
			currencyId?: string
			reason?: string
		},
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.invoicesEntriesAdd])
		const warehouseId = requireOperationalWarehouseId(requestContext)
		const displayAmount = Number(requestBody.amount)
		const currencyId = requestBody.currencyId?.trim()

		if (!currencyId) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Transfer currency is required.',
			)
		}

		const result = await postInternalCashTransfer({
			requestContext,
			warehouseId,
			fromAccountType: requestBody.fromAccountType as never,
			toAccountType: requestBody.toAccountType as never,
			amount: displayAmount,
			currencyId,
			reason: requestBody.reason?.trim() || undefined,
		})

		return {
			transferId: result.transferId,
			warehouseId,
			fromAccountType: requestBody.fromAccountType,
			toAccountType: requestBody.toAccountType,
			amount: Number.isFinite(displayAmount) ? displayAmount : undefined,
			currencyId,
		}
	}

	public async postCashExchange(
		requestBody: Record<string, unknown>,
		requestContext: RequestContext,
		isSyncReplay = false,
	) {
		await ensureSeeIds(requestContext, [SEE.invoicesEntriesAdd])
		const warehouseId = requireOperationalWarehouseId(requestContext)
		const settings = await pgFindOne(
			CurrencySettings,
			this.getTenantId(requestContext),
			{
				tenantId: this.getTenantId(requestContext),
			},
			{ select: 'primaryCurrency secondaryCurrencies' },
		)
		const settingsRates = new Map<string, number>(
			[settings?.primaryCurrency, ...(settings?.secondaryCurrencies ?? [])]
				.filter(currency => currency?.currencyId)
				.map(currency => [
					currency!.currencyId,
					currency === settings?.primaryCurrency
						? 1
						: (currency!.exchangeRate ?? 1),
				]),
		)

		for (const currencyId of [
			requestBody.fromCurrencyId,
			requestBody.toCurrencyId,
		]) {
			if (
				typeof currencyId !== 'string' ||
				!settingsRates.has(currencyId.trim())
			) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					'Exchange currency is not configured.',
				)
			}
		}

		const result = await postInternalCashExchange({
			requestContext,
			warehouseId,
			accountType: requestBody.accountType,
			fromCurrencyId: requestBody.fromCurrencyId,
			toCurrencyId: requestBody.toCurrencyId,
			fromAmount: requestBody.fromAmount,
			toAmount: requestBody.toAmount,
			fromExchangeRateToPrimary: requestBody.fromExchangeRateToPrimary,
			toExchangeRateToPrimary: requestBody.toExchangeRateToPrimary,
			exchangeId: requestBody.exchangeId,
			// Live requests must use today's rates; sync replays keep their create-time snapshot.
			settingsRates: isSyncReplay ? undefined : settingsRates,
			reason:
				typeof requestBody.reason === 'string'
					? requestBody.reason.trim() || undefined
					: undefined,
		})

		return {
			exchangeId: result.exchangeId,
			warehouseId,
			accountType: result.accountType,
			fromCurrencyId: result.fromCurrencyId,
			toCurrencyId: result.toCurrencyId,
			fromAmount: result.fromAmount,
			toAmount: result.toAmount,
		}
	}

	public async postDailyAction(
		requestBody: DailyActionRequestBody,
		requestContext: RequestContext,
		isSyncReplay = false,
	): Promise<CreateDailyActionResponse> {
		await ensureSeeIds(requestContext, [SEE.invoicesEntriesAdd])
		const actionId = resolveSyncClientId(
			(requestBody as DailyActionRequestBody & { actionId?: string }).actionId,
		)

		const existingById = await pgFindOne(
			DailyAction,
			getTenantContext(requestContext).tenantId,
			{ actionId },
		)

		if (existingById) {
			return {
				_id: String(existingById._id),
				actionId: existingById.actionId as string,
			}
		}

		// Entries feed the warehouse-scoped cash balance, so they are attributed to the
		// operational warehouse and cannot be booked from a combined view.
		const scopedWarehouseId = requireOperationalWarehouseId(requestContext)

		if (
			requestBody.warehouseId &&
			requestBody.warehouseId.trim() !== scopedWarehouseId
		) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Entry warehouseId must match the selected operational warehouse.',
			)
		}

		const createdAt = new Date()
		const optionalString = (value?: string) => value?.trim() || undefined
		const exchangeRateToPrimary = await this.dailyActionRate(
			this.getTenantId(requestContext),
			requestBody.currencyId,
			isSyncReplay ? requestBody.exchangeRateToPrimary : undefined,
		)
		const salaryRateToPrimary = await this.employeeSalaryRate({
			tenantId: this.getTenantId(requestContext),
			requestBody,
			isSyncReplay,
		})
		const dailyActionData = {
			actionId,
			warehouseId: scopedWarehouseId,
			entryType: requestBody.entryType,
			productId: optionalString(requestBody.productId),
			invoiceNumber: optionalString(requestBody.invoiceNumber),
			invoiceDate: requestBody.invoiceDate
				? new Date(requestBody.invoiceDate)
				: createdAt,
			productName: optionalString(requestBody.productName),
			supplierId: optionalString(requestBody.supplierId),
			supplierName: optionalString(requestBody.supplierName),
			partnerId: optionalString(requestBody.partnerId),
			partnerName: optionalString(requestBody.partnerName),
			customerId: optionalString(requestBody.customerId),
			customerName: optionalString(requestBody.customerName),
			projectId: optionalString(requestBody.projectId),
			employeeId: optionalString(requestBody.employeeId),
			employeeName: optionalString(requestBody.employeeName),
			expenseId: optionalString(requestBody.expenseId),
			expenseName: optionalString(requestBody.expenseName),
			currencyId: requestBody.currencyId,
			currencyName: requestBody.currencyName,
			exchangeRateToPrimary,
			salaryRateToPrimary,
			cashAccountType:
				requestBody.entryType === 'OTHER_COST'
					? undefined
					: resolveCashAccountType(requestBody.cashAccountType),
			unitId: optionalString(requestBody.unitId),
			unitName: optionalString(requestBody.unitName),
			weight: optionalString(requestBody.weight),
			singleUnitPrice: optionalString(requestBody.singleUnitPrice),
			totalPrice: optionalString(requestBody.totalPrice),
			note: optionalString(requestBody.note),
			createdAt,
		}

		const createDailyActionResponse = await this.runInTransaction(
			async session => {
				const created = await this.documentController.createDocument(
					{
						collectionName: COLLECTION_NAMES.DAILY_ACTIONS,
						data: dailyActionData,
						session,
					},
					DailyAction,
					requestContext,
				)

				const amount = parseFloat(
					String(
						dailyActionData.singleUnitPrice ??
							dailyActionData.totalPrice ??
							'0',
					).replace(/,/g, ''),
				)

				await syncDailyActionCashLedger({
					requestContext,
					warehouseId: scopedWarehouseId,
					actionId: dailyActionData.actionId,
					entryType: dailyActionData.entryType,
					amount: Number.isFinite(amount) ? amount : 0,
					currencyId: dailyActionData.currencyId,
					accountType: dailyActionData.cashAccountType,
					session,
				})

				return created
			},
		)

		return {
			_id: createDailyActionResponse._id,
			actionId: dailyActionData.actionId,
		}
	}

	/** Entries may only be edited or deleted from a warehouse the caller works in. */
	private async ensureDailyActionsInWarehouseScope(
		requestContext: RequestContext,
		actionIds: string[],
	): Promise<void> {
		if (actionIds.length === 0) {
			return
		}

		const rows = await (pgFind(
			DailyAction,
			this.getTenantId(requestContext),
			{ actionId: { $in: actionIds } },
			{ select: 'warehouseId' },
		) as unknown as Promise<Array<{ warehouseId?: string }>>)

		for (const row of rows) {
			ensureWarehouseAccess(requestContext, row.warehouseId)
		}
	}

	public async patchDailyAction(
		actionId: string,
		requestBody: DailyActionRequestBody,
		requestContext: RequestContext,
		isSyncReplay = false,
	) {
		await ensureSeeIds(requestContext, [SEE.invoicesEntriesEdit])
		await this.ensureDailyActionsInWarehouseScope(requestContext, [actionId])

		const optionalString = (value?: string) => value?.trim() || undefined
		const tenantId = this.getTenantId(requestContext)
		const existing = await pgFindOne<{
			currencyId?: string
			employeeId?: string
			exchangeRateToPrimary?: number
			salaryRateToPrimary?: number
		}>(DailyAction, tenantId, { actionId })
		const exchangeRateToPrimary = await this.dailyActionRate(
			tenantId,
			requestBody.currencyId,
			isSyncReplay ? requestBody.exchangeRateToPrimary : undefined,
			existing,
		)
		const salaryRateToPrimary = await this.employeeSalaryRate({
			tenantId,
			requestBody,
			isSyncReplay,
			existing,
		})
		const dailyActionData = {
			entryType: requestBody.entryType,
			productId: optionalString(requestBody.productId),
			invoiceNumber: optionalString(requestBody.invoiceNumber),
			invoiceDate: requestBody.invoiceDate
				? new Date(requestBody.invoiceDate)
				: undefined,
			productName: optionalString(requestBody.productName),
			supplierId: optionalString(requestBody.supplierId),
			supplierName: optionalString(requestBody.supplierName),
			partnerId: optionalString(requestBody.partnerId),
			partnerName: optionalString(requestBody.partnerName),
			customerId: optionalString(requestBody.customerId),
			customerName: optionalString(requestBody.customerName),
			projectId: optionalString(requestBody.projectId),
			employeeId: optionalString(requestBody.employeeId),
			employeeName: optionalString(requestBody.employeeName),
			expenseId: optionalString(requestBody.expenseId),
			expenseName: optionalString(requestBody.expenseName),
			currencyId: requestBody.currencyId,
			currencyName: requestBody.currencyName,
			exchangeRateToPrimary,
			salaryRateToPrimary,
			cashAccountType:
				requestBody.entryType === 'OTHER_COST'
					? undefined
					: resolveCashAccountType(requestBody.cashAccountType),
			unitId: optionalString(requestBody.unitId),
			unitName: optionalString(requestBody.unitName),
			weight: optionalString(requestBody.weight),
			singleUnitPrice: optionalString(requestBody.singleUnitPrice),
			totalPrice: optionalString(requestBody.totalPrice),
			note: optionalString(requestBody.note),
		}

		const updateResponse = await this.runInTransaction(async session => {
			const updated = await this.documentController.updateDocument(
				{
					collectionName: COLLECTION_NAMES.DAILY_ACTIONS,
					id: actionId,
					session,
				},
				requestContext,
				DailyAction,
				dailyActionData,
			)

			const amount = parseFloat(
				String(
					dailyActionData.singleUnitPrice ?? dailyActionData.totalPrice ?? '0',
				).replace(/,/g, ''),
			)

			const existing = await (pgFindOne(
				DailyAction,
				this.getTenantId(requestContext),
				{ actionId },
				{ select: 'warehouseId', db: session },
			) as unknown as Promise<{ warehouseId?: string } | null>)

			const warehouseId = requireWarehouseId(existing?.warehouseId)

			await syncDailyActionCashLedger({
				requestContext,
				warehouseId,
				actionId,
				entryType: dailyActionData.entryType,
				amount: Number.isFinite(amount) ? amount : 0,
				currencyId: dailyActionData.currencyId,
				accountType: dailyActionData.cashAccountType,
				session,
			})

			return updated
		})

		return updateResponse
	}

	public async deleteDailyAction(
		actionIds: string[],
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.invoicesEntriesDelete])

		const uniqueActionIds = Array.from(new Set(actionIds))

		await this.ensureDailyActionsInWarehouseScope(
			requestContext,
			uniqueActionIds,
		)

		const rows = await (pgFind(
			DailyAction,
			this.getTenantId(requestContext),
			{ actionId: { $in: uniqueActionIds } },
			{ select: 'actionId warehouseId' },
		) as unknown as Promise<Array<{ actionId: string; warehouseId?: string }>>)

		await this.runInTransaction(async session => {
			for (const row of rows) {
				await syncDailyActionCashLedger({
					requestContext,
					warehouseId: requireWarehouseId(row.warehouseId),
					actionId: row.actionId,
					amount: 0,
					clear: true,
					session,
				})
			}

			await pgDeleteMany(
				DailyAction,
				this.getTenantId(requestContext),
				{ actionId: { $in: uniqueActionIds } },
				session,
			)
		})

		return { deletedCount: uniqueActionIds.length }
	}

	/**
	 * Employee payout in another currency than his salary: the salary currency's settings
	 * rate, snapshot like `exchangeRateToPrimary` (kept on edit while the payout currency stays).
	 */
	private async employeeSalaryRate(params: {
		tenantId: string
		requestBody: DailyActionRequestBody
		isSyncReplay: boolean
		existing?: {
			currencyId?: string
			employeeId?: string
			salaryRateToPrimary?: number
		} | null
	}): Promise<number | undefined> {
		const { tenantId, requestBody, existing } = params

		if (requestBody.entryType !== DailyActionType.EMPLOYEE_COST)
			return undefined

		// the old app queued employee costs as notes (no cash account, no salary rate); replaying one now
		// would take cash out of Daily Cash and value it at the sync day's rate, so it must be entered again
		if (params.isSyncReplay && !requestBody.cashAccountType) {
			throw oldOfflinePayoutError()
		}

		const employee = (await pgFindOne(Employee, tenantId, {
			employeeId: requestBody.employeeId,
		})) as IEmployee | null

		if (!employee) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Employee not found',
			)
		}

		const salaryCurrency = salaryCurrencyId(employee.salaries)

		// without a salary currency the payout could never be valued against his balance later
		if (!salaryCurrency) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.EMPLOYEE_NO_SALARY,
				'Set the employee salary before paying out',
			)
		}

		if (salaryCurrency === requestBody.currencyId) {
			return undefined
		}

		// another employee may have another salary currency: his rate is taken fresh
		const isSamePayout =
			existing?.currencyId === requestBody.currencyId &&
			existing?.employeeId === requestBody.employeeId

		if (
			params.isSyncReplay &&
			!(isSamePayout && existing?.salaryRateToPrimary) &&
			!(Number(requestBody.salaryRateToPrimary) > 0)
		) {
			throw oldOfflinePayoutError()
		}

		return this.dailyActionRate(
			tenantId,
			salaryCurrency,
			params.isSyncReplay ? requestBody.salaryRateToPrimary : undefined,
			isSamePayout
				? {
						currencyId: salaryCurrency,
						exchangeRateToPrimary: existing.salaryRateToPrimary,
					}
				: null,
		)
	}

	private async dailyActionRate(
		tenantId: string,
		currencyId: string,
		replaySnapshot?: unknown,
		existing?: { currencyId?: string; exchangeRateToPrimary?: unknown } | null,
	) {
		return resolveDailyActionRate({
			currencyId,
			rates: await loadCashCurrencyRates(tenantId),
			replaySnapshot,
			existing,
		})
	}

	private parseActionAmount(
		action: DailyActionResponse['data'][number],
		rates: readonly CostCurrencyRate[] = [],
	): number {
		const rawAmount = action.totalPrice || action.singleUnitPrice || '0'
		const amount = parseFloat(rawAmount.replace(/,/g, '')) || 0

		return amountToPrimaryWithSnapshot(
			amount,
			action.currencyId,
			action.exchangeRateToPrimary,
			rates,
		)
	}

	private sumActionAmounts(
		actions: DailyActionResponse['data'],
		entryType: EntryType,
		rates: readonly CostCurrencyRate[] = [],
	): number {
		return actions.reduce((sum, action) => {
			if (action.entryType !== entryType) {
				return sum
			}

			return sum + this.parseActionAmount(action, rates)
		}, 0)
	}

	public async getUserFrontendResources(
		userId: string,
		requestContext: RequestContext,
	): Promise<{
		frontendResources: Array<{
			path: string
			access: boolean
			allowedActions: string[]
		}>
		see: string[]
	}> {
		if (!userId) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'userId is required.',
			)
		}

		const tenantContext = getTenantContext(requestContext)

		if (requestContext.userId && requestContext.userId !== userId) {
			await ensureTenantAccess(requestContext, COLLECTION_NAMES.USERS)
		}

		const user = await pgFindOne<Pick<IUser, 'role'>>(
			User,
			tenantContext.tenantId,
			{ userId },
			{ select: { role: 1 } },
		)

		if (!user) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_READ_ERROR,
				'User not found.',
			)
		}

		const see = [...(await getSeeSet(tenantContext.tenantId, user.role))]

		return { frontendResources: [], see }
	}

	public async changePassword(
		requestBody: { currentPassword: string; newPassword: string },
		requestContext: RequestContext,
	): Promise<void> {
		const { currentPassword, newPassword } = requestBody

		if (!currentPassword || !newPassword) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'currentPassword and newPassword are required.',
			)
		}

		const passwordError = validatePasswordStrength(newPassword)

		if (passwordError) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.WEAK_PASSWORD,
				passwordError,
			)
		}

		const tenantContext = getTenantContext(requestContext)

		const user = await pgFindOne<IUser>(User, tenantContext.tenantId, {
			userId: requestContext.userId,
		})

		if (!user) {
			throw new AuthenticationError(
				ERROR_CODES.AUTHORIZATION.INVALID_CREDENTIALS,
				'User not found.',
			)
		}

		const isValid = await bcrypt.compare(currentPassword, user.password)

		if (!isValid) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Current password is incorrect.',
			)
		}

		const hashed = await bcrypt.hash(newPassword, 12)

		await inTransaction(undefined, async tx => {
			await pgUpdateMany(
				User,
				tenantContext.tenantId,
				{ _id: String(user._id) },
				{
					$set: {
						password: hashed,
						tokenVersion: (user.tokenVersion ?? 0) + 1,
					},
				},
				tx,
			)

			// Revoke all refresh tokens so the user must log in again on other devices
			await pgDeleteMany(
				RefreshToken,
				tenantContext.tenantId,
				{ userId: String(user._id) },
				tx,
			)
		})
	}

	public async getExpenses(
		requestContext: RequestContext,
	): Promise<ExpensesResponse> {
		const tenantId = this.getTenantId(requestContext)

		const expenses = await this.documentController.getDocuments({
			requestContext,
			collectionName: COLLECTION_NAMES.EXPENSES,
			model: Expense,
			sort: { createdAt: 'desc' },
		})

		const data = expenses.documents.map((expense: ExpenseDocument) => ({
			expenseId: expense.expenseId,
			name: expense.name,
			internalCode: expense.internalCode,
			createdAt: expense.createdAt?.toISOString(),
			updatedAt: expense.updatedAt?.toISOString(),
			createdBy: expense.createdBy as any,
			updatedBy: expense.updatedBy
				? {
						...expense.updatedBy,
						updatedAt: expense.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}))

		const response: ExpensesResponse = {
			data,
			totalCount: data.length,
		}

		return {
			...response,
			data: await this.withExpenseDeleteFlags(tenantId, response.data),
		}
	}

	private async withExpenseDeleteFlags<
		T extends { expenseId: string; internalCode?: string },
	>(tenantId: string, rows: T[]) {
		const blocked = await findExpenseDeleteBlocks(tenantId, rows)

		return stampDeleteAvailability(rows, row => row.expenseId, blocked)
	}

	public async getExpense(
		expenseId: string,
		requestContext: RequestContext,
	): Promise<ExpensesResponse['data'][number] | null> {
		let expense =
			await this.documentController.getDocumentByField<ExpenseDocument>(
				requestContext,
				COLLECTION_NAMES.EXPENSES,
				Expense,
				{ fieldName: 'expenseId', fieldValue: expenseId },
			)

		if (!expense) {
			expense =
				await this.documentController.getDocumentByField<ExpenseDocument>(
					requestContext,
					COLLECTION_NAMES.EXPENSES,
					Expense,
					{ fieldName: 'internalCode', fieldValue: expenseId },
				)
		}

		if (!expense) {
			expense =
				await this.documentController.getDocumentByField<ExpenseDocument>(
					requestContext,
					COLLECTION_NAMES.EXPENSES,
					Expense,
					{ fieldName: '_id', fieldValue: expenseId },
				)
		}

		if (!expense) {
			return null
		}

		// older entries store the expense's internal code instead of its id
		const expenseIds = [expense.expenseId, expense.internalCode].filter(
			(id): id is string => Boolean(id),
		)
		const expenseEntries = await this.getDailyActions(requestContext, {
			expenseIds,
		})

		return {
			expenseId: expense.expenseId,
			name: expense.name,
			internalCode: expense.internalCode,
			createdAt: expense.createdAt?.toISOString(),
			updatedAt: expense.updatedAt?.toISOString(),
			createdBy: expense.createdBy as any,
			updatedBy: expense.updatedBy
				? {
						...expense.updatedBy,
						updatedAt: expense.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
			actions: expenseEntries.data,
		}
	}

	public async postExpense(
		requestContext: RequestContext,
		requestBody: ExpenseRequestBody,
	): Promise<CreateExpenseResponse | null> {
		const { name, internalCode } = requestBody
		const tenantContext = getTenantContext(requestContext)

		if (!name || !name.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Expense name is required',
			)
		}

		const existing = await pgFindOne(Expense, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Expense already exists in this tenant.',
			)
		}

		const expenseId = resolveSyncClientId(requestBody.expenseId)

		const existingById = await pgFindOne(Expense, tenantContext.tenantId, {
			expenseId,
		})

		if (existingById) {
			return {
				_id: String(existingById._id),
				expenseId: existingById.expenseId,
			}
		}

		const expenseData: ExpenseDocument = {
			tenantId: tenantContext.tenantId,
			_id: uuidv4(),
			expenseId,
			name,
			internalCode: internalCode?.trim() || undefined,
			createdBy: {
				_id: requestContext.userId as string,
				displayName: `${requestContext.user?.firstName} ${requestContext.user?.lastName}`,
				role: requestContext.user?.role as TenantRole,
			},
			createdAt: new Date(),
			updatedAt: new Date(),
		}

		logger.info('Saving expense to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			expenseId: expenseData.expenseId,
			name,
		})

		const createExpenseResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.EXPENSES, data: expenseData },
			Expense,
			requestContext,
		)

		return {
			_id: createExpenseResponse._id,
		}
	}

	public async patchExpense(
		expenseId: string,
		requestBody: Partial<Omit<ExpenseRequestBody, 'expenseId'>>,
		requestContext: RequestContext,
	) {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.EXPENSES)
		await ensureSeeIds(requestContext, [SEE.expensesAdd])

		const { tenantId } = getTenantContext(requestContext)
		const updateData: Record<string, unknown> = {
			internalCode: requestBody.internalCode?.trim() || undefined,
			updatedBy: {
				_id: requestContext.userId as string,
				displayName: `${requestContext.user?.firstName} ${requestContext.user?.lastName}`,
				updatedAt: new Date(),
			},
		}

		const expenseFilter = {
			$or: [{ expenseId }, { _id: expenseId }, { internalCode: expenseId }],
		}

		// same name rule as `PATCH /expenses/:id/name`, also for a queued offline edit
		if (requestBody.name !== undefined) {
			const existing = await pgFindOne(Expense, tenantId, expenseFilter)

			updateData.name = await requireFreeName({
				model: Expense,
				idField: 'expenseId',
				id: String(existing?.expenseId ?? expenseId),
				name: requestBody.name,
				tenantId,
			})
		}

		const updated = await pgFindOneAndUpdate(
			Expense,
			tenantId,
			expenseFilter,
			{ $set: updateData },
			{ new: true },
		)

		if (!updated) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Expense not found.',
			)
		}

		return updated
	}

	public async deleteExpense(
		expenseId: string,
		requestContext: RequestContext,
	) {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.EXPENSES)
		await ensureSeeIds(requestContext, [SEE.expensesDelete])

		const { tenantId } = getTenantContext(requestContext)
		const existing = await pgFindOne(Expense, tenantId, {
			$or: [{ expenseId }, { _id: expenseId }, { internalCode: expenseId }],
		})

		if (!existing) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR,
				'Expense not found.',
			)
		}

		const blocked = await findExpenseDeleteBlocks(tenantId, [
			{
				expenseId: existing.expenseId,
				internalCode: existing.internalCode,
			},
		])
		const reason = blocked.get(existing.expenseId)

		if (reason) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				reason,
			)
		}

		const deleted = await pgFindOneAndDelete(Expense, tenantId, {
			expenseId: existing.expenseId,
		})

		if (!deleted) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR,
				'Expense not found.',
			)
		}

		return deleted
	}

	/** What entries store for these expense types: their ids, and the internal codes older entries used. */
	private async findExpenseKeys(
		tenantId: string,
		expenseIds: string[],
	): Promise<string[]> {
		const expenses = await pgFind(Expense, tenantId, {
			expenseId: { $in: expenseIds },
		})

		return [
			...new Set([
				...expenseIds,
				...expenses
					.map(expense => expense.internalCode)
					.filter((code): code is string => Boolean(code)),
			]),
		]
	}

	/** Entries per expense type over the entries the user may see. Not cached. */
	public async getExpenseEntryCounts(
		requestContext: RequestContext,
	): Promise<{ data: Array<{ expenseId: string; count: number }> }> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.EXPENSES)
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.DAILY_ACTIONS)
		const tenantId = this.getTenantId(requestContext)
		const [expenses, countsByKey] = await Promise.all([
			pgFind(Expense, tenantId, {}),
			countEntriesByExpenseKey(tenantId, warehouseFilter(requestContext)),
		])
		const expenseIdByKey = new Map<string, string>()

		for (const expense of expenses) {
			// older entries store the internal code; the id wins if both ever match
			if (expense.internalCode) {
				expenseIdByKey.set(expense.internalCode, expense.expenseId)
			}
		}

		for (const expense of expenses) {
			expenseIdByKey.set(expense.expenseId, expense.expenseId)
		}

		const countByExpenseId = new Map<string, number>()

		for (const { expenseKey, count } of countsByKey) {
			const expenseId = expenseKey ? expenseIdByKey.get(expenseKey) : undefined

			if (!expenseId) continue

			countByExpenseId.set(
				expenseId,
				(countByExpenseId.get(expenseId) ?? 0) + count,
			)
		}

		return {
			data: [...countByExpenseId].map(([expenseId, count]) => ({
				expenseId,
				count,
			})),
		}
	}

	/** Changes the expense type only: entries keep the expense name they saved. */
	public async renameExpense(
		expenseId: string,
		name: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.EXPENSES)
		await ensureSeeIds(requestContext, [SEE.expensesAdd])
		await renameRecord({
			model: Expense,
			idField: 'expenseId',
			id: expenseId,
			name,
			requestContext,
		})
	}

	/** Partial success: expense types an entry uses stay and come back in `blocked`. */
	public async bulkDeleteExpenses(
		expenseIds: string[],
		requestContext: RequestContext,
	): Promise<{
		deleted: string[]
		blocked: Array<{ expenseId: string; reason: string }>
	}> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.EXPENSES)
		await ensureSeeIds(requestContext, [SEE.expensesDelete])
		const tenantId = this.getTenantId(requestContext)
		const ids = [...new Set(expenseIds.filter(Boolean))]
		const expenses = await pgFind(Expense, tenantId, {
			expenseId: { $in: ids },
		})
		const blockedById = await findExpenseDeleteBlocks(tenantId, expenses)
		const existingIds = new Set(expenses.map(expense => expense.expenseId))
		const deleted: string[] = []
		const blocked: Array<{ expenseId: string; reason: string }> = []

		for (const expenseId of ids) {
			const reason = existingIds.has(expenseId)
				? blockedById.get(expenseId)
				: 'Expense not found.'

			if (reason) {
				blocked.push({ expenseId, reason })

				continue
			}

			try {
				await pgFindOneAndDelete(Expense, tenantId, { expenseId })

				deleted.push(expenseId)
			} catch (error) {
				logger.warn('Expense could not be deleted.', {
					entity: EntityType.DATABASE,
					tenantId,
					expenseId,
					error,
				})

				blocked.push({ expenseId, reason: 'Expense could not be deleted.' })
			}
		}

		return { deleted, blocked }
	}

	public async getCurrencies(
		requestContext: RequestContext,
	): Promise<CurrenciesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await redisCache.readThrough(
			redisCache.buildCurrencyListKey(tenantId),
			tenantId,
			async (): Promise<CurrenciesResponse> => {
				const currencies = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.CURRENCIES,
					model: Currency,
					sort: { createdAt: 'desc' },
				})

				return {
					data: currencies.documents,
					totalCount: currencies.documents.length,
				}
			},
		)

		return response
	}

	public async postCurrency(
		requestContext: RequestContext,
		requestBody: CurrencyRequestBody,
	): Promise<CreateCurrencyResponse | null> {
		const { name, internalCode } = requestBody
		const tenantContext = getTenantContext(requestContext)

		if (!name || !name.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Currency name is required',
			)
		}

		const existing = await pgFindOne(Currency, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Currency already exists in this tenant.',
			)
		}

		const currencyId = resolveSyncClientId(requestBody.currencyId)

		const existingById = await pgFindOne(Currency, tenantContext.tenantId, {
			currencyId,
		})

		if (existingById) {
			return {
				_id: String(existingById._id),
				currencyId: existingById.currencyId,
			}
		}

		const currencyData: CurrencyDocument = {
			tenantId: tenantContext.tenantId,
			_id: uuidv4(),
			name: name,
			currencyId,
			internalCode: internalCode?.trim() || undefined,
			createdBy: {
				_id: requestContext.userId as string,
				displayName: `${requestContext.user?.firstName} ${requestContext.user?.lastName}`,
				role: requestContext.user?.role as TenantRole,
			},
			createdAt: new Date(),
			updatedAt: new Date(),
		}

		logger.info('Saving currency to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			currencyId: currencyData.currencyId,
			name,
		})

		const createCurrencyResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.CURRENCIES, data: currencyData },
			Currency,
			requestContext,
		)

		logger.info('Currency created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			currencyId: currencyData.currencyId,
			name,
		})

		await redisCache.invalidate(tenantContext.tenantId)

		return {
			_id: createCurrencyResponse._id,
		}
	}

	/** The cached list without delete flags: enough for the name lookups on every product read. */
	private async loadUnits(
		requestContext: RequestContext,
	): Promise<UnitsResponse> {
		const tenantId = this.getTenantId(requestContext)

		return redisCache.readThrough(
			redisCache.buildUnitListKey(tenantId),
			tenantId,
			async (): Promise<UnitsResponse> => {
				const units = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.UNITS,
					model: Unit,
					sort: { createdAt: 'desc' },
				})

				return {
					data: units.documents,
					totalCount: units.documents.length,
				}
			},
		)
	}

	public async getUnits(
		requestContext: RequestContext,
	): Promise<UnitsResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await this.loadUnits(requestContext)

		// outside the cache: product writes do not invalidate it
		return {
			...response,
			data: stampDeleteAvailability(
				response.data,
				row => row.unitId,
				await this.findUnitDeleteBlocks(
					tenantId,
					response.data.map(row => row.unitId),
				),
			),
		}
	}

	/** Same as `getBrandProductCounts`, per unit (`unitId: null` = no unit). Not cached. */
	public async getUnitProductCounts(
		requestContext: RequestContext,
	): Promise<{ data: Array<{ unitId: string | null; count: number }> }> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.UNITS)
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.PRODUCTS)
		const tenantId = this.getTenantId(requestContext)
		const counts = await countProductsByField({
			tenantId,
			productIds: await loadAccessibleProductIds(requestContext, tenantId),
			field: 'unitId',
		})

		return {
			data: counts.map(({ groupId, count }) => ({ unitId: groupId, count })),
		}
	}

	/** Changes the unit record only: entries and invoice lines keep the unit name they saved. */
	public async renameUnit(
		unitId: string,
		name: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.unitsAdd])
		await renameRecord({
			model: Unit,
			idField: 'unitId',
			id: unitId,
			name,
			requestContext,
		})
	}

	/**
	 * A unit any product of the shop uses cannot be deleted (master-data-delete.md).
	 * Entries and invoice lines are no block: they keep their own copy of the unit name.
	 */
	private async findUnitDeleteBlocks(
		tenantId: string,
		unitIds: string[],
	): Promise<Map<string, string>> {
		const usedUnitIds = await findUsedGroupIds({
			tenantId,
			field: 'unitId',
			ids: [...new Set(unitIds.filter(Boolean))],
		})

		return new Map(
			[...usedUnitIds].map(unitId => [unitId, DeleteBlockReason.products]),
		)
	}

	public async deleteUnit(
		unitId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.unitsDelete])
		const tenantId = this.getTenantId(requestContext)
		const reason = (await this.findUnitDeleteBlocks(tenantId, [unitId])).get(
			unitId,
		)

		if (reason) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				reason,
			)
		}

		await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.UNITS, id: unitId },
			requestContext,
			Unit,
		)

		await redisCache.invalidate(tenantId)
	}

	/** Partial success: used units stay and come back in `blocked`. */
	public async bulkDeleteUnits(
		unitIds: string[],
		requestContext: RequestContext,
	): Promise<{
		deleted: string[]
		blocked: Array<{ unitId: string; reason: string }>
	}> {
		await ensureSeeIds(requestContext, [SEE.unitsDelete])
		const tenantId = this.getTenantId(requestContext)
		const ids = [...new Set(unitIds.filter(Boolean))]
		const blockedById = await this.findUnitDeleteBlocks(tenantId, ids)
		const deleted: string[] = []
		const blocked: Array<{ unitId: string; reason: string }> = []

		for (const unitId of ids) {
			const reason = blockedById.get(unitId)

			if (reason) {
				blocked.push({ unitId, reason })

				continue
			}

			try {
				await this.documentController.deleteDocument(
					{ collectionName: COLLECTION_NAMES.UNITS, id: unitId },
					requestContext,
					Unit,
				)

				deleted.push(unitId)
			} catch (error) {
				logger.warn('Unit could not be deleted.', {
					entity: EntityType.DATABASE,
					tenantId,
					unitId,
					error,
				})

				blocked.push({ unitId, reason: 'Unit could not be deleted.' })
			}
		}

		if (deleted.length) {
			await redisCache.invalidate(tenantId)
		}

		return { deleted, blocked }
	}

	public async postUnit(
		requestContext: RequestContext,
		requestBody: UnitRequestBody,
	): Promise<CreateUnitResponse | null> {
		const { name, internalCode } = requestBody
		const tenantContext = getTenantContext(requestContext)

		if (!name || !name.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Unit name is required',
			)
		}

		const existing = await pgFindOne(Unit, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Unit already exists in this tenant.',
			)
		}

		const unitId = resolveSyncClientId(requestBody.unitId)

		const existingById = await pgFindOne(Unit, tenantContext.tenantId, {
			unitId,
		})

		if (existingById) {
			return { _id: String(existingById._id), unitId: existingById.unitId }
		}

		const unitData: UnitDocument = {
			unitId,
			name: name,
			internalCode: internalCode?.trim() || undefined,
		}

		logger.info('Saving unit to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			unitId: unitData.unitId,
			name,
		})

		const createUnitResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.UNITS, data: unitData },
			Unit,
			requestContext,
		)

		logger.info('Unit created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			unitId: unitData.unitId,
			name,
		})

		await redisCache.invalidate(tenantContext.tenantId)

		return {
			_id: createUnitResponse._id,
		}
	}

	/** The cached list without delete flags: enough for the name lookups on every product read. */
	private async loadBrands(
		requestContext: RequestContext,
	): Promise<BrandsResponse> {
		const tenantId = this.getTenantId(requestContext)

		return redisCache.readThrough(
			redisCache.buildBrandListKey(tenantId),
			tenantId,
			async (): Promise<BrandsResponse> => {
				const brands = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.BRANDS,
					model: Brand,
					sort: { name: 1 },
				})

				const data = brands.documents.map((brand: BrandDocument) =>
					this.mapBrandDocument(brand),
				)

				return {
					data,
					totalCount: data.length,
				}
			},
		)
	}

	public async getBrands(
		requestContext: RequestContext,
	): Promise<BrandsResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await this.loadBrands(requestContext)

		// outside the cache: product writes do not invalidate it
		return {
			...response,
			data: stampDeleteAvailability(
				response.data,
				row => row.brandId,
				await this.findBrandDeleteBlocks(
					tenantId,
					response.data.map(row => row.brandId),
				),
			),
		}
	}

	public async getBrand(
		brandId: string,
		requestContext: RequestContext,
	): Promise<BrandsResponse['data'][number] | null> {
		const brand = await this.findBrandByBusinessId(brandId, requestContext)

		if (!brand) {
			return null
		}

		return this.mapBrandDocument(brand)
	}

	/** Same as `getCategoryProductCounts`, per brand (`brandId: null` = no brand). Not cached. */
	public async getBrandProductCounts(
		requestContext: RequestContext,
	): Promise<{ data: Array<{ brandId: string | null; count: number }> }> {
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.BRANDS)
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.PRODUCTS)
		const tenantId = this.getTenantId(requestContext)
		const counts = await countProductsByField({
			tenantId,
			productIds: await loadAccessibleProductIds(requestContext, tenantId),
			field: 'brandId',
		})

		return {
			data: counts.map(({ groupId, count }) => ({ brandId: groupId, count })),
		}
	}

	public async renameBrand(
		brandId: string,
		name: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.brandsAdd])
		await renameRecord({
			model: Brand,
			idField: 'brandId',
			id: brandId,
			name,
			requestContext,
		})
	}

	public async updateBrandDescription(
		brandId: string,
		description: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.brandsAdd])
		await updateRecordDescription({
			model: Brand,
			idField: 'brandId',
			id: brandId,
			description,
			requestContext,
		})
	}

	/** A brand any product of the shop uses cannot be deleted (master-data-delete.md). */
	private async findBrandDeleteBlocks(
		tenantId: string,
		brandIds: string[],
	): Promise<Map<string, string>> {
		const usedBrandIds = await findUsedGroupIds({
			tenantId,
			field: 'brandId',
			ids: [...new Set(brandIds.filter(Boolean))],
		})

		return new Map(
			[...usedBrandIds].map(brandId => [brandId, DeleteBlockReason.products]),
		)
	}

	public async deleteBrand(
		brandId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.brandsDelete])
		const tenantId = this.getTenantId(requestContext)
		const reason = (await this.findBrandDeleteBlocks(tenantId, [brandId])).get(
			brandId,
		)

		if (reason) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				reason,
			)
		}

		await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.BRANDS, id: brandId },
			requestContext,
			Brand,
		)

		await redisCache.invalidate(tenantId)
	}

	/** Partial success: used brands stay and come back in `blocked`. */
	public async bulkDeleteBrands(
		brandIds: string[],
		requestContext: RequestContext,
	): Promise<{
		deleted: string[]
		blocked: Array<{ brandId: string; reason: string }>
	}> {
		await ensureSeeIds(requestContext, [SEE.brandsDelete])
		const tenantId = this.getTenantId(requestContext)
		const ids = [...new Set(brandIds.filter(Boolean))]
		const blockedById = await this.findBrandDeleteBlocks(tenantId, ids)
		const deleted: string[] = []
		const blocked: Array<{ brandId: string; reason: string }> = []

		for (const brandId of ids) {
			const reason = blockedById.get(brandId)

			if (reason) {
				blocked.push({ brandId, reason })

				continue
			}

			try {
				await this.documentController.deleteDocument(
					{ collectionName: COLLECTION_NAMES.BRANDS, id: brandId },
					requestContext,
					Brand,
				)

				deleted.push(brandId)
			} catch (error) {
				logger.warn('Brand could not be deleted.', {
					entity: EntityType.DATABASE,
					tenantId,
					brandId,
					error,
				})

				blocked.push({ brandId, reason: 'Brand could not be deleted.' })
			}
		}

		if (deleted.length) {
			await redisCache.invalidate(tenantId)
		}

		return { deleted, blocked }
	}

	public async postBrand(
		requestBody: BrandRequestBody,
		requestContext: RequestContext,
	): Promise<CreateBrandResponse | null> {
		const tenantContext = getTenantContext(requestContext)

		if (!requestBody.name?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Brand name is required',
			)
		}

		const brandId = resolveSyncClientId(requestBody.brandId)

		const existingById = await pgFindOne(Brand, tenantContext.tenantId, {
			brandId,
		})

		if (existingById) {
			return { _id: brandId }
		}

		const existing = await pgFindOne(Brand, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(requestBody.name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Brand already exists in this tenant.',
			)
		}

		const brandData = {
			brandId,
			name: requestBody.name.trim(),
			description: requestBody.description?.trim(),
		}

		logger.info('Saving brand to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			brandId,
			name: brandData.name,
		})

		await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.BRANDS, data: brandData },
			Brand,
			requestContext,
		)

		logger.info('Brand created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			brandId,
			name: brandData.name,
		})

		await redisCache.invalidate(tenantContext.tenantId)

		return { _id: brandId }
	}

	public async getShelves(
		requestContext: RequestContext,
	): Promise<ShelvesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await redisCache.readThrough(
			redisCache.buildShelfListKey(tenantId),
			tenantId,
			async (): Promise<ShelvesResponse> => {
				const shelves = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.SHELVES,
					model: Shelf,
					sort: { name: 1 },
				})

				const data = shelves.documents.map((shelf: ShelfDocument) => ({
					shelfId: shelf.shelfId,
					name: shelf.name,
					description: shelf.description,
					createdAt: shelf.createdAt?.toISOString?.(),
					updatedAt: shelf.updatedAt?.toISOString?.(),
					createdBy:
						shelf.createdBy as ShelvesResponse['data'][number]['createdBy'],
					updatedBy: shelf.updatedBy
						? {
								...shelf.updatedBy,
								updatedAt: shelf.updatedBy.updatedAt.toISOString(),
							}
						: undefined,
				}))

				return {
					data,
					totalCount: data.length,
				}
			},
		)

		return response
	}

	public async getShelf(
		shelfId: string,
		requestContext: RequestContext,
	): Promise<ShelvesResponse['data'][number] | null> {
		const shelf =
			await this.documentController.getDocumentByField<ShelfDocument>(
				requestContext,
				COLLECTION_NAMES.SHELVES,
				Shelf,
				{ fieldName: 'shelfId', fieldValue: shelfId },
			)

		if (!shelf) {
			return null
		}

		return {
			shelfId: shelf.shelfId,
			name: shelf.name,
			description: shelf.description,
			createdAt: shelf.createdAt?.toISOString?.(),
			updatedAt: shelf.updatedAt?.toISOString?.(),
			createdBy:
				shelf.createdBy as ShelvesResponse['data'][number]['createdBy'],
			updatedBy: shelf.updatedBy
				? {
						...shelf.updatedBy,
						updatedAt: shelf.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}
	}

	public async postShelf(
		requestBody: ShelfRequestBody,
		requestContext: RequestContext,
	): Promise<CreateShelfResponse | null> {
		const tenantContext = getTenantContext(requestContext)

		if (!requestBody.name?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Shelf name is required',
			)
		}

		const shelfId = requestBody.shelfId?.trim() || uuidv4()

		const existing = await pgFindOne(Shelf, tenantContext.tenantId, { shelfId })

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Shelf already exists in this tenant.',
			)
		}

		const shelfData = {
			shelfId,
			name: requestBody.name.trim(),
			description: requestBody.description?.trim(),
		}

		logger.info('Saving shelf to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			shelfId: shelfData.shelfId,
			name: shelfData.name,
		})

		const createShelfResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.SHELVES, data: shelfData },
			Shelf,
			requestContext,
		)

		logger.info('Shelf created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			shelfId: shelfData.shelfId,
			name: shelfData.name,
		})

		await redisCache.invalidate(tenantContext.tenantId)

		return { _id: createShelfResponse._id }
	}

	public async getWarehouses(
		requestContext: RequestContext,
	): Promise<WarehousesResponse> {
		const tenantId = this.getTenantId(requestContext)
		const response = await redisCache.readThrough(
			redisCache.buildWarehouseListKey(tenantId),
			tenantId,
			async (): Promise<WarehousesResponse> => {
				const warehouses = await this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.WAREHOUSES,
					model: Warehouse,
					sort: { name: 1 },
				})

				const data = warehouses.documents.map(
					(warehouse: WarehouseDocument) => ({
						warehouseId: warehouse.warehouseId,
						name: warehouse.name,
						code: warehouse.code,
						address: warehouse.address,
						status: warehouse.status,
						description: warehouse.description,
						createdAt: warehouse.createdAt?.toISOString?.(),
						updatedAt: warehouse.updatedAt?.toISOString?.(),
						createdBy:
							warehouse.createdBy as WarehousesResponse['data'][number]['createdBy'],
						updatedBy: warehouse.updatedBy
							? {
									...warehouse.updatedBy,
									updatedAt: warehouse.updatedBy.updatedAt.toISOString(),
								}
							: undefined,
					}),
				)

				return {
					data,
					totalCount: data.length,
				}
			},
		)

		const filtered = filterByWarehouseAcl(requestContext, response.data)

		return {
			data: filtered,
			totalCount: filtered.length,
		}
	}

	public async getWarehouse(
		warehouseId: string,
		requestContext: RequestContext,
	): Promise<WarehousesResponse['data'][number] | null> {
		ensureWarehouseAcl(requestContext, warehouseId)

		const warehouse =
			await this.documentController.getDocumentByField<WarehouseDocument>(
				requestContext,
				COLLECTION_NAMES.WAREHOUSES,
				Warehouse,
				{ fieldName: 'warehouseId', fieldValue: warehouseId },
			)

		if (!warehouse) {
			return null
		}

		return {
			warehouseId: warehouse.warehouseId,
			name: warehouse.name,
			code: warehouse.code,
			address: warehouse.address,
			status: warehouse.status,
			description: warehouse.description,
			createdAt: warehouse.createdAt?.toISOString?.(),
			updatedAt: warehouse.updatedAt?.toISOString?.(),
			createdBy:
				warehouse.createdBy as WarehousesResponse['data'][number]['createdBy'],
			updatedBy: warehouse.updatedBy
				? {
						...warehouse.updatedBy,
						updatedAt: warehouse.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}
	}

	public async postWarehouse(
		requestBody: WarehouseRequestBody,
		requestContext: RequestContext,
	): Promise<CreateWarehouseResponse | null> {
		const tenantContext = getTenantContext(requestContext)

		if (!requestBody.name?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Warehouse name is required',
			)
		}

		const warehouseId = resolveSyncClientId(requestBody.warehouseId)

		const existingById = (await pgFindOne(Warehouse, tenantContext.tenantId, {
			warehouseId,
		})) as { name?: string } | null

		if (existingById) {
			const existingName =
				typeof existingById.name === 'string'
					? existingById.name.trim().toLowerCase()
					: ''
			const requestName = requestBody.name.trim().toLowerCase()

			if (existingName !== requestName) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					'Warehouse ID already exists with a different name.',
				)
			}

			return { _id: warehouseId, warehouseId }
		}

		const warehouseData = {
			warehouseId,
			name: requestBody.name.trim(),
			code: requestBody.code?.trim(),
			address: requestBody.address?.trim(),
			status: requestBody.status,
			description: requestBody.description?.trim(),
		}

		logger.info('Saving warehouse to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			warehouseId: warehouseData.warehouseId,
			name: warehouseData.name,
		})

		await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.WAREHOUSES, data: warehouseData },
			Warehouse,
			requestContext,
		)

		await ensureCashAccountsForWarehouse(
			tenantContext.tenantId,
			warehouseData.warehouseId,
			buildActor(requestContext),
		)

		logger.info('Warehouse created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			warehouseId: warehouseData.warehouseId,
			name: warehouseData.name,
		})

		await redisCache.invalidate(tenantContext.tenantId)

		return { _id: warehouseId, warehouseId }
	}

	public async getProcessedSyncMutation(
		requestContext: RequestContext,
		clientMutationId: string,
	): Promise<{
		result?: Record<string, unknown>
		error?: string
	} | null> {
		const tenantContext = getTenantContext(requestContext)

		return pgFindOne(SyncMutation, tenantContext.tenantId, { clientMutationId })
	}

	public async recordSyncMutation(
		requestContext: RequestContext,
		clientMutationId: string,
		entity: string,
		operation: string,
		result?: Record<string, unknown>,
		error?: string,
	) {
		const tenantContext = getTenantContext(requestContext)

		await pgRecordSyncMutation(tenantContext.tenantId, {
			clientMutationId,
			entity,
			operation,
			result,
			error,
		})
	}

	private async getDocumentsSince(
		requestContext: RequestContext,
		collectionName: (typeof COLLECTION_NAMES)[keyof typeof COLLECTION_NAMES],
		model: any,
		since: Date,
		extraQuery: Record<string, unknown> = {},
	) {
		const tenantContext = getTenantContext(requestContext)
		const filter = { updatedAt: { $gte: since }, ...extraQuery }

		return pgFind(model, tenantContext.tenantId, filter)
	}

	private async getDocumentsSinceIfSee(
		requestContext: RequestContext,
		collectionName: (typeof COLLECTION_NAMES)[keyof typeof COLLECTION_NAMES],
		model: any,
		since: Date,
		extraQuery: Record<string, unknown> = {},
	) {
		if (!(await canSeeResource(requestContext, collectionName))) {
			return []
		}

		return this.getDocumentsSince(
			requestContext,
			collectionName,
			model,
			since,
			extraQuery,
		)
	}

	private getOfflineRetentionCutoff(): Date {
		const cutoff = new Date()

		cutoff.setDate(cutoff.getDate() - config.offlineSyncRetentionDays)
		cutoff.setHours(0, 0, 0, 0)

		return cutoff
	}

	private async getInvoicesForOfflineBootstrap(
		requestContext: RequestContext,
	): Promise<Array<Record<string, unknown>>> {
		const tenantContext = getTenantContext(requestContext)
		const cutoff = this.getOfflineRetentionCutoff()

		return pgFind(
			Invoice,
			tenantContext.tenantId,
			{
				$or: [
					{ issuedAt: { $gte: cutoff } },
					{
						paymentType: InvoicePaymentType.CREDIT,
						paymentStatus: {
							$in: [InvoicePaymentStatus.UNPAID, InvoicePaymentStatus.PARTIAL],
						},
					},
				],
				...(warehouseFilter(requestContext) ?? {}),
			},
			{ sort: { createdAt: -1 } },
		) as Promise<Array<Record<string, unknown>>>
	}

	private async getBuyingInvoicesForOfflineBootstrap(
		requestContext: RequestContext,
	): Promise<Array<Record<string, unknown>>> {
		const tenantContext = getTenantContext(requestContext)
		const cutoff = this.getOfflineRetentionCutoff()

		return pgFind(
			BuyingInvoice,
			tenantContext.tenantId,
			{
				$or: [
					{ issuedAt: { $gte: cutoff } },
					{
						paymentType: InvoicePaymentType.CREDIT,
						paymentStatus: {
							$in: [InvoicePaymentStatus.UNPAID, InvoicePaymentStatus.PARTIAL],
						},
					},
				],
				...(warehouseFilter(requestContext) ?? {}),
			},
			{ sort: { createdAt: -1 } },
		) as Promise<Array<Record<string, unknown>>>
	}

	private async getDailyActionsForOfflineBootstrap(
		requestContext: RequestContext,
	): Promise<DailyActionResponse['data']> {
		const tenantContext = getTenantContext(requestContext)
		const cutoff = this.getOfflineRetentionCutoff()

		return pgFind(
			DailyAction,
			tenantContext.tenantId,
			{
				invoiceDate: { $gte: cutoff },
				...(warehouseFilter(requestContext) ?? {}),
			},
			{ sort: { createdAt: -1 } },
		) as unknown as Promise<DailyActionResponse['data']>
	}

	public async getSyncBootstrap(
		requestContext: RequestContext,
	): Promise<SyncBootstrapResponse> {
		await this.ensureOfflineEnabledForSync(requestContext)

		const tenantId = this.getTenantId(requestContext)

		const emptyData = { data: [], totalCount: 0 }
		const ifSee = <T>(
			resource: (typeof COLLECTION_NAMES)[keyof typeof COLLECTION_NAMES],
			run: () => Promise<T>,
			empty: T,
		) =>
			canSeeResource(requestContext, resource).then(ok => (ok ? run() : empty))

		const productsResponse = await ifSee(
			COLLECTION_NAMES.PRODUCTS,
			() =>
				this.documentController.getDocuments({
					requestContext,
					collectionName: COLLECTION_NAMES.PRODUCTS,
					model: Product,
					sort: { createdAt: 'desc' },
				}),
			{ documents: [] },
		)

		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			tenantId,
		)
		const bootstrapProducts = filterByAccessibleProductIds(
			productsResponse.documents as Array<{ productId?: string }>,
			accessibleProductIds,
		)

		const [
			inventory,
			customersResponse,
			suppliersResponse,
			partnersResponse,
			categoriesResponse,
			brandsResponse,
			shelvesResponse,
			warehousesResponse,
			currenciesResponse,
			unitsResponse,
			expensesResponse,
			offlineDailyActions,
			offlineInvoices,
			offlineBuyingInvoices,
		] = await Promise.all([
			ifSee(
				COLLECTION_NAMES.INVENTORY,
				() => this.getInventory(requestContext),
				[],
			),
			ifSee(
				COLLECTION_NAMES.CUSTOMERS,
				() => this.requireCustomerController().getCustomers(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.SUPPLIERS,
				() => this.requireSupplierController().getSuppliers(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.PARTNERS,
				() => this.requirePartnerController().getPartners(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.CATEGORIES,
				() => this.requireCategoryController().getCategories(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.BRANDS,
				() => this.getBrands(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.SHELVES,
				() => this.getShelves(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.WAREHOUSES,
				() => this.getWarehouses(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.CURRENCIES,
				() => this.getCurrencies(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.UNITS,
				() => this.getUnits(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.EXPENSES,
				() => this.getExpenses(requestContext),
				emptyData,
			),
			ifSee(
				COLLECTION_NAMES.DAILY_ACTIONS,
				() => this.getDailyActionsForOfflineBootstrap(requestContext),
				[],
			),
			ifSee(
				COLLECTION_NAMES.INVOICES,
				() => this.getInvoicesForOfflineBootstrap(requestContext),
				[],
			),
			ifSee(
				COLLECTION_NAMES.BUYING_INVOICES,
				() => this.getBuyingInvoicesForOfflineBootstrap(requestContext),
				[],
			),
		])

		const tenantContext = getTenantContext(requestContext)
		const { userSettings, currencySettings, invoiceSettings } =
			await this.loadSyncSettings(requestContext)

		const nextInvoiceNumberBlock =
			await this.allocateOfflineInvoiceBlock(requestContext)
		const nextBuyingInvoiceNumberBlock =
			await this.allocateOfflineBuyingInvoiceBlock(requestContext)

		const { frontendResources } = requestContext.userId
			? await this.getUserFrontendResources(
					requestContext.userId,
					requestContext,
				)
			: { frontendResources: [] }

		return {
			products: bootstrapProducts as unknown as Array<Record<string, unknown>>,
			inventory: inventory as unknown as Array<Record<string, unknown>>,
			customers: customersResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			suppliers: suppliersResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			partners: partnersResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			categories: categoriesResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			brands: brandsResponse.data as unknown as Array<Record<string, unknown>>,
			shelves: shelvesResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			warehouses: warehousesResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			currencies: currenciesResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			units: unitsResponse.data as unknown as Array<Record<string, unknown>>,
			expenses: expensesResponse.data as unknown as Array<
				Record<string, unknown>
			>,
			dailyActions: offlineDailyActions as unknown as Array<
				Record<string, unknown>
			>,
			invoices: offlineInvoices,
			buyingInvoices: offlineBuyingInvoices,
			currencySettings: (currencySettings ?? {
				tenantId: tenantContext.tenantId,
				primaryCurrency: null,
				secondaryCurrencies: [],
			}) as Record<string, unknown>,
			invoiceSettings: (invoiceSettings ?? {
				tenantId: tenantContext.tenantId,
				noMergeInvoiceLines: false,
				allowOversell: false,
				displayName: '',
				address: '',
				phone: '',
				email: '',
				taxNumber: '',
				logoUrl: '',
				qrUrl: '',
				footerNote: '',
				printFormat: InvoicePrintFormat.A4,
			}) as Record<string, unknown>,
			userSettings: userSettings as Record<string, unknown> | undefined,
			frontendResources,
			nextInvoiceNumber: nextInvoiceNumberBlock.nextInvoiceNumber,
			invoiceNumberBlockEnd: nextInvoiceNumberBlock.invoiceNumberBlockEnd,
			nextBuyingInvoiceNumber:
				nextBuyingInvoiceNumberBlock.nextBuyingInvoiceNumber,
			buyingInvoiceNumberBlockEnd:
				nextBuyingInvoiceNumberBlock.buyingInvoiceNumberBlockEnd,
			serverTime: new Date().toISOString(),
			offlineRetentionDays: config.offlineSyncRetentionDays,
			warehouseScopeKey: warehouseScopeKey(requestContext),
		}
	}

	private mapCategoryDocumentsForSync(
		categories: CategoryDocument[],
	): Array<Record<string, unknown>> {
		return categories.map(category => ({
			categoryId: category.categoryId,
			name: category.name,
			description: category.description,
			parentCategoryId: category.parentCategoryId,
			createdAt: category.createdAt?.toISOString?.(),
			updatedAt: category.updatedAt?.toISOString?.(),
			createdBy: category.createdBy,
			updatedBy: category.updatedBy,
		}))
	}

	private mapShelfDocumentsForSync(
		shelves: ShelfDocument[],
	): Array<Record<string, unknown>> {
		return shelves.map(shelf => ({
			shelfId: shelf.shelfId,
			name: shelf.name,
			description: shelf.description,
			createdAt: shelf.createdAt?.toISOString?.(),
			updatedAt: shelf.updatedAt?.toISOString?.(),
			createdBy: shelf.createdBy,
			updatedBy: shelf.updatedBy
				? {
						...shelf.updatedBy,
						updatedAt: shelf.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}))
	}

	private mapWarehouseDocumentsForSync(
		warehouses: WarehouseDocument[],
	): Array<Record<string, unknown>> {
		return warehouses.map(warehouse => ({
			warehouseId: warehouse.warehouseId,
			name: warehouse.name,
			code: warehouse.code,
			address: warehouse.address,
			status: warehouse.status,
			description: warehouse.description,
			createdAt: warehouse.createdAt?.toISOString?.(),
			updatedAt: warehouse.updatedAt?.toISOString?.(),
			createdBy: warehouse.createdBy,
			updatedBy: warehouse.updatedBy
				? {
						...warehouse.updatedBy,
						updatedAt: warehouse.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}))
	}

	private mapBrandDocumentsForSync(
		brands: BrandDocument[],
	): Array<Record<string, unknown>> {
		return brands.map(
			brand =>
				this.mapBrandDocument(brand) as unknown as Record<string, unknown>,
		)
	}

	private resolveBrandBusinessId(brand: BrandDocument): string {
		return brand.brandId ?? String(brand._id)
	}

	private mapBrandDocument(
		brand: BrandDocument,
	): BrandsResponse['data'][number] {
		return {
			brandId: this.resolveBrandBusinessId(brand),
			name: brand.name,
			description: brand.description,
			createdAt: brand.createdAt?.toISOString?.(),
			updatedAt: brand.updatedAt?.toISOString?.(),
			createdBy: brand.createdBy as BrandsResponse['data'][number]['createdBy'],
			updatedBy: brand.updatedBy
				? {
						...brand.updatedBy,
						updatedAt: brand.updatedBy.updatedAt.toISOString(),
					}
				: undefined,
		}
	}

	private async findBrandByBusinessId(
		brandId: string,
		requestContext: RequestContext,
	): Promise<BrandDocument | null> {
		const byBrandId =
			await this.documentController.getDocumentByField<BrandDocument>(
				requestContext,
				COLLECTION_NAMES.BRANDS,
				Brand,
				{ fieldName: 'brandId', fieldValue: brandId },
			)

		if (byBrandId) {
			return byBrandId
		}

		// Legacy brands used Mongo _id as brandId
		if (!isObjectId(brandId)) {
			return null
		}

		return this.documentController.getDocumentByField<BrandDocument>(
			requestContext,
			COLLECTION_NAMES.BRANDS,
			Brand,
			{ fieldName: '_id', fieldValue: brandId },
		)
	}

	private extractSyncPathId(url: string): string {
		const path = url.replace(/^\//, '').split('?')[0]
		const segments = path.split('/')

		return segments.length > 1 ? segments[segments.length - 1] : ''
	}

	/** One row each; the device's local copy needs today's rates and invoice rules after every pull. */
	private async loadSyncSettings(requestContext: RequestContext) {
		const { tenantId } = getTenantContext(requestContext)

		const [userSettings, currencySettings, invoiceSettings] = await Promise.all(
			[
				pgFindOne(UserSettings, tenantId, { userId: requestContext.userId }),
				pgFindOne(CurrencySettings, tenantId, { tenantId }),
				pgFindOne(InvoiceSettings, tenantId, { tenantId }),
			],
		)

		return { userSettings, currencySettings, invoiceSettings }
	}

	public async getSyncChanges(
		requestContext: RequestContext,
		since: Date,
	): Promise<Partial<SyncBootstrapResponse> & { resetRequired?: boolean }> {
		await this.ensureOfflineEnabledForSync(requestContext)

		const restore = (await getBackupState(requestContext.tenantId as string))
			?.restore as RestoreState | null | undefined

		if (restoreChangedSince(restore, since)) {
			return { resetRequired: true, serverTime: new Date().toISOString() }
		}

		const warehouse = warehouseFilter(requestContext) ?? {}
		const warehouseAcl = warehouseAclFilter(requestContext) ?? {}
		const [
			products,
			inventory,
			customers,
			suppliers,
			partners,
			categories,
			brands,
			shelves,
			warehouses,
			currencies,
			units,
			expenses,
			dailyActions,
			invoices,
			buyingInvoices,
		] = await Promise.all([
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.PRODUCTS,
				Product,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.INVENTORY,
				Inventory,
				since,
				warehouse,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.CUSTOMERS,
				Customer,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.SUPPLIERS,
				Supplier,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.PARTNERS,
				Partner,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.CATEGORIES,
				Category,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.BRANDS,
				Brand,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.SHELVES,
				Shelf,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.WAREHOUSES,
				Warehouse,
				since,
				warehouseAcl,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.CURRENCIES,
				Currency,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.UNITS,
				Unit,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.EXPENSES,
				Expense,
				since,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.DAILY_ACTIONS,
				DailyAction,
				since,
				warehouse,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.INVOICES,
				Invoice,
				since,
				warehouse,
			),
			this.getDocumentsSinceIfSee(
				requestContext,
				COLLECTION_NAMES.BUYING_INVOICES,
				BuyingInvoice,
				since,
				warehouse,
			),
		])

		const accessibleProductIds = await loadAccessibleProductIds(
			requestContext,
			this.getTenantId(requestContext),
		)
		const settings = await this.loadSyncSettings(requestContext)

		return {
			products: filterByAccessibleProductIds(
				products as Array<{ productId?: string }>,
				accessibleProductIds,
			) as unknown as Array<Record<string, unknown>>,
			inventory: inventory as unknown as Array<Record<string, unknown>>,
			customers: customers as unknown as Array<Record<string, unknown>>,
			suppliers: suppliers as unknown as Array<Record<string, unknown>>,
			partners: partners as unknown as Array<Record<string, unknown>>,
			categories: this.mapCategoryDocumentsForSync(
				categories as unknown as CategoryDocument[],
			),
			brands: this.mapBrandDocumentsForSync(
				brands as unknown as BrandDocument[],
			),
			shelves: this.mapShelfDocumentsForSync(
				shelves as unknown as ShelfDocument[],
			),
			warehouses: this.mapWarehouseDocumentsForSync(
				warehouses as unknown as WarehouseDocument[],
			) as unknown as Array<Record<string, unknown>>,
			currencies: currencies as unknown as Array<Record<string, unknown>>,
			units: units as unknown as Array<Record<string, unknown>>,
			expenses: expenses as unknown as Array<Record<string, unknown>>,
			dailyActions: dailyActions as unknown as Array<Record<string, unknown>>,
			invoices: invoices as unknown as Array<Record<string, unknown>>,
			buyingInvoices: buyingInvoices as unknown as Array<
				Record<string, unknown>
			>,
			userSettings: (settings.userSettings ?? undefined) as
				| Record<string, unknown>
				| undefined,
			currencySettings: (settings.currencySettings ?? undefined) as
				| Record<string, unknown>
				| undefined,
			invoiceSettings: (settings.invoiceSettings ?? undefined) as
				| Record<string, unknown>
				| undefined,
			warehouseScopeKey: warehouseScopeKey(requestContext),
			serverTime: new Date().toISOString(),
		}
	}

	/**
	 * Warehouse of the queued work itself: the payload the device wrote offline, or
	 * failing that the document the entry targets.
	 */
	private async resolveSyncEntryWarehouseId(
		requestContext: RequestContext,
		entry: SyncPushRequestBody['entries'][number],
	): Promise<string | undefined> {
		const payloadWarehouseId = (
			entry.payload as { warehouseId?: unknown } | undefined
		)?.warehouseId

		if (typeof payloadWarehouseId === 'string' && payloadWarehouseId.trim()) {
			return payloadWarehouseId.trim()
		}

		const documentId = entry.url ? this.extractSyncPathId(entry.url) : ''

		if (!documentId) {
			return undefined
		}

		const tenantId = this.getTenantId(requestContext)

		if (entry.entity === 'invoice') {
			const invoice = await (pgFindOne(
				Invoice,
				tenantId,
				{ invoiceId: documentId },
				{ select: 'warehouseId' },
			) as unknown as Promise<{ warehouseId?: string }>)

			return invoice?.warehouseId?.trim() || undefined
		}

		if (entry.entity === 'buyingInvoice') {
			const buyingInvoice = await (pgFindOne(
				BuyingInvoice,
				tenantId,
				{ buyingInvoiceId: documentId },
				{ select: 'warehouseId' },
			) as unknown as Promise<{ warehouseId?: string }>)

			return buyingInvoice?.warehouseId?.trim() || undefined
		}

		return undefined
	}

	/**
	 * Queued offline work belongs to the warehouse it was written in, which is not
	 * necessarily the one the device has selected when it finally syncs (an owner may
	 * have no selection at all, or a combined multi-warehouse view). Replaying each
	 * entry in its own warehouse is what keeps a queue drainable.
	 */
	private async scopeContextToSyncEntry(
		requestContext: RequestContext,
		entry: SyncPushRequestBody['entries'][number],
	): Promise<RequestContext> {
		const warehouseId = await this.resolveSyncEntryWarehouseId(
			requestContext,
			entry,
		)

		if (!warehouseId) {
			return requestContext
		}

		ensureWarehouseAcl(requestContext, warehouseId)

		return { ...requestContext, warehouseScope: [warehouseId] }
	}

	private async processSyncPushEntry(
		baseRequestContext: RequestContext,
		entry: SyncPushRequestBody['entries'][number],
	): Promise<SyncPushResult> {
		let requestContext: RequestContext

		try {
			requestContext = await this.scopeContextToSyncEntry(
				baseRequestContext,
				entry,
			)
		} catch (error: any) {
			// Losing access to one warehouse must not fail the whole push.
			const message = error?.message ?? 'Sync entry processing failed'

			await this.recordSyncMutation(
				baseRequestContext,
				entry.clientMutationId,
				entry.entity,
				entry.operation,
				undefined,
				message,
			)

			return {
				clientMutationId: entry.clientMutationId,
				success: false,
				error: message,
			}
		}

		const processed = await this.getProcessedSyncMutation(
			requestContext,
			entry.clientMutationId,
		)

		if (processed?.result) {
			return {
				clientMutationId: entry.clientMutationId,
				success: true,
				data: processed.result as Record<string, unknown>,
			}
		}

		try {
			const payload = entry.payload ?? {}
			let data: Record<string, unknown> | undefined

			if (entry.entity === 'invoice' && entry.method === 'POST') {
				data = (await this.requireSellingInvoiceController().postInvoice(
					{
						...(payload as InvoiceRequestBody),
						clientMutationId: entry.clientMutationId,
					},
					requestContext,
					true,
				)) as Record<string, unknown>
			} else if (entry.entity === 'invoice' && entry.method === 'PATCH') {
				const invoiceId = this.extractSyncPathId(entry.url)

				data = (await this.requireSellingInvoiceController().patchInvoice(
					invoiceId,
					payload as Partial<InvoiceRequestBody>,
					requestContext,
					true,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'invoice' && entry.method === 'DELETE') {
				const invoiceId = this.extractSyncPathId(entry.url)

				await this.requireSellingInvoiceController().deleteInvoice(
					invoiceId,
					requestContext,
				)

				data = { success: true, invoiceId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'buyingInvoice' && entry.method === 'POST') {
				data = (await this.requireBuyingInvoiceController().postBuyingInvoice(
					{
						...(payload as BuyingInvoiceRequestBody),
						clientMutationId: entry.clientMutationId,
					},
					requestContext,
					true,
				)) as Record<string, unknown>
			} else if (entry.entity === 'buyingInvoice' && entry.method === 'PATCH') {
				const buyingInvoiceId = this.extractSyncPathId(entry.url)

				data = (await this.requireBuyingInvoiceController().patchBuyingInvoice(
					buyingInvoiceId,
					payload as Partial<BuyingInvoiceRequestBody>,
					requestContext,
					true,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (
				entry.entity === 'buyingInvoice' &&
				entry.method === 'DELETE'
			) {
				const buyingInvoiceId = this.extractSyncPathId(entry.url)

				await this.requireBuyingInvoiceController().deleteBuyingInvoice(
					buyingInvoiceId,
					requestContext,
				)

				data = { success: true, buyingInvoiceId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (
				entry.entity === 'currencySettings' &&
				entry.method === 'PATCH'
			) {
				const currencySettings =
					await this.requireSettingController().applyCurrencySettingsUpdate(
						requestContext,
						payload as {
							primaryCurrency?: ICurrencySettingItem | null
							secondaryCurrencies?: ICurrencySettingItem[]
						},
					)

				data = currencySettings as unknown as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (
				entry.entity === 'invoiceSettings' &&
				entry.method === 'PATCH'
			) {
				const invoiceSettings =
					await this.requireSettingController().applyInvoiceSettingsUpdate(
						requestContext,
						payload as InvoiceSettingsUpdateBody,
					)

				data = invoiceSettings as unknown as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'product' && entry.method === 'POST') {
				data = (await this.postProduct(
					payload as ProductRequestBody,
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'customer' && entry.method === 'POST') {
				data = (await this.requireCustomerController().postCustomer(
					requestContext,
					payload as CustomerRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'customer' && entry.method === 'PATCH') {
				data = (await this.requireCustomerController().patchOpeningBalance(
					this.extractSyncPathId(entry.url),
					payload as { openingBalances?: unknown },
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'supplier' && entry.method === 'POST') {
				data = (await this.requireSupplierController().postSupplier(
					requestContext,
					payload as SupplierRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'supplier' && entry.method === 'PATCH') {
				data = (await this.requireSupplierController().patchOpeningBalance(
					this.extractSyncPathId(entry.url),
					payload as { openingBalances?: unknown },
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'partner' && entry.method === 'POST') {
				data = (await this.requirePartnerController().postPartner(
					requestContext,
					payload as PartnerRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'expense' && entry.method === 'POST') {
				data = (await this.postExpense(
					requestContext,
					payload as ExpenseRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'cashTransfer' && entry.method === 'POST') {
				data = (await this.postCashTransfer(
					payload as {
						fromAccountType?: string
						toAccountType?: string
						amount?: number
						currencyId?: string
						reason?: string
					},
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'cashExchange' && entry.method === 'POST') {
				data = (await this.postCashExchange(
					payload as Record<string, unknown>,
					requestContext,
					true,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'dailyAction' && entry.method === 'POST') {
				data = (await this.postDailyAction(
					payload as unknown as DailyActionRequestBody,
					requestContext,
					true,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'category' && entry.method === 'POST') {
				data = (await this.requireCategoryController().postCategory(
					payload as CategoryRequestBody,
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'brand' && entry.method === 'POST') {
				data = (await this.postBrand(
					payload as BrandRequestBody,
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'currency' && entry.method === 'POST') {
				data = (await this.postCurrency(
					requestContext,
					payload as CurrencyRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'unit' && entry.method === 'POST') {
				data = (await this.postUnit(
					requestContext,
					payload as UnitRequestBody,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'shelf' && entry.method === 'POST') {
				const shelfId = String(
					(payload as ShelfRequestBody).shelfId ?? '',
				).trim()

				data = (await this.postShelf(
					payload as ShelfRequestBody,
					requestContext,
				)) as Record<string, unknown>

				data = {
					...data,
					shelfId: shelfId || (payload as ShelfRequestBody).shelfId,
				}

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'warehouse' && entry.method === 'POST') {
				data = (await this.postWarehouse(
					payload as WarehouseRequestBody,
					requestContext,
				)) as Record<string, unknown>

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'product' && entry.method === 'PATCH') {
				const productId = this.extractSyncPathId(entry.url)

				await this.patchProduct(
					productId,
					payload as unknown as ProductDocument,
					requestContext,
				)

				data = { success: true, productId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'inventory' && entry.method === 'PATCH') {
				const productId = this.extractSyncPathId(entry.url)

				await this.patchInventoryByProductId(
					productId,
					payload as Partial<InventoryRequestBody>,
					requestContext,
				)

				data = { success: true, productId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'product' && entry.method === 'DELETE') {
				const productId = this.extractSyncPathId(entry.url)

				await this.deleteProduct(productId, requestContext)
				data = { success: true }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'dailyAction' && entry.method === 'PATCH') {
				const actionId = this.extractSyncPathId(entry.url)

				await this.patchDailyAction(
					actionId,
					payload as unknown as DailyActionRequestBody,
					requestContext,
					true,
				)

				data = { success: true }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'dailyAction' && entry.method === 'DELETE') {
				const actionIds = Array.isArray(payload.actionIds)
					? (payload.actionIds as string[])
					: [this.extractSyncPathId(entry.url)].filter(Boolean)

				await this.deleteDailyAction(actionIds, requestContext)
				data = { success: true }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'userSettings' && entry.method === 'PATCH') {
				data = await this.requireSettingController().updateUserSettingsFromSync(
					requestContext,
					payload as Partial<
						Pick<
							IUserSettings,
							'productsPerPage' | 'displayLanguage' | 'defaultInvoiceCurrencyId'
						>
					>,
				)

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'expense' && entry.method === 'PATCH') {
				const expenseId = this.extractSyncPathId(entry.url)

				await this.patchExpense(
					expenseId,
					payload as Partial<Omit<ExpenseRequestBody, 'expenseId'>>,
					requestContext,
				)

				data = { success: true, expenseId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else if (entry.entity === 'expense' && entry.method === 'DELETE') {
				const expenseId = this.extractSyncPathId(entry.url)

				await this.deleteExpense(expenseId, requestContext)
				data = { success: true, expenseId }

				await this.recordSyncMutation(
					requestContext,
					entry.clientMutationId,
					entry.entity,
					entry.operation,
					data,
				)
			} else {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					`Unsupported sync entry: ${entry.entity} ${entry.method}`,
				)
			}

			return {
				clientMutationId: entry.clientMutationId,
				success: true,
				data,
			}
		} catch (error: any) {
			const message = error?.message ?? 'Sync entry processing failed'

			await this.recordSyncMutation(
				requestContext,
				entry.clientMutationId,
				entry.entity,
				entry.operation,
				undefined,
				message,
			)

			return {
				clientMutationId: entry.clientMutationId,
				success: false,
				error: message,
			}
		}
	}

	public async pushSyncChanges(
		requestContext: RequestContext,
		requestBody: SyncPushRequestBody,
	): Promise<SyncPushResponse> {
		await this.ensureOfflineEnabledForSync(requestContext)

		const tenantId = this.getTenantId(requestContext)
		const retryClientMutationIds = requestBody.retryClientMutationIds ?? []

		if (retryClientMutationIds.length > 0) {
			await pgDeleteMany(SyncMutation, tenantId, {
				clientMutationId: { $in: retryClientMutationIds },
			})
		}

		const results: SyncPushResult[] = []

		for (const entry of requestBody.entries ?? []) {
			results.push(await this.processSyncPushEntry(requestContext, entry))
		}

		return {
			results,
			serverTime: new Date().toISOString(),
		}
	}
}
