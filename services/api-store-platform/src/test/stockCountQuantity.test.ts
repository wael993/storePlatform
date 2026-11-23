import { describe, expect, it } from 'vitest'

import { parseCountedQuantity } from '../apis/stock-count/api.controller'

describe('parseCountedQuantity', () => {
	it('refuses a scanned barcode typed into the count', () => {
		expect(() => parseCountedQuantity(6251234567890)).toThrow('from 0 to')
		expect(() => parseCountedQuantity('6251234567890')).toThrow('from 0 to')
	})

	it('accepts a fractional count and refuses negative or non-numeric ones', () => {
		expect(parseCountedQuantity('10.5')).toBe(10.5)
		expect(parseCountedQuantity(0.25)).toBe(0.25)
		expect(() => parseCountedQuantity(-0.5)).toThrow('from 0 to')
		expect(() => parseCountedQuantity('abc')).toThrow('from 0 to')
		expect(() => parseCountedQuantity(Number.POSITIVE_INFINITY)).toThrow(
			'from 0 to',
		)
	})

	it('accepts a shop-sized count', () => {
		expect(parseCountedQuantity(999_999)).toBe(999_999)
		expect(parseCountedQuantity('0')).toBe(0)
	})
})
