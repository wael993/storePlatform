import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { pgFindOne } from '../db/filterQuery'
import { Customer } from '../models/Customer'
import { renameRecord } from '../shared/renameRecord'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const seedCustomer = (tenantId: string, customerId: string, name: string) =>
	insertDoc(Customer, { tenantId, customerId, name, createdBy: actor })

const contextFor = (tenantId: string) =>
	({ tenantId, role: 'owner', userId: 'u-1' }) as RequestContext

const renameCustomer = (tenantId: string, id: string, name: unknown) =>
	renameRecord({
		model: Customer,
		idField: 'customerId',
		id,
		name,
		requestContext: contextFor(tenantId),
	})

const nameOf = async (tenantId: string, customerId: string) =>
	(await pgFindOne<{ name: string }>(Customer, tenantId, { customerId }))?.name

describe.skipIf(!enabled)('renameRecord (Postgres)', () => {
	afterAll(closeDb)

	it('saves the trimmed new name', async () => {
		const tenantId = `t-${randomUUID()}`

		await seedCustomer(tenantId, 'c-1', 'Old')

		await renameCustomer(tenantId, 'c-1', '  New Name  ')

		expect(await nameOf(tenantId, 'c-1')).toBe('New Name')
	})

	it('refuses a name another record already uses, ignoring case', async () => {
		const tenantId = `t-${randomUUID()}`

		await seedCustomer(tenantId, 'c-1', 'Ali')
		await seedCustomer(tenantId, 'c-2', 'Omar')

		await expect(renameCustomer(tenantId, 'c-2', 'ALI')).rejects.toThrow(
			'Name already exists',
		)

		expect(await nameOf(tenantId, 'c-2')).toBe('Omar')
	})

	it('allows changing only the case of its own name', async () => {
		const tenantId = `t-${randomUUID()}`

		await seedCustomer(tenantId, 'c-1', 'ali')

		await renameCustomer(tenantId, 'c-1', 'Ali')

		expect(await nameOf(tenantId, 'c-1')).toBe('Ali')
	})

	it('ignores records of other tenants when checking duplicates', async () => {
		const tenantId = `t-${randomUUID()}`

		await seedCustomer(`t-${randomUUID()}`, 'other', 'Shared')
		await seedCustomer(tenantId, 'c-1', 'Mine')

		await renameCustomer(tenantId, 'c-1', 'Shared')

		expect(await nameOf(tenantId, 'c-1')).toBe('Shared')
	})

	it('refuses an empty name', async () => {
		const tenantId = `t-${randomUUID()}`

		await seedCustomer(tenantId, 'c-1', 'Keep')

		await expect(renameCustomer(tenantId, 'c-1', '   ')).rejects.toThrow(
			'Name is required',
		)

		expect(await nameOf(tenantId, 'c-1')).toBe('Keep')
	})

	it('refuses a record that does not exist', async () => {
		const tenantId = `t-${randomUUID()}`

		await expect(renameCustomer(tenantId, 'missing', 'X')).rejects.toThrow(
			'Record not found',
		)
	})
})
