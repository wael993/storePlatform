import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ProductMovementRow, ProductMovementsPage } from '../api/apiStore'
import ProductMovementsTable from '../components/product/ProductMovementsTable'

const state = vi.hoisted(() => ({
	isOnline: true,
	data: undefined as ProductMovementsPage | undefined,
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

	it('tells the user the history needs a connection when offline', () => {
		state.isOnline = false
		renderTable()

		expect(
			screen.getByText('components.product.movements.onlineOnly'),
		).toBeTruthy()
	})
})
