import { and, count, eq, inArray, isNotNull } from 'drizzle-orm'

import { getDb, requireTenantId } from '..'
import { whereOf } from '../filterQuery'
import { dailyActions } from '../schema'

/**
 * The columns the Today's entries filter dropdowns are built from, one row per distinct combination
 * (not one per entry). `warehouseScope` is `warehouseFilter(...)`; null = every warehouse.
 */
export const findDailyActionFilterValueRows = (
	tenantId: string,
	warehouseScope: Record<string, unknown> | null,
) =>
	getDb()
		.selectDistinct({
			entryType: dailyActions.entryType,
			productId: dailyActions.productId,
			productName: dailyActions.productName,
			supplierId: dailyActions.supplierId,
			supplierName: dailyActions.supplierName,
			customerId: dailyActions.customerId,
			customerName: dailyActions.customerName,
			expenseId: dailyActions.expenseId,
			expenseName: dailyActions.expenseName,
			partnerId: dailyActions.partnerId,
			partnerName: dailyActions.partnerName,
		})
		.from(dailyActions)
		.where(
			and(
				eq(dailyActions.tenantId, requireTenantId(tenantId)),
				warehouseScope ? whereOf(dailyActions, warehouseScope) : undefined,
			),
		)

/**
 * Entries per stored `expenseId`: an expense type's id or, on older entries, its internal code.
 * `warehouseScope` is `warehouseFilter(...)`; null = every warehouse.
 */
export const countEntriesByExpenseKey = (
	tenantId: string,
	warehouseScope: Record<string, unknown> | null,
) =>
	getDb()
		.select({ expenseKey: dailyActions.expenseId, count: count() })
		.from(dailyActions)
		.where(
			and(
				eq(dailyActions.tenantId, requireTenantId(tenantId)),
				isNotNull(dailyActions.expenseId),
				warehouseScope ? whereOf(dailyActions, warehouseScope) : undefined,
			),
		)
		.groupBy(dailyActions.expenseId)

/** The keys among `expenseKeys` that at least one entry of the shop stores (the expense delete check). */
export const findUsedExpenseKeys = async (
	tenantId: string,
	expenseKeys: string[],
): Promise<Set<string>> => {
	if (expenseKeys.length === 0) return new Set()

	const rows = await getDb()
		.selectDistinct({ expenseKey: dailyActions.expenseId })
		.from(dailyActions)
		.where(
			and(
				eq(dailyActions.tenantId, requireTenantId(tenantId)),
				inArray(dailyActions.expenseId, expenseKeys),
			),
		)

	return new Set(
		rows
			.map(row => row.expenseKey)
			.filter((key): key is string => Boolean(key)),
	)
}
