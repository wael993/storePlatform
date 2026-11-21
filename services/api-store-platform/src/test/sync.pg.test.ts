import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import { closeDb, getDb } from '../db'
import { pgFindOne } from '../db/filterQuery'
import { recordSyncMutation } from '../db/repos/sync'
import { syncMutations } from '../db/schema'
import { SyncMutation } from '../models/SyncMutation'

const enabled = Boolean(process.env.DATABASE_URL)

/** What the controller's getProcessedSyncMutation does. */
const processed = (tenantId: string, clientMutationId: string) =>
	pgFindOne(SyncMutation, tenantId, { clientMutationId })

describe.skipIf(!enabled)('offline sync helpers (Postgres)', () => {
	afterAll(closeDb)

	it('records one mutation per client id and answers replays from it', async () => {
		const tenantId = `t-${randomUUID()}`
		const record = (result?: Record<string, unknown>, error?: string) =>
			recordSyncMutation(tenantId, {
				clientMutationId: 'm-1',
				entity: 'invoice',
				operation: 'create',
				result,
				error,
			})

		expect(await processed(tenantId, 'm-1')).toBeNull()

		// a failed attempt is replaced by the later success
		await record(undefined, 'timeout')
		await Promise.all([
			record({ invoiceId: 'inv-1' }),
			record({ invoiceId: 'inv-1' }),
		]) // duplicate retry

		// a parallel retry that lost the race (unique invoiceId) must not wipe the success
		await record(undefined, 'duplicate key')

		const rows = await getDb()
			.select()
			.from(syncMutations)
			.where(eq(syncMutations.tenantId, tenantId))

		expect(rows).toHaveLength(1)
		expect(rows[0].error).toBeNull()
		expect(await processed(tenantId, 'm-1')).toMatchObject({
			entity: 'invoice',
			result: { invoiceId: 'inv-1' },
		})

		// other tenants never see it
		expect(await processed(`t-${randomUUID()}`, 'm-1')).toBeNull()
	})
})
