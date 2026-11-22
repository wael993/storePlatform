import {
	convertEntryAmountToPrimary,
	resolveCurrencyIdFromCode,
	type DisplayCurrencyOption,
} from '../SellingInvoice/currencyDisplay'
import type { StockCountTotals } from '../../api/apiStore'

// up to 6 digits: a scanned barcode (8–13 digits) typed into the count box is refused
const WHOLE_NUMBER_PATTERN = /^\d{1,6}$/

/**
 * Counts are whole pieces. A minus sign or a decimal part is refused, never rounded,
 * so a typo cannot silently become a different stock level. null = do not submit.
 */
export const parseCountedQuantity = (countText: string): number | null => {
	const trimmedText = countText.trim()
	if (!WHOLE_NUMBER_PATTERN.test(trimmedText)) return null

	return Number(trimmedText)
}

export type CountSubmitLabel = 'correct' | 'save'

/** "Correct" confirms the expected count as is; any other count is a "Save". */
export const countSubmitLabel = (
	countText: string,
	expectedQuantity: number,
): CountSubmitLabel =>
	parseCountedQuantity(countText) === expectedQuantity ? 'correct' : 'save'

/** Sum of the per-currency sell totals, in the primary currency. */
export const sumSellTotalsInPrimary = (
	sellTotals: StockCountTotals['sellTotals'],
	currencyOptions: DisplayCurrencyOption[],
): number =>
	sellTotals.reduce((sum, { currencyId: productCurrency, amount }) => {
		// Products store their price currency as a code; ids are accepted too.
		const currencyId =
			resolveCurrencyIdFromCode(productCurrency, currencyOptions) ??
			productCurrency

		return (
			sum + convertEntryAmountToPrimary(amount, currencyId, currencyOptions)
		)
	}, 0)
