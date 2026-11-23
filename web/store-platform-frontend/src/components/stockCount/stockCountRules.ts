import {
	convertEntryAmountToPrimary,
	resolveCurrencyIdFromCode,
	type DisplayCurrencyOption,
} from '../SellingInvoice/currencyDisplay'
import type { StockCountTotals } from '../../api/apiStore'

// up to 6 whole digits: a scanned barcode (8–13 digits) typed into the count box is refused
const COUNT_PATTERN = /^\d{1,6}(\.\d+)?$/
// same limit as the server (stock-count api.controller MAX_COUNTED_QUANTITY)
const MAX_COUNTED_QUANTITY = 999_999

/**
 * Counts use the same precision as invoices (0.5 kg is a valid count). A minus sign,
 * a comma or other text is refused, never rounded, so a typo cannot silently become
 * a different stock level. null = do not submit.
 */
export const parseCountedQuantity = (countText: string): number | null => {
	const trimmedText = countText.trim()
	if (!COUNT_PATTERN.test(trimmedText)) return null

	const countedQuantity = Number(trimmedText)
	return countedQuantity > MAX_COUNTED_QUANTITY ? null : countedQuantity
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
