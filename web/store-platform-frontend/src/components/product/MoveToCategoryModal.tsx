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
import {
	useBulkEditProductsMutation,
	useGetCategoriesQuery,
} from '../../api/apiStore'
import DropdownLabel from '../DropdownLabel'
import useCustomToast from '../common/CustomToast'
import { getApiErrorMessage } from '../../offline/getApiErrorMessage'

interface MoveToCategoryModalProps {
	isOpen: boolean
	onClose: () => void
	selectedProducts: Product[]
	/** The category the products are listed under; not offered as a target. */
	currentCategoryId: string
}

/** Moving only changes each product's category, through the same bulk edit as the Products page. */
const MoveToCategoryModal = ({
	isOpen,
	onClose,
	selectedProducts,
	currentCategoryId,
}: MoveToCategoryModalProps) => {
	const { t } = useTranslation()
	const showToast = useCustomToast()
	const [bulkEdit, { isLoading: isMoving }] = useBulkEditProductsMutation()
	const [targetCategoryId, setTargetCategoryId] = useState('')
	const { data: categories = [], isLoading: isCategoriesLoading } =
		useGetCategoriesQuery(undefined, { skip: !isOpen })

	useEffect(() => {
		if (!isOpen) setTargetCategoryId('')
	}, [isOpen])

	const categoryOptions = useMemo(
		() =>
			categories
				.filter(category => category.categoryId !== currentCategoryId)
				.map(category => ({
					value: category.categoryId,
					label: category.name,
				})),
		[categories, currentCategoryId],
	)

	const selectedOptions = categoryOptions.filter(
		option => option.value === targetCategoryId,
	)

	const productNameById = (productId: string) =>
		selectedProducts.find(product => product.productId === productId)?.name ??
		productId

	const handleMove = async () => {
		try {
			const result = await bulkEdit({
				productIds: selectedProducts.map(product => product.productId),
				categoryId: targetCategoryId,
			}).unwrap()

			if (result.blocked.length) {
				showToast({
					status: result.updated.length ? 'warning' : 'error',
					description: t('category.move.partial', {
						count: result.updated.length,
						blocked: result.blocked
							.map(item => `${productNameById(item.productId)}: ${item.reason}`)
							.join(', '),
					}),
				})
			} else {
				showToast({
					status: 'success',
					description: t('category.move.success', {
						count: result.updated.length,
					}),
				})
			}

			onClose()
		} catch (error) {
			showToast({
				status: 'error',
				description: getApiErrorMessage(error, t('category.move.error')),
			})
		}
	}

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('category.move.title')}</ModalHeader>
				<ModalBody>
					<Text fontSize="sm" mb={4}>
						{t('category.move.hint', { count: selectedProducts.length })}
					</Text>
					<DropdownLabel
						isSearchable
						isSingle
						label={t('category.move.target')}
						placeholder={t('category.move.target')}
						options={categoryOptions}
						selectedOptions={selectedOptions}
						onSelect={values => setTargetCategoryId(values[0] ?? '')}
						isLoading={isCategoriesLoading}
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
							isDisabled={!targetCategoryId || selectedProducts.length === 0}
						>
							{t('category.move.confirm')}
						</Button>
					</Flex>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

export default MoveToCategoryModal
