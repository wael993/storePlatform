import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

const bulkEdit = vi.fn()
const showToast = vi.fn()

vi.mock('../api/apiStore', () => ({
	useBulkEditProductsMutation: () => [bulkEdit, { isLoading: false }],
	useCreateCategoryMutation: () => [vi.fn(), { isLoading: false }],
	useGetCategoriesQuery: () => ({
		data: [
			{ categoryId: 'drinks', name: 'Drinks' },
			{ categoryId: 'snacks', name: 'Snacks' },
		],
		isLoading: false,
	}),
}))

vi.mock('../components/common/CustomToast', () => ({
	default: () => showToast,
}))

// the real picker is a searchable popover; a button per option is enough to pick one
vi.mock('../components/DropdownLabel', () => ({
	default: ({
		options,
		onSelect,
	}: {
		options: Array<{ value: string; label: string }>
		onSelect: (values: string[]) => void
	}) => (
		<div>
			{options.map(option => (
				<button key={option.value} onClick={() => onSelect([option.value])}>
					{option.label}
				</button>
			))}
		</div>
	),
}))

import MoveToClassificationModal from '../components/classification/MoveToClassificationModal'
import { CATEGORY_KIND } from '../components/classification/classificationKinds'

const products = [
	{ productId: 'tea', name: 'Tea' },
	{ productId: 'coffee', name: 'Coffee' },
] as Product[]

const renderModal = (onClose = vi.fn()) => {
	render(
		<ChakraProvider>
			<MoveToClassificationModal
				kind={CATEGORY_KIND}
				isOpen
				onClose={onClose}
				selectedProducts={products}
				currentId="drinks"
			/>
		</ChakraProvider>,
	)
	return onClose
}

afterEach(() => {
	cleanup()
	vi.clearAllMocks()
})

describe('move to category', () => {
	it('does not offer the category the products are already in', () => {
		renderModal()

		expect(screen.queryByRole('button', { name: 'Drinks' })).toBeNull()
		expect(screen.getByRole('button', { name: 'Snacks' })).toBeTruthy()
	})

	it('changes only the category of the selected products', async () => {
		bulkEdit.mockReturnValue({
			unwrap: () =>
				Promise.resolve({ updated: ['tea', 'coffee'], blocked: [] }),
		})
		const onClose = renderModal()

		await userEvent.click(screen.getByRole('button', { name: 'Snacks' }))
		await userEvent.click(screen.getByRole('button', { name: 'Move' }))

		expect(bulkEdit).toHaveBeenCalledWith({
			productIds: ['tea', 'coffee'],
			categoryId: 'snacks',
		})
		await waitFor(() => expect(onClose).toHaveBeenCalled())
	})

	it('names the products that were not moved and why', async () => {
		bulkEdit.mockReturnValue({
			unwrap: () =>
				Promise.resolve({
					updated: ['tea'],
					blocked: [{ productId: 'coffee', reason: 'Product not found' }],
				}),
		})
		renderModal()

		await userEvent.click(screen.getByRole('button', { name: 'Snacks' }))
		await userEvent.click(screen.getByRole('button', { name: 'Move' }))

		await waitFor(() =>
			expect(showToast).toHaveBeenCalledWith({
				status: 'warning',
				description: '1 products moved. Not moved: Coffee: Product not found',
			}),
		)
	})
})
