import { and, eq } from 'drizzle-orm'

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
