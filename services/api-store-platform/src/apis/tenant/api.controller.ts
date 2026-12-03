import crypto from 'crypto'
import { ALL_TENANTS, inTransaction, isUniqueViolation } from '../../db'
import { insertDoc } from '../../db/docs'
import { deleteTenantRows } from '../../db/repos/tenants'
import { pgFind, pgFindOne, pgFindOneAndUpdate } from '../../db/filterQuery'
import bcrypt from 'bcrypt'
import { v4 as uuidv4 } from 'uuid'

import {
	AuthorizationError,
	BusinessLogicError,
} from '../../middleware/errorHandler'
import Tenant, { ITenant } from '../../models/Tenant'
import User, { IUser } from '../../models/User'
import { Warehouse } from '../../models/Warehaus'
import { redisCache } from '../../shared/cache/redisCache'
import logger from '../../shared/logger/logger'
import { ERROR_CODES } from '../../shared/errorCodes'
import DocumentController from '../../shared/documents/documentController'
import { getTenantPermissions } from '../../shared/Permissions'
import {
	DEMO_DOMAIN_SUFFIX,
	DEMO_SHOP_CODE_PATTERN,
	DEMO_SHOP_TYPE,
	DEMO_TRIAL_DAYS,
	demoOwnerEmail,
	DemoShopType,
} from '../../shared/constants/tenant.constants'
import {
	DEFAULT_TENANT_ACCESSIBLE_PAGES,
	DEMO_ACCESSIBLE_PAGES,
	DEMO_EXCLUDED_PAGES,
	sanitizeAccessiblePages,
	TENANT_ACCESSIBLE_PAGE,
} from '../../shared/constants/tenantAccessiblePages'
import { DEFAULT_INVOICE_AI_MONTHLY_LIMIT } from '../../shared/constants/invoiceAi'
import {
	newInvoiceAiUsage,
	parseInvoiceAiMonthlyLimit,
	tenantHasInvoiceAi,
} from '../../shared/invoiceAi/usage'
import {
	catalogForTenant,
	ensureSeeIds,
	listRoleSee,
	saveRoleSee,
} from '../../shared/seePermissions'
import { SEE } from '../../shared/seeCatalog'
import { getAllowedWarehouseIds } from '../../shared/warehouseAccess'
import {
	assertAssignableTenantRole,
	ensureSuperAdmin,
	getEmailDomain,
	getTenantContext,
	isTenantRole,
	UserRole,
} from '../../shared/tenant'
import {
	validateEmail,
	validatePasswordStrength,
} from '../../utils/authValidation'
import { mapTenantSummary } from '../mappings/mapper'
import {
	DEMO_OWNER_FIRST_NAME,
	DEMO_OWNER_LAST_NAME,
	DemoShopControllers,
	DemoShopOwner,
	seedDemoShop,
} from './demoShop'
import {
	AddTenantRequestBody,
	AddTenantResponse,
	CreateDemoTenantRequestBody,
	CreateDemoTenantResponse,
	DemoTenantSummary,
	InviteTenantUserRequestBody,
	InviteTenantUserResponse,
	RequestContext,
	TenantSummary,
	TenantUserSummary,
	UpdateTenantRequestBody,
	UpdateTenantUserRequestBody,
} from '../../shared/types'
import {
	businessDayAfter,
	createSubscription,
	createSubscriptionEndingOn,
	TenantSubscription,
} from '../../shared/subscription/lifecycle'
import { businessDayKey } from '../../shared/store-domain'
import {
	getSubscriptionConfig,
	syncTenantSubscription,
	toView,
} from '../../shared/subscription/persist'
import {
	approveRenewalRequest,
	assertCanRequestRenewal,
	createRenewalRequest,
	getLatestRequest,
	getPaymentSettings,
	getPendingRequest,
	listAllRenewalRequests,
	rejectRenewalRequest,
	savePaymentSettings,
	toRenewalRequestView,
} from '../../shared/subscription/requests'

type TenantUserLean = {
	readonly _id: { toString(): string } | string
	readonly userId: string
	readonly displayName: string
	readonly email: string
	readonly role: UserRole
	readonly warehouseIds?: string[]
	readonly user: {
		readonly firstName: string
		readonly lastName: string
	}
}

type DemoTenantRequest = {
	name: string
	shopCode: string
	password: string
	shopType: DemoShopType
	endsOn: string
}

