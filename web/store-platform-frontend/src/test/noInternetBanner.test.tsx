import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import NoInternetBanner from '../components/NoInternetBanner'

const state = vi.hoisted(() => ({
	isNetworkOnline: false,
	workMode: 'online' as 'online' | 'offline',
}))

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('../offline/connectivity', () => ({
	getIsNetworkOnline: () => state.isNetworkOnline,
	subscribeNetworkOnline: () => () => undefined,
}))

vi.mock('../shared/hooks/useWorkMode', () => ({
	useWorkMode: () => ({ workMode: state.workMode }),
}))

const renderBanner = () =>
	render(
		<ChakraProvider>
			<NoInternetBanner />
		</ChakraProvider>,
	)

describe('NoInternetBanner', () => {
	afterEach(cleanup)

	it('warns when the network is lost while working online', () => {
		state.isNetworkOnline = false
		state.workMode = 'online'
		renderBanner()

		expect(screen.getByText('offline.noInternet')).toBeTruthy()
	})

	it('stays hidden in offline work mode, which has its own banner', () => {
		state.isNetworkOnline = false
		state.workMode = 'offline'
		renderBanner()

		expect(screen.queryByText('offline.noInternet')).toBeNull()
	})

	it('stays hidden while online', () => {
		state.isNetworkOnline = true
		state.workMode = 'online'
		renderBanner()

		expect(screen.queryByText('offline.noInternet')).toBeNull()
	})
})
