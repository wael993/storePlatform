import { eq, inArray, or } from 'drizzle-orm'
import { getTableConfig, PgColumn, PgTable } from 'drizzle-orm/pg-core'

import { inTransaction, requireTenantId } from '..'
import * as schema from '../schema'
import { newsroomUserStates, users } from '../schema'

/**
 * Tables without tenant_id → why a tenant delete leaves them (or how it reaches them).
 * A new table without tenant_id must be listed here, or the classification test fails.
 */
export const TABLES_WITHOUT_TENANT_ID: Record<string, string> = {
	newsroom_advertisements: 'global content for all tenants',
	newsroom_changes: 'global content for all tenants',
	newsroom_release_notes: 'global content for all tenants',
	newsroom_topics: 'global content for all tenants',
	newsroom_user_states: "per user: deleted through the tenant's users",
	subscription_payment_settings: 'global platform settings',
}

type TenantTable = { table: PgTable; tenantIdColumn: PgColumn }

const withTenantIdColumn = (table: PgTable): TenantTable[] => {
	const tenantIdColumn = getTableConfig(table).columns.find(
		column => column.name === 'tenantId',
	)

	return tenantIdColumn ? [{ table, tenantIdColumn }] : []
}

/**
 * Every table that holds a tenant's rows, read from the schema so a new table is
 * wiped without touching this file. Reversed declaration order deletes child tables
 * (invoice items) before their parents, like the restore in `backups.ts`.
 */
export const TENANT_TABLES: TenantTable[] = (Object.values(schema) as unknown[])
	.filter((value): value is PgTable => value instanceof PgTable)
	.flatMap(withTenantIdColumn)
	.reverse()

/**
 * Deletes every row of one tenant, the tenant record included, in ONE transaction:
 * a failure keeps all of it. Database rows only; backup files on Drive stay.
 */
export const deleteTenantRows = (tenantId: string): Promise<void> =>
	inTransaction(undefined, async tx => {
		requireTenantId(tenantId)

		// newsroom_user_states has no tenant_id; it keeps the request's userId, which some
		// paths fill from users.id and others from users.userId. Both are matched.
		const tenantUserIds = tx
			.select({ id: users.id })
			.from(users)
			.where(eq(users.tenantId, tenantId))
		const tenantUserUserIds = tx
			.select({ id: users.userId })
			.from(users)
			.where(eq(users.tenantId, tenantId))

		await tx
			.delete(newsroomUserStates)
			.where(
				or(
					inArray(newsroomUserStates.userId, tenantUserIds),
					inArray(newsroomUserStates.userId, tenantUserUserIds),
				),
			)

		for (const { table, tenantIdColumn } of TENANT_TABLES) {
			await tx.delete(table).where(eq(tenantIdColumn, tenantId))
		}
	})
