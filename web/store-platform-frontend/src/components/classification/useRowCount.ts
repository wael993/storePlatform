import { NO_VALUE_FILTER } from 'store-domain'
import { useGetClassificationCountsQuery } from '../../api/apiStore'
import type { ClassificationKind } from './classificationKinds'

/**
 * The count shown for one row: its products, or its entries for expense types (`NO_VALUE_FILTER` = under none),
 * and whether the user may open it.
 * Every row calls this; RTK Query sends one request per list and shares the result.
 */
export const useRowCount = (kind: ClassificationKind, id: string) => {
	const canOpen = kind.useCanOpen()
	const { count, isLoading } = useGetClassificationCountsQuery(kind.resource, {
		skip: !canOpen,
		selectFromResult: ({ data, isLoading }) => ({
			isLoading,
			count:
				data?.find(row => (row.groupId ?? NO_VALUE_FILTER) === id)?.count ?? 0,
		}),
	})

	return { canOpen, count, isLoading }
}
