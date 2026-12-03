import { Checkbox, Flex } from '@chakra-ui/react'
import { useState } from 'react'
import { Virtuoso } from 'react-virtuoso'
import ClassificationListItemMobil from './ClassificationListItemMobil'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'
import { mobileVirtuosoStyle } from '../../../theme/layout'
import { useSee } from '../../../shared/hooks/useSee'

const styles = {
	checkboxWrapper: {
		width: '100%',
		justifyContent: 'flex-start',
		alignItems: 'center',
		p: 4,
	},
} satisfies StylesObject

interface ClassificationListMobilProps {
	kind: ClassificationKind
	rows: ClassificationRow[]
	isLoading: boolean
	onSelect: (id: string) => void
	selectedIds: string[]
	areAllItemsSelected: boolean
	onAllItemsSelectedChange: () => void
}

const ClassificationListMobil = ({
	kind,
	rows,
	isLoading,
	onSelect,
	selectedIds,
	areAllItemsSelected,
	onAllItemsSelectedChange,
}: ClassificationListMobilProps) => {
	const [openId, setOpenId] = useState<string | null>(null)
	const { canSee } = useSee()
	const canDelete = canSee(kind.seeDelete)
	const handleToggle = (id: string) =>
		setOpenId(prev => (prev === id ? null : id))

	return (
		<>
			{canDelete ? (
				<Flex sx={styles.checkboxWrapper}>
					<Checkbox
						isChecked={areAllItemsSelected}
						onChange={onAllItemsSelectedChange}
					/>
				</Flex>
			) : null}

			<Virtuoso
				style={mobileVirtuosoStyle}
				data={rows}
				totalCount={rows.length}
				computeItemKey={(_, row) =>
					`ClassificationListMobil_item_${kind.resource}_${row.id}`
				}
				itemContent={(_, row) => (
					<ClassificationListItemMobil
						kind={kind}
						row={row}
						isLoading={isLoading}
						onSelect={onSelect}
						selectedIds={selectedIds}
						isOpen={openId === row.id}
						onToggle={() => handleToggle(row.id)}
					/>
				)}
			/>
		</>
	)
}

export default ClassificationListMobil
