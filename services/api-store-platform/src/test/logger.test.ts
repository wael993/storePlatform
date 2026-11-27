import { describe, expect, it } from 'vitest'

import { formatLogLine } from '../shared/logger/logger'

const line = (fields: Record<string, unknown>) =>
	formatLogLine({
		level: 'warn',
		message: 'IP address changed during refresh',
		timestamp: '2026-11-26 10:00:00',
		...fields,
	})

describe('log line', () => {
	it('prints ids and ips passed as metadata', () => {
		expect(
			line({
				userId: 'u-1',
				tenantId: 't-1',
				previousIp: '1.1.1.1',
				newIp: '2.2.2.2',
			}),
		).toBe(
			'2026-11-26 10:00:00 WARN  IP address changed during refresh userId=u-1 tenantId=t-1 previousIp=1.1.1.1 newIp=2.2.2.2',
		)
	})

	it('keeps names, emails, user agents, objects and error details out of the log', () => {
		const printed = line({
			name: 'Rami Customer',
			email: 'rami@example.com',
			userAgent: 'Mozilla/5.0',
			stack: 'Error: boom\n    at x.ts:1',
			detail: 'Key (email)=(rami@example.com) already exists.',
			payload: { customerName: 'Rami' },
			service: 'api-marketing-platform',
		})

		expect(printed).toBe(
			'2026-11-26 10:00:00 WARN  IP address changed during refresh',
		)
	})

	it('keeps entity and error code in their usual place', () => {
		expect(
			line({ entity: 'API', errorCode: 'E1', productId: 'p-1', quantity: 2 }),
		).toBe(
			'2026-11-26 10:00:00 WARN  [API] (E1) IP address changed during refresh productId=p-1 quantity=2',
		)
	})
})
