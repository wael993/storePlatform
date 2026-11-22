import { describe, expect, it } from 'vitest'

import { parseCountedQuantity } from '../apis/stock-count/api.controller'

describe('parseCountedQuantity', () => {
	it('refuses a scanned barcode typed into the count', () => {
		expect(() => parseCountedQuantity(6251234567890)).toThrow('whole number')
		expect(() => parseCountedQuantity('6251234567890')).toThrow('whole number')
	})

	it('accepts a shop-sized count', () => {
		expect(parseCountedQuantity(999_999)).toBe(999_999)
		expect(parseCountedQuantity('0')).toBe(0)
	})
})
