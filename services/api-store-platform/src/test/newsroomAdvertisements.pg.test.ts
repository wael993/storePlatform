import { randomUUID } from 'crypto'
import { eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import NewsroomController from '../apis/newsroom/api.controller'
import { closeDb, getDb } from '../db'
import {
	newsroomAdvertisements,
	newsroomUserStates,
	tenants,
} from '../db/schema'
import { ERROR_CODES } from '../shared/errorCodes'
import { getSuperAdminTenantId, SUPER_ADMIN_ROLE } from '../shared/tenant'
import { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)

const controller = new NewsroomController()
const createdTenantIds: string[] = []
const shopTenantId = `adv-${randomUUID()}`

const superAdmin = {
	role: SUPER_ADMIN_ROLE,
	tenantId: getSuperAdminTenantId(),
	userId: 'adv-super-admin',
	allowedFields: [],
} as unknown as RequestContext

const shopUser = (userId: string) =>
	({
		role: 'admin',
		tenantId: shopTenantId,
		userId,
		allowedFields: [],
	}) as unknown as RequestContext

const seedActiveTenant = async (tenantId: string) => {
	const db = getDb()
	const existing = await db
		.select()
		.from(tenants)
		.where(eq(tenants.tenantId, tenantId))

	if (existing.length > 0) return

	createdTenantIds.push(tenantId)
	await db.insert(tenants).values({
		id: randomUUID(),
		tenantId,
		name: tenantId,
		domain: `${tenantId}.test`,
		status: 'active',
	})
}

const createAndSend = async (title: string) => {
	const ad = await controller.createAdvertisement(
		{ title, body: 'نص الإعلان' },
		superAdmin,
	)

	await controller.sendAdvertisement(ad.advertisementId, superAdmin)

	return ad.advertisementId
}

const currentFor = async (userId: string) =>
	(await controller.getCurrentAdvertisement(shopUser(userId))).advertisement

describe.skipIf(!enabled)('newsroom advertisements (Postgres)', () => {
	beforeAll(async () => {
		// only this file writes advertisements; a crashed run must not leave one live
		await getDb().delete(newsroomAdvertisements)
		await seedActiveTenant(getSuperAdminTenantId())
		await seedActiveTenant(shopTenantId)
	})

	afterAll(async () => {
		const db = getDb()
		const ads = await db.select().from(newsroomAdvertisements)

		await db.delete(newsroomUserStates).where(
			inArray(
				newsroomUserStates.newsroomItemId,
				ads.map(ad => ad.advertisementId),
			),
		)

		await db.delete(newsroomAdvertisements)

		if (createdTenantIds.length > 0) {
			await db
				.delete(tenants)
				.where(inArray(tenants.tenantId, createdTenantIds))
		}

		await closeDb()
	})

	it('shows the live advertisement until the user confirms it, and again after show again', async () => {
		const id = await createAndSend('Eid offer')

		expect((await currentFor('u1'))?.advertisementId).toBe(id)

		await controller.confirmAdvertisementSeen(id, shopUser('u1'))
		await controller.confirmAdvertisementSeen(id, shopUser('u1'))

		expect(await currentFor('u1')).toBeNull()
		expect((await currentFor('u2'))?.advertisementId).toBe(id)

		const seenRows = await getDb()
			.select()
			.from(newsroomUserStates)
			.where(eq(newsroomUserStates.newsroomItemId, id))

		expect(seenRows).toHaveLength(1)

		await controller.updateAdvertisement(
			id,
			{ title: 'Eid offer (fixed)', body: 'نص الإعلان' },
			superAdmin,
		)

		expect(await currentFor('u1')).toBeNull()

		await controller.showAdvertisementAgain(id, superAdmin)

		expect((await currentFor('u1'))?.title).toBe('Eid offer (fixed)')

		await controller.stopAdvertisement(id, superAdmin)
	})

	it('refuses a second send while one is live, and allows it after stop', async () => {
		const first = await createAndSend('First')
		const second = await controller.createAdvertisement(
			{ title: 'Second', body: 'Zweite Anzeige' },
			superAdmin,
		)

		await expect(
			controller.sendAdvertisement(second.advertisementId, superAdmin),
		).rejects.toMatchObject({
			errorCode: ERROR_CODES.BUSINESS_LOGIC.ADVERTISEMENT_ALREADY_LIVE,
		})

		await controller.stopAdvertisement(first, superAdmin)

		expect(await currentFor('never-confirmed')).toBeNull()

		await controller.sendAdvertisement(second.advertisementId, superAdmin)

		expect((await currentFor('never-confirmed'))?.advertisementId).toBe(
			second.advertisementId,
		)

		await controller.stopAdvertisement(second.advertisementId, superAdmin)
	})

	it('refuses "I have seen" on a stopped advertisement', async () => {
		const id = await createAndSend('Stopped')

		await controller.stopAdvertisement(id, superAdmin)

		await expect(
			controller.confirmAdvertisementSeen(id, shopUser('u3')),
		).rejects.toMatchObject({
			errorCode: ERROR_CODES.BUSINESS_LOGIC.ADVERTISEMENT_NOT_LIVE,
		})
	})

	it('deleting a live advertisement removes the popup and its seen rows', async () => {
		const id = await createAndSend('To delete')

		await controller.confirmAdvertisementSeen(id, shopUser('u4'))
		await controller.deleteAdvertisement(id, superAdmin)

		expect(await currentFor('u5')).toBeNull()

		const seenRows = await getDb()
			.select()
			.from(newsroomUserStates)
			.where(eq(newsroomUserStates.newsroomItemId, id))

		expect(seenRows).toHaveLength(0)
	})

	it('lists advertisements without the image and returns it for one advertisement', async () => {
		const image = 'https://example.com/eid.png'
		const ad = await controller.createAdvertisement(
			{ title: 'With image', body: 'x', image },
			superAdmin,
		)
		const listed = (await controller.listAdvertisements(superAdmin)).data.find(
			row => row.advertisementId === ad.advertisementId,
		)

		expect(listed).toBeDefined()
		expect(listed).not.toHaveProperty('image')
		expect(
			(await controller.getAdvertisement(ad.advertisementId, superAdmin)).image,
		).toBe(image)
	})

	it('never shows the popup to the super admin', async () => {
		const id = await createAndSend('Not for admins')

		expect(
			(await controller.getCurrentAdvertisement(superAdmin)).advertisement,
		).toBeNull()

		await controller.stopAdvertisement(id, superAdmin)
	})
})
