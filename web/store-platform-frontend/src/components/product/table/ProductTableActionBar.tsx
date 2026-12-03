import {
	Button,
	IconButton,
	Flex,
	Text,
	useDisclosure,
	Tooltip,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { hoverFocusActiveButtonStyles } from '../../../theme/styles'
import useAllowedActions from '../../../shared/hooks/useAllowedActions'
import { useWarehouseScope } from '../../../shared/hooks/useWarehouseScope'
import ConfirmationDialog from '../../ConfirmationDialog'
import { useBulkDeleteProductsMutation } from '../../../api/apiStore'
import useCustomToast from '../../common/CustomToast'
import { AsTrashIcon } from '../../../icons/Trash'
import { AsTruckIcon } from '../../../shared/icons/Truck'
import { useIsOnline } from '../../../shared/hooks/useIsOnline'
import {
	deleteErrorDescription,
	useMasterBulkDelete,
} from '../../../shared/deleteBlock'
import { AsEditIcon } from '../../icons/Edit'
import BulkEditModal from '../BulkEditModal'
import MoveToClassificationModal from '../../classification/MoveToClassificationModal'
import type { ProductGroupingKind } from '../../classification/classificationKinds'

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

/** The category / brand whose products are listed. */
export type MoveFrom = { kind: ProductGroupingKind; id: string }

interface ProductTableActionBarProps {
	selectedProducts: Product[]
	onMovementProducts: (products: Product[]) => void
	/** Set on a category / brand page: shows "Move to …" for the products listed under it. */
	moveFrom?: MoveFrom
}

const ProductTableActionBar = ({
	selectedProducts,
	onMovementProducts,
	moveFrom,
}: ProductTableActionBarProps) => {
	const { t } = useTranslation()
	const {
		canDeleteProduct,
		canEditProduct,
		canEditStockQuantity,
		canEditMinStockQuantity,
	} = useAllowedActions()
	const { isOperational, hasMultipleAccessible, operationalWarehouseId } =
		useWarehouseScope()
	const { isOpen, onOpen, onClose } = useDisclosure()
	const isOnline = useIsOnline()
	const {
		isOpen: isBulkEditModalOpen,
		onOpen: onOpenBulkEditModal,
		onClose: onCloseBulkEditModal,
	} = useDisclosure()
	const {
		isOpen: isMoveOpen,
		onOpen: onOpenMove,
		onClose: onCloseMove,
	} = useDisclosure()
	const showToast = useCustomToast()
	const [bulkDelete, { isLoading: isDeleting }] =
		useBulkDeleteProductsMutation()
	const { deleteDisabled, deleteTooltip } =
		useMasterBulkDelete(selectedProducts)
	const canDelete = canDeleteProduct
	const canBulkEdit = canEditProduct
	const canMove =
		canEditStockQuantity &&
		isOperational &&
		hasMultipleAccessible &&
		selectedProducts.length >= 1

	const handleDelete = async () => {
		try {
			const result = await bulkDelete(
				selectedProducts.map(product => product.productId),
			).unwrap()

			onClose()

			if (result.blocked.length) {
				showToast({
					status: 'error',
					description: deleteErrorDescription(
						t,
						result.blocked[0]?.reason,
						t('components.product.deleteProductError'),
					),
				})
				return
			}

			showToast({
				status: 'success',
				description: t('components.product.deleteSelectedSuccess', {
					count: result.deleted.length,
				}),
			})
		} catch (error) {
			const err = error as { data?: { message?: string } }

			showToast({
				status: 'error',
				description: deleteErrorDescription(
					t,
					err.data?.message,
					t('components.product.deleteProductError'),
				),
			})
		}
	}

	return (
		<Flex sx={styles.mainFlexWrapper}>
			<Text sx={styles.text}>
				{`${selectedProducts.length} 	${t('common.selected')}`}
			</Text>

			<Flex sx={styles.iconWrapper}>
				{canBulkEdit && moveFrom ? (
					<Button
						size="sm"
						sx={styles.iconButton}
						isDisabled={!selectedProducts.length}
						onClick={onOpenMove}
					>
						{t(moveFrom.kind.products.texts.moveAction)}
					</Button>
				) : null}
				{canBulkEdit ? (
					<IconButton
						sx={styles.iconButton}
						aria-label={t('components.product.bulkEdit.title')}
						icon={<AsEditIcon boxSize={5} />}
						size="sm"
						isDisabled={!selectedProducts.length}
						onClick={onOpenBulkEditModal}
					/>
				) : null}
				{canMove ? (
					<Tooltip
						label={t('components.product.warehouseTransfer.movementOffline')}
						isDisabled={isOnline}
					>
						<span>
							<IconButton
								sx={styles.iconButton}
								aria-label={t('components.product.warehouseTransfer.movement')}
								icon={<AsTruckIcon boxSize={5} />}
								size="sm"
								isDisabled={!isOnline}
								onClick={() => onMovementProducts(selectedProducts)}
							/>
						</span>
					</Tooltip>
				) : null}
				{canDelete ? (
					<Tooltip label={deleteTooltip} isDisabled={!deleteTooltip}>
						<span>
							<IconButton
								sx={styles.iconButton}
								aria-label={t('components.product.deleteSelected')}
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
				header={t('components.product.deleteSelected')}
				body={t('components.product.deleteSelectedConfirm', {
					count: selectedProducts.length,
				})}
				isOpen={isOpen}
				onClose={onClose}
				onConfirm={handleDelete}
				cancelButtonText={t('common.cancel')}
				confirmationButtonText={t('common.delete')}
				isConfirmationButtonLoading={isDeleting}
			/>

			<BulkEditModal
				isOpen={isBulkEditModalOpen}
				onClose={onCloseBulkEditModal}
				selectedProducts={selectedProducts}
				canEditMinQuantity={
					canEditMinStockQuantity &&
					isOperational &&
					Boolean(operationalWarehouseId)
				}
				operationalWarehouseId={operationalWarehouseId ?? undefined}
			/>
			{moveFrom ? (
				<MoveToClassificationModal
					kind={moveFrom.kind}
					isOpen={isMoveOpen}
					onClose={onCloseMove}
					selectedProducts={selectedProducts}
					currentId={moveFrom.id}
				/>
			) : null}
		</Flex>
	)
}

export default ProductTableActionBar
