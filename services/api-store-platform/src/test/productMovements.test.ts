import { describe, expect, it } from 'vitest'

import {
	PRODUCT_MOVEMENTS_PAGE_SIZE,
	pageMovingsWithStockAfter,
	toProductMovementRow,
	type MovementInvoice,
	type MovementLookups,
	type ProductStockMoving,
} from '../apis/productHelper/productMovements'
import {
	stockAfterEachMoving,
	stockValueAfterEachMoving,
} from '../shared/store-domain'

const movedAt = new Date('2026-11-20T10:00:00Z')
const invoiceUpdatedAt = new Date('2026-11-21T08:00:00Z')

const moving = (
	overrides: Partial<ProductStockMoving>,
): ProductStockMoving => ({
	stockMovingId: 'm-1',
	type: 'sale',
	quantity: 1,
	unitCost: 4,
	referenceType: 'selling_invoice',
	referenceId: 'inv-1',
	warehouseId: 'wh-1',
	createdAt: movedAt,
	createdBy: { displayName: 'Omar' },
	...overrides,
})

const sellingInvoice: MovementInvoice = {
	invoiceNumber: 'SI-7',
	status: 'paid',
	partyName: 'Rami',
	paymentType: 'cash',
	invoiceCurrencyId: 'usd',
	currencyAmounts: [
		{
			currencyId: 'usd',
			name: 'Dollar',
			exchangeRate: 0.0001,
			isPrimary: false,
			amount: 0,
			paidAmount: 0,
			remainingAmount: 0,
			subtotal: 0,
			tax: 0,
			discount: 0,
		},
	],
	items: [
		{ productId: 'p-1', quantity: 1, unitPrice: 9 },
		{ productId: 'p-1', quantity: 3, unitPrice: 8 },
	],
	updatedAt: invoiceUpdatedAt,
}

const lookups = (
	overrides: Partial<MovementLookups> = {},
): MovementLookups => ({
	sellingInvoicesById: new Map([['inv-1', sellingInvoice]]),
	buyingInvoicesById: new Map(),
	warehouseNamesById: new Map([['wh-1', 'Main']]),
	canSeeCost: true,
	...overrides,
})

describe('stockAfterEachMoving', () => {
	it('walks back from today’s stock so the newest row equals the product stock', () => {
		const newestFirst = [
			{ type: 'sale', quantity: 2 },
			{ type: 'return_in', quantity: 5 },
			{ type: 'transfer_out', quantity: 1 },
			{ type: 'purchase', quantity: 10 },
		]

		expect(stockAfterEachMoving(12, newestFirst)).toEqual([12, 14, 9, 10])
	})
})

describe('pageMovingsWithStockAfter', () => {
	const opening = {
		createdAt: movedAt,
		warehouseId: 'wh-1',
		createdByName: 'Admin',
	}
	const stockOf = (quantity: number) => [
		{ warehouseId: 'wh-1', quantity, averageCost: 4 },
	]

	it('keeps the running balance of older pages correct and ends with the opening stock', () => {
		const sales = Array.from(
			{ length: PRODUCT_MOVEMENTS_PAGE_SIZE + 2 },
			(_, index) => moving({ stockMovingId: `m-${index}`, quantity: 1 }),
		)

		const secondPage = pageMovingsWithStockAfter({
			movingsNewestFirst: sales,
			currentStock: stockOf(0),
			page: 2,
			opening,
		})

		expect(secondPage.total).toBe(PRODUCT_MOVEMENTS_PAGE_SIZE + 3)
		expect(secondPage.rows.map(row => row.stockAfter)).toEqual([
			PRODUCT_MOVEMENTS_PAGE_SIZE,
			PRODUCT_MOVEMENTS_PAGE_SIZE + 1,
			PRODUCT_MOVEMENTS_PAGE_SIZE + 2,
		])
	})

	it('shows the quantity entered on create as the oldest row', () => {
		const { rows } = pageMovingsWithStockAfter({
			movingsNewestFirst: [moving({ quantity: 3 })],
			currentStock: stockOf(7),
			page: 1,
			opening,
		})
		const openingRow = toProductMovementRow(rows[1], 'p-1', lookups())

		expect(openingRow).toMatchObject({
			movementKind: 'opening',
			quantity: 10,
			stockAfter: 10,
			stockValueAfter: 40,
			unitPrice: null,
			warehouseName: 'Main',
			createdByName: 'Admin',
		})
	})

	it('adds no opening row for float noise left by fractional quantities', () => {
		const { total } = pageMovingsWithStockAfter({
			movingsNewestFirst: [0.1, 0.1, 0.1].map(quantity =>
				moving({ type: 'purchase', quantity }),
			),
			currentStock: stockOf(0.3),
			page: 1,
			opening,
		})

		expect(total).toBe(3)
	})

	it('adds no opening row when every quantity came from a moving', () => {
		const { rows, total } = pageMovingsWithStockAfter({
			movingsNewestFirst: [moving({ type: 'purchase', quantity: 4 })],
			currentStock: stockOf(4),
			page: 1,
			opening,
		})

		expect(total).toBe(1)
		expect(rows.map(row => row.type)).toEqual(['purchase'])
	})
})

