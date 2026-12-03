import { ChakraProvider, Portal, Table, Tbody, Td } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const canOpenProducts = vi.fn(() => true)

vi.mock('../components/classification/useCanOpenProducts', () => ({
	useCanOpenProducts: () => canOpenProducts(),
}))

// the real cell pulls in the store; the row's click rule is what is tested here
vi.mock('../components/classification/list/ClassificationListItem', () => ({
	default: () => (
		<Td>
			Drinks
			<Portal>
				<button type="button">confirm delete</button>
			</Portal>
		</Td>
	),
}))

import ClassificationListRow from '../components/classification/list/ClassificationListRow'
import { CATEGORY_KIND } from '../components/classification/classificationKinds'
import { RoutePaths } from '../shared/routes'

const renderRow = ({ isLoading = false } = {}) =>
	render(
		<ChakraProvider>
			<MemoryRouter initialEntries={[RoutePaths.CATEGORIES]}>
				<Routes>
					<Route
						path={RoutePaths.CATEGORIES}
						element={
							<Table>
								<Tbody>
									<ClassificationListRow
										kind={CATEGORY_KIND}
										row={{ id: 'c1', name: 'Drinks' }}
										onSelect={() => undefined}
										tableRowProps={{}}
										isSelected={false}
										isLoading={isLoading}
									/>
								</Tbody>
							</Table>
						}
					/>
					<Route
						path={CATEGORY_KIND.routeById('c1')}
						element={<p>drinks products</p>}
					/>
				</Routes>
			</MemoryRouter>
		</ChakraProvider>,
	)

afterEach(cleanup)

describe('Classifications list row', () => {
	it('opens the entry when the row is clicked', async () => {
		renderRow()

		await userEvent.click(screen.getByText('Drinks'))

		expect(screen.getByText('drinks products')).toBeTruthy()
	})

	it('stays on the list when a click lands in a dialog opened from the row', async () => {
		renderRow()

		await userEvent.click(screen.getByText('confirm delete'))

		expect(screen.queryByText('drinks products')).toBeNull()
	})

	it('stays on the list when the user cannot open products', async () => {
		canOpenProducts.mockReturnValue(false)
		renderRow()

		await userEvent.click(screen.getByText('Drinks'))

		expect(screen.queryByText('drinks products')).toBeNull()
		canOpenProducts.mockReturnValue(true)
	})
})
