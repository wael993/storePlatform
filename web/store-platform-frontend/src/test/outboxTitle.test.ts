import { describe, expect, it } from 'vitest'

import { outboxEntryTitle } from '../offline/outboxTitle'

describe('outboxEntryTitle', () => {
	it('uses the invoice number when the payload also has a customer name', () => {
		expect(
			outboxEntryTitle({
				invoiceNumber: '12',
				customerName: 'Ahmad',
			}),
		).toBe('12')
	})

	it('uses a product or party name when there is no invoice number', () => {
		expect(outboxEntryTitle({ name: 'Rice' })).toBe('Rice')
		expect(outboxEntryTitle({ productName: 'Soap' })).toBe('Soap')
	})

	it('returns nothing when the payload has no title field', () => {
		expect(outboxEntryTitle(null)).toBe('')
		expect(outboxEntryTitle({ warehouseId: 'w1' })).toBe('')
		expect(outboxEntryTitle({ name: '  ' })).toBe('')
	})
})
