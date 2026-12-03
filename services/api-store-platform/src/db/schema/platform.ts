import { sql } from 'drizzle-orm'
import {
	bigint,
	boolean,
	index,
	integer,
	jsonb,
	pgSchema,
	text,
	uniqueIndex,
} from 'drizzle-orm/pg-core'
import { audit, docId, tz, timestamps } from './columns'

/** Global data: not tenant business data (same split as backup include/exclude). */
export const platform = pgSchema('platform')

export const tenants = platform.table('tenants', {
	...docId,
	tenantId: text().notNull().unique(),
	name: text().notNull(),
	domain: text().notNull().unique(),
	status: text().notNull(),
	accessiblePages: text()
		.array()
		.notNull()
		.default(sql`'{}'`),
	offlineEnabled: boolean().notNull().default(true),
	isDemo: boolean().notNull().default(false),
	shopType: text(), // demo tenants only (DEMO_SHOP_TYPE)
	invoiceAiMonthlyLimit: integer(),
	invoiceAiActivatedAt: tz(),
	invoiceAiPeriodStart: tz(),
	invoiceAiUsedInPeriod: integer(),
	invoiceAiCarryOver: integer(),
	productImportStatus: text(),
	backupRetentionCount: integer(), // successful backups to keep (superadmin; default 3)
	backupRestoreStartedAt: tz(), // set while a restore replaces tenant data; identifies the lock owner
	backupRestoreHeartbeatAt: tz(), // refreshed by the running restore; fresh = writes get 423
	subscriptionStartDate: tz(),
	subscriptionRenewalDate: tz(),
	subscriptionStatus: text(),
	subscriptionRenewalEnabled: boolean(),
	subscriptionLastRenewalDate: tz(),
	subscriptionNotifiedForDate: text(),
	subscriptionCreatedAt: tz(),
	subscriptionUpdatedAt: tz(),
	...timestamps,
})

export const users = platform.table(
	'users',
	{
		...docId,
		tenantId: text().notNull(),
		userId: text().notNull(),
		displayName: text().notNull(),
		firstName: text(),
		lastName: text(),
		email: text().notNull(),
		password: text().notNull(),
		role: text().notNull(),
		tokenVersion: integer(),
		avatarColorId: integer(),
		warehouseIds: text().array(),
		...audit,
		...timestamps,
	},
	t => [
		uniqueIndex().on(t.tenantId, t.email),
		uniqueIndex().on(t.tenantId, t.userId),
		uniqueIndex().on(t.tenantId, t.displayName),
	],
)

export const refreshTokens = platform.table(
	'refresh_tokens',
	{
		...docId,
		tenantId: text(),
		userId: text().notNull(), // users.id (was ObjectId ref)
		tokenHash: text().notNull().unique(),
		ip: text(),
		userAgent: text(),
		expiresAt: tz().notNull(),
		...timestamps,
	},
	t => [index().on(t.tenantId, t.userId)],
)

export const subscriptionPaymentSettings = platform.table(
	'subscription_payment_settings',
	{
		...docId,
		settingsId: text().notNull().unique(),
		contactName: text().notNull().default(''),
		contactEmail: text().notNull().default(''),
		contactPhone: text().notNull().default(''),
		methods: jsonb().notNull().default([]),
		...timestamps,
	},
)

export const subscriptionRenewalRequests = platform.table(
	'subscription_renewal_requests',
	{
		...docId,
		requestId: text().notNull().unique(),
		tenantId: text().notNull(),
		tenantName: text(),
		requestedById: text().notNull(),
		requestedByName: text().notNull(),
		currentExpirationDate: tz().notNull(),
		status: text().notNull(),
		requestedAt: tz().notNull(),
		reviewedAt: tz(),
		reviewedById: text(),
		reviewedByName: text(),
		rejectionReason: text(),
		...timestamps,
	},
	t => [
		uniqueIndex()
			.on(t.tenantId)
			.where(sql`${t.status} = 'pending'`),
	],
)

export const newsroomTopics = platform.table('newsroom_topics', {
	...docId,
	topicId: text().notNull().unique(),
	name: text().notNull(),
	nameKey: text().notNull().unique(),
	...timestamps,
})

