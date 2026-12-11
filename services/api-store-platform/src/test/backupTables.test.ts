import { getTableConfig, PgTable } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import * as store from '../db/schema/store'
import { isTenantDataChange } from '../shared/backup/dataVersion'
import {
	BACKUP_TABLES,
	BEFORE_EMPLOYEE_BALANCE_FINGERPRINT,
	BEFORE_PRINT_FORMAT_FINGERPRINT,
	EXCLUDED_TABLES,
	isRestorableFingerprint,
	RETIRED_TABLES,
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

describe('backups from before 0012_employee_balance_attendance', () => {
	// The constant was hashed from the committed schema before 0012/0013. It cannot be
	// derived from today's tables (0013 dropped employee_payouts), so it is pinned as a value.
	it('accepts the fingerprint of the structure before the employee balance columns', () => {
		expect(BEFORE_EMPLOYEE_BALANCE_FINGERPRINT).toBe('397485d01cc9e15f')
		expect(isRestorableFingerprint(BEFORE_EMPLOYEE_BALANCE_FINGERPRINT)).toBe(
			true,
		)
	})

	it('no longer backs up the dropped employee payouts table', () => {
		expect(RETIRED_TABLES.has('employee_payouts')).toBe(true)
		expect(BACKUP_TABLES.map(table => table.name)).not.toContain(
			'employee_payouts',
		)
	})

	it('restores an older employee at opening 0 from the current business month', () => {
		const old = { table: 'employees', json: '{"id":"e1","tenant_id":"t"}' }

		expect(JSON.parse(upgradeBackupRow(old, '2027-02-17').json)).toEqual({
			id: 'e1',
			tenant_id: 't',
			opening_amount: 0,
			opening_date: '2027-02-01',
			count_early_as_overtime: false,
		})
	})

	it('leaves a current employee row untouched', () => {
		const current = {
			table: 'employees',
			json: '{"id":"e1","opening_amount":"25","opening_date":"2026-12-01","count_early_as_overtime":true}',
		}

		expect(upgradeBackupRow(current, '2027-02-17')).toBe(current)
	})
})

describe('backups from before 0008_invoice_print_format', () => {
	it('still accepts the pre-print-format fingerprint', () => {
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
