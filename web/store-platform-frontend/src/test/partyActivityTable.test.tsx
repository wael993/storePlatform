import { ChakraProvider } from '@chakra-ui/react'
import { cleanup, render, screen } from '@testing-library/react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'

import PartyActivityTable from '../components/common/PartyActivityTable'
import type { ActivityParty } from '../components/common/partyActivityRows'
import { SettingsProvider } from '../shared/context/SettingsContext'
import { createTestStore } from './createTestStore'

// invoices come in as props, so the table sends no invoice request
const renderTable = (party: ActivityParty) =>
	render(
		<Provider store={createTestStore()}>
			<SettingsProvider>
				<ChakraProvider>
					<MemoryRouter>
						<PartyActivityTable
							party={party}
							partyId="p1"
							partyName="Party"
							entries={[]}
							sellingInvoices={[]}
							buyingInvoices={[]}
						/>
					</MemoryRouter>
				</ChakraProvider>
			</SettingsProvider>
		</Provider>,
	)

afterEach(cleanup)

describe('party activity table', () => {
	it('keeps the balance column and the filter chips on a customer page', () => {
		renderTable('customer')

		expect(screen.getByText('Balance')).toBeTruthy()
		expect(screen.getByRole('button', { name: 'All' })).toBeTruthy()
	})

	it('shows an expense type’s entries without balance or filter chips', () => {
		renderTable('expense')

		expect(screen.queryByText('Balance')).toBeNull()
		expect(screen.queryByRole('button', { name: 'All' })).toBeNull()
		expect(
			screen.getByText('No entries for this expense type in this period.'),
		).toBeTruthy()
	})
})
