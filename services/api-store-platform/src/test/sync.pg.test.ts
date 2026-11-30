import { randomUUID } from 'crypto'
import { eq } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'

import ProductController from '../apis/api.controller'
import { ALL_TENANTS, closeDb, getDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgDeleteMany, pgFindOne } from '../db/filterQuery'
import { recordSyncMutation } from '../db/repos/sync'
import { syncMutations } from '../db/schema'
import CurrencySettings from '../models/CurrencySettings'
import InvoiceSettings from '../models/InvoiceSettings'
import { SyncMutation } from '../models/SyncMutation'
import Tenant from '../models/Tenant'
import DocumentController from '../shared/documents/documentController'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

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

	it("sends today's currency and invoice settings with every pull", async () => {
		const tenantId = `t-${randomUUID()}`

		await insertDoc(Tenant, {
			tenantId,
			name: tenantId,
			domain: `${tenantId}.test`,
		})

		await insertDoc(CurrencySettings, {
			tenantId,
			primaryCurrency: { currencyId: 'usd', name: 'USD' },
			secondaryCurrencies: [],
		})

		await insertDoc(InvoiceSettings, { tenantId, displayName: 'Shop' })

		const controller = new ProductController(
			{} as never,
			new DocumentController(),
		)
		const context = {
			tenantId,
			role: 'owner',
			userId: 'u-1',
			see: Object.values(SEE),
		} as unknown as RequestContext

		try {
			// settings are rows without a change stamp the pull could filter on, so they come every time
			const changes = await controller.getSyncChanges(context, new Date())

			expect(changes.currencySettings).toMatchObject({
				primaryCurrency: { currencyId: 'usd' },
			})

			expect(changes.invoiceSettings).toMatchObject({ displayName: 'Shop' })
			expect(changes.warehouseScopeKey).toBe('all')
		} finally {
			await pgDeleteMany(Tenant, ALL_TENANTS, { tenantId })
		}
	})
})
