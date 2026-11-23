import { describe, expect, it } from 'vitest'

import {
	EMPTY_CELL_LABEL,
	type InvoiceDocumentLabels,
	type InvoiceDocumentModel,
} from '../components/SellingInvoice/invoiceDocumentModel'
import { buildInvoiceReceiptHtml } from '../components/SellingInvoice/invoiceReceiptHtml'

const labels = new Proxy({} as InvoiceDocumentLabels, {
	get: (_target, key) => `[${String(key)}]`,
})

const buildModel = (
	overrides: Partial<InvoiceDocumentModel> = {},
): InvoiceDocumentModel => ({
	kind: 'selling',
	brand: { displayName: 'Corner Shop', phone: '0123' },
	invoiceNumber: 'S-1001',
	invoiceDate: '2026-11-23',
	invoiceTime: '10:15',
	status: 'paid',
	statusLabel: 'Paid',
	paymentTypeLabel: 'Cash',
	partyName: 'Walk-in customer',
	currencyLabel: 'USD',
	lines: [
		{
			name: 'Tea',
			quantity: 2,
			unit: 'pcs',
			unitPrice: 5,
			discountLabel: EMPTY_CELL_LABEL,
			lineTotal: 10,
		},
	],
	subtotal: 10,
	discount: 0,
	tax: 0,
	grandTotal: 10,
	paid: 10,
	due: 0,
	labels,
	formatAmount: amount => amount.toFixed(2),
	...overrides,
})

describe('buildInvoiceReceiptHtml', () => {
	it('prints user input as text, never as markup', () => {
		const html = buildInvoiceReceiptHtml(
			buildModel({
				partyName: '<script>alert(1)</script>',
				notes: '<img src=x onerror=alert(1)>',
			}),
			'en',
		)

		expect(html).not.toContain('<script>alert')
		expect(html).not.toContain('<img src=x')
		expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
	})

	it('lays the receipt out right-to-left in Arabic', () => {
		expect(buildInvoiceReceiptHtml(buildModel(), 'ar')).toContain(
			'lang="ar" dir="rtl"',
		)
		expect(buildInvoiceReceiptHtml(buildModel(), 'de')).toContain(
			'lang="de" dir="ltr"',
		)
	})

	it('shows a line discount row only when the line has a discount', () => {
		const withoutDiscount = buildInvoiceReceiptHtml(buildModel(), 'en')
		const withDiscount = buildInvoiceReceiptHtml(
			buildModel({
				lines: [{ ...buildModel().lines[0], discountLabel: '10%' }],
			}),
			'en',
		)

		expect(withoutDiscount).not.toContain('[discount]')
		expect(withDiscount).toContain('<span>[discount]</span><span>10%</span>')
	})

	it('shows the due row only when something is still owed', () => {
		expect(buildInvoiceReceiptHtml(buildModel(), 'en')).not.toContain('[due]')
		expect(
			buildInvoiceReceiptHtml(buildModel({ paid: 4, due: 6 }), 'en'),
		).toContain('<span>[due]</span><span>6.00</span>')
	})

	it('prints the grand total with its currency', () => {
		expect(buildInvoiceReceiptHtml(buildModel(), 'en')).toContain(
			'<span>[grandTotal]</span><span>10.00 USD</span>',
		)
	})

	it('prints draft and cancelled sales with their status across the receipt', () => {
		const draft = buildInvoiceReceiptHtml(
			buildModel({ status: 'draft', statusLabel: 'Draft' }),
			'en',
		)
		const cancelled = buildInvoiceReceiptHtml(
			buildModel({ status: 'cancelled', statusLabel: 'Cancelled' }),
			'en',
		)

		// short words fill the roll, long ones shrink to still fit 72 mm
		expect(draft).toContain(
			'<div class="watermark" style="font-size:80px" aria-hidden="true">Draft</div>',
		)
		expect(cancelled).toContain(
			'<div class="watermark" style="font-size:53px" aria-hidden="true">Cancelled</div>',
		)
	})

	it('prints a paid sale with its status row and no watermark', () => {
		const paid = buildInvoiceReceiptHtml(buildModel(), 'en')

		expect(paid).toContain('<span>[status]</span><span>Paid</span>')
		expect(paid).not.toContain('class="watermark"')
	})

	it('prints the shop email when one is set', () => {
		expect(
			buildInvoiceReceiptHtml(
				buildModel({
					brand: { displayName: 'Corner Shop', email: 'shop@example.com' },
				}),
				'en',
			),
		).toContain('[email]: shop@example.com')
	})

	it('leaves out the logo and QR when none are set', () => {
		expect(buildInvoiceReceiptHtml(buildModel(), 'en')).not.toContain('<img')
	})
})
