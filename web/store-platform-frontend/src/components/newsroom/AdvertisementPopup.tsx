import { useState } from 'react'
import {
	Button,
	Heading,
	Image,
	Modal,
	ModalBody,
	ModalContent,
	ModalFooter,
	ModalOverlay,
	Stack,
	Text,
} from '@chakra-ui/react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import {
	NewsroomAdvertisementWrite,
	useConfirmNewsroomAdvertisementSeenMutation,
	useGetCurrentNewsroomAdvertisementQuery,
} from '../../api/apiStore'
import { getApiErrorMessage } from '../../offline/getApiErrorMessage'
import { useIsOnline } from '../../shared/hooks/useIsOnline'

const ADVERTISEMENT_NOT_LIVE = 'ADVERTISEMENT_NOT_LIVE'

const apiErrorCode = (error: unknown): string | undefined =>
	(error as { data?: { errorCode?: string } } | null)?.data?.errorCode

/** errorCode → `newsroom.advertisements.errors.<code>`, else the API message. */
export const advertisementErrorMessage = (
	error: unknown,
	t: TFunction,
): string => {
	const fallback = getApiErrorMessage(error, t('newsroom.actionFailed'))
	const errorCode = apiErrorCode(error)

	return errorCode
		? t(`newsroom.advertisements.errors.${errorCode}`, {
				defaultValue: fallback,
			})
		: fallback
}

type AdvertisementModalProps = {
	advertisement: NewsroomAdvertisementWrite
	onConfirm: () => void
	isConfirming?: boolean
	error?: string
}

/** Blocking on purpose: no close button, Esc, or overlay click. Only "I have seen" closes it. */
export const AdvertisementModal = ({
	advertisement,
	onConfirm,
	isConfirming,
	error,
}: AdvertisementModalProps) => {
	const { t } = useTranslation()

	return (
		<Modal
			isOpen
			onClose={() => undefined}
			closeOnEsc={false}
			closeOnOverlayClick={false}
			isCentered
			scrollBehavior="inside"
		>
			<ModalOverlay />
			{/* 80% of the screen wide; height follows the content, scrolling inside when too long */}
			<ModalContent w="80vw" maxW="80vw">
				<ModalBody pt={6}>
					{/* dir="auto": the text is in whatever language the super admin wrote */}
					<Stack gap={4} dir="auto">
						<Heading size="md">{advertisement.title}</Heading>
						{advertisement.image ? (
							<Image
								src={advertisement.image}
								alt=""
								maxH="50vh"
								objectFit="contain"
								borderRadius="md"
							/>
						) : null}
						<Text whiteSpace="pre-wrap">{advertisement.body}</Text>
					</Stack>
				</ModalBody>
				<ModalFooter flexDirection="column" alignItems="stretch" gap={2}>
					{error ? (
						<Text color="red.500" fontSize="sm">
							{error}
						</Text>
					) : null}
					<Button
						colorScheme="blue"
						onClick={onConfirm}
						isLoading={isConfirming}
					>
						{t('newsroom.advertisements.iHaveSeen')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

/** ADV-1: online only. A failed click keeps the popup, so a lost request cannot hide it. */
const AdvertisementPopup = () => {
	const { t } = useTranslation()
	const isOnline = useIsOnline()
	const { data } = useGetCurrentNewsroomAdvertisementQuery(undefined, {
		skip: !isOnline,
	})
	const [confirmSeen, { isLoading }] =
		useConfirmNewsroomAdvertisementSeenMutation()
	const [confirmedId, setConfirmedId] = useState('')
	const [error, setError] = useState('')
	const advertisement = data?.advertisement

	if (
		!isOnline ||
		!advertisement ||
		advertisement.advertisementId === confirmedId
	) {
		return null
	}

	const handleConfirm = async () => {
		setError('')

		try {
			await confirmSeen(advertisement.advertisementId).unwrap()
			setConfirmedId(advertisement.advertisementId)
		} catch (confirmError: unknown) {
			// stopped meanwhile: nothing left to confirm, so let the user go on
			if (apiErrorCode(confirmError) === ADVERTISEMENT_NOT_LIVE) {
				setConfirmedId(advertisement.advertisementId)

				return
			}

			setError(advertisementErrorMessage(confirmError, t))
		}
	}

	return (
		<AdvertisementModal
			advertisement={advertisement}
			onConfirm={() => void handleConfirm()}
			isConfirming={isLoading}
			error={error}
		/>
	)
}

export default AdvertisementPopup
