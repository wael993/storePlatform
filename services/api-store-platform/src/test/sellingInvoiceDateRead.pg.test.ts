import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import SellingInvoiceController from '../apis/selling-invoice/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { Invoice } from '../models/Invoice'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const paidSale = (tenantId: string, issuedAt: string) =>
	insertDoc(Invoice, {
		tenantId,
		invoiceId: randomUUID(),
		invoiceNumber: randomUUID(),
		warehouseId: 'wh-1',
		issuedAt: new Date(issuedAt),
		status: 'paid',
		createdBy: actor,
		currencyAmounts: [
			{
				currencyId: 'usd',
				name: 'USD',
				exchangeRate: 1,
				isPrimary: true,
				amount: 10,
				paidAmount: 10,
				remainingAmount: 0,
				subtotal: 10,
				tax: 0,
				discount: 0,
			},
		],
	})

describe.skipIf(!enabled)(
	'selling-invoice list reads by date (Postgres)',
	() => {
		afterAll(closeDb)

		it('does not load invoices outside the requested days', async () => {
			const tenantId = `t-${randomUUID()}`

			// Noon UTC is the same business day in Asia/Amman.
			await paidSale(tenantId, '2026-10-15T12:00:00.000Z')
			await paidSale(tenantId, '2026-11-10T12:00:00.000Z')
			await paidSale(tenantId, '2026-12-05T12:00:00.000Z')

			// Only the next-number lookup of the collaborator runs on this path.
			const controller = new SellingInvoiceController(
				{} as never,
				{
					resolveNextInvoiceNumber: async () => 1,
				} as never,
			)
			const context = {
				tenantId,
				role: 'owner',
				userId: 'u-1',
				see: [SEE.sellingInvoices, SEE.sellingInvoicesSummary],
			} as unknown as RequestContext

			// `paidInvoices` counts every invoice the request loaded, not only the period.
			const dashboard = await controller.getInvoices(context, {
				dateFrom: '2026-11-01',
				dateTo: '2026-11-30',
				summaryOnly: true,
			})
			const oneDay = await controller.getInvoices(context, {
				issuedDate: '2026-12-05',
			})
			const twoMonths = await controller.getInvoices(context, {
				issuedDateFrom: '2026-10-01',
				issuedDateTo: '2026-11-30',
			})

			expect(dashboard.summary?.paidInvoices).toBe(1)
			expect(dashboard.summary?.todaySales).toBe(10)
			expect(oneDay.summary?.paidInvoices).toBe(1)
			expect(oneDay.invoices).toHaveLength(1)
			expect(twoMonths.invoices).toHaveLength(2)
		})
	},
)
