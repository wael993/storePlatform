import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProductMovementRow, ProductMovementsPage } from '../api/apiStore'
import ProductMovementsTable from '../components/product/ProductMovementsTable'

const state = vi.hoisted(() => ({
	isOnline: true,
	data: undefined as ProductMovementsPage | undefined,
	canEdit: true,
	dispatch: vi.fn(),
}))

vi.mock('../shared/hooks/useSee', () => ({
	useSee: () => ({ canSee: () => state.canEdit }),
}))

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('../shared/hooks/useIsOnline', () => ({
	useIsOnline: () => state.isOnline,
}))

vi.mock('../shared/hooks/useWarehouseScope', () => ({
	useWarehouseScope: () => ({ selectedWarehouseIds: ['wh-1'] }),
}))

vi.mock('../api/apiStore', () => ({
	useGetCurrencySettingsQuery: () => ({
		data: {
			primaryCurrency: {
				currencyId: 'syp',
				name: 'Syrian pound',
				internalCode: 'SYP',
			},
			secondaryCurrencies: [],
		},
	}),
	useGetProductMovementsQuery: () => ({
		data: state.data,
		isFetching: false,
		isError: false,
	}),
	storeApi: {
		util: {
			invalidateTags: (tags: string[]) => ({ type: 'invalidate', tags }),
		},
	},
}))

vi.mock('react-redux', () => ({
	useDispatch: () => state.dispatch,
}))

vi.mock('../components/SellingInvoice/InvoiceDetailModal', () => ({
	default: (props: {
		isOpen: boolean
		invoiceId?: string | null
		mode: string
	}) =>
		props.isOpen ? (
			<div>{`selling ${props.invoiceId} ${props.mode}`}</div>
		) : null,
}))

vi.mock('../components/BuyingInvoice/BuyingInvoiceDetailModal', () => ({
	default: (props: {
		isOpen: boolean
		buyingInvoiceId?: string | null
		mode: string
		onRequestEdit?: () => void
		onClose: () => void
	}) =>
		props.isOpen ? (
			<div>
				{`buying ${props.buyingInvoiceId} ${props.mode}`}
				{props.onRequestEdit ? (
					<button onClick={props.onRequestEdit}>edit</button>
				) : null}
				<button onClick={props.onClose}>close</button>
			</div>
		) : null,
}))

vi.mock('../components/product/WarehouseTransferDetailModal', () => ({
	default: (props: { isOpen: boolean; referenceId: string | null }) =>
		props.isOpen ? <div>{`transfer ${props.referenceId}`}</div> : null,
}))

const row = (overrides: Partial<ProductMovementRow>): ProductMovementRow => ({
	stockMovingId: 'm-1',
	movedAt: '2026-11-20T10:00:00Z',
	movementKind: 'selling',
	quantity: -2,
	stockAfter: 8,
	stockValueAfter: 16,
	unitPrice: 10000,
	invoiceNumber: 'SI-7',
	partyName: 'Rami',
	paymentType: 'cash',
	createdByName: 'Lina',
	warehouseName: 'Main',
	invoiceCurrencyId: 'usd',
	currencyAmounts: [
		{
			currencyId: 'usd',
			name: 'Dollar',
			internalCode: 'USD',
			exchangeRate: 0.0001,
			isPrimary: false,
			amount: 2,
			paidAmount: 2,
			remainingAmount: 0,
			subtotal: 2,
			tax: 0,
			discount: 0,
		},
	],
	lastUpdatedAt: '2026-11-21T08:00:00Z',
	...overrides,
})

const renderTable = () =>
	render(
		<ChakraProvider>
			<ProductMovementsTable productId="p-1" />
		</ChakraProvider>,
	)

