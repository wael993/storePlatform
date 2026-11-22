import { Box, Flex, Text } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import type { StockCountTotals } from '../../api/apiStore'
import { formatNumber } from '../../shared/utils'
import { PAGE_COLORS } from '../SellingInvoice/constants'
import { formatDisplayAmount } from '../SellingInvoice/currencyDisplay'
import { useInvoiceDisplayCurrency } from '../SellingInvoice/useInvoiceDisplayCurrency'
import { sumSellTotalsInPrimary } from './stockCountRules'

const styles = {
	card: {
		bg: 'white',
		borderRadius: 'xl',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		p: '5',
		flex: '1',
		minW: { base: '100%', sm: '14rem' },
		maxW: { base: '100%', sm: '22rem' },
		boxShadow: PAGE_COLORS.cardShadow,
	},
	label: {
		fontSize: 'sm',
		fontWeight: '500',
		color: PAGE_COLORS.muted,
		mb: '1',
	},
	value: {
		fontSize: { base: 'xl', md: '2xl' },
		fontWeight: '700',
		color: 'gray.900',
		lineHeight: '1.2',
	},
	note: {
		fontSize: 'xs',
		color: PAGE_COLORS.warning,
		mt: '1',
	},
} satisfies StylesObject

interface SummaryCardProps {
	label: string
	value: string
	note?: string
}

const SummaryCard = ({ label, value, note }: SummaryCardProps) => (
	<Box sx={styles.card}>
		<Text sx={styles.label}>{label}</Text>
		<Text sx={styles.value}>{value}</Text>
		{note ? <Text sx={styles.note}>{note}</Text> : null}
	</Box>
)

const StockCountSummaryCards = ({ totals }: { totals: StockCountTotals }) => {
	const { t } = useTranslation()
	const { options, formatAmount } = useInvoiceDisplayCurrency()
	const primaryCurrencyId = options[0]?.currencyId ?? null
	const sellTotalInPrimary = sumSellTotalsInPrimary(totals.sellTotals, options)

	return (
		<Flex gap={4} flexWrap="wrap" alignItems="flex-start" mb={6}>
			<SummaryCard
				label={t('stockCount.scannedProducts')}
				value={formatNumber(totals.productCount) ?? '0'}
			/>
			{totals.costTotal !== null ? (
				<SummaryCard
					label={t('stockCount.scannedCost')}
					value={formatDisplayAmount(
						totals.costTotal,
						primaryCurrencyId,
						options,
					)}
					note={
						totals.costMissingCount > 0
							? t('stockCount.withoutCost', {
									missing: totals.costMissingCount,
								})
							: undefined
					}
				/>
			) : null}
			<SummaryCard
				label={t('stockCount.scannedSell')}
				value={formatAmount(sellTotalInPrimary)}
				note={
					totals.sellMissingCount > 0
						? t('stockCount.withoutSellPrice', {
								missing: totals.sellMissingCount,
							})
						: undefined
				}
			/>
		</Flex>
	)
}

export default StockCountSummaryCards