const TENANT_NAME_MAX_LENGTH = 100
const CALENDAR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const trimmedText = (value: unknown): string =>
	typeof value === 'string' ? value.trim() : ''

const isDemoShopType = (value: string): value is DemoShopType =>
	(Object.values(DEMO_SHOP_TYPE) as string[]).includes(value)

/** `YYYY-MM-DD` that is a real date (not 2026-02-31). */
const isCalendarDate = (value: string): boolean =>
	CALENDAR_DATE_PATTERN.test(value) &&
	!Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
	new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value

const invalidField = (message: string) =>
	new BusinessLogicError(
		ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
		message,
	)

const parseDemoTenantRequest = (
	body: CreateDemoTenantRequestBody,
	now: Date,
): DemoTenantRequest => {
	const name = trimmedText(body.name)
	const shopCode = trimmedText(body.shopCode).toLowerCase()
	const shopType = trimmedText(body.shopType)
	const password = typeof body.password === 'string' ? body.password : ''

	if (!name || !shopCode || !shopType || !password) {
		throw new BusinessLogicError(
			ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
			'Shop name, shop code, password, and shop type are required.',
		)
	}

	if (!DEMO_SHOP_CODE_PATTERN.test(shopCode)) {
		throw invalidField('Shop code: 3 to 30 characters, a-z, 0-9 and -.')
	}

	if (`${name} (${shopCode})`.length > TENANT_NAME_MAX_LENGTH) {
		throw invalidField('Shop name is too long.')
	}

	if (!isDemoShopType(shopType)) {
		throw invalidField('Unknown shop type.')
	}

	const passwordError = validatePasswordStrength(password)

	if (passwordError) {
		throw new BusinessLogicError(
			ERROR_CODES.VALIDATION.WEAK_PASSWORD,
			passwordError,
		)
	}

	const { timeZone } = getSubscriptionConfig()
	const today = businessDayAfter(now, 0, timeZone)
	const endsOn =
		trimmedText(body.endsOn) || businessDayAfter(now, DEMO_TRIAL_DAYS, timeZone)

	// string order is date order for YYYY-MM-DD
	if (!isCalendarDate(endsOn) || endsOn <= today) {
		throw invalidField('End date must be a date after today.')
	}

	return { name, shopCode, password, shopType, endsOn }
}

export default class TenantController {
	private demoShopControllers?: DemoShopControllers

	constructor(private documentController: DocumentController) {}

	/** Wired in `createApp` once the write controllers exist (same pattern as ProductController's setters). */
	public setDemoShopControllers(controllers: DemoShopControllers): void {
		this.demoShopControllers = controllers
	}

	private requireDemoShopControllers(): DemoShopControllers {
		if (!this.demoShopControllers) {
			throw new Error('Demo shop controllers are not wired (createApp).')
		}

		return this.demoShopControllers
	}

	private mapTenantUser(user: TenantUserLean): TenantUserSummary {
		return {
			_id: String(user._id),
			userId: user.userId,
			displayName: user.displayName,
			email: user.email,
			role: user.role,
			firstName: user.user.firstName,
			lastName: user.user.lastName,
			warehouseIds: user.warehouseIds ?? [],
		}
	}

	private createTemporaryPassword(): string {
		const randomPart = crypto.randomBytes(10).toString('base64url')
		const digit = String(crypto.randomInt(0, 10))
		const lower = String.fromCharCode(97 + crypto.randomInt(0, 26))

		return `${lower}${randomPart}${digit}`
	}

