import { randomUUID } from 'crypto'
import { and, eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { closeDb, getDb } from '../db'
import { adjustInventoryQuantity } from '../db/repos/inventory'
import {
	closeStockCount,
	currentStockQuantity,
	listStockCountLines,
	listUnscannedStock,
	removeStockCountLine,
	saveStockCountLine,
	startStockCount,
	stockCountTotals,
	StockCountScope,
} from '../db/repos/stockCount'
import {
	inventories,
	products,
	stockCountLines,
	stockMovings,
} from '../db/schema'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const newScope = (): StockCountScope => ({
	tenantId: `t-${randomUUID()}`,
	warehouseId: 'wh-1',
})

const addProduct = (
	scope: StockCountScope,
	productId: string,
	retailPrice = '10',
) =>
	getDb()
		.insert(products)
		.values({
			id: randomUUID(),
			tenantId: scope.tenantId,
			productId,
			name: `Product ${productId}`,
			retailPrice,
			priceCurrency: 'USD',
		})

const changeStock = (
	scope: StockCountScope,
	productId: string,
	quantityDelta: number,
) =>
	getDb().transaction(tx =>
		adjustInventoryQuantity(tx, {
			...scope,
			productId,
			quantityDelta,
			allowNegative: true,
			actor,
		}),
	)

const stockOf = async (scope: StockCountScope, productId: string) => {
	const [row] = await getDb()
		.select()
		.from(inventories)
		.where(
			and(
				eq(inventories.tenantId, scope.tenantId),
				eq(inventories.warehouseId, scope.warehouseId),
				eq(inventories.productId, productId),
			),
		)

	return row
}

const movementsOf = (scope: StockCountScope) =>
	getDb()
		.select()
		.from(stockMovings)
		.where(eq(stockMovings.tenantId, scope.tenantId))

/** Apply after the user saw today's "will be set to 0" list in the dialog. */
const confirmedNow = async (scope: StockCountScope, countId: string) => ({
	confirmedUnscannedFingerprint: (await listUnscannedStock(scope, countId))
		.fingerprint,
})

/** Like the form: expected = stock when the product was opened. */
const count = async (
	scope: StockCountScope,
	countId: string,
	productId: string,
	countedQuantity: number,
) =>
	saveStockCountLine({
		scope,
		countId,
		productId,
		countedQuantity,
		shownExpectedQuantity: await currentStockQuantity(scope, productId),
		actor,
	})

describe.skipIf(!enabled)('stock count (Postgres)', () => {
	afterAll(closeDb)

	it('applies only the difference found at scan time and keeps a later sale', async () => {
		const scope = newScope()

		await addProduct(scope, 'short')
		await addProduct(scope, 'extra')
		await addProduct(scope, 'exact')
		await changeStock(scope, 'short', 10)
		await changeStock(scope, 'extra', 4)
		await changeStock(scope, 'exact', 7)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'short', 8) // 2 missing
		await count(scope, countId, 'extra', 6) // 2 more than recorded
		await count(scope, countId, 'exact', 7)
		await changeStock(scope, 'short', -3) // a sale after the scan

		const shortLine = (await listStockCountLines(scope, countId)).find(
			line => line.productId === 'short',
		)

		// the sheet keeps the scan; stock now shows the sale
		expect(shortLine).toMatchObject({
			countedQuantity: 8,
			expectedQuantity: 10,
			currentQuantity: 7,
		})

		const closed = await closeStockCount({
			scope,
			countId,
			apply: await confirmedNow(scope, countId),
			actor,
		})

		expect(closed.status).toBe('applied')
		expect(Number((await stockOf(scope, 'short')).quantity)).toBe(5) // 10 - 3 - 2
		expect(Number((await stockOf(scope, 'extra')).quantity)).toBe(6)
		expect(Number((await stockOf(scope, 'exact')).quantity)).toBe(7)
		expect((await stockOf(scope, 'exact')).lastCountDate).toBeInstanceOf(Date)

		const movements = await movementsOf(scope)

		expect(
			movements.map(m => [m.productId, m.type, Number(m.quantity)]).sort(),
		).toEqual([
			['extra', 'adjustment_in', 2],
			['short', 'adjustment_out', 2],
		])

		expect(movements.every(m => m.referenceId === countId)).toBe(true)
	})

	it('sets products that were not scanned to 0 so stock matches the store', async () => {
		const scope = newScope()

		for (const productId of [
			'scanned',
			'lost-1',
			'lost-3',
			'lost-10',
			'owed',
			'empty',
		]) {
			await addProduct(scope, productId)
		}

		await changeStock(scope, 'scanned', 5)
		await changeStock(scope, 'lost-1', 1)
		await changeStock(scope, 'lost-3', 3)
		await changeStock(scope, 'lost-10', 10)
		await changeStock(scope, 'owed', -2)
		await changeStock(scope, 'empty', 0)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'scanned', 5)

		expect(
			(await listUnscannedStock(scope, countId)).products
				.map(stock => [stock.productId, stock.quantity])
				.sort(),
		).toEqual([
			['lost-1', 1],
			['lost-10', 10],
			['lost-3', 3],
			['owed', -2],
		])

		await closeStockCount({
			scope,
			countId,
			apply: await confirmedNow(scope, countId),
			actor,
		})

		for (const productId of ['lost-1', 'lost-3', 'lost-10', 'owed', 'empty']) {
			expect(
				Number((await stockOf(scope, productId)).quantity),
				productId,
			).toBe(0)
		}

		expect(Number((await stockOf(scope, 'scanned')).quantity)).toBe(5)
		expect(
			(await movementsOf(scope))
				.map(m => [m.productId, m.type, Number(m.quantity)])
				.sort(),
		).toEqual([
			['lost-1', 'adjustment_out', 1],
			['lost-10', 'adjustment_out', 10],
			['lost-3', 'adjustment_out', 3],
			['owed', 'adjustment_in', 2],
		])
	})

	it('refuses to apply when the set to zero is not the list the user saw, even at the same size', async () => {
		const scope = newScope()

		for (const productId of ['a', 'b', 'c']) {
			await addProduct(scope, productId)
			await changeStock(scope, productId, 5)
		}

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'c', 5)

		// the user's dialog lists a and b
		const seen = await confirmedNow(scope, countId)

		// another browser scans a and removes c: still 2 products, now b and c
		await count(scope, countId, 'a', 5)
		await removeStockCountLine({ scope, countId, productId: 'c' })

		await expect(
			closeStockCount({ scope, countId, apply: seen, actor }),
		).rejects.toThrow('not the ones the user confirmed')

		for (const productId of ['a', 'b', 'c']) {
			expect(Number((await stockOf(scope, productId)).quantity)).toBe(5)
		}

		expect(await movementsOf(scope)).toHaveLength(0)
		expect((await startStockCount(scope, actor)).countId).toBe(countId) // still open
	})

	it('refuses Correct when stock changed while the form was open', async () => {
		const scope = newScope()

		await addProduct(scope, 'p-1')
		await changeStock(scope, 'p-1', 10)

		const { countId } = await startStockCount(scope, actor)
		const save = (countedQuantity: number, shownExpectedQuantity: number) =>
			saveStockCountLine({
				scope,
				countId,
				productId: 'p-1',
				countedQuantity,
				shownExpectedQuantity,
				actor,
			})

		await changeStock(scope, 'p-1', -1) // a sale after the form showed 10

		await expect(save(10, 10)).rejects.toThrow('Stock changed from 10 to 9')
		expect(await save(9, 9)).toMatchObject({
			expectedQuantity: 9,
			countedQuantity: 9,
		})

		// an existing line keeps its expected; the shown number is not checked again
		expect(await save(8, 123)).toMatchObject({
			expectedQuantity: 9,
			countedQuantity: 8,
		})
	})

	it('does not touch other warehouses', async () => {
		const scope = newScope()
		const otherWarehouse = { ...scope, warehouseId: 'wh-2' }

		await addProduct(scope, 'p-1')
		await changeStock(otherWarehouse, 'p-1', 7)

		const { countId } = await startStockCount(scope, actor)

		await closeStockCount({
			scope,
			countId,
			apply: await confirmedNow(scope, countId),
			actor,
		})

		expect(Number((await stockOf(otherWarehouse, 'p-1')).quantity)).toBe(7)
	})

	it('does not change stock again when the count is closed twice', async () => {
		const scope = newScope()

		await addProduct(scope, 'p-1')
		await changeStock(scope, 'p-1', 10)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'p-1', 4)
		const apply = await confirmedNow(scope, countId)

		await Promise.all([
			closeStockCount({ scope, countId, apply, actor }),
			closeStockCount({ scope, countId, apply, actor }),
		])

		expect(Number((await stockOf(scope, 'p-1')).quantity)).toBe(4)
		expect(await movementsOf(scope)).toHaveLength(1)
	})

	it('leaves stock unchanged when closed without applying', async () => {
		const scope = newScope()

		await addProduct(scope, 'p-1')
		await changeStock(scope, 'p-1', 10)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'p-1', 4)

		const closed = await closeStockCount({
			scope,
			countId,
			apply: null,
			actor,
		})

		expect(closed.status).toBe('closed')
		expect(Number((await stockOf(scope, 'p-1')).quantity)).toBe(10)
		expect(await movementsOf(scope)).toHaveLength(0)
	})

	it('creates the stock row for a product that had none here', async () => {
		const scope = newScope()

		await addProduct(scope, 'new')

		const { countId } = await startStockCount(scope, actor)
		const line = await count(scope, countId, 'new', 3)

		expect(line.expectedQuantity).toBe(0)

		await closeStockCount({
			scope,
			countId,
			apply: await confirmedNow(scope, countId),
			actor,
		})

		expect(Number((await stockOf(scope, 'new')).quantity)).toBe(3)
	})

	it('keeps one line per product and the expected count of the first scan', async () => {
		const scope = newScope()

		await addProduct(scope, 'p-1')
		await changeStock(scope, 'p-1', 10)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'p-1', 9)
		await changeStock(scope, 'p-1', -5)

		const edited = await count(scope, countId, 'p-1', 8)

		expect(edited).toMatchObject({ expectedQuantity: 10, countedQuantity: 8 })

		const lines = await getDb()
			.select()
			.from(stockCountLines)
			.where(eq(stockCountLines.tenantId, scope.tenantId))

		expect(lines).toHaveLength(1)
	})

	it('gives two racing starts the same open count', async () => {
		const scope = newScope()
		const [first, second] = await Promise.all([
			startStockCount(scope, actor),
			startStockCount(scope, actor),
		])

		expect(first.countId).toBe(second.countId)
	})

	it('refuses line changes after the count is closed', async () => {
		const scope = newScope()

		await addProduct(scope, 'p-1')

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'p-1', 1)
		await closeStockCount({ scope, countId, apply: null, actor })

		await expect(count(scope, countId, 'p-1', 2)).rejects.toThrow(
			'not open any more',
		)

		await expect(
			removeStockCountLine({ scope, countId, productId: 'p-1' }),
		).rejects.toThrow('not open any more')

		expect((await startStockCount(scope, actor)).countId).not.toBe(countId)
	})

	it('leaves lines without averageCost out of the cost total and counts them', async () => {
		const scope = newScope()

		await addProduct(scope, 'costed', '5')
		await addProduct(scope, 'uncosted', '2')
		await getDb().transaction(tx =>
			adjustInventoryQuantity(tx, {
				...scope,
				productId: 'costed',
				quantityDelta: 1,
				seedAverageCost: 3,
				actor,
			}),
		)

		const { countId } = await startStockCount(scope, actor)

		await count(scope, countId, 'costed', 4)
		await count(scope, countId, 'uncosted', 10)

		expect(await stockCountTotals(scope, countId)).toEqual({
			productCount: 2,
			costTotal: 12, // 4 × 3
			costMissingCount: 1,
			sellTotals: [{ currencyId: 'USD', amount: 40 }], // 4 × 5 + 10 × 2
			sellMissingCount: 0,
		})
	})
})
