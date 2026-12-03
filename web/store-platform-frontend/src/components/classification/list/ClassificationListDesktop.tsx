import { Box, Table } from '@chakra-ui/react'
import React, {
	CSSProperties,
	ForwardedRef,
	memo,
	PropsWithChildren,
	useCallback,
	useMemo,
	useState,
} from 'react'
import { TableVirtuoso } from 'react-virtuoso'
import DraggableScrollContainer from '../../common/DraggableScrollContainer'
import {
	compareDatesForSorting,
	compareStringsForSorting,
	getTableWidth,
} from '../../list/shared/utils'
import { CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM } from '../../list/shared/constants'
import { useUser } from '../../../shared/hooks/useUser'
import {
	SortOrder,
	ClassificationSortHeaderKey,
} from '../../list/shared/globalEnums'
import ClassificationListRow from './ClassificationListRow'
import ClassificationListHeaderRow from './ClassificationListHeaderRow'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'

interface VirtuosoContext {
	kind: ClassificationKind
	listData: ClassificationRow[]
	selectedIds: string[]
	onSelect: (id: string) => void
	isLoading: boolean
	isOwnerOrAdmin: boolean
}

const skeletonRow: ClassificationRow = {
	id: 'skeleton-id-2',
	name: 'dummy-2',
	description: 'dummy description',
	createdAt: '2024-01-01T00:00:00.000Z',
}

const styles: StylesObject = {
	mainBoxWrapper: {
		width: '100%',
		display: 'flex',
		position: 'relative',
		flexDirection: 'column',
		height: '100%',
		zIndex: '0',
	},
	virtuoso: {
		width: '100%',
		position: 'relative',
		height: 'max(32rem,70vh)',
	},
}

const ScrollerComponent = (
	props: PropsWithChildren,
	forwardedRef: ForwardedRef<HTMLDivElement>,
) => {
	const styles: StylesObject = {
		scroller: {
			display: 'flex',
			flexDir: 'row',
			alignItems: 'start',
			position: 'relative',
			'&::-webkit-scrollbar': {
				height: '0',
			},
			width: '100%',
			scrollbarWidth: 'none',
			msOverflowStyle: 'none',
		},
	}
	return (
		<DraggableScrollContainer
			styles={styles.scroller}
			ref={forwardedRef}
			{...props}
		>
			{props.children}
		</DraggableScrollContainer>
	)
}
const Scroller = React.forwardRef<HTMLDivElement, PropsWithChildren<{}>>(
	ScrollerComponent,
)

const TableComponent = ({
	style,
	context,
	...props
}: {
	style?: CSSProperties
	context?: VirtuosoContext
}) => {
	const { isOwnerOrAdmin } = context as VirtuosoContext
	const tableWidth = getTableWidth(
		CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM,
		isOwnerOrAdmin,
		44,
	)

	return (
		<Table
			{...props}
			style={{
				...style,
			}}
			position={'relative'}
			layout={'fixed'}
			width={tableWidth}
		/>
	)
}

const TableRowComponent = (props: {
	'data-index': number
	context?: VirtuosoContext
}) => {
	const index = props['data-index']

	const context = props.context
	const { kind, listData, selectedIds, onSelect, isLoading } =
		context as VirtuosoContext

	const row = listData[index]

	return (
		<ClassificationListRow
			key={row.id}
			kind={kind}
			row={row}
			isSelected={selectedIds.includes(row.id)}
			tableRowProps={props}
			onSelect={onSelect}
			isLoading={isLoading}
		/>
	)
}

interface ClassificationListDesktopProps {
	kind: ClassificationKind
	rows: ClassificationRow[]
	isLoading: boolean
	onSelect: (id: string) => void
	selectedIds: string[]
	areAllItemsSelected: boolean
	onAllItemsSelectedChange: () => void
}

const ClassificationListDesktop = memo(
	({
		kind,
		rows,
		isLoading,
		onSelect,
		selectedIds,
		areAllItemsSelected,
		onAllItemsSelectedChange,
	}: ClassificationListDesktopProps) => {
		const { isOwnerOrAdmin } = useUser()
		const [sortField, setSortField] =
			useState<ClassificationSortHeaderKey | null>(null)
		const [sortOrder, setSortOrder] = useState<SortOrder | null>(null)

		const sortedRows = useMemo(() => {
			const clonedRows = structuredClone(rows)
			if (sortField === null) {
				return clonedRows
			}

			return clonedRows.sort((a, b) => {
				switch (sortField) {
					case ClassificationSortHeaderKey.NAME: {
						return compareStringsForSorting(a.name, b.name, sortOrder)
					}

					case ClassificationSortHeaderKey.DESCRIPTION: {
						return compareStringsForSorting(
							a.description,
							b.description,
							sortOrder,
						)
					}
					case ClassificationSortHeaderKey.CREATED_AT: {
						return compareDatesForSorting(a.createdAt, b.createdAt, sortOrder)
					}
					default:
						return 0
				}
			})
		}, [rows, sortField, sortOrder])

		const onSort = (
			field: ClassificationSortHeaderKey | null,
			order: SortOrder | null,
		) => {
			setSortField(field)
			setSortOrder(order)
		}

		const listData = useMemo(() => {
			return sortedRows.length === 0 && isLoading
				? Array(5).fill(skeletonRow)
				: sortedRows
		}, [sortedRows, isLoading])

		const context: VirtuosoContext = {
			kind,
			listData,
			selectedIds,
			onSelect,
			isLoading,
			isOwnerOrAdmin,
		}

		return (
			<Box sx={styles.mainBoxWrapper}>
				<TableVirtuoso
					style={styles.virtuoso as CSSProperties}
					data={listData}
					context={context}
					overscan={{ main: 500, reverse: 500 }}
					components={{
						Scroller: Scroller,
						Table: TableComponent,
						TableRow: TableRowComponent,
					}}
					fixedHeaderContent={useCallback(
						() => (
							<ClassificationListHeaderRow
								kind={kind}
								sortField={sortField}
								sortOrder={sortOrder}
								onSort={onSort}
								onAllItemsSelectedChange={onAllItemsSelectedChange}
								areAllItemsSelected={areAllItemsSelected}
							/>
						),
						[
							kind,
							sortOrder,
							sortField,
							onAllItemsSelectedChange,
							areAllItemsSelected,
						],
					)}
				/>
			</Box>
		)
	},
)
ClassificationListDesktop.displayName = 'ClassificationListDesktop'

export default ClassificationListDesktop
