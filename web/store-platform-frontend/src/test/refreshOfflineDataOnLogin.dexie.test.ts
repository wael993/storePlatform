import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../store/store', () => ({
	default: { getState: () => ({ user: { accessToken: 'token' } }) },
}))

import {
	getSyncMeta,
	offlineDb,
	setSyncMeta,
	SYNC_META_KEYS,
} from '../offline/db'
import { setTenantOfflineConfig } from '../offline/offlineTenantAccess'
import { maybeRefreshOfflineData } from '../offline/syncService'

const requestedPaths = (fetchMock: ReturnType<typeof vi.fn>) =>
	fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname)

beforeEach(async () => {
	await offlineDb.syncMeta.clear()
	await offlineDb.outbox.clear()
	await setTenantOfflineConfig('t1', true)
	await setSyncMeta(SYNC_META_KEYS.isOfflineCapable, 'true')
})

afterEach(() => vi.unstubAllGlobals())

describe('offline data refresh on login', () => {
	it('pulls only the changes, with todays settings, when the device already has a copy', async () => {
		await setSyncMeta(SYNC_META_KEYS.lastSyncedAt, '2026-11-29T10:00:00.000Z')

		const fetchMock = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						serverTime: '2026-11-30T10:00:00.000Z',
						currencySettings: { primaryCurrency: { currencyId: 'usd' } },
					}),
					{ status: 200 },
				),
		)

		vi.stubGlobal('fetch', fetchMock)
		await maybeRefreshOfflineData('t1')

		expect(requestedPaths(fetchMock)).toEqual(['/api/data/sync/changes'])
		expect(await getSyncMeta(SYNC_META_KEYS.lastSyncedAt)).toBe(
			'2026-11-30T10:00:00.000Z',
		)
		expect(
			JSON.parse(String(await getSyncMeta(SYNC_META_KEYS.currencySettings))),
		).toEqual({ primaryCurrency: { currencyId: 'usd' } })
	})

	it('keeps a local rate change that is not pushed yet instead of the server copy', async () => {
		await setSyncMeta(SYNC_META_KEYS.lastSyncedAt, '2026-11-29T10:00:00.000Z')
		await setSyncMeta(
			SYNC_META_KEYS.currencySettings,
			JSON.stringify({ secondaryCurrencies: [{ exchangeRate: 11000 }] }),
		)
		await offlineDb.outbox.add({
			id: 'o1',
			entity: 'currencySettings',
			operation: 'update',
			url: 'currency-settings',
			method: 'PATCH',
			payload: {},
			clientMutationId: 'm1',
			createdAt: '2026-11-29T11:00:00.000Z',
			retryCount: 0,
			status: 'pending',
		} as never)

		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(
						JSON.stringify({
							serverTime: '2026-11-30T10:00:00.000Z',
							currencySettings: {
								secondaryCurrencies: [{ exchangeRate: 10000 }],
							},
						}),
						{ status: 200 },
					),
			),
		)
		await maybeRefreshOfflineData('t1')

		expect(
			JSON.parse(String(await getSyncMeta(SYNC_META_KEYS.currencySettings))),
		).toEqual({ secondaryCurrencies: [{ exchangeRate: 11000 }] })
	})

	it('downloads everything when the copy has never been synced', async () => {
		const fetchMock = vi.fn(
			async () => new Response(JSON.stringify({}), { status: 500 }),
		)

		vi.stubGlobal('fetch', fetchMock)
		await expect(maybeRefreshOfflineData('t1')).rejects.toThrow()

		expect(requestedPaths(fetchMock)[0]).toBe('/api/data/sync/bootstrap')
	})

	describe('when an admin changed the user warehouses', () => {
		// changes answer with the new scope; a full download fails here, so the test only sees it was asked for
		const serverWithScope = (warehouseScopeKey: string) =>
			vi.fn(async (url: string) =>
				String(url).includes('sync/changes')
					? new Response(
							JSON.stringify({
								serverTime: '2026-11-30T10:00:00.000Z',
								warehouseScopeKey,
							}),
							{ status: 200 },
						)
					: new Response(JSON.stringify({}), { status: 500 }),
			)

		beforeEach(async () => {
			await setSyncMeta(SYNC_META_KEYS.lastSyncedAt, '2026-11-29T10:00:00.000Z')
			await setSyncMeta(SYNC_META_KEYS.warehouseScopeKey, 'wh-1')
		})

		it('keeps pulling changes while the warehouses stay the same', async () => {
			const fetchMock = serverWithScope('wh-1')

			vi.stubGlobal('fetch', fetchMock)
			await maybeRefreshOfflineData('t1')

			expect(requestedPaths(fetchMock)).toEqual(['/api/data/sync/changes'])
		})

		it('downloads everything again, so a removed warehouse leaves the device', async () => {
			const fetchMock = serverWithScope('wh-2')

			vi.stubGlobal('fetch', fetchMock)
			await expect(maybeRefreshOfflineData('t1')).rejects.toThrow()

			expect(requestedPaths(fetchMock)).toEqual([
				'/api/data/sync/changes',
				'/api/data/sync/bootstrap',
			])
		})

		it('remembers an empty warehouse list, so the next login does not download again', async () => {
			const fetchMock = vi.fn(async (url: string) => {
				const path = String(url)

				if (path.includes('sync/changes')) {
					return new Response(
						JSON.stringify({
							serverTime: '2026-11-30T10:00:00.000Z',
							warehouseScopeKey: '',
						}),
						{ status: 200 },
					)
				}

				if (path.includes('sync/bootstrap')) {
					return new Response(
						JSON.stringify({
							serverTime: '2026-11-30T10:00:00.000Z',
							warehouseScopeKey: '',
						}),
						{ status: 200 },
					)
				}

				if (path.includes('products/catalog')) {
					return new Response(JSON.stringify({ products: [] }), { status: 200 })
				}

				return new Response(JSON.stringify({}), { status: 200 })
			})

			vi.stubGlobal('fetch', fetchMock)
			await maybeRefreshOfflineData('t1')

			expect(await getSyncMeta(SYNC_META_KEYS.warehouseScopeKey)).toBe('')
			expect(requestedPaths(fetchMock)).toEqual([
				'/api/data/sync/changes',
				'/api/data/sync/bootstrap',
				'/api/data/products/catalog',
				'/api/data/cash-accounts/balances',
			])

			fetchMock.mockClear()
			await maybeRefreshOfflineData('t1')

			expect(requestedPaths(fetchMock)).toEqual(['/api/data/sync/changes'])
		})

		it('waits with the full download until unsent changes are pushed', async () => {
			await offlineDb.outbox.add({
				id: 'o1',
				entity: 'dailyAction',
				operation: 'create',
				url: 'daily-actions',
				method: 'POST',
				payload: {},
				clientMutationId: 'm1',
				createdAt: '2026-11-29T11:00:00.000Z',
				retryCount: 0,
				status: 'pending',
			} as never)

			const fetchMock = serverWithScope('wh-2')

			vi.stubGlobal('fetch', fetchMock)
			await maybeRefreshOfflineData('t1')

			expect(requestedPaths(fetchMock)).toEqual(['/api/data/sync/changes'])
			// the changes still applied, and the old scope stays so the next pull asks again
			expect(await getSyncMeta(SYNC_META_KEYS.lastSyncedAt)).toBe(
				'2026-11-30T10:00:00.000Z',
			)
			expect(await getSyncMeta(SYNC_META_KEYS.warehouseScopeKey)).toBe('wh-1')
		})
	})
})
