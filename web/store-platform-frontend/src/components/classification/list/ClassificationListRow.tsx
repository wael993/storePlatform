import { Tr } from '@chakra-ui/react'
import { type MouseEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCanOpenProducts } from '../useCanOpenProducts'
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
	const navigate = useNavigate()
	const canOpenProducts = useCanOpenProducts()
	const styles: StylesObject = {
		row: {
			backgroundColor: isHovered ? '#F9F9F9' : '#FFFFFF',
			cursor: canOpenProducts ? 'pointer' : 'default',
		},
	}

	/** Opens the row's products, like a product row opens its product. */
	const openProducts = (event: MouseEvent<HTMLTableRowElement>) => {
		// clicks in the delete menu / dialog bubble here through their portal: they are not inside the row
		if (!event.currentTarget.contains(event.target as Node)) return
		if (!canOpenProducts || isLoading) return

		navigate(kind.routeById(row.id))
	}

	return (
		<Tr
			{...tableRowProps}
			sx={styles.row}
			onMouseEnter={() => setIsHovered(true)}
			onMouseLeave={() => setIsHovered(false)}
			onClick={openProducts}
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