	private async requireTenantById(tenantId: string): Promise<ITenant> {
		const tenant = await pgFindOne<ITenant>(Tenant, tenantId, {
			status: 'active',
		})

		if (!tenant) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Tenant is not active.',
			)
		}

		return tenant
	}

	public async getTenantUsers(
		requestContext: RequestContext,
	): Promise<TenantUserSummary[]> {
		await ensureSeeIds(requestContext, [SEE.usersList])
		const tenantContext = getTenantContext(requestContext)

		const users = await pgFind<TenantUserLean>(
			User,
			tenantContext.tenantId,
			{},
			{ select: { password: 0, tokenVersion: 0 }, sort: { createdAt: -1 } },
		)

		return users.map(user => this.mapTenantUser(user))
	}

	private requireOwner(requestContext: RequestContext) {
		const tenantContext = getTenantContext(requestContext)

		if (tenantContext.role !== 'owner') {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Only owner can manage role access.',
			)
		}

		return tenantContext
	}

	public async getRoleSeeCatalog(requestContext: RequestContext) {
		const tenantContext = this.requireOwner(requestContext)

		return catalogForTenant(tenantContext.tenantId)
	}

	public async getRoleSee(role: string, requestContext: RequestContext) {
		const tenantContext = this.requireOwner(requestContext)

		if (!isTenantRole(role)) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'role must be owner, admin, cashier, or employee.',
			)
		}

		return listRoleSee(tenantContext.tenantId, role)
	}

	public async putRoleSee(
		role: string,
		see: unknown,
		requestContext: RequestContext,
	) {
		this.requireOwner(requestContext)
		const tenantContext = getTenantContext(requestContext)

		if (!isTenantRole(role) || role === 'owner') {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Owner access cannot be changed.',
			)
		}

		const saved = await saveRoleSee(tenantContext.tenantId, role, see)

		return { role, see: saved }
	}

	public async inviteTenantUser(
		requestBody: InviteTenantUserRequestBody,
		requestContext: RequestContext,
	): Promise<InviteTenantUserResponse> {
		await ensureSeeIds(requestContext, [SEE.usersInvite])
		const tenantContext = getTenantContext(requestContext)

		const { firstName, lastName, email, role } = requestBody

		if (!firstName || !lastName || !email || !role) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'firstName, lastName, email and role are required.',
			)
		}

		const emailError = validateEmail(email)

		if (emailError) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.INVALID_EMAIL_FORMAT,
				emailError,
			)
		}

		assertAssignableTenantRole(role)

		if (role === 'owner' && requestContext.role !== 'owner') {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Only owner can assign the owner role.',
			)
		}

		const tenant = await this.requireTenantById(tenantContext.tenantId)

		if (getEmailDomain(email) !== tenant.domain) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				`User email domain must match tenant domain ${tenant.domain}.`,
			)
		}

		const existing = await pgFindOne<IUser>(User, tenantContext.tenantId, {
			email: email.toLowerCase(),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'User already exists in this tenant.',
			)
		}

		const temporaryPassword = this.createTemporaryPassword()
		const hashedPassword = await bcrypt.hash(temporaryPassword, 10)

		// Non-owners need a warehouse ACL. An inviter can never hand out more access
		// than they hold themselves, so only an unrestricted inviter defaults the
		// invitee to every tenant warehouse (owner can revoke afterwards).
		let warehouseIds: string[] | undefined

		if (role !== 'owner') {
			const inviterScope = getAllowedWarehouseIds(requestContext)

			if (inviterScope === null) {
				const warehouses = (await pgFind(
					Warehouse,
					tenantContext.tenantId,
					{},
					{ select: 'warehouseId' },
				)) as Array<{ warehouseId?: string }>

				warehouseIds = warehouses
					.map(warehouse => warehouse.warehouseId)
					.filter((id): id is string => Boolean(id))
			} else {
				warehouseIds = [...inviterScope]
			}
		}

		const created = await insertDoc(User, {
			tenantId: tenantContext.tenantId,
			userId: uuidv4(),
			displayName: `${firstName} ${lastName}`,
			user: {
				firstName,
				lastName,
			},
			email: email.toLowerCase(),
			password: hashedPassword,
			role,
			...(warehouseIds ? { warehouseIds } : {}),
			avatarColorId: Math.floor(Math.random() * 1000000),
			createdBy: {
				_id: requestContext.userId ?? '',
				displayName:
					`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim() ||
					requestContext.userId ||
					'user',
				role: requestContext.role,
				createdAt: new Date(),
			},
		})

		return {
			_id: String(created._id),
			email: String(created.email),
			tenantId: tenantContext.tenantId,
			role,
			temporaryPassword,
		}
	}

	public async patchTenantUser(
		userId: string,
		requestBody: UpdateTenantUserRequestBody,
		requestContext: RequestContext,
	): Promise<TenantUserSummary> {
		const updated = await this.documentController.updateTenantUser(
			userId,
			requestBody,
			requestContext,
		)

		return this.mapTenantUser(updated)
	}

	public async deleteTenantUser(
		userId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await this.documentController.deleteTenantUser(userId, requestContext)
	}

	public async getTenants(
		requestContext: RequestContext,
	): Promise<TenantSummary[]> {
		await ensureSuperAdmin(requestContext)

		const tenants = await pgFind<ITenant>(
			Tenant,
			ALL_TENANTS,
			{},
			{ sort: { createdAt: -1 } },
		)

		const synced = await Promise.all(
			tenants.map(
				async tenant => (await syncTenantSubscription(tenant)).tenant,
			),
		)

		return synced.map(tenant => mapTenantSummary(tenant))
	}

	public async patchTenant(
		tenantId: string,
		requestBody: UpdateTenantRequestBody,
		requestContext: RequestContext,
	): Promise<TenantSummary> {
		await ensureSuperAdmin(requestContext)

		const tenant = await pgFindOne<ITenant>(Tenant, tenantId)

		if (!tenant) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Tenant not found.',
			)
		}

		const permissions = getTenantPermissions(tenant)
		const updates: Record<string, unknown> = {}

		if (
			requestBody.tenantName !== undefined ||
			requestBody.status !== undefined
		) {
			if (!permissions.canUpdate) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant cannot be modified.',
				)
			}
		}

		if (requestBody.accessiblePages !== undefined) {
			if (!permissions.canChangeTenantSettings) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant settings cannot be modified.',
				)
			}

			const sanitizedPages = sanitizeAccessiblePages(
				requestBody.accessiblePages,
			)

			if (sanitizedPages.length === 0) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'At least one accessible page is required.',
				)
			}

			if (sanitizedPages.length !== requestBody.accessiblePages.length) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
					'One or more accessible pages are invalid.....',
				)
			}

			if (
				tenant.isDemo &&
				sanitizedPages.some(page => DEMO_EXCLUDED_PAGES.includes(page))
			) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.DEMO_TENANT_NOT_ALLOWED,
					'Invoice AI and Backup cannot be enabled for a demo tenant.',
				)
			}

			updates.accessiblePages = sanitizedPages
		}

		const hasInvoiceAi = Array.isArray(updates.accessiblePages)
			? (updates.accessiblePages as ITenant['accessiblePages']).includes(
					TENANT_ACCESSIBLE_PAGE.INVOICE_AI,
				)
			: tenantHasInvoiceAi(tenant)
		const hadInvoiceAi = tenantHasInvoiceAi(tenant)

		if (requestBody.invoiceAiMonthlyLimit !== undefined && !hasInvoiceAi) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Invoice AI monthly limit can only be set when Invoice AI is enabled.',
			)
		}

		if (hasInvoiceAi && !hadInvoiceAi) {
			if (!permissions.canChangeTenantSettings) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant settings cannot be modified.',
				)
			}

			const monthlyLimit =
				requestBody.invoiceAiMonthlyLimit !== undefined
					? parseInvoiceAiMonthlyLimit(requestBody.invoiceAiMonthlyLimit)
					: (tenant.invoiceAi?.monthlyLimit ?? DEFAULT_INVOICE_AI_MONTHLY_LIMIT)

			updates.invoiceAi = newInvoiceAiUsage(monthlyLimit, new Date())
		} else if (
			hasInvoiceAi &&
			requestBody.invoiceAiMonthlyLimit !== undefined
		) {
			if (!permissions.canChangeTenantSettings) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant settings cannot be modified.',
				)
			}

			const monthlyLimit = parseInvoiceAiMonthlyLimit(
				requestBody.invoiceAiMonthlyLimit,
			)

			if (!tenant.invoiceAi?.activatedAt) {
				updates.invoiceAi = newInvoiceAiUsage(monthlyLimit, new Date())
			} else {
				updates['invoiceAi.monthlyLimit'] = monthlyLimit
			}
		}

		if (requestBody.backupRetentionCount !== undefined) {
			if (!permissions.canChangeTenantSettings) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant settings cannot be modified.',
				)
			}

			const retention = requestBody.backupRetentionCount

			if (!Number.isInteger(retention) || retention < 1 || retention > 30) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
					'Backup retention must be a whole number from 1 to 30.',
				)
			}

			updates.backupRetentionCount = retention
		}

		if (requestBody.offlineEnabled !== undefined) {
			if (!permissions.canChangeTenantSettings) {
				throw new BusinessLogicError(
					ERROR_CODES.AUTHORIZATION.FORBIDDEN,
					permissions.reason || 'Tenant settings cannot be modified.',
				)
			}

			// demos are online only (docs/architecture/product-inventory-offline.md)
			if (tenant.isDemo && requestBody.offlineEnabled) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.DEMO_TENANT_NOT_ALLOWED,
					'Offline cannot be enabled for a demo tenant.',
				)
			}

			updates.offlineEnabled = requestBody.offlineEnabled
		}

		if (requestBody.tenantName?.trim()) {
			const nextTenantName = requestBody.tenantName.trim()
			const conflictingTenant = await pgFindOne(Tenant, ALL_TENANTS, {
				name: nextTenantName,
				tenantId: { $ne: tenantId },
			})

			if (conflictingTenant) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					'Tenant already exists with the same name.',
				)
			}

			updates.name = nextTenantName
		}

		if (requestBody.status) {
			if (requestBody.status === 'active' && tenant.subscription) {
				const subscriptionView = toView(tenant.subscription)

				if (subscriptionView.remainingDays <= 0) {
					throw new BusinessLogicError(
						ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
						'Approve a renewal request before activating this tenant.',
					)
				}
			}

			updates.status = requestBody.status
		}

		if (Object.keys(updates).length === 0) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'No fields provided for update.',
			)
		}

		const updated = (await pgFindOneAndUpdate(
			Tenant,
			tenantId,
			{},
			{ $set: updates },
			{ new: true },
		)) as ITenant | null

		if (!updated) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Tenant not found.',
			)
		}

		return mapTenantSummary(updated)
	}

	public async deleteTenant(
		tenantId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSuperAdmin(requestContext)

		const tenant = await pgFindOne<ITenant>(Tenant, tenantId)

		if (!tenant) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR,
				'Tenant not found.',
			)
		}

		const permissions = getTenantPermissions(tenant)

		if (!permissions.canDelete) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				permissions.reason || 'Tenant cannot be deleted.',
			)
		}

		await deleteTenantRows(tenantId)
		await redisCache.invalidate(tenantId)
	}

	/** Rows of the superadmin demo page, ending soonest first. */
	public async listDemoTenants(
		requestContext: RequestContext,
	): Promise<DemoTenantSummary[]> {
		await ensureSuperAdmin(requestContext)

		const demos = await pgFind<ITenant>(Tenant, ALL_TENANTS, { isDemo: true })
		const { timeZone } = getSubscriptionConfig()

		return demos
			.filter(demo => demo.subscription)
			.map(demo => {
				const subscription = demo.subscription as TenantSubscription

				return {
					tenantId: demo.tenantId,
					name: demo.name,
					email: demoOwnerEmail(demo.domain),
					shopType: demo.shopType ?? '',
					endsOn: businessDayKey(subscription.renewalDate, timeZone),
					remainingDays: toView(subscription).remainingDays,
				}
			})
			.sort((left, right) => left.endsOn.localeCompare(right.endsOn))
	}

	/** Superadmin delete from the demo page: refuses anything that is not a demo. */
	public async deleteDemoTenant(
		tenantId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSuperAdmin(requestContext)

		const tenant = await pgFindOne<ITenant>(Tenant, tenantId)

		if (!tenant?.isDemo) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.NOT_A_DEMO_TENANT,
				'Only a demo tenant can be deleted here.',
			)
		}

		await this.deleteTenant(tenantId, requestContext)
	}

	/**
	 * Creates a demo shop filled with its type's sample data (docs/backlog/demo-tenant.md).
	 * Tenant and owner are one transaction; the sample data runs through the real write
	 * paths, each with its own transaction, so a failure there deletes the new tenant.
	 */
	public async createDemoTenant(
		requestBody: CreateDemoTenantRequestBody,
		requestContext: RequestContext,
	): Promise<CreateDemoTenantResponse> {
		await ensureSuperAdmin(requestContext)

		const now = new Date()
		const demo = parseDemoTenantRequest(requestBody, now)
		const domain = `${demo.shopCode}${DEMO_DOMAIN_SUFFIX}`
		const owner = {
			tenantId: uuidv4(),
			tenantName: `${demo.name} (${demo.shopCode})`,
			userId: uuidv4(),
			email: demoOwnerEmail(domain),
		}
		const codeTaken = new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.DEMO_SHOP_CODE_TAKEN,
			'A tenant with this shop code already exists.',
		)
		const existingTenant = await pgFindOne(Tenant, ALL_TENANTS, {
			$or: [{ name: owner.tenantName }, { domain }],
		})

		if (existingTenant) throw codeTaken

		try {
			await this.insertDemoTenantAndOwner({
				demo,
				owner,
				domain,
				now,
				createdByUserId: requestContext.userId ?? '',
			})
		} catch (error: unknown) {
			// a double-click passes the check above twice; the unique domain stops the second
			if (isUniqueViolation(error)) throw codeTaken

			throw error
		}

		try {
			await seedDemoShop({
				owner,
				shopType: demo.shopType,
				controllers: this.requireDemoShopControllers(),
			})
		} catch (seedError: unknown) {
			// the seed error is the one to report: a failed cleanup must not replace it
			try {
				await deleteTenantRows(owner.tenantId)
			} catch (cleanupError: unknown) {
				logger.error(
					`Removing a half-filled demo failed (${cleanupError instanceof Error ? cleanupError.name : 'unknown'}); delete it from the demo list.`,
					{ tenantId: owner.tenantId },
				)
			}

			throw seedError
		}

		return {
			tenantId: owner.tenantId,
			name: owner.tenantName,
			email: owner.email,
			shopType: demo.shopType,
			endsOn: demo.endsOn,
		}
	}

	private async insertDemoTenantAndOwner({
		demo,
		owner,
		domain,
		now,
		createdByUserId,
	}: {
		demo: DemoTenantRequest
		owner: DemoShopOwner
		domain: string
		now: Date
		createdByUserId: string
	}): Promise<void> {
		const hashedPassword = await bcrypt.hash(demo.password, 10)

		await inTransaction(undefined, async tx => {
			await insertDoc(
				Tenant,
				{
					tenantId: owner.tenantId,
					name: owner.tenantName,
					domain,
					status: 'active',
					isDemo: true,
					shopType: demo.shopType,
					offlineEnabled: false,
					accessiblePages: [...DEMO_ACCESSIBLE_PAGES],
					// the sample data is the catalog: no import wizard on top of the demo guide
					productImport: { status: 'SKIPPED' },
					subscription: createSubscriptionEndingOn(
						demo.endsOn,
						now,
						getSubscriptionConfig(),
					),
				},
				tx,
			)

			await insertDoc(
				User,
				{
					tenantId: owner.tenantId,
					userId: owner.userId,
					displayName: `${DEMO_OWNER_FIRST_NAME} ${DEMO_OWNER_LAST_NAME}`,
					user: {
						firstName: DEMO_OWNER_FIRST_NAME,
						lastName: DEMO_OWNER_LAST_NAME,
					},
					email: owner.email,
					password: hashedPassword,
					role: 'owner',
					avatarColorId: Math.floor(Math.random() * 1000000),
					// same shape as addTenant: the owner record names its owner
					createdBy: {
						_id: createdByUserId,
						displayName: `${DEMO_OWNER_FIRST_NAME} ${DEMO_OWNER_LAST_NAME}`,
						role: 'owner',
						createdAt: now,
					},
				},
				tx,
			)
		})
	}

	public async addTenant(
		requestBody: AddTenantRequestBody,
		requestContext: RequestContext,
	): Promise<AddTenantResponse> {
		await ensureSuperAdmin(requestContext)
		const {
			tenantName,
			tenantDomain,
			ownerFirstName,
			ownerLastName,
			ownerEmail,
			ownerPassword,
		} = requestBody

		if (
			!tenantName ||
			!tenantDomain ||
			!ownerFirstName ||
			!ownerLastName ||
			!ownerEmail ||
			!ownerPassword
		) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'All tenant and owner fields are required.',
			)
		}

		const ownerEmailError = validateEmail(ownerEmail)

		if (ownerEmailError) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.INVALID_EMAIL_FORMAT,
				ownerEmailError,
			)
		}

		const normalizedDomain = tenantDomain.trim().toLowerCase()
		const normalizedOwnerEmail = ownerEmail.trim().toLowerCase()

		if (normalizedDomain.endsWith(DEMO_DOMAIN_SUFFIX)) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.DEMO_DOMAIN_RESERVED,
				'Domains ending in .demo are reserved for demo tenants.',
			)
		}

		if (getEmailDomain(normalizedOwnerEmail) !== normalizedDomain) {
			throw new BusinessLogicError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Owner email domain must match tenant domain.',
			)
		}

		const existingTenant = await pgFindOne(Tenant, ALL_TENANTS, {
			$or: [{ name: tenantName.trim() }, { domain: normalizedDomain }],
		})

		if (existingTenant) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Tenant already exists with the same name or domain.',
			)
		}

		const tenantId = uuidv4()

		const ownerPasswordError = validatePasswordStrength(ownerPassword)

		if (ownerPasswordError) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.WEAK_PASSWORD,
				ownerPasswordError,
			)
		}

		const hashedPassword = await bcrypt.hash(ownerPassword, 10)
		const now = new Date()
		const { tenant, owner } = await inTransaction(undefined, async tx => ({
			tenant: await insertDoc(
				Tenant,
				{
					tenantId,
					name: tenantName.trim(),
					domain: normalizedDomain,
					status: 'active',
					accessiblePages: [...DEFAULT_TENANT_ACCESSIBLE_PAGES],
					subscription: createSubscription(now, now, getSubscriptionConfig()),
				},
				tx,
			),
			owner: await insertDoc(
				User,
				{
					tenantId,
					userId: uuidv4(),
					displayName: `${ownerFirstName.trim()} ${ownerLastName.trim()}`,
					user: {
						firstName: ownerFirstName.trim(),
						lastName: ownerLastName.trim(),
					},
					email: normalizedOwnerEmail,
					password: hashedPassword,
					role: 'owner',
					avatarColorId: Math.floor(Math.random() * 1000000),
					createdBy: {
						_id: requestContext.userId ?? '',
						displayName: `${ownerFirstName.trim()} ${ownerLastName.trim()}`,
						role: 'owner',
						createdAt: new Date(),
					},
				},
				tx,
			),
		}))

		return {
			tenantId: String(tenant.tenantId),
			tenantName: String(tenant.name),
			tenantDomain: String(tenant.domain),
			ownerUserId: String(owner.userId),
		}
	}

	public async getOwnSubscription(requestContext: RequestContext) {
		const tenantContext = getTenantContext(requestContext)
		const tenant = await pgFindOne<ITenant>(Tenant, tenantContext.tenantId)

		if (!tenant) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_READ_ERROR,
				'Tenant not found.',
			)
		}

		const { view } = await syncTenantSubscription(tenant)
		const canRole =
			tenantContext.role === 'owner' || tenantContext.role === 'admin'
		const [pending, latest] = await Promise.all([
			getPendingRequest(tenantContext.tenantId),
			getLatestRequest(tenantContext.tenantId),
		])
		const canRequestRenewal =
			canRole &&
			!tenant.isDemo &&
			!pending &&
			Boolean(view && (view.warning || view.expired))

		return {
			subscription: view ? { ...view, canRequestRenewal } : null,
			pendingRequest: pending ? toRenewalRequestView(pending) : null,
			latestRequest: latest ? toRenewalRequestView(latest) : null,
		}
	}

	public async getSubscriptionPaymentInfo(_requestContext: RequestContext) {
		getTenantContext(_requestContext)

		return getPaymentSettings()
	}

	public async createOwnRenewalRequest(requestContext: RequestContext) {
		assertCanRequestRenewal(requestContext)
		const tenantContext = getTenantContext(requestContext)
		const tenant = await pgFindOne<ITenant>(Tenant, tenantContext.tenantId)

		if (!tenant) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_CREATE_ERROR,
				'Tenant not found.',
			)
		}

		const request = await createRenewalRequest(tenant, requestContext)

		return { request }
	}

	public async listRenewalRequests(requestContext: RequestContext) {
		await ensureSuperAdmin(requestContext)

		const requests = await listAllRenewalRequests()

		return { requests }
	}

	public async approveTenantRenewalRequest(
		requestId: string,
		requestContext: RequestContext,
	) {
		await ensureSuperAdmin(requestContext)

		const request = await approveRenewalRequest(requestId, requestContext)

		return { request }
	}

	public async rejectTenantRenewalRequest(
		requestId: string,
		reason: string,
		requestContext: RequestContext,
	) {
		await ensureSuperAdmin(requestContext)

		const request = await rejectRenewalRequest(
			requestId,
			reason,
			requestContext,
		)

		return { request }
	}

	public async getSubscriptionPaymentSettings(requestContext: RequestContext) {
		await ensureSuperAdmin(requestContext)

		return getPaymentSettings()
	}

	public async saveSubscriptionPaymentSettings(
		body: Parameters<typeof savePaymentSettings>[0],
		requestContext: RequestContext,
	) {
		await ensureSuperAdmin(requestContext)

		return savePaymentSettings(body)
	}
}
