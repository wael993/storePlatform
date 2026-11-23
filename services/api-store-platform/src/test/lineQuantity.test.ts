import { describe, expect, it } from 'vitest'

import { buildDocument, ValidationError } from '../db/modelSchema'
import { BuyingInvoice } from '../models/BuyingInvoices'
import { Invoice } from '../models/Invoice'
import { StockMoving } from '../models/StockMovings'

const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }
const money = {
	currencyId: 'syp',
	name: 'SYP',
	exchangeRate: 1,
	isPrimary: true,
	amount: 10,
	paidAmount: 10,
	remainingAmount: 0,
	subtotal: 10,
	tax: 0,
	discount: 0,
}

const line = (quantity: number) => ({
	productId: 'banana',
	name: 'Banana',
	quantity,
	unitPrice: 20,
})

const selling = (quantity: number) =>
	buildDocument(
		Invoice,
		{
			tenantId: 't-1',
			invoiceId: 'inv-1',
			invoiceNumber: 'SI-1',
			warehouseId: 'wh-1',
			issuedAt: new Date('2026-11-23'),
			createdBy: actor,
			currencyAmounts: [money],
			items: [line(quantity)],
		},
		{ isNew: true },
	)

const buying = (quantity: number) =>
	buildDocument(
		BuyingInvoice,
		{
			tenantId: 't-1',
			buyingInvoiceId: 'inv-1',
			invoiceNumber: 'BI-1',
			warehouseId: 'wh-1',
			issuedAt: new Date('2026-11-23'),
			createdBy: actor,
			currencyAmounts: [money],
			items: [line(quantity)],
		},
		{ isNew: true },
	)

const movement = (quantity: number) =>
	buildDocument(
		StockMoving,
		{
			tenantId: 't-1',
			stockMovingId: 'sm-1',
			productId: 'banana',
			warehouseId: 'wh-1',
			type: 'sale',
			quantity,
			referenceType: 'selling_invoice',
			referenceId: 'SI-1',
			createdBy: actor,
		},
		{ isNew: true },
	)

const quantityOf = (doc: { items?: unknown }) =>
	(doc.items as Array<{ quantity: number }>)[0].quantity

describe('invoice line quantity', () => {
	it('accepts 0.5 and 3.7 and refuses 0', () => {
		expect(quantityOf(selling(0.5))).toBe(0.5)
		expect(quantityOf(selling(3.7))).toBe(3.7)
		expect(quantityOf(buying(0.5))).toBe(0.5)
		expect(movement(0.5).quantity).toBe(0.5)

		expect(() => selling(0)).toThrow(ValidationError)
		expect(() => buying(0)).toThrow(ValidationError)
		expect(() => movement(0)).toThrow(ValidationError)
		expect(() => selling(-1)).toThrow(ValidationError)
	})
})
