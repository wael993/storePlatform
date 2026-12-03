import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import { TABLES_WITHOUT_TENANT_ID, TENANT_TABLES } from '../db/repos/tenants'
import * as schema from '../db/schema'

const allTables = (Object.values(schema) as unknown[])
	.filter((value): value is PgTable => value instanceof PgTable)
	.map(getTableConfig)

describe('tenant wipe table classification', () => {
	it('wipes every table with tenant_id and lists every other table with a reason', () => {
		const wiped = TENANT_TABLES.map(({ table }) => getTableConfig(table).name)
		const notWiped = allTables
			.map(table => table.name)
			.filter(name => !wiped.includes(name))

		expect(notWiped.sort()).toEqual(
			Object.keys(TABLES_WITHOUT_TENANT_ID).sort(),
		)
	})

	it('deletes child tables before their parents', () => {
		const order = TENANT_TABLES.map(({ table }) => getTableConfig(table).name)

		for (const table of allTables) {
			for (const fk of table.foreignKeys) {
				const parent = getTableConfig(fk.reference().foreignTable).name

				expect(
					order.indexOf(table.name),
					`${table.name} before ${parent}`,
				).toBeLessThan(order.indexOf(parent))
			}
		}
	})
})
