import { randomUUID } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import CustomerController from '../apis/customer/api.controller'
import SupplierController from '../apis/supplier/api.controller'
import { closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { customers as customerRows } from '../db/schema'
import { BuyingInvoice } from '../models/BuyingInvoices'
import { Customer } from '../models/Customer'
import { Invoice } from '../models/Invoice'
import { Supplier } from '../models/Supplier'
import DocumentController from '../shared/documents/documentController'
import { SEE } from '../shared/seeCatalog'
import { splitPartyBalances } from '../shared/store-domain'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const usdAmounts = (amount: number, paidAmount: number) => [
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
]

const creditInvoice = (
	model: typeof Invoice | typeof BuyingInvoice,
	tenantId: string,
	party: Record<string, string>,
	{ amount, paidAmount }: { amount: number; paidAmount: number },
) =>
	insertDoc(model, {
		tenantId,
		invoiceId: randomUUID(),
		buyingInvoiceId: randomUUID(),
		invoiceNumber: randomUUID(),
		warehouseId: 'wh-1',
		issuedAt: new Date('2026-11-05T12:00:00.000Z'),
		status: 'confirmed',
		paymentType: 'credit',
		createdBy: actor,
		currencyAmounts: usdAmounts(amount, paidAmount),
		...party,
	})

describe.skipIf(!enabled)('dashboard party balances (Postgres)', () => {
	afterAll(closeDb)

	it('matches the customer and supplier lists and counts customers by business day', async () => {
		const tenantId = `t-${randomUUID()}`

		await insertDoc(Customer, {
			tenantId,
			customerId: 'c-owes-us',
			name: 'Owes us',
			createdBy: actor,
		})

		// A customer we also buy from: what we owe them makes their balance negative.
		await insertDoc(Customer, {
			tenantId,
			customerId: 'c-we-owe',
			name: 'We owe',
			createdBy: actor,
		})

		// insertDoc stamps "now"; move one customer before the picked range.
		await getDb()
			.update(customerRows)
			.set({ createdAt: new Date('2026-10-01T12:00:00.000Z') })
			.where(
				and(
					eq(customerRows.tenantId, tenantId),
					eq(customerRows.customerId, 'c-we-owe'),
				),
			)

		await insertDoc(Supplier, {
			tenantId,
			supplierId: 's-1',
			name: 'Supplier',
			createdBy: actor,
		})

		await creditInvoice(
			Invoice,
			tenantId,
			{ customerId: 'c-owes-us' },
			{ amount: 100, paidAmount: 60 },
		)

		// A cancelled invoice never counts toward the balance.
		await creditInvoice(
			Invoice,
			tenantId,
			{ customerId: 'c-owes-us', status: 'cancelled' },
			{ amount: 999, paidAmount: 0 },
		)

		await creditInvoice(
			BuyingInvoice,
			tenantId,
			{ supplierId: 'c-we-owe' },
			{ amount: 30, paidAmount: 0 },
		)

		await creditInvoice(
			BuyingInvoice,
			tenantId,
			{ supplierId: 's-1' },
			{ amount: 50, paidAmount: 0 },
		)

		const documents = new DocumentController()
		const rules = new ProductController({} as never, documents)
		const customers = new CustomerController(documents, rules)
		const suppliers = new SupplierController(documents, rules)
		const context = {
			tenantId,
			role: 'owner',
			userId: 'u-1',
			see: Object.values(SEE),
		} as unknown as RequestContext

		const balances = await customers.getDashboardPartyBalances(context)
		const counts = await customers.getDashboardCustomerCounts(context, {
			dateFrom: '2026-11-01',
			dateTo: '2099-12-31',
		})
		const fromLists = splitPartyBalances(
			(await customers.getCustomers(context)).data,
			(await suppliers.getSuppliers(context)).data,
		)

		expect(balances).toEqual({ owedToUs: 40, weOwe: 80 })
		expect(balances).toEqual(fromLists)
		expect(counts).toEqual({ registeredCustomers: 2, newCustomers: 1 })
	})

	it('hides balances from a role that may not see them', async () => {
		const documents = new DocumentController()
		const rules = new ProductController({} as never, documents)
		const customers = new CustomerController(documents, rules)
		const context = {
			tenantId: `t-${randomUUID()}`,
			role: 'cashier',
			userId: 'u-1',
			see: [SEE.customers, SEE.sellingInvoices],
		} as unknown as RequestContext

		expect(await customers.getDashboardPartyBalances(context)).toEqual({
			owedToUs: null,
			weOwe: null,
		})

		expect(await customers.getDashboardCustomerCounts(context, {})).toEqual({
			registeredCustomers: 0,
			newCustomers: 0,
		})
	})
})
