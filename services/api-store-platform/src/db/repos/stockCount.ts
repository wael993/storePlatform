import { createHash } from 'crypto'
import { and, desc, eq, ne, sql } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'

import {
	anyOf,
	AuditActor,
	createdByColumns,
	DbTx,
	Executor,
	getDb,
	inTransaction,
	isUniqueViolation,
	requireTenantId,
} from '..'
import { BusinessLogicError } from '../../middleware/errorHandler'
import { ERROR_CODES } from '../../shared/errorCodes'
import { finiteCost } from '../../shared/store-domain'
import { StockMoving } from '../../models/StockMovings'
import { insertDoc } from '../docs'
import {
	inventories,
	products,
	stockCountLines as lines,
	stockCounts as counts,
} from '../schema'
import { adjustInventoryQuantity } from './inventory'

/** Warehouse stock count; rules in docs/reference/stock-count.md. */

export const STOCK_COUNT_STATUS = {
	open: 'open',
	/** closed, stock set to the counted quantity */
	applied: 'applied',
	/** closed, stock unchanged */
	closed: 'closed',
} as const

export type StockCountStatus =
	(typeof STOCK_COUNT_STATUS)[keyof typeof STOCK_COUNT_STATUS]

export const STOCK_COUNT_REFERENCE_TYPE = 'stock_count'

export type StockCountScope = { tenantId: string; warehouseId: string }

export type StockCountSummary = {
	countId: string
	warehouseId: string
	status: StockCountStatus
	createdAt: Date
	closedAt: Date | null
}

export type StockCountLine = {
	productId: string
	/** null when the product was deleted after the scan */
	name: string | null
	barcode: string | null
	expectedQuantity: number
	countedQuantity: number
	createdAt: Date
}

export type StockCountTotals = {
	productCount: number
	/** Σ counted × averageCost (primary currency); lines without averageCost are left out */
	costTotal: number
	costMissingCount: number
	/** Σ counted × retailPrice per price currency; the client converts for display */
	sellTotals: Array<{ currencyId: string; amount: number }>
	sellMissingCount: number
}

const summaryColumns = {
	countId: counts.countId,
	warehouseId: counts.warehouseId,
	status: counts.status,
	createdAt: counts.createdAt,
	closedAt: counts.closedAt,
}

const countNotOpen = () =>
	new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.STOCK_COUNT_NOT_OPEN,
		'This stock count is not open any more.',
	)

const countInScope = (scope: StockCountScope) =>
	and(
		eq(counts.tenantId, requireTenantId(scope.tenantId)),
		eq(counts.warehouseId, scope.warehouseId),
	)

const lineKey = (tenantId: string, countId: string, productId: string) =>
	and(
		eq(lines.tenantId, requireTenantId(tenantId)),
		eq(lines.countId, countId),
		eq(lines.productId, productId),
	)

const updatedByColumns = (actor: AuditActor) => ({
	updatedById: actor._id,
	updatedByName: actor.displayName,
	updatedByRole: actor.role,
	updatedByAt: new Date(),
	updatedAt: new Date(),
})

const asSummary = (row: {
	countId: string
	warehouseId: string
	status: string
	createdAt: Date
	closedAt: Date | null
}): StockCountSummary => ({ ...row, status: row.status as StockCountStatus })

export const findOpenStockCount = async (
	scope: StockCountScope,
	db: Executor = getDb(),
): Promise<StockCountSummary | null> => {
	const [row] = await db
		.select(summaryColumns)
		.from(counts)
		.where(and(countInScope(scope), eq(counts.status, STOCK_COUNT_STATUS.open)))
		.limit(1)

	return row ? asSummary(row) : null
}

/** The most recently closed count, so its sheet can still be exported. */
export const findLastClosedStockCount = async (
	scope: StockCountScope,
): Promise<StockCountSummary | null> => {
	const [row] = await getDb()
		.select(summaryColumns)
		.from(counts)
		.where(and(countInScope(scope), ne(counts.status, STOCK_COUNT_STATUS.open)))
		.orderBy(desc(counts.closedAt))
		.limit(1)

	return row ? asSummary(row) : null
}

