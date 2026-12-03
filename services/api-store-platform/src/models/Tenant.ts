import { defineModel, Model, Schema } from '../db/modelSchema'
import {
	DEMO_SHOP_TYPE,
	DemoShopType,
	TENANT_STATUS,
	TenantStatus,
} from '../shared/constants/tenant.constants'
import {
	DEFAULT_TENANT_ACCESSIBLE_PAGES,
	TenantAccessiblePage,
} from '../shared/constants/tenantAccessiblePages'
import { MAX_INVOICE_AI_MONTHLY_LIMIT } from '../shared/constants/invoiceAi'
import {
	SUBSCRIPTION_STATUS,
	TenantSubscription,
} from '../shared/subscription/lifecycle'

export type InvoiceAiUsageState = {
	monthlyLimit: number
	activatedAt: Date
	periodStart: Date
	usedInPeriod: number
	carryOver: number
}

export interface ITenant {
	tenantId: string
	name: string
	domain: string
	status: TenantStatus
	accessiblePages: TenantAccessiblePage[]
	offlineEnabled: boolean
	/** A trial shop with sample data; never renewed, deleted by the superadmin. */
	isDemo?: boolean
	shopType?: DemoShopType
	invoiceAi?: InvoiceAiUsageState
	productImport?: {
		status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SKIPPED' | 'COMPLETED'
	}
	subscription?: TenantSubscription
	/** Successful backups to keep (superadmin-set; default 3). */
	backupRetentionCount?: number
	/** Set while a backup restore runs; identifies the lock owner. */
	backupRestoreStartedAt?: Date | null
	/** Refreshed by the running restore; while fresh, tenant writes are blocked. */
	backupRestoreHeartbeatAt?: Date | null
	createdAt: Date
	updatedAt: Date
}

const tenantSchema = new Schema(
	{
		tenantId: {
			type: String,
			required: [true, 'tenantId is required'],
			unique: true,
			trim: true,
			index: true,
		},
		name: {
			type: String,
			required: [true, 'name is required'],
			trim: true,
			maxlength: 100,
		},
		domain: {
			type: String,
			required: [true, 'domain is required'],
			unique: true,
			trim: true,
			lowercase: true,
			index: true,
			validate: {
				validator: (value: string) => /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(value),
				message: 'Invalid domain format',
			},
		},
		status: {
			type: String,
			enum: Object.values(TENANT_STATUS),
			default: TENANT_STATUS.ACTIVE,
		},
		accessiblePages: {
			type: [String],
			default: () => [...DEFAULT_TENANT_ACCESSIBLE_PAGES],
		},
		offlineEnabled: {
			type: Boolean,
			default: true,
		},
		isDemo: {
			type: Boolean,
			default: false,
		},
		shopType: {
			type: String,
			enum: Object.values(DEMO_SHOP_TYPE),
		},
		invoiceAi: {
			monthlyLimit: { type: Number, min: 1, max: MAX_INVOICE_AI_MONTHLY_LIMIT },
			activatedAt: { type: Date },
			periodStart: { type: Date },
			usedInPeriod: { type: Number, min: 0, default: 0 },
			carryOver: { type: Number, min: 0, default: 0 },
		},
		productImport: {
			status: {
				type: String,
				enum: ['NOT_STARTED', 'IN_PROGRESS', 'SKIPPED', 'COMPLETED'],
				default: 'NOT_STARTED',
			},
		},
		subscription: {
			startDate: { type: Date },
			renewalDate: { type: Date },
			status: {
				type: String,
				enum: Object.values(SUBSCRIPTION_STATUS),
			},
			renewalEnabled: { type: Boolean, default: true },
			lastRenewalDate: { type: Date, default: null },
			notifiedForDate: { type: String, default: null },
			createdAt: { type: Date },
			updatedAt: { type: Date },
		},
		backupRetentionCount: { type: Number, min: 1, max: 30 },
		backupRestoreStartedAt: { type: Date, default: null },
		backupRestoreHeartbeatAt: { type: Date, default: null },
	},
	{
		timestamps: true,
		versionKey: false,
	},
)

const Tenant: Model = defineModel('Tenant', tenantSchema)

export default Tenant
