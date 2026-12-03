import { randomUUID } from 'crypto'
import bcrypt from 'bcrypt'
import { count, eq } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import SellingInvoiceController from '../apis/selling-invoice/api.controller'
import TenantController from '../apis/tenant/api.controller'
import { DEMO_FIXTURES } from '../apis/tenant/demoFixtures'
import { closeDb, getDb } from '../db'
import { pgFindOne } from '../db/filterQuery'
import { deleteTenantRows, TENANT_TABLES } from '../db/repos/tenants'
import { products, tenants } from '../db/schema'
import Tenant, { ITenant } from '../models/Tenant'
import User, { IUser } from '../models/User'
import {
	DEMO_SHOP_TYPE,
	DEMO_TRIAL_DAYS,
} from '../shared/constants/tenant.constants'
import { DEMO_ACCESSIBLE_PAGES } from '../shared/constants/tenantAccessiblePages'
import DocumentController from '../shared/documents/documentController'
import { ERROR_CODES } from '../shared/errorCodes'
import { businessDayAfter } from '../shared/subscription/lifecycle'
import {
	applySubscriptionRenewal,
	getSubscriptionConfig,
} from '../shared/subscription/persist'
import { businessDayKey } from '../shared/store-domain'
import { getSuperAdminTenantId, SUPER_ADMIN_ROLE } from '../shared/tenant'
import { CreateDemoTenantRequestBody, RequestContext } from '../shared/types'
import { buildDemoShopControllers } from './demoShopControllers'

// the real wipe, so one test can make only the cleanup after a failed seed fail
vi.mock('../db/repos/tenants', async importOriginal => {
	const actual = await importOriginal<typeof import('../db/repos/tenants')>()

	return { ...actual, deleteTenantRows: vi.fn(actual.deleteTenantRows) }
})

const enabled = Boolean(process.env.DATABASE_URL)
const DAY_MS = 86_400_000

const controller = new TenantController(new DocumentController())
const createdTenantIds: string[] = []

const superAdmin = {
	role: SUPER_ADMIN_ROLE,
	tenantId: getSuperAdminTenantId(),
	userId: 'demo-test-super-admin',
	allowedFields: [],
} as unknown as RequestContext

const ownerOf = (tenantId: string) =>
	({
		role: 'owner',
		tenantId,
		userId: `owner-${tenantId}`,
		allowedFields: [],
	}) as unknown as RequestContext

/** A tenant whose subscription ends in 7 days: inside the renewal warning window. */
const seedTenant = async ({ isDemo }: { isDemo: boolean }) => {
	const tenantId = `demo-test-${randomUUID()}`
	const now = new Date()

	createdTenantIds.push(tenantId)
	await getDb()
		.insert(tenants)
		.values({
			id: randomUUID(),
			tenantId,
			name: tenantId,
			domain: `${tenantId}.${isDemo ? 'demo' : 'test'}`,
			status: 'active',
			isDemo,
			shopType: isDemo ? 'clothing' : null,
			offlineEnabled: !isDemo,
			accessiblePages: ['DASHBOARD', 'PRODUCTS'],
			subscriptionStartDate: now,
			subscriptionRenewalDate: new Date(now.getTime() + 7 * DAY_MS),
			subscriptionStatus: 'active',
			subscriptionRenewalEnabled: true,
			subscriptionCreatedAt: now,
			subscriptionUpdatedAt: now,
		})

	return tenantId
}

const demoRefusal = {
	errorCode: ERROR_CODES.BUSINESS_LOGIC.DEMO_TENANT_NOT_ALLOWED,
}

