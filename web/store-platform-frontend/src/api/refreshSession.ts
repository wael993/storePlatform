import { config } from '../config'

/** What `POST /refresh` answers (fields the web app uses). */
export interface RefreshedSession {
	accessToken: string
	tenantId?: string
	tenantName?: string
	accessiblePages?: string[]
	offlineEnabled?: boolean
	demo?: DemoSession | null
}

const REFRESH_LOCK_NAME = 'store-platform-session-refresh'

let refreshInFlight: Promise<RefreshedSession | null> | null = null

const postRefresh = async (): Promise<RefreshedSession | null> => {
	const response = await fetch(
		`${config.endpoints.storePlatformEndpoint}/refresh`,
		{ method: 'POST', credentials: 'include' },
	)

	if (!response.ok) return null

	const session = (await response.json()) as Partial<RefreshedSession>

	return session.accessToken ? (session as RefreshedSession) : null
}

/**
 * The server rotates the refresh cookie on every call, so two calls with the same
 * cookie end with one 401 and a logout. Every caller in this tab shares one call,
 * and the Web Lock queues other tabs until the cookie has rotated.
 *
 * Resolves `null` when the server refuses; rejects on a network failure.
 */
export const refreshSession = (): Promise<RefreshedSession | null> => {
	refreshInFlight ??= (
		'locks' in navigator
			? navigator.locks.request(REFRESH_LOCK_NAME, postRefresh)
			: postRefresh()
	).finally(() => {
		refreshInFlight = null
	})

	return refreshInFlight
}
