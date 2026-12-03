import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const renameRow = vi.fn(() => ({ unwrap: async () => undefined }))

vi.mock('../api/apiStore', async importOriginal => ({
	...(await importOriginal<typeof import('../api/apiStore')>()),
	useRenameClassificationMutation: () => [renameRow, { isLoading: false }],
	useUpdateClassificationDescriptionMutation: () => [
		vi.fn(),
		{ isLoading: false },
	],
	useDeleteClassificationMutation: () => [vi.fn(), { isLoading: false }],
}))

vi.mock('../shared/hooks/useSee', () => ({
	useSee: () => ({ canSee: () => true }),
}))

vi.mock('../shared/hooks/useBreakpoints', async () => {
	const { Breakpoints } = await import('../shared/globalEnums')
	return { useBreakpoints: () => Breakpoints.MOBILE }
})

vi.mock('../shared/hooks/useIsOnline', () => ({ useIsOnline: () => true }))

vi.mock('../components/classification/useRowCount', () => ({
	useRowCount: () => ({ canOpen: true, count: 3, isLoading: false }),
}))

import ClassificationListItemMobil from '../components/classification/list/ClassificationListItemMobil'
import { CATEGORY_KIND } from '../components/classification/classificationKinds'
import { RoutePaths } from '../shared/routes'

const renderOpenItem = () =>
	render(
		<ChakraProvider>
			<MemoryRouter initialEntries={[RoutePaths.CATEGORIES]}>
				<Routes>
					<Route
						path={RoutePaths.CATEGORIES}
						element={
							<ClassificationListItemMobil
								kind={CATEGORY_KIND}
								row={{ id: 'c1', name: 'Drinks' }}
								isLoading={false}
								onSelect={() => undefined}
								selectedIds={[]}
								isOpen
								onToggle={() => undefined}
							/>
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

describe('Classifications list on a phone', () => {
	it('renames from the open row without opening its products', async () => {
		renderOpenItem()
		// the header shows the name too; the second one is the editable field in the open row
		const nameInPanel = screen.getAllByText('Drinks')[1]

		const pencil = nameInPanel.parentElement?.querySelector('svg')
		if (!pencil) throw new Error('no rename pencil on the phone')
		await userEvent.click(pencil)

		expect(screen.queryByText('drinks products')).toBeNull()

		const input = screen.getByDisplayValue('Drinks')
		await userEvent.clear(input)
		await userEvent.type(input, 'Juices')
		await userEvent.click(
			screen.getByRole('button', { name: 'submit-Category Name-edit' }),
		)

		expect(renameRow).toHaveBeenCalledWith({
			resource: 'categories',
			id: 'c1',
			name: 'Juices',
		})
		expect(screen.queryByText('drinks products')).toBeNull()
	})
})
