import { describe, expect, it } from 'vitest'

import { demoSessionOf } from '../apis/tenant/demoShop'
import { createSubscriptionEndingOn } from '../shared/subscription/lifecycle'

const config = { periodDays: 365, warningDays: 30, timeZone: 'Asia/Amman' }
const now = new Date('2026-12-01T10:00:00Z')
const subscription = createSubscriptionEndingOn('2026-12-08', now, config)

describe('demo session on login and refresh', () => {
	it('tells a demo login its shop type and end date', () => {
		expect(
			demoSessionOf(
				{ isDemo: true, shopType: 'phones', subscription },
				config.timeZone,
			),
		).toEqual({ shopType: 'phones', endsOn: '2026-12-08' })
	})

	it('gives a paying tenant no demo session', () => {
		expect(
			demoSessionOf({ isDemo: false, subscription }, config.timeZone),
		).toBeNull()

		expect(demoSessionOf({ subscription }, config.timeZone)).toBeNull()
	})
})