describe.skipIf(!enabled)('demo tenant guards (Postgres)', () => {
	let demoTenantId: string
	let payingTenantId: string

	beforeAll(async () => {
		const superAdminTenantId = getSuperAdminTenantId()
		const existing = await getDb()
			.select()
			.from(tenants)
			.where(eq(tenants.tenantId, superAdminTenantId))

		if (!existing.length) {
			createdTenantIds.push(superAdminTenantId)
			await getDb()
				.insert(tenants)
				.values({
					id: randomUUID(),
					tenantId: superAdminTenantId,
					name: superAdminTenantId,
					domain: `${superAdminTenantId}.test`,
					status: 'active',
				})
		}

		demoTenantId = await seedTenant({ isDemo: true })
		payingTenantId = await seedTenant({ isDemo: false })
	})

	afterAll(async () => {
		for (const tenantId of createdTenantIds) {
			await deleteTenantRows(tenantId)
		}

		await closeDb()
	})

	it('reads isDemo and shopType back through the Tenant model', async () => {
		const demo = await pgFindOne<ITenant>(Tenant, demoTenantId)
		const paying = await pgFindOne<ITenant>(Tenant, payingTenantId)

		expect(demo).toMatchObject({ isDemo: true, shopType: 'clothing' })
		expect(paying?.isDemo).toBe(false)
	})

	it('refuses to turn offline on for a demo, but allows it for a paying tenant', async () => {
		await expect(
			controller.patchTenant(
				demoTenantId,
				{ offlineEnabled: true },
				superAdmin,
			),
		).rejects.toMatchObject(demoRefusal)

		await expect(
			controller.patchTenant(
				payingTenantId,
				{ offlineEnabled: true },
				superAdmin,
			),
		).resolves.toBeDefined()
	})

	it('refuses Invoice AI and Backup pages for a demo, but allows other pages', async () => {
		for (const page of ['INVOICE_AI', 'BACKUP']) {
			await expect(
				controller.patchTenant(
					demoTenantId,
					{ accessiblePages: ['DASHBOARD', page] },
					superAdmin,
				),
			).rejects.toMatchObject(demoRefusal)
		}

		await expect(
			controller.patchTenant(
				demoTenantId,
				{ accessiblePages: ['DASHBOARD', 'PRODUCTS', 'CUSTOMERS'] },
				superAdmin,
			),
		).resolves.toBeDefined()

		await expect(
			controller.patchTenant(
				payingTenantId,
				{ accessiblePages: ['DASHBOARD', 'BACKUP'] },
				superAdmin,
			),
		).resolves.toBeDefined()
	})

	it('refuses a renewal request from a demo owner and hides the renew action', async () => {
		await expect(
			controller.createOwnRenewalRequest(ownerOf(demoTenantId)),
		).rejects.toMatchObject(demoRefusal)

		const demo = await controller.getOwnSubscription(ownerOf(demoTenantId))
		const paying = await controller.getOwnSubscription(ownerOf(payingTenantId))

		expect(demo.subscription?.canRequestRenewal).toBe(false)
		expect(paying.subscription?.canRequestRenewal).toBe(true)
	})

	it('never moves the end date of a demo', async () => {
		const demo = await pgFindOne<ITenant>(Tenant, demoTenantId)

		await expect(
			applySubscriptionRenewal(demo as ITenant),
		).rejects.toMatchObject(demoRefusal)
	})

	it('refuses a paying tenant on a .demo domain', async () => {
		await expect(
			controller.addTenant(
				{
					tenantName: `Shop ${randomUUID()}`,
					tenantDomain: 'abu-ali.demo',
					ownerFirstName: 'Abu',
					ownerLastName: 'Ali Owner',
					ownerEmail: 'owner@abu-ali.demo',
					ownerPassword: 'secret123',
				},
				superAdmin,
			),
		).rejects.toMatchObject({
			errorCode: ERROR_CODES.BUSINESS_LOGIC.DEMO_DOMAIN_RESERVED,
		})
	})

	describe('create and delete', () => {
		const demoController = new TenantController(new DocumentController())
		const shopCode = () => `t${randomUUID().slice(0, 8)}`
		const validRequest = (
			overrides: Partial<CreateDemoTenantRequestBody> = {},
		) => ({
			name: 'Ahmad Shop',
			shopCode: shopCode(),
			password: 'secret123',
			shopType: DEMO_SHOP_TYPE.CLOTHING,
			...overrides,
		})
		const createDemo = async (
			overrides: Partial<CreateDemoTenantRequestBody> = {},
		) => {
			const created = await demoController.createDemoTenant(
				validRequest(overrides),
				superAdmin,
			)

			createdTenantIds.push(created.tenantId)

			return created
		}
		const invalidFormat = {
			errorCode: ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
		}

		beforeAll(() => {
			demoController.setDemoShopControllers(buildDemoShopControllers())
		})

		it('creates a filled demo that ends 7 days out, with a login the owner can use', async () => {
			const request = validRequest()
			const created = await demoController.createDemoTenant(request, superAdmin)

			createdTenantIds.push(created.tenantId)

			const { timeZone } = getSubscriptionConfig()
			const expectedEnd = businessDayAfter(
				new Date(),
				DEMO_TRIAL_DAYS,
				timeZone,
			)
			const tenant = await pgFindOne<ITenant>(Tenant, created.tenantId)
			const owner = await pgFindOne<IUser>(User, created.tenantId)
			const productCount = await getDb()
				.select({ rows: count() })
				.from(products)
				.where(eq(products.tenantId, created.tenantId))

			expect(created).toEqual({
				tenantId: created.tenantId,
				name: `Ahmad Shop (${request.shopCode})`,
				email: `owner@${request.shopCode}.demo`,
				shopType: DEMO_SHOP_TYPE.CLOTHING,
				endsOn: expectedEnd,
			})

			expect(tenant).toMatchObject({
				isDemo: true,
				shopType: DEMO_SHOP_TYPE.CLOTHING,
				domain: `${request.shopCode}.demo`,
				offlineEnabled: false,
				accessiblePages: DEMO_ACCESSIBLE_PAGES,
				productImport: { status: 'SKIPPED' },
			})

			expect(
				businessDayKey(
					tenant?.subscription?.renewalDate ?? new Date(0),
					timeZone,
				),
			).toBe(expectedEnd)

			expect(owner?.email).toBe(created.email)
			expect(
				await bcrypt.compare(request.password, owner?.password ?? ''),
			).toBe(true)

			expect(productCount[0].rows).toBe(
				DEMO_FIXTURES[DEMO_SHOP_TYPE.CLOTHING].products.length,
			)
		}, 60_000)

		it('stores the end date the superadmin typed', async () => {
			const endsOn = businessDayAfter(
				new Date(),
				12,
				getSubscriptionConfig().timeZone,
			)
			const created = await createDemo({ endsOn })

			expect(created.endsOn).toBe(endsOn)
		}, 60_000)

		it('refuses an end date of today, in the past, or not a date', async () => {
			const { timeZone } = getSubscriptionConfig()

			for (const endsOn of [
				businessDayAfter(new Date(), 0, timeZone),
				businessDayAfter(new Date(), -3, timeZone),
				'2026-02-31',
				'next week',
			]) {
				await expect(
					demoController.createDemoTenant(validRequest({ endsOn }), superAdmin),
				).rejects.toMatchObject(invalidFormat)
			}
		})

		it('refuses a bad shop code, an unknown shop type, and a weak password', async () => {
			await expect(
				demoController.createDemoTenant(
					validRequest({ shopCode: 'Abu Ali!' }),
					superAdmin,
				),
			).rejects.toMatchObject(invalidFormat)

			// owner@-abc.demo is not a valid email, so nobody could log in
			for (const shopCode of ['-abc', 'abc-', '---']) {
				await expect(
					demoController.createDemoTenant(
						validRequest({ shopCode }),
						superAdmin,
					),
				).rejects.toMatchObject(invalidFormat)
			}

			await expect(
				demoController.createDemoTenant(
					validRequest({ shopType: 'pharmacy' }),
					superAdmin,
				),
			).rejects.toMatchObject(invalidFormat)

			await expect(
				demoController.createDemoTenant(
					validRequest({ password: 'short' }),
					superAdmin,
				),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.VALIDATION.WEAK_PASSWORD,
			})
		})

		it('allows two demos with the same shop name and refuses a used shop code', async () => {
			const first = await createDemo({ name: 'Ahmad' })
			const code = first.email.split('@')[1].replace('.demo', '')

			await expect(createDemo({ name: 'Ahmad' })).resolves.toBeDefined()
			await expect(
				demoController.createDemoTenant(
					validRequest({ shopCode: code }),
					superAdmin,
				),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.BUSINESS_LOGIC.DEMO_SHOP_CODE_TAKEN,
			})
		}, 60_000)

		it('creates one demo when Create is sent twice at once', async () => {
			const request = validRequest()
			const results = await Promise.allSettled([
				demoController.createDemoTenant(request, superAdmin),
				demoController.createDemoTenant(request, superAdmin),
			])
			const created = results.filter(result => result.status === 'fulfilled')
			const sameDomain = await getDb()
				.select()
				.from(tenants)
				.where(eq(tenants.domain, `${request.shopCode}.demo`))

			for (const tenant of sameDomain) createdTenantIds.push(tenant.tenantId)

			expect(created).toHaveLength(1)
			expect(sameDomain).toHaveLength(1)
		}, 60_000)

		it('leaves no tenant behind when the sample data fails halfway', async () => {
			const realControllers = buildDemoShopControllers()
			let failedTenantId = ''
			const failingSales = {
				postInvoice: (_body: unknown, context: RequestContext) => {
					failedTenantId = context.tenantId ?? ''

					return Promise.reject(new Error('sale failed'))
				},
			} as unknown as SellingInvoiceController

			demoController.setDemoShopControllers({
				...realControllers,
				sellingInvoiceController: failingSales,
			})

			try {
				await expect(createDemo()).rejects.toThrow('sale failed')
			} finally {
				demoController.setDemoShopControllers(realControllers)
			}

			expect(failedTenantId).not.toBe('')

			for (const { table, tenantIdColumn } of TENANT_TABLES) {
				const [row] = await getDb()
					.select({ rows: count() })
					.from(table)
					.where(eq(tenantIdColumn, failedTenantId))

				expect(row.rows, getTableConfig(table).name).toBe(0)
			}
		}, 60_000)

		it('reports the sample-data error when removing the half-filled demo fails too', async () => {
			const realControllers = buildDemoShopControllers()
			let failedTenantId = ''
			const failingSales = {
				postInvoice: (_body: unknown, context: RequestContext) => {
					failedTenantId = context.tenantId ?? ''

					return Promise.reject(new Error('sale failed'))
				},
			} as unknown as SellingInvoiceController

			demoController.setDemoShopControllers({
				...realControllers,
				sellingInvoiceController: failingSales,
			})

			vi.mocked(deleteTenantRows).mockRejectedValueOnce(
				new Error('cleanup failed'),
			)

			try {
				await expect(createDemo()).rejects.toThrow('sale failed')
			} finally {
				demoController.setDemoShopControllers(realControllers)
				// the half-filled demo stays; remove it so other tests start clean
				await deleteTenantRows(failedTenantId)
			}
		}, 60_000)

		it('deletes a demo and refuses to delete a paying tenant from the demo page', async () => {
			const created = await createDemo()

			await demoController.deleteDemoTenant(created.tenantId, superAdmin)

			expect(await pgFindOne<ITenant>(Tenant, created.tenantId)).toBeNull()
			await expect(
				demoController.deleteDemoTenant(payingTenantId, superAdmin),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.BUSINESS_LOGIC.NOT_A_DEMO_TENANT,
			})

			expect(await pgFindOne<ITenant>(Tenant, payingTenantId)).not.toBeNull()
		}, 60_000)

		it('lists demos with login, end date and days left, ending soonest first, without paying tenants', async () => {
			const { timeZone } = getSubscriptionConfig()
			const later = await createDemo({
				endsOn: businessDayAfter(new Date(), 20, timeZone),
			})
			const sooner = await createDemo({
				endsOn: businessDayAfter(new Date(), 2, timeZone),
			})
			const rows = await demoController.listDemoTenants(superAdmin)
			const ids = rows.map(row => row.tenantId)

			expect(ids).not.toContain(payingTenantId)
			expect(ids.indexOf(sooner.tenantId)).toBeLessThan(
				ids.indexOf(later.tenantId),
			)

			expect(rows.find(row => row.tenantId === sooner.tenantId)).toEqual({
				tenantId: sooner.tenantId,
				name: sooner.name,
				email: sooner.email,
				shopType: DEMO_SHOP_TYPE.CLOTHING,
				endsOn: sooner.endsOn,
				remainingDays: 2,
			})

			await expect(
				demoController.listDemoTenants(ownerOf(demoTenantId)),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.AUTHORIZATION.FORBIDDEN,
			})
		}, 60_000)

		it('lets only the superadmin create or delete a demo', async () => {
			await expect(
				demoController.createDemoTenant(validRequest(), ownerOf(demoTenantId)),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.AUTHORIZATION.FORBIDDEN,
			})

			await expect(
				demoController.deleteDemoTenant(demoTenantId, ownerOf(demoTenantId)),
			).rejects.toMatchObject({
				errorCode: ERROR_CODES.AUTHORIZATION.FORBIDDEN,
			})
		})
	})
})
