import { inventoryActor } from '../api.controller'
import { pgFindOne } from '../../db/filterQuery'
import {
	closeStockCount,
	currentStockQuantity,
	findLastClosedStockCount,
	findOpenStockCount,
	findStockCount,
	findStockCountLine,
	listStockCountLines,
	listUnscannedStock,
	removeStockCountLine,
	saveStockCountLine,
	startStockCount,
	StockCountListLine,
	StockCountScope,
	StockCountSummary,
	stockCountTotals,
	StockCountTotals,
} from '../../db/repos/stockCount'
import { BusinessLogicError } from '../../middleware/errorHandler'
import { Product } from '../../models/Products'
import { ERROR_CODES } from '../../shared/errorCodes'
import {
	generateStockCountExcel,
	STOCK_COUNT_EXCEL_LANGUAGES,
	StockCountExcelLanguage,
} from '../../shared/files/excel'
import { COLLECTION_NAMES } from '../../shared/general'
import { SEE } from '../../shared/seeCatalog'
import { ensureSeeIds } from '../../shared/seePermissions'
import { ensureTenantAccess, SUPER_ADMIN_ROLE } from '../../shared/tenant'
import { RequestContext } from '../../shared/types'
import {
	ensureWarehouseAccess,
	requireOperationalWarehouseId,
} from '../../shared/warehouseAccess'

export const STOCK_COUNT_PAGE_SIZE = 20

export type StockCountPage = StockCountSummary & {
	lines: StockCountListLine[]
	page: number
	pageSize: number
	/** costTotal is null when the role cannot see buying prices */
	totals: Omit<StockCountTotals, 'costTotal'> & { costTotal: number | null }
}

const invalid = (message: string) =>
	new BusinessLogicError(
		ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
		message,
	)

const requireText = (value: unknown, field: string): string => {
	const text = typeof value === 'string' ? value.trim() : ''

	if (!text) {
		throw new BusinessLogicError(
			ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
			`${field} is required.`,
		)
	}

	return text
}

/** A scanned barcode (8–13 digits) typed into the count box must not become stock. */
export const MAX_COUNTED_QUANTITY = 999_999

/** Same precision as invoices, stock moves and transfers: fractions allowed, never negative. */
export const parseCountedQuantity = (value: unknown): number => {
	const quantity = typeof value === 'string' ? Number(value) : value

	if (
		typeof quantity !== 'number' ||
		!Number.isFinite(quantity) ||
		quantity < 0 ||
		quantity > MAX_COUNTED_QUANTITY
	) {
		throw invalid(
			`countedQuantity must be a number from 0 to ${MAX_COUNTED_QUANTITY}.`,
		)
	}

	return quantity
}

const parsePage = (value: unknown): number => {
	const page = Number(value ?? 1)

	return Number.isInteger(page) && page >= 1 ? page : 1
}

const parseExcelLanguage = (value: unknown): StockCountExcelLanguage =>
	STOCK_COUNT_EXCEL_LANGUAGES.find(language => language === value) ?? 'en'

const canSeeCost = (requestContext: RequestContext) =>
	requestContext.role === SUPER_ADMIN_ROLE ||
	(requestContext.see ?? []).includes(SEE.productsBuyingPrice)

export default class StockCountController {
	/** Count rules: products.edit.quantity, exactly one selected warehouse. */
	private async requireCountScope(
		requestContext: RequestContext,
	): Promise<StockCountScope> {
		await ensureSeeIds(requestContext, [SEE.productsEditQuantity])
		await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVENTORY)

		const warehouseId = requireOperationalWarehouseId(requestContext)

		ensureWarehouseAccess(requestContext, warehouseId)

