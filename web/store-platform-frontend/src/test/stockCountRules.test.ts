import { describe, expect, it } from 'vitest'

import {
	countSubmitLabel,
	parseCountedQuantity,
	sumSellTotalsInPrimary,
} from '../components/stockCount/stockCountRules'
import type { DisplayCurrencyOption } from '../components/SellingInvoice/currencyDisplay'

describe('parseCountedQuantity', () => {
	it('accepts zero, whole numbers, and fractions', () => {
		expect(parseCountedQuantity('0')).toBe(0)
		expect(parseCountedQuantity(' 12 ')).toBe(12)
		expect(parseCountedQuantity('10.5')).toBe(10.5)
	})

	it('refuses empty, negative, and malformed counts', () => {
		expect(parseCountedQuantity('')).toBeNull()
		expect(parseCountedQuantity('   ')).toBeNull()
		expect(parseCountedQuantity('-3')).toBeNull()
		expect(parseCountedQuantity('2,5')).toBeNull()
		expect(parseCountedQuantity('2.')).toBeNull()
		expect(parseCountedQuantity('.5')).toBeNull()
		expect(parseCountedQuantity('abc')).toBeNull()
		expect(parseCountedQuantity('6251234567890')).toBeNull() // a scanned barcode
		expect(parseCountedQuantity('999999')).toBe(999999)
		expect(parseCountedQuantity('999999.5')).toBeNull() // above the server limit
	})
})

describe('countSubmitLabel', () => {
	it('says correct when the typed count equals the expected count', () => {
		expect(countSubmitLabel('7', 7)).toBe('correct')
		expect(countSubmitLabel('0', 0)).toBe('correct')
		expect(countSubmitLabel('10.5', 10.5)).toBe('correct')
	})

	it('says save when the count differs or is not a valid count', () => {
		expect(countSubmitLabel('8', 7)).toBe('save')
		expect(countSubmitLabel('', 0)).toBe('save')
	})
})

describe('sumSellTotalsInPrimary', () => {
	const options: DisplayCurrencyOption[] = [
		{ currencyId: 'usd', label: 'USD', name: 'Dollar', exchangeRate: 1 },
		{ currencyId: 'syp', label: 'SYP', name: 'Lira', exchangeRate: 100 },
	]

	it('converts each product currency to primary before adding', () => {
		const sellTotals = [
			{ currencyId: 'USD', amount: 10 },
			{ currencyId: 'SYP', amount: 500 },
		]

		expect(sumSellTotalsInPrimary(sellTotals, options)).toBe(15)
	})

	it('returns zero when nothing is priced', () => {
		expect(sumSellTotalsInPrimary([], options)).toBe(0)
	})
})
