import { NO_VALUE_FILTER } from 'store-domain'
import { useGetProductCountsQuery } from '../../api/apiStore'
import type { ClassificationKind } from './classificationKinds'
import { useCanOpenProducts } from './useCanOpenProducts'

/**
 * How many products the user can see under one category / brand (`NO_VALUE_FILTER` = under none).
 * Every row calls this; RTK Query sends one request per list and shares the result.
 */
export const useProductCount = (kind: ClassificationKind, id: string) => {
	const canOpenProducts = useCanOpenProducts()
	const { productCount, isLoading } = useGetProductCountsQuery(kind.resource, {
		skip: !canOpenProducts,
		selectFromResult: ({ data, isLoading }) => ({
			isLoading,
			productCount:
				data?.find(row => (row.groupId ?? NO_VALUE_FILTER) === id)?.count ?? 0,
		}),
	})

	return { canOpenProducts, productCount, isLoading }
}
