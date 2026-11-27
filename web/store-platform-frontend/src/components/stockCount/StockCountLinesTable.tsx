import { DeleteIcon } from '@chakra-ui/icons'
import {
	Box,
	Button,
	HStack,
	IconButton,
	Table,
	Tbody,
	Td,
	Text,
	Th,
	Thead,
	Tr,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { StockCountLine, StockCountListLine } from '../../api/apiStore'
import { formatNumber } from '../../shared/utils'
import EmptyState from '../common/EmptyState'

interface StockCountLinesTableProps {
	lines: StockCountListLine[]
	page: number
	totalPages: number
	isDisabled: boolean
	onPageChange: (page: number) => void
	onEditLine: (line: StockCountLine) => void
	onRemoveLine: (line: StockCountLine) => void
}

const StockCountLinesTable = ({
	lines,
	page,
	totalPages,
	isDisabled,
	onPageChange,
	onEditLine,
	onRemoveLine,
}: StockCountLinesTableProps) => {
	const { t } = useTranslation()

	if (lines.length === 0) {
		return <EmptyState title={t('stockCount.noLines')} />
	}

	return (
		<>
			<Box
				overflowX="auto"
				border="1px solid"
				borderColor="gray.200"
				borderRadius="lg"
				bg="white"
			>
				<Table size="sm">
					<Thead bg="gray.50">
						<Tr>
							<Th>{t('common.productName')}</Th>
							<Th>{t('common.barcode')}</Th>
							<Th isNumeric>{t('stockCount.count')}</Th>
							<Th isNumeric>{t('stockCount.expected')}</Th>
							<Th isNumeric>{t('stockCount.stockNow')}</Th>
							<Th />
						</Tr>
					</Thead>
					<Tbody>
						{lines.map(line => {
							const hasDifference =
								line.countedQuantity !== line.expectedQuantity

							return (
								<Tr
									key={line.productId}
									cursor={isDisabled ? undefined : 'pointer'}
									_hover={{ bg: 'gray.50' }}
									onClick={() => {
										if (!isDisabled) onEditLine(line)
									}}
								>
									<Td>{line.name ?? '—'}</Td>
									<Td>{line.barcode ?? '—'}</Td>
									<Td
										isNumeric
										fontWeight={600}
										color={hasDifference ? 'orange.600' : 'green.700'}
									>
										{formatNumber(line.countedQuantity)}
									</Td>
									<Td isNumeric>{formatNumber(line.expectedQuantity)}</Td>
									<Td isNumeric color="gray.500">
										{formatNumber(line.currentQuantity)}
									</Td>
									<Td textAlign="end">
										<IconButton
											aria-label={t('common.delete')}
											icon={<DeleteIcon />}
											size="sm"
											variant="ghost"
											colorScheme="red"
											isDisabled={isDisabled}
											onClick={event => {
												event.stopPropagation()
												onRemoveLine(line)
											}}
										/>
									</Td>
								</Tr>
							)
						})}
					</Tbody>
				</Table>
			</Box>

			{totalPages > 1 ? (
				<HStack justify="flex-end" mt={4}>
					<Button
						size="sm"
						variant="outline"
						isDisabled={page <= 1}
						onClick={() => onPageChange(page - 1)}
					>
						{t('pagination.previous')}
					</Button>
					<Text fontSize="sm">
						{page} / {totalPages}
					</Text>
					<Button
						size="sm"
						variant="outline"
						isDisabled={page >= totalPages}
						onClick={() => onPageChange(page + 1)}
					>
						{t('pagination.next')}
					</Button>
				</HStack>
			) : null}
		</>
	)
}

export default StockCountLinesTable
