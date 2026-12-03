import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { loadPartyNames } from '../apis/mappings/partyNames'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { Customer } from '../models/Customer'
import { Partner } from '../models/Partner'
import { Supplier } from '../models/Supplier'
import { SEE } from '../shared/seeCatalog'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const contextFor = (tenantId: string): RequestContext =>
	({
		tenantId,
		role: 'owner',
		userId: 'u-1',
		see: Object.values(SEE),
	}) as RequestContext

describe.skipIf(!enabled)('party names (Postgres)', () => {
	afterAll(closeDb)

	it('lists customer ids, names and codes only, without balances, for this tenant', async () => {
		const tenantId = `t-${randomUUID()}`
		const ramiId = randomUUID()

		await insertDoc(Customer, {
			tenantId,
			customerId: ramiId,
			internalCode: 'R1',
			name: 'Rami',
			openingBalances: [
				{
					currencyId: 'usd',
					currencyCode: 'USD',
					amount: 50,
					direction: 'owed_to_us',
				},
			],
			createdBy: actor,
		})

		await insertDoc(Customer, {
			tenantId: `t-${randomUUID()}`,
			customerId: randomUUID(),
			name: 'Other tenant',
			createdBy: actor,
		})

		const result = await loadPartyNames(contextFor(tenantId), 'customer')

		expect(result).toEqual({
			data: [{ customerId: ramiId, name: 'Rami', internalCode: 'R1' }],
			totalCount: 1,
		})
	})

	it('lists suppliers and partners by their own id field', async () => {
		const tenantId = `t-${randomUUID()}`

		await insertDoc(Supplier, {
			tenantId,
			supplierId: 'sami',
			name: 'Sami',
			createdBy: actor,
		})

		await insertDoc(Partner, {
			_id: randomUUID(),
			tenantId,
			partnerId: 'lina',
			name: 'Lina',
			createdBy: actor,
		})

		const context = contextFor(tenantId)

		expect((await loadPartyNames(context, 'supplier')).data).toEqual([
			{ supplierId: 'sami', name: 'Sami' },
		])

		expect((await loadPartyNames(context, 'partner')).data).toEqual([
			{ partnerId: 'lina', name: 'Lina' },
		])
	})
})
