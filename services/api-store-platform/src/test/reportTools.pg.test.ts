import { randomUUID } from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { Invoice } from '../models/Invoice'
import { runReportTool } from '../shared/reportAi/tools'

/**
 * Report tools read Postgres through filterQuery, which refuses fields the table does not
 * have. The Render log of 2026-12-07 showed `GET /reports/watch` failing on a leftover
 * Mongo field (`remainingAmount` on invoices); this pins the outstanding-sales query.
 */
const enabled = Boolean(process.env.DATABASE_URL)
const tenantId = `t-${randomUUID()}`
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const creditSale = (customerId: string, amount: number, paidAmount: number) =>
	insertDoc(Invoice, {
		tenantId,
		invoiceId: randomUUID(),
		invoiceNumber: randomUUID(),
		warehouseId: 'wh-1',
		issuedAt: new Date('2026-12-01T12:00:00.000Z'),
		status: 'confirmed',
		paymentType: 'credit',
		customerId,
		customerName: customerId,
		amount,
		paidAmount,
		createdBy: actor,
		currencyAmounts: [
			{
				currencyId: 'usd',
				name: 'USD',
				exchangeRate: 1,
				isPrimary: true,
				amount,
				paidAmount,
				remainingAmount: amount - paidAmount,
				subtotal: amount,
				tax: 0,
				discount: 0,
			},
		],
	})

describe.skipIf(!enabled)('report tools (Postgres)', () => {
	beforeAll(async () => {
		await creditSale('c-1', 100, 30)
		await creditSale('c-1', 50, 50)
		await creditSale('c-2', 20, 0)
	})

	afterAll(closeDb)

	it('ranks customers by what they still owe', async () => {
		const result = (await runReportTool(
			tenantId,
			'topCustomersByOutstanding',
			{},
		)) as {
			totalOutstanding: number
			customers: { customerId: string; outstanding: number }[]
		}

		// c-1: 70 open (the paid invoice is left out), c-2: 20 open
		expect(result.totalOutstanding).toBe(90)
		expect(
			result.customers.map(row => [row.customerId, row.outstanding]),
		).toEqual([
			['c-1', 70],
			['c-2', 20],
		])
	})
})
