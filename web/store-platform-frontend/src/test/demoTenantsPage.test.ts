import { describe, expect, it } from 'vitest'

import { addDaysToDayKey, shopCodeFromName } from '../pages/DemoTenantsPage'

describe('demo tenants page helpers', () => {
	it('builds a shop code from a Latin shop name', () => {
		expect(shopCodeFromName('Abu Ali Shop')).toBe('abu-ali-shop')
		expect(shopCodeFromName('  Ahmad & Sons 2!  ')).toBe('ahmad-sons-2')
	})

	it('leaves the shop code empty for an Arabic name, so the superadmin types one', () => {
		expect(shopCodeFromName('محل أبو علي')).toBe('')
	})

	it('keeps a long shop code within 30 characters without a trailing dash', () => {
		const code = shopCodeFromName(
			'the very long name of a clothing shop in town',
		)

		expect(code.length).toBeLessThanOrEqual(30)
		expect(code.endsWith('-')).toBe(false)
	})

	it('adds days across a month end', () => {
		expect(addDaysToDayKey('2026-12-28', 7)).toBe('2027-01-04')
	})
})
