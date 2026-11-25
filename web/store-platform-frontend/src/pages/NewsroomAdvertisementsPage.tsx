import { useState } from 'react'
import {
	Alert,
	AlertDescription,
	AlertIcon,
	Button,
	Container,
	Flex,
	FormControl,
	FormLabel,
	Heading,
	Input,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Stack,
	Table,
	Tbody,
	Td,
	Text,
	Textarea,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'

import {
	NewsroomAdvertisementListItem,
	NewsroomAdvertisementWrite,
	useCreateNewsroomAdvertisementMutation,
	useDeleteNewsroomAdvertisementMutation,
	useGetNewsroomAdvertisementsQuery,
	useLazyGetNewsroomAdvertisementQuery,
	useRunNewsroomAdvertisementActionMutation,
	useUpdateNewsroomAdvertisementMutation,
} from '../api/apiStore'
import ImageUploadField from '../components/common/ImageUploadField'
import ConfirmationDialog from '../components/ConfirmationDialog'
import {
	AdvertisementModal,
	advertisementErrorMessage,
} from '../components/newsroom/AdvertisementPopup'

type AdvertisementAction = 'send' | 'stop' | 'show-again'

/** Actions that ask first: delete is final, show again reaches every user. */
type PendingConfirmation = {
	advertisementId: string
	action: 'delete' | 'show-again'
}

type EditorState = NewsroomAdvertisementWrite & { advertisementId?: string }

const EMPTY_DRAFT: EditorState = { title: '', body: '', image: '' }

const NewsroomAdvertisementsPage = () => {
	const { t, i18n } = useTranslation()
	const {
		data: advertisements = [],
		isLoading,
		isError,
		error: loadError,
	} = useGetNewsroomAdvertisementsQuery()
	const [createAdvertisement, { isLoading: isCreating }] =
		useCreateNewsroomAdvertisementMutation()
	const [updateAdvertisement, { isLoading: isUpdating }] =
		useUpdateNewsroomAdvertisementMutation()
	const [runAction, { isLoading: isRunningAction }] =
		useRunNewsroomAdvertisementActionMutation()
	const [deleteAdvertisement, { isLoading: isDeleting }] =
		useDeleteNewsroomAdvertisementMutation()
	const [loadAdvertisement, { isFetching: isLoadingAdvertisement }] =
		useLazyGetNewsroomAdvertisementQuery()
	const [editor, setEditor] = useState<EditorState | null>(null)
	const [preview, setPreview] = useState<NewsroomAdvertisementWrite | null>(
		null,
	)
	const [feedback, setFeedback] = useState('')
	const [pendingConfirmation, setPendingConfirmation] =
		useState<PendingConfirmation | null>(null)
	const isSaving = isCreating || isUpdating

	const runAdvertisementAction = async (
		advertisementId: string,
		action: AdvertisementAction,
	) => {
		setFeedback('')

		try {
			await runAction({ advertisementId, action }).unwrap()
		} catch (actionError: unknown) {
			setFeedback(advertisementErrorMessage(actionError, t))
		}
	}

	const removeAdvertisement = async (advertisementId: string) => {
		setFeedback('')

		try {
			await deleteAdvertisement(advertisementId).unwrap()
		} catch (deleteError: unknown) {
			setFeedback(advertisementErrorMessage(deleteError, t))
		}
	}

	const runPendingConfirmation = async () => {
		if (!pendingConfirmation) return

		const { advertisementId, action } = pendingConfirmation

		if (action === 'delete') {
			await removeAdvertisement(advertisementId)
		} else {
			await runAdvertisementAction(advertisementId, action)
		}
	}

	const saveEditor = async () => {
		if (!editor) return

		setFeedback('')

		const body = { title: editor.title, body: editor.body, image: editor.image }

		try {
			if (editor.advertisementId) {
				await updateAdvertisement({
					advertisementId: editor.advertisementId,
					body,
				}).unwrap()
			} else {
				await createAdvertisement(body).unwrap()
			}

			setEditor(null)
		} catch (saveError: unknown) {
			setFeedback(advertisementErrorMessage(saveError, t))
		}
	}

	/** Loads the full advertisement (with its image) before Edit or Preview opens. */
	const openAdvertisement = async (
		advertisementId: string,
		target: 'edit' | 'preview',
	) => {
		setFeedback('')

		try {
			const { title, body, image } =
				await loadAdvertisement(advertisementId).unwrap()

			if (target === 'edit') {
				setEditor({ advertisementId, title, body, image })
			} else {
				setPreview({ title, body, image })
			}
		} catch (loadError: unknown) {
			setFeedback(advertisementErrorMessage(loadError, t))
		}
	}

	const renderActions = (advertisement: NewsroomAdvertisementListItem) => {
		const { advertisementId, status } = advertisement

		return (
			<Flex gap={1} wrap="wrap">
				<Button
					size="xs"
					isDisabled={isLoadingAdvertisement}
					onClick={() => void openAdvertisement(advertisementId, 'edit')}
				>
					{t('newsroom.edit')}
				</Button>
				<Button
					size="xs"
					isDisabled={isLoadingAdvertisement}
					onClick={() => void openAdvertisement(advertisementId, 'preview')}
				>
					{t('newsroom.preview')}
				</Button>
				{status === 'live' ? (
					<>
						<Button
							size="xs"
							isDisabled={isRunningAction}
							onClick={() =>
								setPendingConfirmation({
									advertisementId,
									action: 'show-again',
								})
							}
						>
							{t('newsroom.advertisements.showAgain')}
						</Button>
						<Button
							size="xs"
							colorScheme="red"
							variant="outline"
							isDisabled={isRunningAction}
							onClick={() =>
								void runAdvertisementAction(advertisementId, 'stop')
							}
						>
							{t('newsroom.advertisements.stop')}
						</Button>
					</>
				) : (
					<Button
						size="xs"
						colorScheme="blue"
						isDisabled={isRunningAction}
						onClick={() => void runAdvertisementAction(advertisementId, 'send')}
					>
						{t('newsroom.advertisements.send')}
					</Button>
				)}
				<Button
					size="xs"
					colorScheme="red"
					variant="ghost"
					isDisabled={isRunningAction || isDeleting}
					onClick={() =>
						setPendingConfirmation({ advertisementId, action: 'delete' })
					}
				>
					{t('common.delete')}
				</Button>
			</Flex>
		)
	}

	return (
		<Container maxW="6xl" py={10}>
			<Stack gap={6}>
				<Flex justify="space-between" align="center" gap={4} wrap="wrap">
					<Heading size="lg">{t('newsroom.advertisements.title')}</Heading>
					<Button colorScheme="blue" onClick={() => setEditor(EMPTY_DRAFT)}>
						{t('newsroom.advertisements.create')}
					</Button>
				</Flex>
				<Text color="gray.600">{t('newsroom.advertisements.oneLiveHint')}</Text>

				{isError || feedback ? (
					<Alert status="error" borderRadius="md">
						<AlertIcon />
						<AlertDescription>
							{feedback || advertisementErrorMessage(loadError, t)}
						</AlertDescription>
					</Alert>
				) : null}

				{isLoading ? (
					<Spinner />
				) : advertisements.length === 0 ? (
					<Text color="gray.500">{t('newsroom.advertisements.empty')}</Text>
				) : (
					<Table size="sm">
						<Thead>
							<Tr>
								<Th>{t('newsroom.noteTitle')}</Th>
								<Th>{t('newsroom.statusLabel')}</Th>
								<Th>{t('newsroom.advertisements.updatedAt')}</Th>
								<Th>{t('newsroom.actions')}</Th>
							</Tr>
						</Thead>
						<Tbody>
							{advertisements.map(advertisement => (
								<Tr key={advertisement.advertisementId}>
									<Td dir="auto">{advertisement.title}</Td>
									<Td>
										{t(
											`newsroom.advertisements.status.${advertisement.status}`,
										)}
									</Td>
									<Td>
										{new Date(advertisement.updatedAt).toLocaleString(
											i18n.language,
										)}
									</Td>
									<Td>{renderActions(advertisement)}</Td>
								</Tr>
							))}
						</Tbody>
					</Table>
				)}
			</Stack>

			{editor ? (
				<Modal isOpen onClose={() => setEditor(null)}>
					<ModalOverlay />
					{/* same width as the advertisement popup */}
					<ModalContent w="80vw" maxW="80vw">
						<ModalHeader>
							{editor.advertisementId
								? t('newsroom.advertisements.editTitle')
								: t('newsroom.advertisements.create')}
						</ModalHeader>
						<ModalCloseButton />
						<ModalBody>
							<Stack gap={4}>
								<FormControl isRequired>
									<FormLabel>{t('newsroom.noteTitle')}</FormLabel>
									<Input
										dir="auto"
										value={editor.title}
										onChange={event =>
											setEditor({ ...editor, title: event.target.value })
										}
									/>
								</FormControl>
								<FormControl isRequired>
									<FormLabel>{t('newsroom.advertisements.body')}</FormLabel>
									<Textarea
										dir="auto"
										rows={6}
										value={editor.body}
										onChange={event =>
											setEditor({ ...editor, body: event.target.value })
										}
									/>
								</FormControl>
								<ImageUploadField
									label={t('newsroom.advertisements.image')}
									hint={t('newsroom.advertisements.imageHint')}
									value={editor.image}
									onChange={image => setEditor({ ...editor, image })}
								/>
								{feedback ? (
									<Text color="red.500" fontSize="sm">
										{feedback}
									</Text>
								) : null}
							</Stack>
						</ModalBody>
						<ModalFooter gap={2}>
							<Button
								onClick={() => setPreview(editor)}
								isDisabled={!editor.title.trim() || !editor.body.trim()}
							>
								{t('newsroom.preview')}
							</Button>
							<Button
								colorScheme="blue"
								onClick={() => void saveEditor()}
								isLoading={isSaving}
								isDisabled={!editor.title.trim() || !editor.body.trim()}
							>
								{t('newsroom.advertisements.save')}
							</Button>
						</ModalFooter>
					</ModalContent>
				</Modal>
			) : null}

			<ConfirmationDialog
				header={
					pendingConfirmation?.action === 'delete'
						? t('newsroom.advertisements.deleteTitle')
						: t('newsroom.advertisements.showAgain')
				}
				body={
					pendingConfirmation?.action === 'delete'
						? t('newsroom.advertisements.deleteConfirm')
						: t('newsroom.advertisements.showAgainConfirm')
				}
				isOpen={Boolean(pendingConfirmation)}
				onClose={() => setPendingConfirmation(null)}
				onConfirm={runPendingConfirmation}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={
					pendingConfirmation?.action === 'delete'
						? t('common.delete')
						: t('newsroom.advertisements.showAgain')
				}
				confirmIsPrimary={pendingConfirmation?.action === 'show-again'}
				isConfirmationButtonLoading={isDeleting || isRunningAction}
			/>

			{preview ? (
				<AdvertisementModal
					advertisement={preview}
					onConfirm={() => setPreview(null)}
				/>
			) : null}
		</Container>
	)
}

export default NewsroomAdvertisementsPage
