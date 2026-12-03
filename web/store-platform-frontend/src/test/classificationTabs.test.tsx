import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const canOpenProducts = vi.fn(() => true)

const canOpenEntries = vi.fn(() => true)

vi.mock('../components/classification/useCanOpenProducts', () => ({
	useCanOpenProducts: () => canOpenProducts(),
}))

vi.mock('../components/classification/useCanOpenEntries', () => ({
	useCanOpenEntries: () => canOpenEntries(),
}))

import ClassificationTabs from '../components/classification/ClassificationTabs'
import { CATEGORY_KIND } from '../components/classification/classificationKinds'
import { RoutePaths } from '../shared/routes'

const renderTabs = () =>
	render(
		<ChakraProvider>
			<MemoryRouter initialEntries={[RoutePaths.CATEGORIES]}>
				<Routes>
					<Route
						path={RoutePaths.CATEGORIES}
						element={<ClassificationTabs current={CATEGORY_KIND} />}
					/>
					<Route path={RoutePaths.BRANDS} element={<p>brands page</p>} />
					<Route path={RoutePaths.UNITS} element={<p>units page</p>} />
					<Route
						path={RoutePaths.EXPENSE_TYPES}
						element={<p>expense types page</p>}
					/>
				</Routes>
			</MemoryRouter>
		</ChakraProvider>,
	)

afterEach(cleanup)

describe('Classifications tabs', () => {
	it('opens the Brands tab on its own route', async () => {
		renderTabs()

		await userEvent.click(screen.getByRole('tab', { name: 'Brands' }))

		expect(screen.getByText('brands page')).toBeTruthy()
	})

	it('opens the Units tab on its own route', async () => {
		renderTabs()

		await userEvent.click(screen.getByRole('tab', { name: 'Units' }))

		expect(screen.getByText('units page')).toBeTruthy()
	})

	it('opens the Expense types tab on its own route', async () => {
		renderTabs()

		await userEvent.click(screen.getByRole('tab', { name: 'Expense types' }))

		expect(screen.getByText('expense types page')).toBeTruthy()
	})

	it('shows Expense types with the entries right alone, and Brands and Units only with the products right', () => {
		canOpenProducts.mockReturnValueOnce(false)
		renderTabs()

		expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
			'Categories',
			'Expense types',
		])
	})

	it('shows no tab bar when the user can open neither products nor entries', () => {
		canOpenProducts.mockReturnValueOnce(false)
		canOpenEntries.mockReturnValueOnce(false)
		renderTabs()

		expect(screen.queryByRole('tab')).toBeNull()
	})
})
