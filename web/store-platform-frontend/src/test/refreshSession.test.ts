import type { BaseQueryApi } from '@reduxjs/toolkit/query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../offline/localHandlers', () => ({
	handleOfflineQuery: vi.fn(),
	isOfflineCapableEndpoint: () => false,
}))
vi.mock('../offline/localStore', () => ({
	isOfflineCapableForTenant: async () => false,
}))

import { baseQueryWithOffline } from '../api/storePlatformApi'
import { refreshSession } from '../api/refreshSession'
import { markOnline } from '../offline/connectivity'
import { logout, setAccessToken } from '../store/user/reducer'

const REFRESH_LOCK_NAME = 'store-platform-session-refresh'

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	})

/**
 * Like the server: API calls pass only with the token the refresh hands out,
 * and each refresh takes a moment, so overlapping refreshes can be counted.
 */
const stubServer = () => {
	let refreshCalls = 0
	let refreshesRunning = 0
	let maxRefreshesRunning = 0

	vi.stubGlobal(
		'fetch',
		vi.fn(async (input: RequestInfo | URL) => {
			const request = input instanceof Request ? input : null
			const url = request ? request.url : String(input)

			if (url.endsWith('/refresh')) {
				refreshCalls += 1
				refreshesRunning += 1
				maxRefreshesRunning = Math.max(maxRefreshesRunning, refreshesRunning)
				await new Promise(resolve => setTimeout(resolve, 10))
				refreshesRunning -= 1

				return json({ accessToken: 'new-token' })
			}

			return request?.headers.get('Authorization') === 'Bearer new-token'
				? json([])
				: json({ message: 'expired' }, 401)
		}),
	)

	return {
		refreshCalls: () => refreshCalls,
		maxRefreshesRunning: () => maxRefreshesRunning,
	}
}

/** Runs callbacks one after another, like the browser's Web Lock for one name. */
const stubWebLock = () => {
	let queue: Promise<unknown> = Promise.resolve()
	const request = vi.fn((_name: string, callback: () => Promise<unknown>) => {
		const run = queue.then(callback)
		queue = run.catch(() => undefined)

		return run
	})

	Object.defineProperty(navigator, 'locks', {
		value: { request },
		configurable: true,
	})

	return request
}

/** A store whose token changes when the app dispatches `setAccessToken`. */
const createApi = () => {
	let accessToken = 'old-token'

	return {
		signal: new AbortController().signal,
		abort: vi.fn(),
		dispatch: vi.fn((action: unknown) => {
			if (setAccessToken.match(action)) accessToken = action.payload
		}),
		getState: () => ({
			user: { accessToken, user: { tenantId: 't1', userId: 'u1' } },
		}),
		extra: undefined,
		endpoint: 'test',
		type: 'query',
	} as unknown as BaseQueryApi
}

describe('session refresh', () => {
	beforeEach(() => markOnline())
	afterEach(() => {
		vi.unstubAllGlobals()
		Reflect.deleteProperty(navigator, 'locks')
	})

	it('sends one refresh when several requests find the token expired, retries with the new token and logs nobody out', async () => {
		const server = stubServer()
		const api = createApi()

		const results = await Promise.all(
			['customers', 'suppliers', 'selling-invoices'].map(url =>
				baseQueryWithOffline(url, api, {}),
			),
		)

		expect(server.refreshCalls()).toBe(1)
		expect(results.every(result => !result.error)).toBe(true)
		expect(api.dispatch).not.toHaveBeenCalledWith(logout())
	})

	it('shares one call between parallel callers and starts a new one after it ends', async () => {
		const server = stubServer()

		const [first, second] = await Promise.all([
			refreshSession(),
			refreshSession(),
		])
		await refreshSession()

		expect(first).toEqual({ accessToken: 'new-token' })
		expect(second).toBe(first)
		expect(server.refreshCalls()).toBe(2)
	})

	it('refreshes under the shared Web Lock, so two tabs never refresh at the same time', async () => {
		const server = stubServer()
		const lockRequest = stubWebLock()
		vi.resetModules()
		const firstTab = await import('../api/refreshSession')
		vi.resetModules()
		const secondTab = await import('../api/refreshSession')

		const sessions = await Promise.all([
			firstTab.refreshSession(),
			secondTab.refreshSession(),
		])

		expect(lockRequest).toHaveBeenCalledWith(
			REFRESH_LOCK_NAME,
			expect.any(Function),
		)
		expect(server.refreshCalls()).toBe(2)
		expect(server.maxRefreshesRunning()).toBe(1)
		expect(sessions).toEqual([
			{ accessToken: 'new-token' },
			{ accessToken: 'new-token' },
		])
	})

	it('answers null when the server refuses the refresh', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => json({ message: 'expired' }, 401)),
		)

		await expect(refreshSession()).resolves.toBeNull()
	})
})