describe('ProductMovementsTable', () => {
	afterEach(cleanup)

	it('shows a selling row with the invoice selling badge color, the unit price in the invoice currency and who made it', () => {
		state.isOnline = true
		state.data = { rows: [row({})], page: 1, pageSize: 30, total: 1 }
		renderTable()

		const kindBadge = screen.getByText(
			'components.product.movements.kinds.selling',
		)

		// INVOICE_KIND_BADGE.selling.bg (#FEF3C7) as the browser reports it
		expect(getComputedStyle(kindBadge).backgroundColor).toBe(
			'rgb(254, 243, 199)',
		)
		// 10000 primary × saved rate 0.0001
		expect(screen.getByText('1 USD')).toBeTruthy()
		// stock value stays primary and says so
		expect(screen.getByText('16 SYP')).toBeTruthy()
		expect(screen.getByText('-2')).toBeTruthy()
		expect(screen.getByText('Rami')).toBeTruthy()
		expect(screen.getByText('Lina')).toBeTruthy()
	})

	it('shows a dash when the role may not see the buying price or stock value', () => {
		state.data = {
			rows: [
				row({
					movementKind: 'buying',
					quantity: 5,
					unitPrice: null,
					stockValueAfter: null,
					paymentType: undefined,
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		renderTable()

		expect(screen.getByText('+5')).toBeTruthy()
		expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3)
	})

	it('opens the buying invoice in view mode when its number is clicked', () => {
		state.isOnline = true
		state.data = {
			rows: [
				row({
					movementKind: 'buying',
					invoiceId: 'bi-1',
					invoiceKind: 'buying',
					invoiceNumber: 'BI-3',
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		renderTable()

		fireEvent.click(screen.getByRole('button', { name: 'BI-3' }))

		expect(screen.getByText('buying bi-1 view')).toBeTruthy()
		expect(screen.queryByText(/^selling /)).toBeNull()
	})

	it('switches the opened invoice to edit mode with the edit permission only', () => {
		state.isOnline = true
		state.canEdit = true
		state.data = {
			rows: [
				row({
					movementKind: 'buying',
					invoiceId: 'bi-1',
					invoiceKind: 'buying',
					invoiceNumber: 'BI-3',
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		const { unmount } = renderTable()

		fireEvent.click(screen.getByRole('button', { name: 'BI-3' }))
		fireEvent.click(screen.getByRole('button', { name: 'edit' }))

		expect(screen.getByText('buying bi-1 edit')).toBeTruthy()
		unmount()

		state.canEdit = false
		renderTable()
		fireEvent.click(screen.getByRole('button', { name: 'BI-3' }))

		expect(screen.queryByRole('button', { name: 'edit' })).toBeNull()
		state.canEdit = true
	})

	it('reloads the product and its history when the opened invoice closes', () => {
		state.isOnline = true
		state.dispatch.mockClear()
		state.data = {
			rows: [
				row({
					movementKind: 'buying',
					invoiceId: 'bi-1',
					invoiceKind: 'buying',
					invoiceNumber: 'BI-3',
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		renderTable()

		fireEvent.click(screen.getByRole('button', { name: 'BI-3' }))
		fireEvent.click(screen.getByRole('button', { name: 'close' }))

		expect(state.dispatch).toHaveBeenCalledWith({
			type: 'invalidate',
			tags: ['product'],
		})
		expect(screen.queryByText(/^buying /)).toBeNull()
	})

	it('opens the warehouse transfer from the short reference of a transfer row', () => {
		state.isOnline = true
		state.data = {
			rows: [
				row({
					movementKind: 'transfer',
					invoiceNumber: undefined,
					transferId: 'tr-0000-1111-2222-ab12cd34',
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		renderTable()

		fireEvent.click(screen.getByRole('button', { name: '#AB12CD34' }))

		expect(screen.getByText('transfer tr-0000-1111-2222-ab12cd34')).toBeTruthy()
	})

	it('shows a red reversal badge and the moving id tail when there is no invoice', () => {
		state.isOnline = true
		state.data = {
			rows: [
				row({
					stockMovingId: '0f1e2d3c-aaaa-bbbb-cccc-1234abcd5678',
					movementKind: 'reversal',
					invoiceNumber: undefined,
				}),
			],
			page: 1,
			pageSize: 30,
			total: 1,
		}
		renderTable()

		const kindBadge = screen.getByText(
			'components.product.movements.kinds.reversal',
		)

		expect(getComputedStyle(kindBadge).color).toBe('rgb(220, 38, 38)')
		expect(screen.getByText('#ABCD5678')).toBeTruthy()
	})

	it('tells the user the history needs a connection when offline', () => {
		state.isOnline = false
		renderTable()

		expect(
			screen.getByText('components.product.movements.onlineOnly'),
		).toBeTruthy()
	})
})
