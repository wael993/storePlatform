import {
	IconButton,
	Flex,
	Text,
	Tooltip,
	useDisclosure,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { hoverFocusActiveButtonStyles } from '../../../theme/styles'
import { useSee } from '../../../shared/hooks/useSee'
import ConfirmationDialog from '../../ConfirmationDialog'
import { useBulkDeleteClassificationsMutation } from '../../../api/apiStore'
import useCustomToast from '../../common/CustomToast'
import { AsTrashIcon } from '../../../icons/Trash'
import {
	deleteErrorDescription,
	useMasterBulkDelete,
} from '../../../shared/deleteBlock'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'

const styles = {
	mainFlexWrapper: {
		minHeight: '3.375rem',
		padding: '0.625rem 1.25rem',
		justifyContent: 'space-between',
		alignItems: 'center',
		width: '100%',
		background: '#F4F4F4',
		marginTop: '0.5rem',
		flexWrap: 'wrap',
		gap: '0.5rem',
	},
	text: {
		color: '#929494',
		fontSize: '0.75rem',
		fontWeight: 700,
		lineHeight: '1rem',
		fontStyle: 'normal',
	},
	iconWrapper: {
		alignItems: 'center',
		gap: '1.25rem',
		flexWrap: 'wrap',
	},
	iconButton: {
		background: '#EAEAEA',
		...hoverFocusActiveButtonStyles,
	},
} satisfies StylesObject

interface ClassificationListActionBarProps {
	kind: ClassificationKind
	selectedRows: ClassificationRow[]
}

const ClassificationListActionBar = ({
	kind,
	selectedRows,
}: ClassificationListActionBarProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const { isOpen, onOpen, onClose } = useDisclosure()
	const showToast = useCustomToast()
	const [bulkDelete, { isLoading: isDeleting }] =
		useBulkDeleteClassificationsMutation()
	const canDelete = canSee(kind.seeDelete)
	const { deleteDisabled, deleteTooltip } = useMasterBulkDelete(selectedRows)

	const handleDelete = async () => {
		try {
			const result = await bulkDelete({
				resource: kind.resource,
				ids: selectedRows.map(row => row.id),
			}).unwrap()

			onClose()

			if (result.deleted.length) {
				showToast({
					status: 'success',
					description: t(kind.texts.deleteSelectedSuccess, {
						count: result.deleted.length,
					}),
				})
			}

			if (result.blocked.length) {
				showToast({
					status: 'error',
					description: deleteErrorDescription(
						t,
						result.blocked[0]?.reason,
						t(kind.texts.deleteError),
					),
				})
			}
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
	}

	return (
		<Flex sx={styles.mainFlexWrapper}>
			<Text sx={styles.text}>
				{`${selectedRows.length} 	${t('common.selected')}`}
			</Text>
			<Flex sx={styles.iconWrapper}>
				{canDelete ? (
					<Tooltip label={deleteTooltip} isDisabled={!deleteTooltip}>
						<span>
							<IconButton
								sx={styles.iconButton}
								aria-label={t(kind.texts.deleteSelected)}
								icon={<AsTrashIcon boxSize={5} />}
								size="sm"
								isDisabled={deleteDisabled}
								onClick={onOpen}
							/>
						</span>
					</Tooltip>
				) : null}
			</Flex>
			<ConfirmationDialog
				header={t(kind.texts.deleteSelected)}
				body={t(kind.texts.deleteSelectedConfirm, {
					count: selectedRows.length,
				})}
				isOpen={isOpen}
				onClose={onClose}
				onConfirm={handleDelete}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={t('common.delete')}
				isConfirmationButtonLoading={isDeleting}
			/>
		</Flex>
	)
}

export default ClassificationListActionBar
