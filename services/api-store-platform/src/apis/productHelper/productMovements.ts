import type { IInvoiceCurrencyAmount } from '../../models/Invoice'
import { InvoiceStatus } from '../../shared/globalEnums'
import {
	finiteCost,
	signedMovingQuantity,
	stockAfterEachMoving,
	stockBeforeMovings,
	stockValueAfterEachMoving,
	type WarehouseStock,
} from '../../shared/store-domain'

// Rules + columns: docs/reference/product-movements.md
export const PRODUCT_MOVEMENTS_PAGE_SIZE = 30

export const SELLING_INVOICE_REFERENCE = 'selling_invoice'
export const BUYING_INVOICE_REFERENCE = 'buying_invoice'
const WAREHOUSE_TRANSFER_REFERENCE = 'warehouse_transfer'

export type ProductMovementKind =
	| 'selling'
	| 'buying'
	| 'reversal'
	| 'transfer'
	| 'adjustment'
	| 'opening'

export type MovementInvoiceKind = 'selling' | 'buying'

/** Not a stored moving: the row for stock that existed before the oldest moving. */
const OPENING_MOVING_TYPE = 'opening'

const MOVEMENT_KIND_BY_MOVING_TYPE: Record<string, ProductMovementKind> = {
	sale: 'selling',
	purchase: 'buying',
	return_in: 'reversal',
	return_out: 'reversal',
	transfer_in: 'transfer',
	transfer_out: 'transfer',
	adjustment_in: 'adjustment',
	adjustment_out: 'adjustment',
	[OPENING_MOVING_TYPE]: 'opening',
}

export type ProductStockMoving = {
	stockMovingId: string
	type: string
	quantity: number
	unitCost?: number | null
	referenceType: string
	referenceId: string
	warehouseId: string
	createdAt: Date
	createdBy?: { displayName?: string }
}

/** Saved on the invoice at create; the web converts the unit price with its rate. */
export type InvoiceCurrencySnapshot = IInvoiceCurrencyAmount

/** The selling or buying invoice a moving points to, already reduced to what the table shows. */
export type MovementInvoice = {
	invoiceNumber: string
	status: string
	partyName?: string
	paymentType?: string
	invoiceCurrencyId?: string
	currencyAmounts: InvoiceCurrencySnapshot[]
	items: Array<{ productId: string; quantity: number; unitPrice: number }>
	updatedAt: Date
}

export type ProductMovementRow = {
	stockMovingId: string
	movedAt: Date
	movementKind: ProductMovementKind
	/** + stock in, − stock out */
	quantity: number
	stockAfter: number
	/** Primary currency. null: hidden for this role, or stock at an unknown cost. */
	stockValueAfter: number | null
	/** Primary currency, as stored. The web shows it in the invoice currency. null: hidden or unknown. */
	unitPrice: number | null
	/** Set only when the invoice still exists and this role may see it; opens it in view mode. */
	invoiceId?: string
	invoiceKind?: MovementInvoiceKind
	/** The warehouse transfer this moving belongs to (transfer rows only); opens it in the web. */
	transferId?: string
	invoiceNumber?: string
	partyName?: string
	paymentType?: string
	/** Who made the moving (invoice, transfer, count) or, for the opening row, the stock. */
	createdByName?: string
	warehouseName?: string
	invoiceCurrencyId?: string
	currencyAmounts?: InvoiceCurrencySnapshot[]
	lastUpdatedAt: Date
}

export type ProductMovementsPage = {
	rows: ProductMovementRow[]
	page: number
	pageSize: number
	total: number
}

export type MovementLookups = {
	sellingInvoicesById: ReadonlyMap<string, MovementInvoice>
	buyingInvoicesById: ReadonlyMap<string, MovementInvoice>
	warehouseNamesById: ReadonlyMap<string, string>
	canSeeCost: boolean
}

type MovingWithStockAfter = ProductStockMoving & {
	stockAfter: number
	stockValueAfter: number | null
}

/**
 * One page of movings (newest first) with the stock after each one, and an opening-stock row
 * last when stock existed before the oldest moving (create/import writes no moving).
 * The balance walks over every moving, so `movingsNewestFirst` must be the full scope.
 */
