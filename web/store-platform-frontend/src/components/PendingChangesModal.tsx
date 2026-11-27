import {
	Button,
	Modal,
	ModalBody,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Text,
	VStack,
} from '@chakra-ui/react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getPendingOutboxEntries } from '../offline/db'
import { outboxEntryTitle } from '../offline/outboxTitle'
import type { OutboxEntry } from '../offline/types'

interface PendingChangesModalProps {
	isOpen: boolean
	onClose: () => void
}

const PendingChangesModal = ({ isOpen, onClose }: PendingChangesModalProps) => {
	const { t } = useTranslation()
	const [entries, setEntries] = useState<OutboxEntry[] | null>(null)
	const [loadFailed, setLoadFailed] = useState(false)

	useEffect(() => {
		if (!isOpen) return

		let cancelled = false
		setEntries(null)
		setLoadFailed(false)

		getPendingOutboxEntries().then(
			rows => {
				if (!cancelled) setEntries(rows)
			},
			() => {
				if (!cancelled) setLoadFailed(true)
			},
		)

		return () => {
			cancelled = true
		}
	}, [isOpen])

	const rows = entries?.map(entry => {
		const title = outboxEntryTitle(entry.payload)

		return (
			<VStack key={entry.id} align="stretch" spacing={0}>
				<Text fontSize="sm" fontWeight={600}>
					{t(`offline.operation.${entry.operation}`)}{' '}
					{t(`offline.entity.${entry.entity}`)}
					{title ? ` — ${title}` : ''}
				</Text>
				<Text fontSize="xs" color="gray.600">
					{t(`offline.outboxStatus.${entry.status}`)}
					{' · '}
					{new Date(entry.createdAt).toLocaleString()}
				</Text>
				{entry.status === 'failed' && entry.lastError ? (
					<Text fontSize="xs" color="red.600">
						{entry.lastError}
					</Text>
				) : null}
			</VStack>
		)
	})

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered scrollBehavior="inside">
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('offline.pendingTitle')}</ModalHeader>
				<ModalBody>
					{loadFailed && <Text>{t('offline.pendingLoadFailed')}</Text>}
					{!loadFailed && entries === null && <Spinner size="sm" />}
					{!loadFailed && entries?.length === 0 && (
						<Text>{t('offline.pendingEmpty')}</Text>
					)}
					{!loadFailed && rows && rows.length > 0 && (
						<VStack align="stretch" spacing={3}>
							{rows}
						</VStack>
					)}
				</ModalBody>
				<ModalFooter>
					<Button colorScheme="blue" onClick={onClose}>
						{t('common.ok')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

export default PendingChangesModal