export const findStockCount = async (
	scope: StockCountScope,
	countId: string,
): Promise<StockCountSummary | null> => {
	const [row] = await getDb()
		.select(summaryColumns)
		.from(counts)
		.where(and(countInScope(scope), eq(counts.countId, countId)))
		.limit(1)

	return row ? asSummary(row) : null
}

/** Returns the open count, starting one when there is none. Two racing starts get the same count. */
export const startStockCount = async (
	scope: StockCountScope,
	actor: AuditActor,
): Promise<StockCountSummary> => {
	const existing = await findOpenStockCount(scope)

	if (existing) return existing

	const countId = uuidv4()

	try {
		await getDb()
			.insert(counts)
			.values({
				id: countId,
				countId,
				tenantId: requireTenantId(scope.tenantId),
				warehouseId: scope.warehouseId,
				status: STOCK_COUNT_STATUS.open,
				...createdByColumns(actor),
			})
	} catch (error) {
		if (!isUniqueViolation(error)) throw error
	}

	const opened = await findOpenStockCount(scope)

	if (!opened) throw countNotOpen()

	return opened
}

/**
 * Locks the count row (share for line edits, update for closing) so a line
 * write can never land after the count was closed.
 */
const lockOpenStockCount = async (
	tx: DbTx,
	scope: StockCountScope,
	countId: string,
	mode: 'share' | 'update',
): Promise<StockCountSummary> => {
	const [row] = await tx
		.select(summaryColumns)
		.from(counts)
		.where(and(countInScope(scope), eq(counts.countId, countId)))
		.for(mode)

	if (!row || row.status !== STOCK_COUNT_STATUS.open) throw countNotOpen()

	return asSummary(row)
}

/** This warehouse's quantity now; no stock row = 0. */
export const currentStockQuantity = async (
	scope: StockCountScope,
	productId: string,
	db: Executor = getDb(),
): Promise<number> => {
	const [row] = await db
		.select({ quantity: inventories.quantity })
		.from(inventories)
		.where(
			and(
				eq(inventories.tenantId, requireTenantId(scope.tenantId)),
				eq(inventories.warehouseId, scope.warehouseId),
				eq(inventories.productId, productId),
			),
		)
		.limit(1)

	return Number(row?.quantity ?? 0)
}

const lineColumns = {
	productId: lines.productId,
	name: products.name,
	barcode: products.barcode,
	expectedQuantity: lines.expectedQuantity,
	countedQuantity: lines.countedQuantity,
	createdAt: lines.createdAt,
}

const productOfLine = and(
	eq(products.tenantId, lines.tenantId),
	eq(products.productId, lines.productId),
)

type LineRow = {
	productId: string
	name: string | null
	barcode: string | null
	expectedQuantity: string
	countedQuantity: string
	createdAt: Date
}

const asLine = (row: LineRow): StockCountLine => ({
	...row,
	expectedQuantity: Number(row.expectedQuantity),
	countedQuantity: Number(row.countedQuantity),
})

export const findStockCountLine = async (
	tenantId: string,
	countId: string,
	productId: string,
): Promise<StockCountLine | null> => {
	const [row] = await getDb()
		.select(lineColumns)
		.from(lines)
		.leftJoin(products, productOfLine)
		.where(lineKey(tenantId, countId, productId))
		.limit(1)

	return row ? asLine(row) : null
}

/** A line plus this warehouse's stock now (after sales since the scan); no stock row = 0. */
export type StockCountListLine = StockCountLine & { currentQuantity: number }