export const pageMovingsWithStockAfter = ({
	movingsNewestFirst,
	currentStock,
	page,
	opening,
}: {
	movingsNewestFirst: ProductStockMoving[]
	/** One entry per warehouse in scope (today's inventory rows). */
	currentStock: WarehouseStock[]
	page: number
	opening: { createdAt: Date; warehouseId: string; createdByName?: string }
}): { rows: MovingWithStockAfter[]; total: number } => {
	const currentQuantity = currentStock.reduce(
		(total, stock) => total + stock.quantity,
		0,
	)
	const stockAfter = stockAfterEachMoving(currentQuantity, movingsNewestFirst)
	const openingQuantity = stockBeforeMovings(
		currentQuantity,
		movingsNewestFirst,
	)
	const { valuesAfter, openingValue } = stockValueAfterEachMoving(
		currentStock,
		movingsNewestFirst,
	)
	const allRows: MovingWithStockAfter[] = movingsNewestFirst.map(
		(moving, index) => ({
			...moving,
			stockAfter: stockAfter[index],
			stockValueAfter: valuesAfter[index],
		}),
	)

	if (openingQuantity !== 0) {
		allRows.push({
			stockMovingId: OPENING_MOVING_TYPE,
			type: OPENING_MOVING_TYPE,
			// signed already: a negative opening means stock left without a moving
			quantity: openingQuantity,
			referenceType: '',
			referenceId: '',
			warehouseId: opening.warehouseId,
			createdAt: opening.createdAt,
			createdBy: { displayName: opening.createdByName },
			stockAfter: openingQuantity,
			stockValueAfter: openingValue,
		})
	}

	const start = (page - 1) * PRODUCT_MOVEMENTS_PAGE_SIZE

	return {
		rows: allRows.slice(start, start + PRODUCT_MOVEMENTS_PAGE_SIZE),
		total: allRows.length,
	}
}

const INVOICE_KIND_BY_REFERENCE: Record<string, MovementInvoiceKind> = {
	[SELLING_INVOICE_REFERENCE]: 'selling',
	[BUYING_INVOICE_REFERENCE]: 'buying',
}

const findInvoiceFor = (
	moving: ProductStockMoving,
	lookups: MovementLookups,
): MovementInvoice | undefined => {
	const invoiceKind = INVOICE_KIND_BY_REFERENCE[moving.referenceType]

	if (invoiceKind === 'selling') {
		return lookups.sellingInvoicesById.get(moving.referenceId)
	}

	if (invoiceKind === 'buying') {
		return lookups.buyingInvoicesById.get(moving.referenceId)
	}

	return undefined
}

/** The line this moving came from. No same-quantity line means the invoice was edited since. */
const findInvoiceLineFor = (
	invoice: MovementInvoice,
	productId: string,
	quantity: number,
) =>
	invoice.items.find(
		item => item.productId === productId && item.quantity === quantity,
	)

// Selling price is not secret; buying price, transfer and count cost are (SEE.productsBuyingPrice).
const resolveUnitPrice = (
	moving: ProductStockMoving,
	invoice: MovementInvoice | undefined,
	productId: string,
	canSeeCost: boolean,
): number | null => {
	if (moving.referenceType === SELLING_INVOICE_REFERENCE) {
		// an edit replaces the lines, so a reversal's own line survives only on a cancelled invoice
		const hasOriginalLines =
			moving.type !== 'return_in' || invoice?.status === InvoiceStatus.CANCELLED

		return invoice && hasOriginalLines
			? (finiteCost(
					findInvoiceLineFor(invoice, productId, moving.quantity)?.unitPrice,
				) ?? null)
			: null
	}

	return canSeeCost ? (finiteCost(moving.unitCost) ?? null) : null
}

export const toProductMovementRow = (
	moving: MovingWithStockAfter,
	productId: string,
	lookups: MovementLookups,
): ProductMovementRow => {
	const invoice = findInvoiceFor(moving, lookups)

	return {
		stockMovingId: moving.stockMovingId,
		movedAt: moving.createdAt,
		movementKind: MOVEMENT_KIND_BY_MOVING_TYPE[moving.type] ?? 'adjustment',
		quantity:
			moving.type === OPENING_MOVING_TYPE
				? moving.quantity
				: signedMovingQuantity(moving),
		stockAfter: moving.stockAfter,
		stockValueAfter: lookups.canSeeCost ? moving.stockValueAfter : null,
		unitPrice: resolveUnitPrice(moving, invoice, productId, lookups.canSeeCost),
		invoiceId: invoice ? moving.referenceId : undefined,
		invoiceKind: invoice
			? INVOICE_KIND_BY_REFERENCE[moving.referenceType]
			: undefined,
		transferId:
			moving.referenceType === WAREHOUSE_TRANSFER_REFERENCE
				? moving.referenceId
				: undefined,
		invoiceNumber: invoice?.invoiceNumber,
		partyName: invoice?.partyName,
		paymentType: invoice?.paymentType,
		createdByName: moving.createdBy?.displayName,
		warehouseName: lookups.warehouseNamesById.get(moving.warehouseId),
		invoiceCurrencyId: invoice?.invoiceCurrencyId,
		currencyAmounts: invoice?.currencyAmounts,
		lastUpdatedAt: invoice?.updatedAt ?? moving.createdAt,
	}
}
