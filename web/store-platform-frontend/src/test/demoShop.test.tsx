import { ChakraProvider } from '@chakra-ui/react'
import {
	act,
	cleanup,
	render,
	renderHook,
	screen,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
	DemoBadge,
	DemoBanner,
	DemoGuideModal,
	useDemoGuide,
} from '../components/DemoShop'

afterEach(() => {
	cleanup()
	localStorage.clear()
})

const renderWithChakra = (element: JSX.Element) =>
	render(<ChakraProvider>{element}</ChakraProvider>)

describe('demo shop UI', () => {
	it('tells the demo owner the data is a test and when the shop is deleted', () => {
		renderWithChakra(<DemoBanner endsOn="2026-12-08" />)

		expect(screen.getByText(/Test data\./)).toBeTruthy()
		expect(screen.getByText(/December 8, 2026/)).toBeTruthy()
	})

	it('opens the guide from the Demo badge', async () => {
		const onClick = vi.fn()

		renderWithChakra(<DemoBadge onClick={onClick} />)
		await userEvent.click(screen.getByRole('button', { name: 'Demo' }))

		expect(onClick).toHaveBeenCalledOnce()
	})

	it('names the shop type and shows the five steps', () => {
		renderWithChakra(
			<DemoGuideModal isOpen onClose={() => undefined} shopType="phones" />,
		)

		expect(
			screen.getByText(/set up as a Mobile phones and accessories/),
		).toBeTruthy()
		expect(screen.getAllByRole('listitem')).toHaveLength(5)
	})

	it('opens the guide on the first demo login only', () => {
		const first = renderHook(() => useDemoGuide('tenant-1', true))

		expect(first.result.current.isOpen).toBe(true)
		act(() => first.result.current.close())

		const second = renderHook(() => useDemoGuide('tenant-1', true))

		expect(second.result.current.isOpen).toBe(false)
	})

	it('never opens the guide for a paying shop', () => {
		const { result } = renderHook(() => useDemoGuide('tenant-2', false))

		expect(result.current.isOpen).toBe(false)
	})
})
