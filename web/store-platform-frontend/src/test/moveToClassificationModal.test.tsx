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
	// classificationKinds also builds the expense kind; this modal never shows it
	useCreateExpenseMutation: () => [vi.fn(), { isLoading: false }],
	useGetExpensesQuery: () => ({ data: [], isLoading: false }),
	useCreateUnitMutation: () => [vi.fn(), { isLoading: false }],
	useGetUnitsQuery: () => ({
		data: [
			{ unitId: 'kg', name: 'Kg' },
			{ unitId: 'piece', name: 'Piece' },
		],
		isLoading: false,
	}),
	useCreateBrandMutation: () => [vi.fn(), { isLoading: false }],
	useGetBrandsQuery: () => ({
		data: [
			{ brandId: 'acme', name: 'Acme' },
			{ brandId: 'nova', name: 'Nova' },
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
import {
	BRAND_KIND,
	CATEGORY_KIND,
	UNIT_KIND,
} from '../components/classification/classificationKinds'

const products = [
	{ productId: 'tea', name: 'Tea' },
	{ productId: 'coffee', name: 'Coffee' },
] as Product[]

const renderModal = (
	onClose = vi.fn(),
	{ kind, currentId } = { kind: CATEGORY_KIND, currentId: 'drinks' },
) => {
	render(
		<ChakraProvider>
			<MoveToClassificationModal
				kind={kind}
				isOpen
				onClose={onClose}
				selectedProducts={products}
				currentId={currentId}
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

	it('on a brand page changes only the brand', async () => {
		bulkEdit.mockReturnValue({
			unwrap: () =>
				Promise.resolve({ updated: ['tea', 'coffee'], blocked: [] }),
		})
		renderModal(vi.fn(), { kind: BRAND_KIND, currentId: 'acme' })

		expect(screen.queryByRole('button', { name: 'Acme' })).toBeNull()
		await userEvent.click(screen.getByRole('button', { name: 'Nova' }))
		await userEvent.click(screen.getByRole('button', { name: 'Move' }))

		expect(bulkEdit).toHaveBeenCalledWith({
			productIds: ['tea', 'coffee'],
			brandId: 'nova',
		})
	})

	it('on a unit page changes only the unit and says quantities are not converted', async () => {
		bulkEdit.mockReturnValue({
			unwrap: () =>
				Promise.resolve({ updated: ['tea', 'coffee'], blocked: [] }),
		})
		renderModal(vi.fn(), { kind: UNIT_KIND, currentId: 'kg' })

		expect(screen.getByText(/are not converted/)).toBeTruthy()
		await userEvent.click(screen.getByRole('button', { name: 'Piece' }))
		await userEvent.click(screen.getByRole('button', { name: 'Move' }))

		expect(bulkEdit).toHaveBeenCalledWith({
			productIds: ['tea', 'coffee'],
			unitId: 'piece',
		})
	})
})
