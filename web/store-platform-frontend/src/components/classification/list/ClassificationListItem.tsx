import {
	Td,
	Checkbox,
	Flex,
	Text,
	Skeleton,
	useDisclosure,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import ConfirmationDialog from '../../ConfirmationDialog'
import {
	useDeleteClassificationMutation,
	useRenameClassificationMutation,
} from '../../../api/apiStore'
import useCustomToast from '../../common/CustomToast'
import { useSee } from '../../../shared/hooks/useSee'
import { SEE } from '../../../shared/seeFlags'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'
import {
	deleteErrorDescription,
	useMasterDelete,
} from '../../../shared/deleteBlock'
import { CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM } from '../../list/shared/constants'
import { hoverFocusActiveButtonStyles } from '../../../theme/styles'
import { listStyles } from '../../../shared/styles'
import { formatDate } from '../../../shared/dateUtils'
import EditableNameCell from '../../list/EditableNameCell'
import OptionsPopover from '../../modals/OptionsPopover'
import NotificationCircle from '../../NotificationCircle'
import StateCircle from '../../StateCircle'
import ClassificationProductCountLink from '../ClassificationProductCountLink'

const styles = {
	tableRow: {
		padding: 0,
		height: 0,
		'@-moz-document url-prefix()': {
			height: '100%',
		},
	},
	checkboxRow: {
		left: '0',
		position: 'sticky',
		zIndex: 1,
		backgroundColor: '#FFFFFF',
	},
	cellContentWrapper: {
		...listStyles.tableCell,
		height: '100%',
		width: '100%',
		alignItems: 'center',
		justifyContent: 'start',
	},
	rightStickyContainerContent: {
		gap: '1rem',
		alignItems: 'center',
		justifyContent: 'flex-end',
		width: '14rem',
	},
	cellContentWrapperSticky: {
		height: '100%',
		alignItems: 'center',
		justifyContent: 'start',
	},
	checkboxWrapper: {
		padding: 0,
	},
	text: {
		...listStyles.tableCellText,
	},
	rightStickyContainer: {
		width: `${CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM.STICKY_RIGHT}rem`,
		position: 'sticky',
		right: '0',
		zIndex: '1',
		background: `linear-gradient(to right, transparent 0rem, transparent 0rem, #FFFFFF 7rem, #FFFFFF 2rem, #FFFFFF ${CLASSIFICATION_LIST_WIDTHS_MAP_IN_REM.STICKY_RIGHT}rem)`,
	},
	topSectionMenu: {
		boxSize: 7,
		bg: 'transparent',
		fontSize: 'xl',
		color: '#1E1E1E',
		...hoverFocusActiveButtonStyles,
	},
	actionItem: {
		py: '0.875rem',
		alignItems: 'center',
		cursor: 'pointer',
	},
	skeletonText: {
		width: '13rem',
		height: '1.5rem',
	},
	icon: {
		fontSize: '1.5rem',
		color: '#929494',
	},
} satisfies StylesObject

interface ClassificationListItemProps {
	kind: ClassificationKind
	row: ClassificationRow
	onSelect: (id: string) => void
	isSelected: boolean
	isHovered: boolean
	isLoading: boolean
}

const ClassificationListItem = ({
	kind,
	row,
	onSelect,
	isSelected,
	isHovered,
	isLoading,
}: ClassificationListItemProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const canDelete = canSee(kind.seeDelete)
	const showCheckbox = canDelete
	const showToast = useCustomToast()
	const { deleteDisabled, deleteTooltip } = useMasterDelete(row)
	const {
		isOpen: isDeleteOpen,
		onOpen: onDeleteOpen,
		onClose: onDeleteClose,
	} = useDisclosure()
	const [deleteRow, { isLoading: isDeleting }] =
		useDeleteClassificationMutation()
	const [renameRow, { isLoading: isRenaming }] =
		useRenameClassificationMutation()

	return (
		<>
			{showCheckbox && (
				<Td
					sx={{
						...styles.tableRow,
						...styles.checkboxRow,

						backgroundColor: isHovered ? '#F4F4F4' : '#FFFFFF',
					}}
				>
					<Flex
						sx={{
							...styles.cellContentWrapper,
							...styles.checkboxWrapper,

							backgroundColor: isHovered ? '#F4F4F4' : '#FFFFFF',
						}}
						onClick={e => {
							onSelect(row.id)

							e.stopPropagation()
						}}
						cursor={'pointer'}
					>
						<Skeleton isLoaded={!isLoading}>
							<Checkbox
								pointerEvents={'none'}
								isChecked={isSelected}
								zIndex={2}
								padding={4}
							/>
						</Skeleton>
					</Flex>
				</Td>
			)}
			<Td sx={styles.tableRow}>
				<Flex sx={styles.cellContentWrapper}>
					<Skeleton isLoaded={!isLoading} width="100%">
						<EditableNameCell
							name={row.name}
							ariaLabel={t(kind.texts.name)}
							canEdit={canSee(kind.seeAdd)}
							isSaving={isRenaming}
							onRename={name =>
								renameRow({
									resource: kind.resource,
									id: row.id,
									name,
								}).unwrap()
							}
						/>
					</Skeleton>
				</Flex>
			</Td>
			<Td sx={styles.tableRow}>
				<Flex sx={styles.cellContentWrapper}>
					<Skeleton isLoaded={!isLoading}>
						<Text sx={{ ...styles.text, fontWeight: 500 }}>
							{row.description ?? '-'}
						</Text>
					</Skeleton>
				</Flex>
			</Td>

			{canSee(SEE.products) && (
				<Td sx={styles.tableRow}>
					<Flex sx={styles.cellContentWrapper}>
						<ClassificationProductCountLink kind={kind} id={row.id} />
					</Flex>
				</Td>
			)}
			<Td sx={styles.tableRow}>
				<Flex
					sx={{
						...styles.cellContentWrapper,
						flexDirection: 'column',
						justifyContent: 'center',
						alignItems: 'start',
					}}
				>
					<Skeleton isLoaded={!isLoading}>
						<Text sx={styles.text}>
							{row.createdAt ? formatDate(new Date(row.createdAt)) : ''}
						</Text>
						<Text sx={styles.text}>
							{row.createdAt ? formatDate(new Date(row.createdAt)) : ''}
						</Text>
					</Skeleton>
				</Flex>
			</Td>

			<Td sx={{ ...styles.tableRow, ...styles.rightStickyContainer, right: 1 }}>
				<Flex sx={styles.rightStickyContainerContent}>
					{/* Notification Circle & State Circle */}
					<Flex sx={styles.cellContentWrapperSticky}>
						<Skeleton isLoaded={!isLoading}>
							<NotificationCircle
								productId={row.id}
								showIfNoChanges={true}
								customStyles={{
									animationCircle: { width: '1.5rem', height: '1.5rem' },
								}}
							>
								<StateCircle
									stateColor={'#929494'}
									stateTitle={'inactive'}
									customStyles={{
										colorCircle: { width: '0.875rem', height: '0.875rem' },
									}}
								/>
							</NotificationCircle>
						</Skeleton>
					</Flex>
					<Flex sx={styles.cellContentWrapperSticky}>
						<Skeleton isLoaded={!isLoading}>
							{canDelete ? (
								<OptionsPopover
									onDelete={onDeleteOpen}
									deleteLabel={t(kind.texts.delete)}
									deleteDisabled={deleteDisabled}
									deleteTooltip={deleteTooltip}
								/>
							) : null}
						</Skeleton>
					</Flex>
				</Flex>
			</Td>
			<ConfirmationDialog
				header={t(kind.texts.delete)}
				body={t(kind.texts.deleteConfirm)}
				isOpen={isDeleteOpen}
				onClose={onDeleteClose}
				onConfirm={async () => {
					try {
						await deleteRow({ resource: kind.resource, id: row.id }).unwrap()
						onDeleteClose()
						showToast({
							status: 'success',
							description: t(kind.texts.deleteSuccess),
						})
					} catch (error) {
						const err = error as { data?: { message?: string } }

						showToast({
							status: 'error',
							description: deleteErrorDescription(
								t,
								err.data?.message,
								t(kind.texts.deleteError),
							),
						})
					}
				}}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={t('common.delete')}
				isConfirmationButtonLoading={isDeleting}
			/>
		</>
	)
}

export default ClassificationListItem
