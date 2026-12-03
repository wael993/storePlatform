import { Tr } from '@chakra-ui/react'
import { useState } from 'react'
import ClassificationListItem from './ClassificationListItem'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'

interface ClassificationListRowProps {
	kind: ClassificationKind
	row: ClassificationRow
	onSelect: (id: string) => void
	tableRowProps: Record<string, unknown>
	isSelected: boolean
	isLoading: boolean
}

const ClassificationListRow = ({
	kind,
	row,
	onSelect,
	tableRowProps,
	isSelected,
	isLoading,
}: ClassificationListRowProps) => {
	const [isHovered, setIsHovered] = useState(false)
	const styles: StylesObject = {
		row: {
			backgroundColor: isHovered ? '#F9F9F9' : '#FFFFFF',
		},
	}

	return (
		<Tr
			{...tableRowProps}
			sx={styles.row}
			onMouseEnter={() => setIsHovered(true)}
			onMouseLeave={() => setIsHovered(false)}
		>
			<ClassificationListItem
				key={row.id}
				kind={kind}
				row={row}
				onSelect={onSelect}
				isSelected={isSelected}
				isHovered={isHovered}
				isLoading={isLoading}
			/>
		</Tr>
	)
}

export default ClassificationListRow
