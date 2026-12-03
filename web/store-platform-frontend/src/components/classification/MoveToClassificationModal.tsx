import {
	Button,
	Flex,
	Modal,
	ModalBody,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Text,
} from '@chakra-ui/react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBulkEditProductsMutation } from '../../api/apiStore'
import DropdownLabel from '../DropdownLabel'
import useCustomToast from '../common/CustomToast'
import { getApiErrorMessage } from '../../offline/getApiErrorMessage'
import type { ClassificationKind } from './classificationKinds'

interface MoveToClassificationModalProps {
	kind: ClassificationKind
	isOpen: boolean
	onClose: () => void
	selectedProducts: Product[]
	/** The category / brand the products are listed under; not offered as a target. */
	currentId: string
}

/** Moving only changes each product's category (or brand), through the same bulk edit as the Products page. */
const MoveToClassificationModal = ({
	kind,
	isOpen,
	onClose,
	selectedProducts,
	currentId,
}: MoveToClassificationModalProps) => {
	const { t } = useTranslation()
	const showToast = useCustomToast()
	const [bulkEdit, { isLoading: isMoving }] = useBulkEditProductsMutation()
	const [targetId, setTargetId] = useState('')
	const { rows, isLoading: isRowsLoading } = kind.useRows()

	useEffect(() => {
		if (!isOpen) setTargetId('')
	}, [isOpen])

	const targetOptions = useMemo(
		() =>
			rows
				.filter(row => row.id !== currentId)
				.map(row => ({ value: row.id, label: row.name })),
		[rows, currentId],
	)

	const selectedOptions = targetOptions.filter(
		option => option.value === targetId,
	)

	const productNameById = (productId: string) =>
		selectedProducts.find(product => product.productId === productId)?.name ??
		productId

	const handleMove = async () => {
		try {
			const result = await bulkEdit({
				productIds: selectedProducts.map(product => product.productId),
				[kind.productField]: targetId,
			}).unwrap()

			if (result.blocked.length) {
				showToast({
					status: result.updated.length ? 'warning' : 'error',
					description: t(kind.texts.movePartial, {
						count: result.updated.length,
						blocked: result.blocked
							.map(item => `${productNameById(item.productId)}: ${item.reason}`)
							.join(', '),
					}),
				})
			} else {
				showToast({
					status: 'success',
					description: t(kind.texts.moveSuccess, {
						count: result.updated.length,
					}),
				})
			}

			onClose()
		} catch (error) {
			showToast({
				status: 'error',
				description: getApiErrorMessage(error, t(kind.texts.moveError)),
			})
		}
	}

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t(kind.texts.moveTitle)}</ModalHeader>
				<ModalBody>
					<Text fontSize="sm" mb={4}>
						{t(kind.texts.moveHint, { count: selectedProducts.length })}
					</Text>
					<DropdownLabel
						isSearchable
						isSingle
						label={t(kind.texts.moveTarget)}
						placeholder={t(kind.texts.moveTarget)}
						options={targetOptions}
						selectedOptions={selectedOptions}
						onSelect={values => setTargetId(values[0] ?? '')}
						isLoading={isRowsLoading}
					/>
				</ModalBody>
				<ModalFooter>
					<Flex w="full" justify="space-between" gap={3}>
						<Button variant="ghost" onClick={onClose} isDisabled={isMoving}>
							{t('common.cancel')}
						</Button>
						<Button
							colorScheme="blue"
							onClick={() => void handleMove()}
							isLoading={isMoving}
							isDisabled={!targetId || selectedProducts.length === 0}
						>
							{t(kind.texts.moveConfirm)}
						</Button>
					</Flex>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

export default MoveToClassificationModal
