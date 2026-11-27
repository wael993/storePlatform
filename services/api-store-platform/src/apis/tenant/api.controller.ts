import crypto from 'crypto'
import { ALL_TENANTS, inTransaction } from '../../db'
import { insertDoc } from '../../db/docs'
import {
	pgDeleteMany,
	pgFind,
	pgFindOne,
	pgFindOneAndUpdate,
} from '../../db/filterQuery'
import bcrypt from 'bcrypt'
import { v4 as uuidv4 } from 'uuid'

import {
	AuthorizationError,
	BusinessLogicError,
} from '../../middleware/errorHandler'
import { Inventory } from '../../models/Inventory'
import { Invoice } from '../../models/Invoice'
import { Project } from '../../models/Project'
import { Product } from '../../models/Products'
import { Report } from '../../models/Report'
import RefreshToken from '../../models/RefreshToken'
import Tenant, { ITenant } from '../../models/Tenant'
import User, { IUser } from '../../models/User'
import { Warehouse } from '../../models/Warehaus'
import SubscriptionRenewalRequest from '../../models/SubscriptionRenewalRequest'
import { ERROR_CODES } from '../../shared/errorCodes'
import DocumentController from '../../shared/documents/documentController'
import { getTenantPermissions } from '../../shared/Permissions'
import {
	DEFAULT_TENANT_ACCESSIBLE_PAGES,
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
	AddTenantRequestBody,
	AddTenantResponse,
	InviteTenantUserRequestBody,
	InviteTenantUserResponse,
	RequestContext,
	TenantSummary,
	TenantUserSummary,
	UpdateTenantRequestBody,
	UpdateTenantUserRequestBody,
} from '../../shared/types'
import { createSubscription } from '../../shared/subscription/lifecycle'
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

export default class TenantController {
	constructor(private documentController: DocumentController) {}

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

		await inTransaction(undefined, async tx => {
			for (const model of [
				User,
				RefreshToken,
				Product,
				Project,
				Invoice,
				Inventory,
				Report,
				SubscriptionRenewalRequest,
				Tenant,
			]) {
				await pgDeleteMany(model, tenantId, {}, tx)
			}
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
			canRole && !pending && Boolean(view && (view.warning || view.expired))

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
