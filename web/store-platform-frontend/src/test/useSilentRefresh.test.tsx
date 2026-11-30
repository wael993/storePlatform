import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Provider } from 'react-redux'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useSilentRefresh } from '../shared/hooks/useSilentRefresh'
import { logout, setAccessToken, setCredentials } from '../store/user/reducer'
import { createTestStore } from './createTestStore'

const offline = vi.hoisted(() => ({
	initOfflineState: vi.fn().mockResolvedValue(undefined),
	maybeRefreshOfflineData: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../offline/syncService', async importOriginal => ({
	...(await importOriginal<typeof import('../offline/syncService')>()),
	...offline,
}))

vi.mock('../offline/offlineTenantAccess', async importOriginal => ({
	...(await importOriginal<typeof import('../offline/offlineTenantAccess')>()),
	loadTenantOfflineConfig: vi.fn().mockResolvedValue(undefined),
	onAuthLogout: vi.fn(),
}))

// Not a JWT: no expiry can be read, so the hook never refreshes on its own in these tests.
const login = (accessToken: string) =>
	setCredentials({ accessToken, tenantId: 't-1' } as unknown as LoginAPI)

const renderWithStore = () => {
	const store = createTestStore()
	const wrapper = ({ children }: { children: ReactNode }) => (
		<Provider store={store}>{children}</Provider>
	)

	act(() => {
		store.dispatch(login('token-1'))
	})
	renderHook(() => useSilentRefresh(), { wrapper })

	return store
}

beforeEach(() => {
	offline.initOfflineState.mockClear()
	offline.maybeRefreshOfflineData.mockClear()
})

describe('useSilentRefresh', () => {
	it('downloads offline data once per login, not again on each token refresh', async () => {
		const store = renderWithStore()

		await waitFor(() =>
			expect(offline.maybeRefreshOfflineData).toHaveBeenCalledTimes(1),
		)

		act(() => {
			store.dispatch(setAccessToken('token-2'))
		})
		await waitFor(() =>
			expect(offline.initOfflineState).toHaveBeenCalledTimes(2),
		)

		expect(offline.maybeRefreshOfflineData).toHaveBeenCalledTimes(1)
	})

	it('downloads again after logging out and back in', async () => {
		const store = renderWithStore()

		await waitFor(() =>
			expect(offline.maybeRefreshOfflineData).toHaveBeenCalledTimes(1),
		)

		act(() => {
			store.dispatch(logout())
		})
		act(() => {
			store.dispatch(login('token-3'))
		})

		await waitFor(() =>
			expect(offline.maybeRefreshOfflineData).toHaveBeenCalledTimes(2),
		)
	})
})
