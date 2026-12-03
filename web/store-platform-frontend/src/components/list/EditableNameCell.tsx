import { useTranslation } from 'react-i18next'
import { useIsOnline } from '../../shared/hooks/useIsOnline'
import { cellFieldStyles } from '../../shared/styles'
import useCustomToast from '../common/CustomToast'
import EditableCellField from './EditableCellField'

interface EditableNameCellProps {
	name: string
	ariaLabel: string
	canEdit: boolean
	isSaving: boolean
	onRename: (name: string) => Promise<unknown>
}

const fullWidth = { maxWidth: '100%', width: '100%' }

/** Left-aligned, full-width text cell; the description cell of a list row uses it too. */
export const nameFieldStyles = {
	...cellFieldStyles,
	mainFlexWrapper: {
		...cellFieldStyles.mainFlexWrapper,
		...fullWidth,
		justifyContent: 'flex-start',
		paddingLeft: 0,
	},
	mainRow: {
		...cellFieldStyles.mainRow,
		...fullWidth,
		justifyContent: 'space-between',
	},
	mainTextWrapper: {
		...(cellFieldStyles.mainTextWrapper ?? {}),
		...fullWidth,
		justifyContent: 'flex-start',
	},
	valueText: {
		...cellFieldStyles.valueText,
		...fullWidth,
		textAlign: 'start' as const,
		fontWeight: 500,
		whiteSpace: 'normal',
		overflowWrap: 'anywhere',
	},
}

/** Inline name edit for list rows. Saves online only and waits for the server (no optimistic update). */
const EditableNameCell = ({
	name,
	ariaLabel,
	canEdit,
	isSaving,
	onRename,
}: EditableNameCellProps) => {
	const { t } = useTranslation()
	const showToast = useCustomToast()
	const isOnline = useIsOnline()

	const saveName = async (editedName: string) => {
		const trimmedName = editedName.trim()

		if (trimmedName === name) return

		try {
			await onRename(trimmedName)
		} catch (error) {
			// 422 = the server refused the name (empty or used by another record); anything else is a network or server failure.
			const isRefusedByServer =
				(error as { status?: unknown } | null)?.status === 422

			showToast({
				status: 'error',
				description: isRefusedByServer
					? t('common.renameRefused')
					: t('common.renameFailed'),
			})
		}
	}

	return (
		<EditableCellField
			value={name}
			ariaLabel={ariaLabel}
			onEdit={saveName}
			isEditable={canEdit && isOnline}
			isLoading={isSaving}
			customStyles={nameFieldStyles}
			inputHeight="1.85rem"
			numberInputHeight="1.85rem"
			fontColor="#1E1E1E"
		/>
	)
}

export default EditableNameCell
