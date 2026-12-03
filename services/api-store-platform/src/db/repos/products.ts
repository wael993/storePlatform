import { and, count, eq, inArray } from 'drizzle-orm'

import { anyOf, getDb, requireTenantId } from '..'
import { isBlankId } from '../../shared/store-domain'
import { products } from '../schema'

/** `groupId: null` = products without that field (no category / no brand). */
export type ProductGroupCount = { groupId: string | null; count: number }

/** Product columns that group products on the Classifications page. */
export type ProductGroupField = 'categoryId' | 'brandId' | 'unitId'

/**
 * Products per category or brand. `productIds` = the products the caller may see
 * (`loadAccessibleProductIds`); null = all of the tenant's products.
 */
export const countProductsByField = async ({
	tenantId,
	productIds,
	field,
}: {
	tenantId: string
	productIds: string[] | null
	field: ProductGroupField
}): Promise<ProductGroupCount[]> => {
	if (productIds?.length === 0) return []

	const rows = await getDb()
		.select({ groupId: products[field], count: count() })
		.from(products)
		.where(
			and(
				eq(products.tenantId, requireTenantId(tenantId)),
				// one array parameter: an employee can see more products than Postgres allows parameters
				productIds ? anyOf(products.productId, productIds) : undefined,
			),
		)
		.groupBy(products[field])

	// null and blank both mean "none": merge them into one row
	const countsByGroup = new Map<string | null, number>()

	for (const row of rows) {
		const groupId = isBlankId(row.groupId) ? null : row.groupId

		countsByGroup.set(groupId, (countsByGroup.get(groupId) ?? 0) + row.count)
	}

	return [...countsByGroup].map(([groupId, productCount]) => ({
		groupId,
		count: productCount,
	}))
}

/**
 * The ids among `ids` that at least one product of the tenant uses in `field`: the delete check for
 * categories and brands. Shop-wide on purpose (not limited to the caller's warehouses).
 */
export const findUsedGroupIds = async ({
	tenantId,
	field,
	ids,
}: {
	tenantId: string
	field: ProductGroupField
	ids: string[]
}): Promise<Set<string>> => {
	if (ids.length === 0) return new Set()

	const rows = await getDb()
		.selectDistinct({ groupId: products[field] })
		.from(products)
		.where(
			and(
				eq(products.tenantId, requireTenantId(tenantId)),
				inArray(products[field], ids),
			),
		)

	return new Set(
		rows.map(row => row.groupId).filter((id): id is string => Boolean(id)),
	)
}
