import { randomUUID } from 'crypto'
import { count, eq } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { afterAll, describe, expect, it } from 'vitest'

import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { deleteTenantRows, TENANT_TABLES } from '../db/repos/tenants'
import {
	cashLedgerEntries,
	customers,
	newsroomUserStates,
	refreshTokens,
	stockMovings,
	tenants,
	users,
} from '../db/schema'
import { Invoice } from '../models/Invoice'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const seedTenant = async (tenantId: string) => {
	const db = getDb()
	const userId = `user-${randomUUID()}`

	await db.insert(tenants).values({
		id: randomUUID(),
		tenantId,
		name: `Shop ${tenantId}`,
		domain: `${tenantId}.test`,
		status: 'active',
	})

	await db.insert(users).values({
		id: userId,
		tenantId,
		userId,
		displayName: 'Owner',
		email: `owner@${tenantId}.test`,
		password: 'hash',
		role: 'owner',
	})

	await db.insert(refreshTokens).values({
		id: randomUUID(),
		tenantId,
		userId,
		tokenHash: randomUUID(),
		expiresAt: new Date(Date.now() + 60_000),
	})

	await db.insert(newsroomUserStates).values({
		id: randomUUID(),
		userId,
		newsroomItemId: 'release-1',
	})

	await db.insert(customers).values({
		id: randomUUID(),
		tenantId,
		customerId: 'c-1',
		name: 'Ahmad',
	})

	await db.insert(stockMovings).values({
		id: randomUUID(),
		tenantId,
		stockMovingId: 'sm-1',
		productId: 'p-1',
		warehouseId: 'wh-1',
		type: 'sale',
		quantity: '-2',
		referenceType: 'invoice',
		referenceId: 'inv-1',
	})

	await db.insert(cashLedgerEntries).values({
		id: randomUUID(),
		tenantId,
		ledgerEntryId: 'le-1',
		warehouseId: 'wh-1',
		cashAccountId: 'ca-1',
		accountType: 'cash',
		currencyId: 'usd',
		amount: '6',
		movementType: 'in',
		referenceType: 'invoice',
		referenceId: 'inv-1',
		idempotencyKey: `${tenantId}-le-1`,
	})

	await insertDoc(Invoice, {
		tenantId,
		invoiceId: 'inv-1',
		invoiceNumber: '1001',
		warehouseId: 'wh-1',
		issuedAt: new Date(),
		createdBy: actor,
		items: [{ productId: 'p-1', name: 'Tea', quantity: 2, unitPrice: 3 }],
		currencyAmounts: [
			{
				currencyId: 'usd',
				name: 'USD',
				exchangeRate: 1,
				isPrimary: true,
				amount: 6,
				paidAmount: 6,
				remainingAmount: 0,
				subtotal: 6,
				tax: 0,
				discount: 0,
			},
		],
	})

	return userId
}

/** Row count per tenant table for one tenant. */
const rowCounts = async (tenantId: string) => {
	const counts: Record<string, number> = {}

	for (const { table, tenantIdColumn } of TENANT_TABLES) {
		const [row] = await getDb()
			.select({ rows: count() })
			.from(table)
			.where(eq(tenantIdColumn, tenantId))

		counts[getTableConfig(table).name] = row.rows
	}

	return counts
}

const newsroomStatesOf = async (userId: string) =>
	(
		await getDb()
			.select({ rows: count() })
			.from(newsroomUserStates)
			.where(eq(newsroomUserStates.userId, userId))
	)[0].rows

describe.skipIf(!enabled)('deleteTenantRows (Postgres)', () => {
	afterAll(closeDb)

	it('removes every row of the deleted tenant and leaves another tenant untouched', async () => {
		const deletedTenant = `t-${randomUUID()}`
		const keptTenant = `t-${randomUUID()}`
		const deletedUserId = await seedTenant(deletedTenant)
		const keptUserId = await seedTenant(keptTenant)
		const keptBefore = await rowCounts(keptTenant)

		await deleteTenantRows(deletedTenant)

		const deletedAfter = await rowCounts(deletedTenant)

		expect(Object.values(deletedAfter).every(rows => rows === 0)).toBe(true)
		expect(await newsroomStatesOf(deletedUserId)).toBe(0)
		expect(await rowCounts(keptTenant)).toEqual(keptBefore)
		expect(keptBefore.customers).toBe(1)
		expect(keptBefore.cash_ledger_entries).toBe(1)
		expect(keptBefore.invoice_items).toBe(1)
		expect(await newsroomStatesOf(keptUserId)).toBe(1)

		await deleteTenantRows(keptTenant)
	})

	it('keeps refresh tokens that belong to no tenant', async () => {
		const tokenHash = randomUUID()

		await getDb()
			.insert(refreshTokens)
			.values({
				id: randomUUID(),
				userId: 'super-admin-user',
				tokenHash,
				expiresAt: new Date(Date.now() + 60_000),
			})

		await deleteTenantRows(`t-${randomUUID()}`)

		const [row] = await getDb()
			.select({ rows: count() })
			.from(refreshTokens)
			.where(eq(refreshTokens.tokenHash, tokenHash))

		expect(row.rows).toBe(1)
		await getDb()
			.delete(refreshTokens)
			.where(eq(refreshTokens.tokenHash, tokenHash))
	})
})
