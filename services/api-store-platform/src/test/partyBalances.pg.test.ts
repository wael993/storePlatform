import { randomUUID } from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import CustomerController from '../apis/customer/api.controller'
import SupplierController from '../apis/supplier/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFind } from '../db/filterQuery'
import { sumPartyInvoiceTotals } from '../db/repos/invoices'
import { BuyingInvoice } from '../models/BuyingInvoices'
import CurrencySettings from '../models/CurrencySettings'
import { Customer } from '../models/Customer'
import { DailyAction } from '../models/DailyAction'
import { Invoice } from '../models/Invoice'
import { Supplier } from '../models/Supplier'
import DocumentController from '../shared/documents/documentController'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

/**
 * PERF-BAL-1 step 3 safety net: today's customer, supplier and dashboard balances for one
 * tenant that exercises every rule. Any rewrite of the balance path (e.g. SQL totals) must
 * keep these numbers. Expected values are worked out by hand in the comments.
 *
 * Primary currency USD; SYP at 10,000 per USD (an SYP amount / 10,000 = USD).
 */
const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }
const tenantId = `t-${randomUUID()}`

const usd = (amount: number, paidAmount: number, isPrimary = true) => ({
	currencyId: 'usd',
	name: 'USD',
	exchangeRate: 1,
	isPrimary,
	amount,
	paidAmount,
	remainingAmount: amount - paidAmount,
	subtotal: amount,
	tax: 0,
	discount: 0,
})

const invoice = (
	model: typeof Invoice | typeof BuyingInvoice,
	fields: Record<string, unknown>,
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
		amount: 0,
		paidAmount: 0,
		createdBy: actor,
		...fields,
	})

const credit = (amount: number, paidAmount: number) => ({
	amount,
	paidAmount,
	currencyAmounts: [usd(amount, paidAmount)],
})

const entry = (fields: Record<string, unknown>) =>
	insertDoc(DailyAction, {
		tenantId,
		actionId: randomUUID(),
		warehouseId: 'wh-1',
		invoiceDate: new Date('2026-11-05T12:00:00.000Z'),
		currencyId: 'usd',
		currencyName: 'USD',
		exchangeRateToPrimary: 1,
		createdBy: actor,
		...fields,
	})

const contextFor = (scope: 'owner' | 'wh-1 only') =>
	({
		tenantId,
		userId: 'u-1',
		see: Object.values(SEE),
		...(scope === 'owner'
			? { role: 'owner' }
			: { role: 'cashier', user: { warehouseIds: ['wh-1'] } }),
	}) as unknown as RequestContext

