import {
	Accordion,
	AccordionButton,
	AccordionIcon,
	AccordionItem,
	AccordionPanel,
	Box,
	Checkbox,
	Flex,
	Grid,
	GridItem,
	Skeleton,
	Text,
	useDisclosure,
} from '@chakra-ui/react'
import React from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { compareLanguage, withNoValueFallback } from '../../../shared/utils'
import NotificationCircle from '../../NotificationCircle'
import StateCircle from '../../StateCircle'
import { useRowCount } from '../useRowCount'
import {
	ClassificationDescriptionField,
	ClassificationNameField,
} from './ClassificationEditableFields'
import type {
	ClassificationKind,
	ClassificationRow,
} from '../classificationKinds'
import OptionsPopover from '../../modals/OptionsPopover'
import ConfirmationDialog from '../../ConfirmationDialog'
import { useDeleteClassificationMutation } from '../../../api/apiStore'
import useCustomToast from '../../common/CustomToast'
import { useSee } from '../../../shared/hooks/useSee'
import {
	deleteErrorDescription,
	useMasterDelete,
} from '../../../shared/deleteBlock'

const styles = {
	listItemGridItem: {
		display: 'flex',
		flexDirection: 'column',
		justifyContent: 'start',
		alignItems: 'start',
	},
	valueText: {
		fontSize: 'sm',
		fontWeight: 'bold',
		textAlign: 'left',
		whiteSpace: 'normal',
		wordBreak: 'break-word',
		overflowWrap: 'break-word',
	},
	titleText: {
		fontSize: 'xs',
		color: '#929494',
	},
	accordionButton: {
		flexGrow: 1,
		width: '100%',
		justifyContent: 'space-between',
		alignItems: 'center',
	},
	accordionItem: {
		borderColor: '#EAEAEA',
		borderTop: 'none',
		_notLast: {
			borderBottom: '1px solid',
			borderBottomColor: '#EAEAEA',
		},
	},
	statusContainer: {
		alignItems: 'center',
		gap: '1rem',
		justifyContent: 'flex-end',
	},
	actionsContainer: {
		mt: '2rem',
		alignItems: 'center',
		gap: '1.25rem',
		flexWrap: 'wrap',
	},
} satisfies StylesObject

interface ClassificationListItemMobilProps {
	kind: ClassificationKind
	row: ClassificationRow
	isLoading: boolean
	onSelect: (id: string) => void
	selectedIds: string[]
	isOpen: boolean
	onToggle: () => void
}

const ClassificationListItemMobil = ({
	kind,
	row,
	isLoading,
	onSelect,
	selectedIds,
	isOpen,
	onToggle,
}: ClassificationListItemMobilProps) => {
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const { canSee } = useSee()
	const canDelete = canSee(kind.seeDelete)
	const canRename = canSee(kind.seeAdd)
	const showToast = useCustomToast()
	const { deleteDisabled, deleteTooltip } = useMasterDelete(row)
	const {
		isOpen: isDeleteOpen,
		onOpen: onDeleteOpen,
		onClose: onDeleteClose,
	} = useDisclosure()
	const [deleteRow, { isLoading: isDeleting }] =
		useDeleteClassificationMutation()
	const navigate = useNavigate()
	const { canOpen, count } = useRowCount(kind, row.id)

	/** A tap on the name or description opens the products, like a product row opens its product. */
	const openProducts = (event: React.MouseEvent<HTMLDivElement>) => {
		if (!canOpen) return
		event.stopPropagation()
		if (isLoading) return
		navigate(kind.routeById(row.id))
	}

	return (
		<>
			<Accordion allowToggle index={isOpen ? [0] : []} onChange={onToggle}>
				<AccordionItem sx={styles.accordionItem}>
					<Box display="flex" flexDirection="row">
						<AccordionButton sx={styles.accordionButton}>
							<Flex alignItems="center" gap="6" flexGrow={1}>
								{canDelete ? (
									<Box
										sx={{
											...styles.listItemGridItem,
											width: '1.5rem',
											flex: '0 0 auto',
										}}
										// the row header is a button: selecting must not also open or close the row
										onClick={event => event.stopPropagation()}
									>
										<Skeleton isLoaded={!isLoading}>
											<Checkbox
												onChange={event => {
													onSelect(row.id)
													event.stopPropagation()
												}}
												isChecked={selectedIds.includes(row.id)}
												zIndex={2}
											/>
										</Skeleton>
									</Box>
								) : null}

								<Box
									sx={{ ...styles.listItemGridItem, flex: 1 }}
									onClick={openProducts}
								>
									<Text sx={styles.titleText}>{t(kind.texts.name)}</Text>
									<Skeleton isLoaded={!isLoading}>
										<Text sx={styles.valueText}>
											{withNoValueFallback(row.name)}
										</Text>
									</Skeleton>
								</Box>

								{kind.texts.description && (
									<Box
										sx={{ ...styles.listItemGridItem, flex: 1 }}
										onClick={openProducts}
									>
										<Text sx={styles.titleText}>
											{t(kind.texts.description)}
										</Text>
										<Skeleton isLoaded={!isLoading}>
											<Text sx={styles.valueText}>
												{withNoValueFallback(row.description)}
											</Text>
										</Skeleton>
									</Box>
								)}
							</Flex>
							<AccordionIcon minWidth="3rem" />
						</AccordionButton>
					</Box>

					<AccordionPanel
						overflow="hidden"
						paddingLeft={isArabic ? 0 : 16}
						paddingRight={isArabic ? 16 : 0}
					>
						<Grid templateColumns="repeat(2, 1fr)" gap="6">
							{/* the pencils live here, not in the header: the header is a button that opens the row */}
							{canRename && (
								<GridItem sx={styles.listItemGridItem} colSpan={2}>
									<Text sx={styles.titleText}>{t(kind.texts.name)}</Text>
									<ClassificationNameField kind={kind} row={row} />
								</GridItem>
							)}
							{canRename && kind.texts.description && (
								<GridItem sx={styles.listItemGridItem} colSpan={2}>
									<Text sx={styles.titleText}>{t(kind.texts.description)}</Text>
									<ClassificationDescriptionField kind={kind} row={row} />
								</GridItem>
							)}
							{canOpen && (
								<GridItem sx={styles.listItemGridItem}>
									<Text sx={styles.titleText}>{t(kind.texts.count)}</Text>
									<Skeleton isLoaded={!isLoading}>
										<Text sx={styles.valueText}>{count}</Text>
									</Skeleton>
								</GridItem>
							)}
						</Grid>
						<Flex
							sx={{
								...styles.actionsContainer,
								justifyContent: isArabic ? 'flex-start' : 'flex-end',
							}}
						>
							<Skeleton isLoaded={!isLoading}>
								<NotificationCircle
									productId={row.id}
									showIfNoChanges={true}
									customStyles={{
										animationCircle: { width: '1.5rem', height: '1.5rem' },
									}}
								>
									<StateCircle
										stateColor="#929494"
										stateTitle="inactive"
										customStyles={{
											colorCircle: { width: '0.875rem', height: '0.875rem' },
										}}
									/>
								</NotificationCircle>
							</Skeleton>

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
					</AccordionPanel>
				</AccordionItem>
			</Accordion>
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

export default ClassificationListItemMobil