		return { tenantId: requestContext.tenantId!, warehouseId }
	}

	private async requireCount(scope: StockCountScope, countId: unknown) {
		const count = await findStockCount(scope, requireText(countId, 'countId'))

		if (!count) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.STOCK_COUNT_NOT_OPEN,
				'Stock count not found in this warehouse.',
			)
		}

		return count
	}

	private async requireProduct(tenantId: string, productId: unknown) {
		const id = requireText(productId, 'productId')
		const product = await pgFindOne(Product, tenantId, { productId: id })

		if (!product) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.INVALID_PRODUCT_ID,
				`Product not found: ${id}.`,
			)
		}

		return id
	}

	/** The open count (one page of lines + totals over all lines) and the last closed one. */
	public async getCurrent(requestContext: RequestContext, page: unknown) {
		const scope = await this.requireCountScope(requestContext)
		const [open, lastClosed] = await Promise.all([
			findOpenStockCount(scope),
			findLastClosedStockCount(scope),
		])

		return {
			count: open
				? await this.loadPage(requestContext, scope, open, parsePage(page))
				: null,
			lastClosed,
		}
	}

	private async loadPage(
		requestContext: RequestContext,
		scope: StockCountScope,
		count: StockCountSummary,
		page: number,
	): Promise<StockCountPage> {
		const [lines, totals] = await Promise.all([
			listStockCountLines(scope, count.countId, {
				limit: STOCK_COUNT_PAGE_SIZE,
				offset: (page - 1) * STOCK_COUNT_PAGE_SIZE,
			}),
			stockCountTotals(scope, count.countId),
		])

		return {
			...count,
			lines,
			page,
			pageSize: STOCK_COUNT_PAGE_SIZE,
			totals: {
				...totals,
				costTotal: canSeeCost(requestContext) ? totals.costTotal : null,
			},
		}
	}

	public async start(requestContext: RequestContext) {
		const scope = await this.requireCountScope(requestContext)

		return startStockCount(scope, inventoryActor(requestContext))
	}

	/** After a scan: the line if the product is already on the sheet, and today's stock as the expected count. */
	public async lookupProduct(
		requestContext: RequestContext,
		countId: unknown,
		productId: unknown,
	) {
		const scope = await this.requireCountScope(requestContext)
		const count = await this.requireCount(scope, countId)
		const id = await this.requireProduct(scope.tenantId, productId)

		return {
			line: await findStockCountLine(scope.tenantId, count.countId, id),
			currentQuantity: await currentStockQuantity(scope, id),
		}
	}

	public async saveLine(
		requestContext: RequestContext,
		countId: unknown,
		productId: unknown,
		countedQuantity: unknown,
		expectedQuantity: unknown,
	) {
		const scope = await this.requireCountScope(requestContext)
		const quantity = parseCountedQuantity(countedQuantity)
		const shownExpectedQuantity = Number(expectedQuantity)

		if (expectedQuantity === null || !Number.isFinite(shownExpectedQuantity)) {
			throw invalid('expectedQuantity (the number on screen) is required.')
		}

		const id = await this.requireProduct(scope.tenantId, productId)

		return saveStockCountLine({
			scope,
			countId: requireText(countId, 'countId'),
			productId: id,
			countedQuantity: quantity,
			shownExpectedQuantity,
			actor: inventoryActor(requestContext),
		})
	}

	public async removeLine(
		requestContext: RequestContext,
		countId: unknown,
		productId: unknown,
	) {
		const scope = await this.requireCountScope(requestContext)

		await removeStockCountLine({
			scope,
			countId: requireText(countId, 'countId'),
			productId: requireText(productId, 'productId'),
		})

		return { removed: true }
	}

	public async close(
		requestContext: RequestContext,
		countId: unknown,
		apply: unknown,
		unscannedFingerprint: unknown,
	) {
		const scope = await this.requireCountScope(requestContext)

		if (typeof apply !== 'boolean')
			throw invalid('apply must be true or false.')

		return closeStockCount({
			scope,
			countId: requireText(countId, 'countId'),
			apply: apply
				? {
						// from GET …/unscanned: the list the user saw in the dialog
						confirmedUnscannedFingerprint: requireText(
							unscannedFingerprint,
							'unscannedFingerprint',
						),
					}
				: null,
			actor: inventoryActor(requestContext),
		})
	}

	/** Products Apply would set to 0 (not on the sheet, stock ≠ 0 here). */
	public async listUnscanned(requestContext: RequestContext, countId: unknown) {
		const scope = await this.requireCountScope(requestContext)
		const count = await this.requireCount(scope, countId)

		return listUnscannedStock(scope, count.countId)
	}

	public async excel(
		requestContext: RequestContext,
		countId: unknown,
		language: unknown,
	) {
		const scope = await this.requireCountScope(requestContext)
		const count = await this.requireCount(scope, countId)
		const lines = await listStockCountLines(scope, count.countId)

		return generateStockCountExcel(lines, parseExcelLanguage(language))
	}
}
