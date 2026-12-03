import { Link, Skeleton } from '@chakra-ui/react'
import { Link as RouterLink } from 'react-router-dom'
import { NO_CATEGORY_FILTER_VALUE } from 'store-domain'
import { useGetCategoryProductCountsQuery } from '../../api/apiStore'
import { useSee } from '../../shared/hooks/useSee'
import { useUser } from '../../shared/hooks/useUser'
import { buildRoutePath } from '../../shared/routes'
import { SEE } from '../../shared/seeFlags'
import { getEnabledActions, getTenantActions } from '../../shared/utils'

interface CategoryProductCountLinkProps {
	/** A category id, or NO_CATEGORY_FILTER_VALUE for products without one. */
	categoryId: string
	/** Text before the count, e.g. "No category". */
	label?: string
}

/**
 * "12 products" linking to the category's product list. Hidden when the user cannot open products,
 * using the same rule as the products routes in App.tsx.
 */
const CategoryProductCountLink = ({
	categoryId,
	label,
}: CategoryProductCountLinkProps) => {
	const { canSee } = useSee()
	const { user } = useUser()
	const canOpenProducts =
		getEnabledActions().isProductsEnabled &&
		getTenantActions(user?.accessiblePages).isTenantProductsEnabled &&
		canSee(SEE.products)

	// every row calls this; RTK Query sends one request and shares the result
	const { productCount, isLoading } = useGetCategoryProductCountsQuery(
		undefined,
		{
			skip: !canOpenProducts,
			selectFromResult: ({ data, isLoading }) => ({
				isLoading,
				productCount:
					data?.find(
						row => (row.categoryId ?? NO_CATEGORY_FILTER_VALUE) === categoryId,
					)?.count ?? 0,
			}),
		},
	)

	if (!canOpenProducts) return null

	return (
		<Skeleton isLoaded={!isLoading}>
			<Link
				as={RouterLink}
				to={buildRoutePath.categoryById(categoryId)}
				color="blue.600"
				fontSize="sm"
				fontWeight={500}
				onClick={event => event.stopPropagation()}
			>
				{label ? `${label}: ${productCount}` : productCount}
			</Link>
		</Skeleton>
	)
}

export default CategoryProductCountLink