describe('toProductMovementRow', () => {
	it('shows a sale as selling with negative quantity, invoice details and the matching line price', () => {
		const row = toProductMovementRow(
			{ ...moving({ quantity: 3 }), stockAfter: 7, stockValueAfter: 28 },
			'p-1',
			lookups(),
		)

		expect(row).toMatchObject({
			movementKind: 'selling',
			quantity: -3,
			stockAfter: 7,
			stockValueAfter: 28,
			unitPrice: 8,
			invoiceNumber: 'SI-7',
			partyName: 'Rami',
			paymentType: 'cash',
			createdByName: 'Omar',
			warehouseName: 'Main',
			invoiceCurrencyId: 'usd',
			lastUpdatedAt: invoiceUpdatedAt,
		})
	})

	it('shows cancelled sales and purchases as reversal', () => {
		const returnIn = toProductMovementRow(
			{ ...moving({ type: 'return_in' }), stockAfter: 1, stockValueAfter: 28 },
			'p-1',
			lookups(),
		)
		const returnOut = toProductMovementRow(
			{
				...moving({ type: 'return_out', referenceType: 'buying_invoice' }),
				stockAfter: 0,
				stockValueAfter: 28,
			},
			'p-1',
			lookups(),
		)

		expect([returnIn.movementKind, returnIn.quantity]).toEqual(['reversal', 1])
		expect([returnOut.movementKind, returnOut.quantity]).toEqual([
			'reversal',
			-1,
		])
	})

	it('hides buying price and stock value without the buying-price permission, but keeps the selling price', () => {
		const hidden = lookups({ canSeeCost: false })
		const purchase = toProductMovementRow(
			{
				...moving({ type: 'purchase', referenceType: 'buying_invoice' }),
				stockAfter: 5,
				stockValueAfter: 28,
			},
			'p-1',
			hidden,
		)
		const sale = toProductMovementRow(
			{ ...moving({}), stockAfter: 4, stockValueAfter: 28 },
			'p-1',
			hidden,
		)

		expect([purchase.unitPrice, purchase.stockValueAfter]).toEqual([null, null])
		expect([sale.unitPrice, sale.stockValueAfter]).toEqual([9, null])
	})

	it('links a transfer row to its warehouse transfer and no invoice', () => {
		const row = toProductMovementRow(
			{
				...moving({
					type: 'transfer_in',
					referenceType: 'warehouse_transfer',
					referenceId: 'tr-1',
				}),
				stockAfter: 4,
				stockValueAfter: 28,
			},
			'p-1',
			lookups(),
		)

		expect(row).toMatchObject({ movementKind: 'transfer', transferId: 'tr-1' })
		expect(row.invoiceId).toBeUndefined()
	})

	it('leaves invoice columns empty when the invoice was not loaded (no invoice permission)', () => {
		const row = toProductMovementRow(
			{ ...moving({}), stockAfter: 4, stockValueAfter: 28 },
			'p-1',
			lookups({ sellingInvoicesById: new Map() }),
		)

		expect(row.invoiceNumber).toBeUndefined()
		expect(row.partyName).toBeUndefined()
		expect(row.unitPrice).toBeNull()
		expect(row.lastUpdatedAt).toEqual(movedAt)
	})

	it('leaves the unit price empty when no line has the moving quantity (invoice edited since)', () => {
		const row = toProductMovementRow(
			{ ...moving({ quantity: 5 }), stockAfter: 0, stockValueAfter: 28 },
			'p-1',
			lookups(),
		)

		expect(row.unitPrice).toBeNull()
	})

	it('prices a reversal only from a cancelled invoice, whose lines are still the original ones', () => {
		const reversalOf = (status: string) =>
			toProductMovementRow(
				{
					...moving({ type: 'return_in', quantity: 3 }),
					stockAfter: 3,
					stockValueAfter: 28,
				},
				'p-1',
				lookups({
					sellingInvoicesById: new Map([
						['inv-1', { ...sellingInvoice, status }],
					]),
				}),
			).unitPrice

		expect(reversalOf('cancelled')).toBe(8)
		expect(reversalOf('paid')).toBeNull()
	})
})

describe('stockValueAfterEachMoving', () => {
	// opening 10 @ 5, purchase 10 @ 8 (average 6.5), sale 5, cancelled-sale return 2
	const newestFirst = [
		{ type: 'return_in', quantity: 2, unitCost: 6.5, warehouseId: 'wh-1' },
		{ type: 'sale', quantity: 5, unitCost: 6.5, warehouseId: 'wh-1' },
		{ type: 'purchase', quantity: 10, unitCost: 8, warehouseId: 'wh-1' },
	]

	it('values every row, buying and reversal included, and the opening stock at its old average', () => {
		expect(
			stockValueAfterEachMoving(
				[{ warehouseId: 'wh-1', quantity: 17, averageCost: 6.5 }],
				newestFirst,
			),
		).toEqual({ valuesAfter: [110.5, 97.5, 130], openingValue: 50 })
	})

	it('adds the other warehouses at their own average in the combined view', () => {
		const { valuesAfter, openingValue } = stockValueAfterEachMoving(
			[
				{ warehouseId: 'wh-1', quantity: 17, averageCost: 6.5 },
				{ warehouseId: 'wh-2', quantity: 4, averageCost: 10 },
			],
			newestFirst,
		)

		expect(valuesAfter).toEqual([150.5, 137.5, 170])
		expect(openingValue).toBe(90)
	})

	it('re-anchors on the average a sale recorded, so an older cost edit does not leak into older rows', () => {
		const { valuesAfter } = stockValueAfterEachMoving(
			[{ warehouseId: 'wh-1', quantity: 5, averageCost: 9 }],
			[{ type: 'sale', quantity: 5, unitCost: 6, warehouseId: 'wh-1' }],
		)

		expect(valuesAfter).toEqual([30])
	})

	it('has no value while a warehouse holds stock at an unknown cost', () => {
		expect(
			stockValueAfterEachMoving(
				[{ warehouseId: 'wh-1', quantity: 3 }],
				[{ type: 'return_in', quantity: 1, warehouseId: 'wh-1' }],
			),
		).toEqual({ valuesAfter: [null], openingValue: null })
	})
})