const seedTenant = async () => {
	await insertDoc(CurrencySettings, {
		tenantId,
		primaryCurrency: { currencyId: 'usd', name: 'USD' },
		secondaryCurrencies: [
			{ currencyId: 'syp', name: 'SYP', exchangeRate: 10000 },
		],
	})

	// c-1: opening balance, owed to us 20 USD
	await insertDoc(Customer, {
		tenantId,
		customerId: 'c-1',
		internalCode: 'C1',
		name: 'Customer one',
		openingBalances: [
			{
				currencyId: 'usd',
				currencyCode: 'USD',
				amount: 20,
				direction: 'owed_to_us',
			},
		],
		createdBy: actor,
	})

	// s-1: opening balance, we owe 100,000 SYP = 10 USD
	await insertDoc(Supplier, {
		tenantId,
		supplierId: 's-1',
		name: 'Supplier one',
		openingBalances: [
			{
				currencyId: 'syp',
				currencyCode: 'SYP',
				amount: 100000,
				direction: 'we_owe',
			},
		],
		createdBy: actor,
	})

	// c-both is a customer and a supplier
	await insertDoc(Customer, {
		tenantId,
		customerId: 'c-both',
		name: 'Both',
		createdBy: actor,
	})

	await insertDoc(Supplier, {
		tenantId,
		supplierId: 'c-both',
		name: 'Both',
		createdBy: actor,
	})

	// c-1 selling invoices
	await invoice(Invoice, { customerId: 'c-1', ...credit(100, 30) })
	await invoice(Invoice, {
		customerId: 'c-1',
		warehouseId: 'wh-2',
		...credit(50, 0),
	})

	await invoice(Invoice, {
		customerId: 'c-1',
		status: 'cancelled',
		...credit(999, 0),
	})

	await invoice(Invoice, {
		customerId: 'c-1',
		status: 'draft',
		...credit(888, 0),
	})

	await invoice(Invoice, {
		customerId: 'c-1',
		status: 'void',
		...credit(777, 0),
	})

	await invoice(Invoice, {
		customerId: 'c-1',
		status: 'partial',
		...credit(10, 4),
	})

	// no row flagged primary: the first currency row counts
	await invoice(Invoice, {
		customerId: 'c-1',
		amount: 40,
		paidAmount: 40,
		currencyAmounts: [usd(40, 40, false)],
	})

	// c-1 entries
	await entry({
		entryType: 'SELLING_ENTRY',
		customerId: 'C1', // matched by internal code
		totalPrice: '15',
	})

	await entry({
		entryType: 'PAYMENT_ENTRY',
		supplierId: 'c-1', // a payment to a customer is stored on supplierId
		totalPrice: '50,000',
		currencyId: 'syp',
		currencyName: 'SYP',
		exchangeRateToPrimary: 10000, // snapshot: 5 USD
	})

	await entry({
		entryType: 'RECEIPT_ENTRY',
		customerId: 'c-1',
		totalPrice: '100,000',
		currencyId: 'syp',
		currencyName: 'SYP',
		exchangeRateToPrimary: undefined, // no snapshot: today's rate, 10 USD
	})

	await entry({
		entryType: 'RECEIPT_ENTRY',
		customerId: 'c-1',
		warehouseId: 'wh-2',
		totalPrice: '2',
	})

	await entry({
		entryType: 'BUYING_ENTRY',
		customerId: 'c-1',
		totalPrice: '999',
	})

	// s-1 buying invoices and entries
	await invoice(BuyingInvoice, { supplierId: 's-1', ...credit(300, 100) })
	await invoice(BuyingInvoice, {
		supplierId: 's-1',
		warehouseId: 'wh-2',
		...credit(40, 0),
	})

	await invoice(BuyingInvoice, {
		supplierId: 's-1',
		status: 'cancelled',
		...credit(500, 0),
	})

	await entry({
		entryType: 'BUYING_ENTRY',
		supplierId: 's-1',
		totalPrice: '20',
	})

	await entry({
		entryType: 'RECEIPT_ENTRY',
		customerId: 's-1', // a receipt from a supplier is stored on customerId
		totalPrice: '7',
	})

	await entry({
		entryType: 'PAYMENT_ENTRY',
		supplierId: 's-1',
		totalPrice: '30',
	})

	// c-both: sold 60 (paid 10), bought 30 (paid 5)
	await invoice(Invoice, { customerId: 'c-both', ...credit(60, 10) })
	await invoice(BuyingInvoice, { supplierId: 'c-both', ...credit(30, 5) })

	// Only for the SQL-vs-Node check (not a listed customer): the primary row is the second row,
	// and fractions whose float sum is not exact.
	await invoice(Invoice, {
		customerId: 'c-check',
		currencyAmounts: [
			{ ...usd(500000, 0, false), currencyId: 'syp', name: 'SYP' },
			{ ...usd(50, 20), position: 1 },
		],
	})

	await invoice(Invoice, { customerId: 'c-check', ...credit(10.1, 0.1) })
	await invoice(Invoice, { customerId: 'c-check', ...credit(20.2, 0.2) })
}

const balancesFor = async (scope: 'owner' | 'wh-1 only') => {
	const documents = new DocumentController()
	const rules = new ProductController({} as never, documents)
	const customers = new CustomerController(documents, rules)
	const suppliers = new SupplierController(documents, rules)
	const context = contextFor(scope)
	const customerList = (await customers.getCustomers(context)).data
	const supplierList = (await suppliers.getSuppliers(context)).data

	return {
		customer: Object.fromEntries(
			customerList.map(row => [row.customerId, row]),
		),
		supplier: Object.fromEntries(
			supplierList.map(row => [row.supplierId, row]),
		),
		dashboard: await customers.getDashboardPartyBalances(context),
	}
}

