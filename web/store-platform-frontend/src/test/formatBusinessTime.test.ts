import { describe, expect, it } from 'vitest'

import { config } from '../config'
import { formatBusinessTime } from '../shared/dateUtils'

describe('formatBusinessTime', () => {
	it('shows the store hour, not the device hour', () => {
		expect(config.businessTimeZone).toBe('Asia/Amman')
		// 01:30 on 1 December in Amman (UTC+3) is 22:30 UTC the day before
		expect(formatBusinessTime('2026-11-30T22:30:00.000Z')).toBe('01:30 AM')
		expect(formatBusinessTime(new Date('2026-12-01T12:05:00.000Z'))).toBe(
			'03:05 PM',
		)
	})

	it('shows a placeholder for a missing or unreadable time', () => {
		expect(formatBusinessTime(undefined)).toBe('--:--')
		expect(formatBusinessTime('not a date')).toBe('--:--')
	})
})