export const newsroomReleaseNotes = platform.table(
	'newsroom_release_notes',
	{
		...docId,
		releaseNoteId: text().notNull().unique(),
		title: text().notNull(),
		description: text().notNull().default(''),
		version: text().notNull().default(''),
		contentType: text().notNull().default('release_note'),
		status: text().notNull(),
		releaseDateTime: tz(),
		releaseDate: text(),
		...audit,
		...timestamps,
	},
	t => [index().on(t.status, t.releaseDateTime)],
)

export const newsroomChanges = platform.table(
	'newsroom_changes',
	{
		...docId,
		changeId: text().notNull().unique(),
		releaseNoteId: text().notNull(),
		title: text().notNull().default(''),
		type: text(),
		description: text().notNull().default(''),
		image: text().notNull().default(''),
		topicId: text().notNull().default(''),
		sortOrder: integer().notNull().default(0),
		...timestamps,
	},
	t => [index().on(t.releaseNoteId), index().on(t.topicId)],
)

export const newsroomUserStates = platform.table(
	'newsroom_user_states',
	{
		...docId,
		userId: text().notNull(),
		newsroomItemId: text().notNull(),
		pinned: boolean().notNull().default(false),
		lastVisitedAt: tz(),
		acknowledged: boolean().notNull().default(false),
		...timestamps,
	},
	t => [uniqueIndex().on(t.userId, t.newsroomItemId)],
)

/** ADV-1 popup. The partial unique index keeps at most one advertisement live. */
export const newsroomAdvertisements = platform.table(
	'newsroom_advertisements',
	{
		...docId,
		advertisementId: text().notNull().unique(),
		title: text().notNull(),
		body: text().notNull(),
		image: text().notNull().default(''),
		status: text().notNull(),
		...timestamps,
	},
	t => [
		uniqueIndex()
			.on(t.status)
			.where(sql`${t.status} = 'live'`),
	],
)

/**
 * Tenant backup: one row is both the queue job and the history entry. Not tenant
 * business data, so it is never inside a backup itself.
 */
export const tenantBackups = platform.table(
	'tenant_backups',
	{
		id: text().primaryKey(), // backupId (uuid)
		tenantId: text().notNull(),
		name: text().notNull(),
		provider: text().notNull(),
		kind: text().notNull(), // scheduled | manual | safety
		status: text().notNull(), // PENDING | PROCESSING | UPLOADING | COMPLETED | FAILED
		dataVersion: integer(),
		storageId: text(),
		size: bigint({ mode: 'number' }),
		startedAt: tz(),
		completedAt: tz(),
		errorCode: text(),
		errorMessage: text(), // internal only, never sent to clients
		...timestamps,
	},
	t => [
		index().on(t.status, t.createdAt),
		index().on(t.tenantId, t.status, t.completedAt),
		// at most one scheduled / manual job in flight per tenant (safety backups run inside a restore)
		uniqueIndex('tenant_backups_one_in_flight')
			.on(t.tenantId)
			.where(
				sql`${t.kind} <> 'safety' and ${t.status} in ('PENDING', 'PROCESSING', 'UPLOADING')`,
			),
	],
)

/** Per-tenant backup settings, provider connections, change counter and last restore. */
export const tenantBackupStates = platform.table('tenant_backup_states', {
	tenantId: text().primaryKey(),
	/** Bumped once per mutating tenant request; a backup is due when it passed lastBackupVersion. */
	dataVersion: integer().notNull().default(0),
	lastBackupVersion: integer().notNull().default(-1), // -1: first backup right after enabling
	lastBackupAt: tz(),
	lastBackupStatus: text(),
	enabled: boolean().notNull().default(false),
	provider: text(), // active provider for new backups
	/** provider → { config (driver-owned, secrets encrypted), accountLabel, connectedAt } */
	connections: jsonb().notNull().default({}),
	restore: jsonb(), // { status, backupId, safetyBackupId?, startedAt, finishedAt?, errorCode? }
	oauthNonce: text(), // pending provider connect; the OAuth callback consumes it once
	...timestamps,
})
