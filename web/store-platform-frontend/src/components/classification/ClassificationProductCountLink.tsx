import { Link, Skeleton } from '@chakra-ui/react'
import { Link as RouterLink } from 'react-router-dom'
import { NO_VALUE_FILTER } from 'store-domain'
import { useGetProductCountsQuery } from '../../api/apiStore'
import { useSee } from '../../shared/hooks/useSee'
import { useUser } from '../../shared/hooks/useUser'
import { SEE } from '../../shared/seeFlags'
import { getEnabledActions, getTenantActions } from '../../shared/utils'
import type { ClassificationKind } from './classificationKinds'

interface ClassificationProductCountLinkProps {
	kind: ClassificationKind
	/** A category / brand id, or NO_VALUE_FILTER for products without one. */
	id: string
	/** Text before the count, e.g. "No category". */
	label?: string
}

/**
 * "12" linking to the entry's product list. Hidden when the user cannot open products,
 * using the same rule as the products routes in App.tsx.
 */
const ClassificationProductCountLink = ({
	kind,
	id,
	label,
}: ClassificationProductCountLinkProps) => {
	const { canSee } = useSee()
	const { user } = useUser()
	const canOpenProducts =
		getEnabledActions().isProductsEnabled &&
		getTenantActions(user?.accessiblePages).isTenantProductsEnabled &&
		canSee(SEE.products)

	// every row calls this; RTK Query sends one request per list and shares the result
	const { productCount, isLoading } = useGetProductCountsQuery(kind.resource, {
		skip: !canOpenProducts,
		selectFromResult: ({ data, isLoading }) => ({
			isLoading,
			productCount:
				data?.find(row => (row.groupId ?? NO_VALUE_FILTER) === id)?.count ?? 0,
		}),
	})

	if (!canOpenProducts) return null

	return (
		<Skeleton isLoaded={!isLoading}>
			<Link
				as={RouterLink}
				to={kind.routeById(id)}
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

export default ClassificationProductCountLink
