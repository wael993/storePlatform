import { finiteCost } from './inventoryCost'

export const availableQuantityFromStock = (
	quantity: number,
	reservedQuantity = 0,
): number => Math.max(0, quantity - reservedQuantity)

/** At or under a set minimum. Missing quantity is 0. A missing or 0 minimum does not alert. */
export const isLowStock = (
	quantity: number | null | undefined,
	minQuantity: number | null | undefined,
): boolean =>
	typeof minQuantity === 'number' &&
	minQuantity > 0 &&
	(typeof quantity === 'number' ? quantity : 0) <= minQuantity

export type OversellLine = {
	productId: string
	name: string
	requested: number
	available: number
}

/** Missing map entries are unknown stock, not zero. Callers that mean 0 must set it. */
export const findOversellLines = (
	items: Array<{ productId: string; name: string; quantity: number }>,
	availableByProductId: ReadonlyMap<string, number>,
	allowOversell: boolean,
): OversellLine[] => {
	if (allowOversell) return []

	const lines: OversellLine[] = []

	for (const item of items) {
		const available = availableByProductId.get(item.productId)

		if (available === undefined || available >= item.quantity) continue

		lines.push({
			productId: item.productId,
			name: item.name,
			requested: item.quantity,
			available,
		})
	}

	return lines
}

// Fractional quantities (0.1 + 0.2) leave float noise; stock never needs more than 6 decimals.
const roundStockQuantity = (quantity: number): number =>
	Math.round(quantity * 1e6) / 1e6 || 0

/** Stock movement types that add to a warehouse's quantity. Every other type takes away. */
const STOCK_IN_MOVING_TYPES = new Set([
	'purchase',
	'return_in',
	'transfer_in',
	'adjustment_in',
])

/** Signed quantity change of one stock moving (+ in, − out). `quantity` is always stored positive. */
export const signedMovingQuantity = (moving: {
	type: string
	quantity: number
}): number =>
	STOCK_IN_MOVING_TYPES.has(moving.type) ? moving.quantity : -moving.quantity

/**
 * Stock after each moving, newest first. Walks back from today's quantity so the
 * newest row always equals the stock shown on the product; a quantity changed
 * without a moving (product edit) only shifts older rows.
 * `movingsNewestFirst` must hold every moving in the scope, not one page.
 */
export const stockAfterEachMoving = (
	currentQuantity: number,
	movingsNewestFirst: Array<{ type: string; quantity: number }>,
): number[] => {
	let stockAfter = currentQuantity

	return movingsNewestFirst.map(moving => {
		const stockAfterThisMoving = stockAfter
		stockAfter = roundStockQuantity(stockAfter - signedMovingQuantity(moving))

		return stockAfterThisMoving
	})
}

/**
 * Stock before the oldest moving: what the product started with (quantity entered on create
 * or import, which writes no moving) plus any quantity edit made without a moving.
 */
export const stockBeforeMovings = (
	currentQuantity: number,
	movings: Array<{ type: string; quantity: number }>,
): number =>
	roundStockQuantity(
		movings.reduce(
			(stock, moving) => stock - signedMovingQuantity(moving),
			currentQuantity,
		),
	)

/** Movings that change a warehouse's average cost (db/repos/inventory.ts averageCostAfterPurchase). */
const AVERAGE_COST_CHANGING_TYPES = new Set(['purchase', 'transfer_in'])

/** Movings whose unitCost is the warehouse's average cost at that moment. */
const AVERAGE_COST_RECORDING_TYPES = new Set([
	'sale',
	'transfer_out',
	'adjustment_in',
	'adjustment_out',
])

export type WarehouseStock = {
	warehouseId: string
	quantity: number
	averageCost?: number | null
}

export type CostedMoving = {
	type: string
	quantity: number
	unitCost?: number | null
	warehouseId: string
}

type WarehouseCostState = { quantity: number; averageCost: number | undefined }

/** Σ quantity × average cost; unknown when a warehouse holds stock without a known cost. */
const stockValueOf = (
	states: ReadonlyMap<string, WarehouseCostState>,
): number | null => {
	let value = 0

	for (const state of states.values()) {
		if (state.quantity === 0) continue
		if (state.averageCost == null) return null
		value += state.quantity * state.averageCost
	}

	return value
}

/**
 * Average cost before a purchase / transfer-in: the inverse of
 * (priorQty × priorAvg + qty × price) / (priorQty + qty), negative stock counted as 0.
 * Nothing in stock before → the old average left no trace (unknown).
 */
const averageCostBeforeIncoming = (
	averageCostAfter: number | undefined,
	quantityBefore: number,
	incoming: { quantity: number; unitCost: number },
): number | undefined => {
	const priorQuantity = Math.max(0, quantityBefore)

	if (priorQuantity === 0 || averageCostAfter == null) return undefined

	const averageCostBefore =
		((priorQuantity + incoming.quantity) * averageCostAfter -
			incoming.quantity * incoming.unitCost) /
		priorQuantity

	return Number.isFinite(averageCostBefore) && averageCostBefore >= 0
		? averageCostBefore
		: undefined
}

/**
 * Stock value (primary currency) after each moving, newest first, and before the oldest one.
 * Walks back from today's quantity × average cost per warehouse, like `stockAfterEachMoving`,
 * so the newest row equals today's stock value. A sale / transfer-out / count moving recorded the
 * average at that moment and re-anchors the walk. null = a warehouse had stock at an unknown cost.
 */
export const stockValueAfterEachMoving = (
	currentStock: WarehouseStock[],
	movingsNewestFirst: CostedMoving[],
): { valuesAfter: Array<number | null>; openingValue: number | null } => {
	const states = new Map<string, WarehouseCostState>()

	for (const stock of currentStock) {
		states.set(stock.warehouseId, {
			quantity: stock.quantity,
			averageCost: finiteCost(stock.averageCost),
		})
	}

	const valuesAfter = movingsNewestFirst.map(moving => {
		const state = states.get(moving.warehouseId) ?? {
			quantity: 0,
			averageCost: undefined,
		}
		const unitCost = finiteCost(moving.unitCost)
		states.set(moving.warehouseId, state)

		if (unitCost != null && AVERAGE_COST_RECORDING_TYPES.has(moving.type)) {
			state.averageCost = unitCost
		}

		const valueAfter = stockValueOf(states)
		const quantityBefore = roundStockQuantity(
			state.quantity - signedMovingQuantity(moving),
		)

		// an incoming moving without a cost leaves the average as it was (transfer of uncosted stock)
		if (unitCost != null && AVERAGE_COST_CHANGING_TYPES.has(moving.type)) {
			state.averageCost = averageCostBeforeIncoming(
				state.averageCost,
				quantityBefore,
				{ quantity: moving.quantity, unitCost },
			)
		}

		state.quantity = quantityBefore

		return valueAfter
	})

	return { valuesAfter, openingValue: stockValueOf(states) }
}
