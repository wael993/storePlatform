import { VStack } from '@chakra-ui/react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import EmptyState from '../../common/EmptyState'
import { compareBreakpoint } from '../../../shared/utils'
import { useBreakpoints } from '../../../shared/hooks/useBreakpoints'
import { useSee } from '../../../shared/hooks/useSee'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'
import ClassificationListActionBar from './ClassificationListActionBar'
import ClassificationListDesktop from './ClassificationListDesktop'
import ClassificationListMobil from './ClassificationListMobil'

interface ClassificationListWithActionBarProps {
	kind: ClassificationKind
	rows: ClassificationRow[]
	isLoading: boolean
}

const ClassificationListWithActionBar = ({
	kind,
	rows,
	isLoading,
}: ClassificationListWithActionBarProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const canDelete = canSee(kind.seeDelete)
	const { isMobile } = compareBreakpoint(useBreakpoints())
	const [selectedIds, setSelectedIds] = useState<string[]>([])

	const onSelect = useCallback((id: string) => {
		setSelectedIds(prev =>
			prev.includes(id)
				? prev.filter(selectedId => selectedId !== id)
				: [...prev, id],
		)
	}, [])

	const onAllItemsSelectedChange = useCallback(() => {
		setSelectedIds(prevSelectedIds =>
			prevSelectedIds.length === rows.length ? [] : rows.map(row => row.id),
		)
	}, [rows])

	useEffect(() => {
		setSelectedIds(prevSelectedIds =>
			prevSelectedIds.filter(id => rows.some(row => row.id === id)),
		)
	}, [rows])

	if (rows.length === 0 && !isLoading) {
		return (
			<EmptyState
				title={t('common.emptyStateTitle')}
				description={t('common.emptyStateDescription')}
			/>
		)
	}

	const listProps = {
		kind,
		rows,
		isLoading,
		onSelect,
		selectedIds,
		areAllItemsSelected: selectedIds.length === rows.length,
		onAllItemsSelectedChange,
	}

	return (
		<VStack w="100%" p={0}>
			{canDelete && selectedIds.length > 0 && (
				<ClassificationListActionBar
					kind={kind}
					selectedRows={rows.filter(row => selectedIds.includes(row.id))}
				/>
			)}
			{isMobile ? (
				<ClassificationListMobil {...listProps} />
			) : (
				<ClassificationListDesktop {...listProps} />
			)}
		</VStack>
	)
}

export default ClassificationListWithActionBar