/** Newest scan first. No `page` = every line (Excel). */
export const listStockCountLines = async (
	scope: StockCountScope,
	countId: string,
	page?: { limit: number; offset: number },
): Promise<StockCountListLine[]> => {
	let query = getDb()
		.select({ ...lineColumns, currentQuantity: inventories.quantity })
		.from(lines)
		.leftJoin(products, productOfLine)
		.leftJoin(
			inventories,
			and(
				eq(inventories.tenantId, lines.tenantId),
				eq(inventories.warehouseId, scope.warehouseId),
				eq(inventories.productId, lines.productId),
			),
		)
		.where(
			and(
				eq(lines.tenantId, requireTenantId(scope.tenantId)),
				eq(lines.countId, countId),
			),
		)
		.orderBy(desc(lines.seq))
		.$dynamic()

	if (page) query = query.limit(page.limit).offset(page.offset)

	return (await query).map(({ currentQuantity, ...line }) => ({
		...asLine(line),
		currentQuantity: Number(currentQuantity ?? 0),
	}))
}

/** The three cards, over every line of the count (not only the page on screen). */
export const stockCountTotals = async (
	scope: StockCountScope,
	countId: string,
): Promise<StockCountTotals> => {
	const tenantId = requireTenantId(scope.tenantId)
	const ofCount = and(eq(lines.tenantId, tenantId), eq(lines.countId, countId))
	const stockOfLine = and(
		eq(inventories.tenantId, lines.tenantId),
		eq(inventories.warehouseId, scope.warehouseId),
		eq(inventories.productId, lines.productId),
	)

	const [cost] = await getDb()
		.select({
			productCount: sql<number>`count(*)::int`,
			costTotal: sql<string>`coalesce(sum(${lines.countedQuantity} * ${inventories.averageCost}), 0)`,
			costMissingCount: sql<number>`(count(*) filter (where ${inventories.averageCost} is null))::int`,
			sellMissingCount: sql<number>`(count(*) filter (where ${products.retailPrice} is null))::int`,
		})
		.from(lines)
		.leftJoin(inventories, stockOfLine)
		.leftJoin(products, productOfLine)
		.where(ofCount)

	const sell = await getDb()
		.select({
			currencyId: products.priceCurrency,
			amount: sql<string>`sum(${lines.countedQuantity} * ${products.retailPrice})`,
		})
		.from(lines)
		.innerJoin(products, productOfLine)
		.where(ofCount)
		.groupBy(products.priceCurrency)

	return {
		productCount: cost.productCount,
		costTotal: Number(cost.costTotal),
		costMissingCount: cost.costMissingCount,
		sellTotals: sell.map(row => ({
			currencyId: row.currencyId,
			amount: Number(row.amount),
		})),
		sellMissingCount: cost.sellMissingCount,
	}
}

/**
 * Adds the product or updates its count. Expected is taken from stock only when
 * the line is created; editing a line keeps it (the difference stays the error
 * found at scan time).
 */
export const saveStockCountLine = (params: {
	scope: StockCountScope
	countId: string
	productId: string
	countedQuantity: number
	/** the expected count the user saw; checked only when the line is created */
	shownExpectedQuantity: number
	actor: AuditActor
}): Promise<StockCountLine> =>
	inTransaction(undefined, async tx => {
		const { scope, countId, productId, actor } = params

		await lockOpenStockCount(tx, scope, countId, 'share')

		const [existingLine] = await tx
			.select({ productId: lines.productId })
			.from(lines)
			.where(lineKey(scope.tenantId, countId, productId))
		const expectedQuantity = await currentStockQuantity(scope, productId, tx)

		// a sale or purchase since the form opened: the count the user confirmed belongs to the old number
		if (!existingLine && expectedQuantity !== params.shownExpectedQuantity) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.STOCK_COUNT_EXPECTED_CHANGED,
				`Stock changed from ${params.shownExpectedQuantity} to ${expectedQuantity} while the form was open.`,
			)
		}

		const id = uuidv4()

		await tx
			.insert(lines)
			.values({
				id,
				tenantId: requireTenantId(scope.tenantId),
				countId,
				productId,
				expectedQuantity: String(expectedQuantity),
				countedQuantity: String(params.countedQuantity),
				...createdByColumns(actor),
			})
			.onConflictDoUpdate({
				target: [lines.tenantId, lines.countId, lines.productId],
				set: {
					countedQuantity: String(params.countedQuantity),
					...updatedByColumns(actor),
				},
			})

		const [row] = await tx
			.select(lineColumns)
			.from(lines)
			.leftJoin(products, productOfLine)
			.where(lineKey(scope.tenantId, countId, productId))

		return asLine(row)
	})

