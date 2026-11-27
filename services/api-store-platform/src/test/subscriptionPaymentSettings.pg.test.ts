import { randomBytes } from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { closeDb } from '../db'
import {
	getPaymentSettings,
	savePaymentSettings,
} from '../shared/subscription/requests'

const enabled = Boolean(process.env.DATABASE_URL)

describe.skipIf(!enabled)('subscription payment settings (Postgres)', () => {
	let previous: Awaited<ReturnType<typeof getPaymentSettings>>

	beforeAll(async () => {
		previous = await getPaymentSettings()
	})

	afterAll(async () => {
		await savePaymentSettings(previous)
		await closeDb()
	})

	it('saves an uploaded QR image longer than 2000 characters', async () => {
		const qrUrl = `data:image/jpeg;base64,${randomBytes(300_000).toString('base64')}`

		const saved = await savePaymentSettings({
			contactName: 'وائل',
			contactEmail: 'owner@example.com',
			contactPhone: '1',
			methods: [{ id: 'm1', name: 'شام كاش', details: 'x', qrUrl }],
		})

		expect(saved.methods[0]?.qrUrl).toBe(qrUrl)
	})
})