describe.skipIf(!enabled)('party balances (Postgres)', () => {
	beforeAll(seedTenant)
	afterAll(closeDb)

	it('adds up every customer and supplier balance rule for an owner', async () => {
		const { customer, supplier, dashboard } = await balancesFor('owner')

		// c-1 invoices: 100/30, 50/0 (wh-2), partial 10/4, first-row 40/40 → 200 / 74
		// (cancelled, draft, void left out). Entries: + selling 15, + payment 5 → invoiced 220;
		// + receipts 10 + 2 → paid 86. 220 − 86 = 134, + opening 20 = 154.
		expect(customer['c-1'].totalReceivable).toBe(154)
		// selling (C1), payment (supplierId c-1), two receipts; the buying entry is not theirs
		expect(customer['c-1'].customerEntries).toHaveLength(4)

		// s-1 invoices: 300/100, 40/0 (wh-2) → 340 / 100 (cancelled left out).
		// Entries: + buying 20, + receipt 7 → invoiced 367; + payment 30 → paid 130.
		// 367 − 130 = 237, + opening 10 (100,000 SYP we owe) = 247.
		expect(supplier['s-1'].totalPayable).toBe(247)
		expect(supplier['s-1'].supplierEntries).toHaveLength(3)

		// c-both: as customer 60 − 10 = 50 owed to us, minus 30 − 5 = 25 we owe → 25;
		// as supplier the mirror image → −25.
		expect(customer['c-both'].totalReceivable).toBe(25)
		expect(supplier['c-both'].totalPayable).toBe(-25)

		// owed to us: 154 + 25 (c-both as customer) + 25 (c-both as supplier, negative) = 204
		expect(dashboard).toEqual({ owedToUs: 204, weOwe: 247 })
	})

	it('counts only the warehouses a restricted user may see', async () => {
		const { customer, supplier, dashboard } = await balancesFor('wh-1 only')

		// c-1 without wh-2: invoices 150 / 74, entries + 20 invoiced, + 10 paid → 170 − 84 = 86, + 20 = 106
		expect(customer['c-1'].totalReceivable).toBe(106)
		expect(customer['c-1'].customerEntries).toHaveLength(3)

		// s-1 without wh-2: invoices 300 / 100 → 327 − 130 = 197, + 10 = 207
		expect(supplier['s-1'].totalPayable).toBe(207)

		expect(customer['c-both'].totalReceivable).toBe(25)
		expect(supplier['c-both'].totalPayable).toBe(-25)
		expect(dashboard).toEqual({ owedToUs: 156, weOwe: 207 })
	})

	it('sums invoices in SQL to the same totals as the Node invoice summary', async () => {
		const rules = new ProductController({} as never, new DocumentController())
		const sources = [
			{ kind: 'selling', model: Invoice, field: 'customerId' },
			{ kind: 'buying', model: BuyingInvoice, field: 'supplierId' },
		] as const

		for (const { kind, model, field } of sources) {
			const sqlTotals = await sumPartyInvoiceTotals({ tenantId, kind })
			const rows: Array<Record<string, unknown>> = await pgFind(
				model,
				tenantId,
				{},
			)
			const partyIds = new Set(rows.map(row => String(row[field])))

			for (const partyId of partyIds) {
				const node = rules.buildCustomerInvoiceSummary(
					rows.filter(row => row[field] === partyId),
				)
				const totals = sqlTotals.get(partyId) ?? { invoiced: 0, paid: 0 }

				// SQL numeric sums are exact; Node adds floats. Equal to the cent and far beyond.
				expect(totals.invoiced).toBeCloseTo(node.totalInvoiced, 8)
				expect(totals.paid).toBeCloseTo(node.totalPaid, 8)
			}
		}

		// c-check: primary row is the second row (50 / 20), plus 10.1 / 0.1 and 20.2 / 0.2
		expect(
			(await sumPartyInvoiceTotals({ tenantId, kind: 'selling' })).get(
				'c-check',
			),
		).toEqual({ invoiced: 80.3, paid: 20.3 })
	})
})