export const removeStockCountLine = (params: {
	scope: StockCountScope
	countId: string
	productId: string
}): Promise<void> =>
	inTransaction(undefined, async tx => {
		await lockOpenStockCount(tx, params.scope, params.countId, 'share')
		await tx
			.delete(lines)
			.where(lineKey(params.scope.tenantId, params.countId, params.productId))
	})

/** Not on the sheet but stock ≠ 0 here: Apply sets these to 0 (not found in the store). */
const unscannedStockWhere = (scope: StockCountScope, countId: string) =>
	and(
		eq(inventories.tenantId, requireTenantId(scope.tenantId)),
		eq(inventories.warehouseId, scope.warehouseId),
		sql`coalesce(${inventories.quantity}, 0) <> 0`,
		sql`not exists (select 1 from ${lines} where ${lines.tenantId} = ${inventories.tenantId}
			and ${lines.countId} = ${countId} and ${lines.productId} = ${inventories.productId})`,
	)

/**
 * Identity of the exact set of products Apply would set to 0. The dialog sends
 * it back, so Apply never zeroes a set the user did not see (same size is not enough).
 */
const unscannedFingerprint = (productIds: string[]) =>
	createHash('sha256')
		.update([...productIds].sort().join('\n'))
		.digest('hex')

export type UnscannedStockProduct = {
	productId: string
	name: string | null
	barcode: string | null
	quantity: number
}

/** The products Apply would set to 0 (by name) and their fingerprint, for the confirm dialog. */
export const listUnscannedStock = async (
	scope: StockCountScope,
	countId: string,
): Promise<{ products: UnscannedStockProduct[]; fingerprint: string }> => {
	const rows = await getDb()
		.select({
			productId: inventories.productId,
			name: products.name,
			barcode: products.barcode,
			quantity: inventories.quantity,
		})
		.from(inventories)
		.leftJoin(
			products,
			and(
				eq(products.tenantId, inventories.tenantId),
				eq(products.productId, inventories.productId),
			),
		)
		.where(unscannedStockWhere(scope, countId))
		.orderBy(products.name)

	return {
		products: rows.map(row => ({
			...row,
			quantity: Number(row.quantity ?? 0),
		})),
		fingerprint: unscannedFingerprint(rows.map(row => row.productId)),
	}
}

/** One stock change + one adjustment_in/out movement for a real difference. */
const postStockDifference = async (
	tx: DbTx,
	params: {
		scope: StockCountScope
		countId: string
		productId: string
		difference: number
		actor: AuditActor
	},
) => {
	const { scope, productId, difference, actor } = params
	const tenantId = requireTenantId(scope.tenantId)
	const stock = await adjustInventoryQuantity(tx, {
		tenantId,
		productId,
		warehouseId: scope.warehouseId,
		quantityDelta: difference,
		allowNegative: true,
		actor,
	})
	const unitCost = finiteCost(stock.averageCost)

	await insertDoc(
		StockMoving,
		{
			tenantId,
			stockMovingId: uuidv4(),
			productId,
			warehouseId: scope.warehouseId,
			type: difference > 0 ? 'adjustment_in' : 'adjustment_out',
			quantity: Math.abs(difference),
			...(unitCost != null ? { unitCost } : {}),
			referenceType: STOCK_COUNT_REFERENCE_TYPE,
			referenceId: params.countId,
			createdBy: actor,
		},
		tx,
	)
}

/**
 * Makes this warehouse's stock equal what was found in the store:
 * - scanned product: stock += counted − expected (sales and purchases after the
 *   scan stay counted);
 * - product not scanned: stock → 0 (it was not found).
 * One adjustment_in/out movement per real difference, lastCountDate on every
 * touched row. Stock may go below zero or reserved: the count is the truth.
 */
