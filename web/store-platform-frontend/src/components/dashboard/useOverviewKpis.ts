import { format } from 'date-fns'
import { businessDayKey } from 'store-domain'

import {
	useGetCurrencySettingsQuery,
	useGetDashboardCustomerCountsQuery,
	useGetDashboardPartyBalancesQuery,
	useGetInventoryQuery,
	useGetProductsQuery,
	useGetSellingInvoicesQuery,
} from '../../api/apiStore'
import { useSee } from '../../shared/hooks/useSee'
import { SEE } from '../../shared/seeFlags'
import { formatNumber } from '../../shared/utils'
import { config } from '../../config'
import { countPostedInvoices, sumInventoryCost } from './overviewKpis'

export type OverviewKpiStatus =
	'loading' | 'offline' | 'unavailable' | 'error' | 'ready'

type QueryState = {
	isLoading: boolean
	isFetching: boolean
	isError: boolean
	data?: unknown
}

const queryStatus = (
	allowed: boolean,
	query: QueryState,
): OverviewKpiStatus => {
	if (!allowed) return 'unavailable'
	if (query.isLoading || (query.isFetching && query.data == null))
		return 'loading'
	if (query.isError) return 'error'
	if (query.data == null) return 'unavailable'
	return 'ready'
}

export const useOverviewKpis = (dateFrom: Date, dateTo: Date) => {
	const { canSee } = useSee()
	const canProducts = canSee(SEE.products)
	const canCustomers = canSee(SEE.customers)
	const canSuppliers = canSee(SEE.supplier)
	const canReceivable = canSee(SEE.customersTotalReceivable)
	const canPayable = canSee(SEE.suppliersTotalPayable)
	const canCost = canSee(SEE.productsBuyingPrice)
	const canInvoices = canSee(SEE.sellingInvoices)
	const canCustomerBalances = canCustomers && canReceivable
	const canSupplierBalances = canSuppliers && canPayable

	const productsQuery = useGetProductsQuery(
		{ limit: 1 },
		{ skip: !canProducts, refetchOnMountOrArgChange: false },
	)
	// Counts are cheap SQL and follow the dates; balances read the history, so they take no dates and cache once.
	const countsQuery = useGetDashboardCustomerCountsQuery(
		{
			dateFrom: format(dateFrom, 'yyyy-MM-dd'),
			dateTo: format(dateTo, 'yyyy-MM-dd'),
		},
		{ skip: !canCustomers, refetchOnMountOrArgChange: false },
	)
	const canBalances = canCustomerBalances || canSupplierBalances
	const balancesQuery = useGetDashboardPartyBalancesQuery(undefined, {
		skip: !canBalances,
		refetchOnMountOrArgChange: false,
	})
	const inventoryQuery = useGetInventoryQuery(undefined, {
		skip: !canCost,
		refetchOnMountOrArgChange: false,
	})
	// Business day, same as Today's Actions and the API (not the device's day).
	const todayKey = businessDayKey(new Date(), config.businessTimeZone)
	const invoicesQuery = useGetSellingInvoicesQuery(
		{ issuedDate: todayKey },
		{ skip: !canInvoices, refetchOnMountOrArgChange: false },
	)
	const { data: currencySettings } = useGetCurrencySettingsQuery(undefined, {
		skip: !canCost && !canCustomerBalances && !canSupplierBalances,
		refetchOnMountOrArgChange: false,
	})

	const counts = countsQuery.data
	const balances = balancesQuery.data
	// The server sends null for a number this role may not see.
	const readyUnlessHidden = (
		status: OverviewKpiStatus,
		amount: number | null | undefined,
	) => (status === 'ready' && amount == null ? 'unavailable' : status)
	const inventoryCost = sumInventoryCost(inventoryQuery.data ?? [])
	const currencyLabel =
		currencySettings?.primaryCurrency?.internalCode ||
		currencySettings?.primaryCurrency?.name ||
		''

	const formatMoney = (amount: number) => {
		const formatted = formatNumber(amount) ?? String(amount)
		return currencyLabel ? `${formatted} ${currencyLabel}` : formatted
	}

	return {
		formatMoney,
		products: {
			status: queryStatus(canProducts, productsQuery),
			amount: productsQuery.data?.totalCount ?? 0,
		},
		registeredCustomers: {
			status: readyUnlessHidden(
				queryStatus(canCustomers, countsQuery),
				counts?.registeredCustomers,
			),
			amount: counts?.registeredCustomers ?? 0,
		},
		newCustomers: {
			status: readyUnlessHidden(
				queryStatus(canCustomers, countsQuery),
				counts?.newCustomers,
			),
			amount: counts?.newCustomers ?? 0,
		},
		inventoryCost: {
			status: queryStatus(canCost, inventoryQuery),
			amount: inventoryCost.total,
			partial: inventoryCost.partial,
		},
		invoicesToday: {
			status: queryStatus(canInvoices, invoicesQuery),
			amount: countPostedInvoices(
				(invoicesQuery.data?.invoices ?? []).map(invoice => invoice.status),
			),
		},
		owedToUs: {
			status: readyUnlessHidden(
				queryStatus(canBalances, balancesQuery),
				balances?.owedToUs,
			),
			amount: balances?.owedToUs ?? 0,
		},
		weOwe: {
			status: readyUnlessHidden(
				queryStatus(canBalances, balancesQuery),
				balances?.weOwe,
			),
			amount: balances?.weOwe ?? 0,
		},
	}
}
