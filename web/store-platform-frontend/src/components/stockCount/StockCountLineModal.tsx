import {
	Alert,
	AlertIcon,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalHeader,
	ModalOverlay,
	Text,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { StockCountLine } from '../../api/apiStore'
import { formatNumber } from '../../shared/utils'
import StockCountEntryForm from './StockCountEntryForm'

interface StockCountLineModalProps {
	line: StockCountLine | null
	isSaving: boolean
	isDisabled: boolean
	onClose: () => void
	onSave: (line: StockCountLine, countedQuantity: number) => void
}

/** A product that is already on the sheet: warn, show both counts, allow a correction. */
const StockCountLineModal = ({
	line,
	isSaving,
	isDisabled,
	onClose,
	onSave,
}: StockCountLineModalProps) => {
	const { t } = useTranslation()

	return (
		<Modal isOpen={line !== null} onClose={onClose} isCentered>
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{line?.name ?? line?.barcode ?? ''}</ModalHeader>
				<ModalCloseButton />
				<ModalBody pb={6}>
					{line ? (
						<>
							<Alert status="warning" borderRadius="md" mb={4}>
								<AlertIcon />
								{t('stockCount.alreadyScanned')}
							</Alert>
							<Text fontSize="sm" mb={3}>
								{t('stockCount.savedCount')}:{' '}
								<b>{formatNumber(line.countedQuantity)}</b>
							</Text>
							<StockCountEntryForm
								key={line.productId}
								expectedQuantity={line.expectedQuantity}
								initialCount={line.countedQuantity}
								isSaving={isSaving}
								isDisabled={isDisabled}
								onSave={countedQuantity => onSave(line, countedQuantity)}
							/>
						</>
					) : null}
				</ModalBody>
			</ModalContent>
		</Modal>
	)
}

export default StockCountLineModal