const applyStockCountLines = async (
	tx: DbTx,
	params: {
		scope: StockCountScope
		countId: string
		/** fingerprint of the "will be set to 0" list the user confirmed */
		confirmedUnscannedFingerprint: string
		actor: AuditActor
	},
) => {
	const { scope, countId, actor } = params
	const tenantId = requireTenantId(scope.tenantId)

	// locked first: a sale between this read and the write would leave stock ≠ 0
	const unscannedStock = await tx
		.select({
			productId: inventories.productId,
			quantity: inventories.quantity,
		})
		.from(inventories)
		.where(unscannedStockWhere(scope, countId))
		.orderBy(inventories.productId)
		.for('update')

	// another browser changed the sheet, or stock changed: zero only the list the user saw
	if (
		unscannedFingerprint(unscannedStock.map(stock => stock.productId)) !==
		params.confirmedUnscannedFingerprint
	) {
		throw new BusinessLogicError(
			ERROR_CODES.BUSINESS_LOGIC.STOCK_COUNT_UNSCANNED_CHANGED,
			'The products Apply would set to 0 are not the ones the user confirmed.',
		)
	}

	const countedLines = await tx
		.select({
			productId: lines.productId,
			expectedQuantity: lines.expectedQuantity,
			countedQuantity: lines.countedQuantity,
		})
		.from(lines)
		.innerJoin(products, productOfLine)
		.where(and(eq(lines.tenantId, tenantId), eq(lines.countId, countId)))
		.orderBy(lines.productId) // fixed lock order against deadlocks with invoices

	// shortcut: one transaction for the whole warehouse; split into batches if counts reach thousands of differences.
	for (const line of countedLines) {
		const difference =
			Number(line.countedQuantity) - Number(line.expectedQuantity)

		if (difference === 0) continue

		await postStockDifference(tx, {
			scope,
			countId,
			productId: line.productId,
			difference,
			actor,
		})
	}

	for (const stock of unscannedStock) {
		await postStockDifference(tx, {
			scope,
			countId,
			productId: stock.productId,
			difference: -Number(stock.quantity),
			actor,
		})
	}

	const touchedProductIds = [
		...countedLines.map(line => line.productId),
		...unscannedStock.map(stock => stock.productId),
	]

	if (!touchedProductIds.length) return

	await tx
		.update(inventories)
		.set({ lastCountDate: new Date(), updatedAt: new Date() })
		.where(
			and(
				eq(inventories.tenantId, tenantId),
				eq(inventories.warehouseId, scope.warehouseId),
				anyOf(inventories.productId, touchedProductIds),
			),
		)
}

/**
 * Closes the count, applying it to stock when `apply`. Idempotent: a second
 * click or a retry finds the count closed and changes nothing.
 */
export const closeStockCount = (params: {
	scope: StockCountScope
	countId: string
	/** null = close without changing stock */
	apply: { confirmedUnscannedFingerprint: string } | null
	actor: AuditActor
}): Promise<StockCountSummary> =>
	inTransaction(undefined, async tx => {
		const { scope, countId, actor } = params
		const [row] = await tx
			.select(summaryColumns)
			.from(counts)
			.where(and(countInScope(scope), eq(counts.countId, countId)))
			.for('update')

		if (!row) throw countNotOpen()

		if (row.status !== STOCK_COUNT_STATUS.open) return asSummary(row)

		if (params.apply) {
			await applyStockCountLines(tx, {
				scope,
				countId,
				confirmedUnscannedFingerprint:
					params.apply.confirmedUnscannedFingerprint,
				actor,
			})
		}

		const [closed] = await tx
			.update(counts)
			.set({
				status: params.apply
					? STOCK_COUNT_STATUS.applied
					: STOCK_COUNT_STATUS.closed,
				closedAt: new Date(),
				...updatedByColumns(actor),
			})
			.where(and(countInScope(scope), eq(counts.countId, countId)))
			.returning(summaryColumns)

		return asSummary(closed)
	})
