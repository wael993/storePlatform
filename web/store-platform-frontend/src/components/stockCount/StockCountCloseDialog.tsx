import {
	Accordion,
	AccordionButton,
	AccordionIcon,
	AccordionItem,
	AccordionPanel,
	Box,
	Button,
	Flex,
	Modal,
	ModalBody,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Spinner,
	Table,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { useGetStockCountUnscannedQuery } from '../../api/apiStore'
import { formatNumber } from '../../shared/utils'

interface StockCountCloseDialogProps {
	isOpen: boolean
	countId: string
	isClosing: boolean
	onClose: () => void
	/** unscannedFingerprint identifies the list shown; required to apply */
	onFinish: (apply: boolean, unscannedFingerprint?: string) => void
}

const StockCountCloseDialog = ({
	isOpen,
	countId,
	isClosing,
	onClose,
	onFinish,
}: StockCountCloseDialogProps) => {
	const { t } = useTranslation()
	// fresh each time the dialog opens: another browser may have changed the sheet
	const unscanned = useGetStockCountUnscannedQuery(countId, {
		skip: !isOpen || !countId,
		refetchOnMountOrArgChange: true,
	})
	const unscannedProducts = unscanned.data?.products ?? []
	// Apply sends exactly the list on screen, so wait until the fresh one is here
	const canApply = Boolean(unscanned.data) && !unscanned.isFetching

	return (
		<Modal isOpen={isOpen} onClose={onClose} isCentered>
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('stockCount.inventoryDone')}</ModalHeader>
				<ModalBody>
					<Text mb={3}>{t('stockCount.closeExplainApply')}</Text>
					{unscannedProducts.length === 0 ? null : (
						<Accordion allowToggle>
							<AccordionItem border="none">
								<AccordionButton px={0} _hover={{ bg: 'transparent' }}>
									<Box
										flex="1"
										textAlign="start"
										fontWeight="semibold"
										color="red.500"
									>
										{t('stockCount.closeExplainUnscanned', {
											missing: unscannedProducts.length,
										})}
									</Box>
									<AccordionIcon />
								</AccordionButton>
								<AccordionPanel px={0} maxH="16rem" overflowY="auto">
									{unscanned.isFetching ? (
										<Spinner size="sm" />
									) : (
										<Table size="sm">
											<Thead>
												<Tr>
													<Th>{t('common.productName')}</Th>
													<Th>{t('common.barcode')}</Th>
													<Th isNumeric>{t('stockCount.stockNow')}</Th>
												</Tr>
											</Thead>
											<Tbody>
												{unscannedProducts.map(product => (
													<Tr key={product.productId}>
														<Td>{product.name ?? '—'}</Td>
														<Td>{product.barcode ?? '—'}</Td>
														<Td isNumeric>{formatNumber(product.quantity)}</Td>
													</Tr>
												))}
											</Tbody>
										</Table>
									)}
								</AccordionPanel>
							</AccordionItem>
						</Accordion>
					)}
				</ModalBody>
				<ModalFooter>
					<Flex gap={2} flexWrap="wrap" justify="flex-end">
						<Button variant="ghost" onClick={onClose} isDisabled={isClosing}>
							{t('common.cancel')}
						</Button>
						<Button
							variant="outline"
							onClick={() => onFinish(false)}
							isDisabled={isClosing}
						>
							{t('stockCount.closeWithoutApply')}
						</Button>
						<Button
							colorScheme="blue"
							onClick={() => onFinish(true, unscanned.data?.fingerprint)}
							isLoading={isClosing || unscanned.isFetching}
							isDisabled={!canApply}
						>
							{t('stockCount.applyToStock')}
						</Button>
					</Flex>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}

export default StockCountCloseDialog
