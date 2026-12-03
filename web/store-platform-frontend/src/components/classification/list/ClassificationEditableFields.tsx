import { Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import {
	useRenameClassificationMutation,
	useUpdateClassificationDescriptionMutation,
} from '../../../api/apiStore'
import { getApiErrorMessage } from '../../../offline/getApiErrorMessage'
import { useIsOnline } from '../../../shared/hooks/useIsOnline'
import { useSee } from '../../../shared/hooks/useSee'
import { listStyles } from '../../../shared/styles'
import useCustomToast from '../../common/CustomToast'
import EditableCellField from '../../list/EditableCellField'
import EditableNameCell, { nameFieldStyles } from '../../list/EditableNameCell'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'

interface ClassificationFieldProps {
	kind: ClassificationKind
	row: ClassificationRow
}

/** The row's name with its rename pencil; the desktop row and the phone list both use it. */
export const ClassificationNameField = ({
	kind,
	row,
}: ClassificationFieldProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const [renameRow, { isLoading: isRenaming }] =
		useRenameClassificationMutation()

	return (
		<EditableNameCell
			name={row.name}
			ariaLabel={t(kind.texts.name)}
			canEdit={canSee(kind.seeAdd)}
			isSaving={isRenaming}
			onRename={name =>
				renameRow({ resource: kind.resource, id: row.id, name }).unwrap()
			}
		/>
	)
}

/** The row's description with its pencil (kinds with a description only). Empty text removes it. */
export const ClassificationDescriptionField = ({
	kind,
	row,
}: ClassificationFieldProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const showToast = useCustomToast()
	const isOnline = useIsOnline()
	const [updateDescription, { isLoading: isSavingDescription }] =
		useUpdateClassificationDescriptionMutation()

	if (!kind.texts.description) return null

	const saveDescription = async (editedDescription: string) => {
		if (editedDescription.trim() === (row.description ?? '')) return

		try {
			await updateDescription({
				resource: kind.resource,
				id: row.id,
				description: editedDescription,
			}).unwrap()
		} catch (error) {
			showToast({
				status: 'error',
				description: getApiErrorMessage(
					error,
					t('common.descriptionSaveFailed'),
				),
			})
		}
	}

	return (
		<EditableCellField
			value={row.description ?? ''}
			ariaLabel={t(kind.texts.description)}
			onEdit={saveDescription}
			isEditable={canSee(kind.seeAdd) && isOnline}
			isLoading={isSavingDescription}
			customStyles={nameFieldStyles}
			inputHeight="1.85rem"
			numberInputHeight="1.85rem"
			fontColor="#1E1E1E"
		>
			{row.description ? undefined : (
				<Text sx={{ ...listStyles.tableCellText, fontWeight: 500 }}>-</Text>
			)}
		</EditableCellField>
	)
}
