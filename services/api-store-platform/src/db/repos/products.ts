import { and, count, eq, inArray } from 'drizzle-orm'

import { getDb, requireTenantId } from '..'
import { hasNoCategory } from '../../shared/store-domain'
import { products } from '../schema'

export type CategoryProductCount = { categoryId: string | null; count: number }

/**
 * Products per category (`categoryId: null` = no category). `productIds` = the products the caller may see
 * (`loadAccessibleProductIds`); null = all of the tenant's products.
 */
export const countProductsByCategory = async (
	tenantId: string,
	productIds: string[] | null,
): Promise<CategoryProductCount[]> => {
	if (productIds?.length === 0) return []

	const rows = await getDb()
		.select({ categoryId: products.categoryId, count: count() })
		.from(products)
		.where(
			and(
				eq(products.tenantId, requireTenantId(tenantId)),
				productIds ? inArray(products.productId, productIds) : undefined,
			),
		)
		.groupBy(products.categoryId)

	// null and blank are both "no category": merge them into one row
	const countsByCategory = new Map<string | null, number>()

	for (const row of rows) {
		const categoryId = hasNoCategory(row.categoryId) ? null : row.categoryId

		countsByCategory.set(
			categoryId,
			(countsByCategory.get(categoryId) ?? 0) + row.count,
		)
	}

	return [...countsByCategory].map(([categoryId, productCount]) => ({
		categoryId,
		count: productCount,
	}))
}
