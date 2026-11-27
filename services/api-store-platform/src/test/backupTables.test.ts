import { createHash } from 'crypto'
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import * as store from '../db/schema/store'
import { isTenantDataChange } from '../shared/backup/dataVersion'
import {
	BACKUP_TABLES,
	BEFORE_PRINT_FORMAT_FINGERPRINT,
	EXCLUDED_TABLES,
	isRestorableFingerprint,
	upgradeBackupRow,
} from '../shared/backup/tables'

const storeTables = (Object.values(store) as unknown[])
	.filter((value): value is PgTable => value instanceof PgTable)
	.map(getTableConfig)

describe('backup table classification', () => {
	it('backs up every store table that is not excluded with a reason', () => {
		const names = storeTables.map(table => table.name)

		// a typo in the exclude list would silently back the table up
		expect(names).toEqual(expect.arrayContaining(Object.keys(EXCLUDED_TABLES)))
		expect(BACKUP_TABLES.map(table => table.name).sort()).toEqual(
			names.filter(name => !(name in EXCLUDED_TABLES)).sort(),
		)
	})

	it('restores parents before their child tables', () => {
		const order = BACKUP_TABLES.map(table => table.name)

		for (const table of storeTables) {
			for (const fk of table.foreignKeys) {
				const parent = getTableConfig(fk.reference().foreignTable).name

				expect(
					order.indexOf(parent),
					`${parent} before ${table.name}`,
				).toBeLessThan(order.indexOf(table.name))
			}
		}
	})

	it('only backs up tables that carry tenant_id', () => {
		for (const table of storeTables.filter(t => !(t.name in EXCLUDED_TABLES))) {
			expect(
				table.columns.map(column => column.name),
				table.name,
			).toContain('tenantId')
		}
	})
})

describe('backups from before 0008_invoice_print_format', () => {
	// Pins the constant against the 0008 schema. When a later migration changes a
	// backed-up table, this goes red: delete this check (the constant is frozen by
	// then) and pin the new previous fingerprint the same way instead.
	it('knows the fingerprint of the structure without print_format', () => {
		const before = BACKUP_TABLES.map(table =>
			table.name === 'invoice_settings'
				? {
						...table,
						columns: table.columns.filter(
							column => !column.startsWith('printFormat:'),
						),
					}
				: table,
		)
		const fingerprint = createHash('sha256')
			.update(JSON.stringify(before))
			.digest('hex')
			.slice(0, 16)

		expect(fingerprint).toBe(BEFORE_PRINT_FORMAT_FINGERPRINT)
		expect(isRestorableFingerprint(BEFORE_PRINT_FORMAT_FINGERPRINT)).toBe(true)
		expect(isRestorableFingerprint('0000000000000000')).toBe(false)
	})

	it('restores invoice settings without a print format as A4', () => {
		const old = {
			table: 'invoice_settings',
			json: '{"id":"s1","tenant_id":"t"}',
		}

		expect(JSON.parse(upgradeBackupRow(old).json)).toEqual({
			id: 's1',
			tenant_id: 't',
			print_format: 'A4',
		})
	})

	it('leaves current rows and other tables untouched', () => {
		const current = {
			table: 'invoice_settings',
			json: '{"id":"s1","print_format":"RECEIPT_80MM"}',
		}
		const product = { table: 'products', json: '{"retail_price":1.10}' }

		expect(upgradeBackupRow(current)).toBe(current)
		expect(upgradeBackupRow(product)).toBe(product)
	})
})

describe('isTenantDataChange', () => {
	it('counts successful and failed-server writes, not reads, rejects or backup calls', () => {
		expect(isTenantDataChange('POST', '/api/data/products', 201)).toBe(true)
		expect(isTenantDataChange('DELETE', '/api/data/products/1', 500)).toBe(true)
		expect(isTenantDataChange('GET', '/api/data/products', 200)).toBe(false)
		expect(isTenantDataChange('PATCH', '/api/data/products/1', 422)).toBe(false)
		expect(isTenantDataChange('POST', '/api/data/backup/run', 202)).toBe(false)
	})
})
