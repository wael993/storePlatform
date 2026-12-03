import { whereOf } from '../../db/filterQuery'
import {
	sumPartyInvoiceTotals,
	type PartyInvoiceTotals,
} from '../../db/repos/invoices'
import { buyingInvoices, invoices } from '../../db/schema'
import { loadCashCurrencyRates } from '../../shared/cashAccounts/posting'
import { COLLECTION_NAMES } from '../../shared/general'
import {
	openingBalancePrimary,
	type CostCurrencyRate,
} from '../../shared/inventoryCost'
import { ensureTenantAccess, getTenantContext } from '../../shared/tenant'
import type {
	CustomerDocument,
	CustomerInvoiceSummary,
	RequestContext,
	SupplierDocument,
	SupplierInvoiceSummary,
} from '../../shared/types'
import type { DailyActionResponse } from '../../shared/types/api'
import { warehouseAclFilter } from '../../shared/warehouseAccess'
import {
	filterCustomerRelatedActions,
	filterSupplierRelatedActions,
} from './mapper'

type InvoiceRows = Array<Record<string, unknown>>

/**
 * Everything a customer or supplier balance reads. Load it once per request, then compute every
 * party from it. Invoices arrive as SQL totals per party (PERF-BAL-1); entries stay rows, because
 * the lists return them and their currencies are converted with the stored or live rate.
 */
export type PartyLedger = {
	dailyActions: DailyActionResponse['data']
	sellingTotalsByCustomerId: Map<string, PartyInvoiceTotals>
	buyingTotalsBySupplierId: Map<string, PartyInvoiceTotals>
	rates: CostCurrencyRate[]
}

export type PartyBalanceRules = {
	getDailyActions(
		requestContext: RequestContext,
		filters?: object,
		warehouseScope?: 'working' | 'acl',
	): Promise<DailyActionResponse>
	buildCustomerInvoiceSummary(
		invoices: InvoiceRows,
		customerEntries?: DailyActionResponse['data'],
		rates?: readonly CostCurrencyRate[],
	): CustomerInvoiceSummary
	buildSupplierInvoiceSummary(
		invoices: InvoiceRows,
		supplierEntries?: DailyActionResponse['data'],
		rates?: readonly CostCurrencyRate[],
	): SupplierInvoiceSummary
}

/** ACL warehouse scope, same as the party detail page; other warehouses' invoices stay in Postgres. */
export const loadPartyLedger = async (
	requestContext: RequestContext,
	rules: Pick<PartyBalanceRules, 'getDailyActions'>,
): Promise<PartyLedger> => {
	const { tenantId } = getTenantContext(requestContext)
	const warehouseAcl = warehouseAclFilter(requestContext) ?? {}
	const dailyActions = await rules.getDailyActions(requestContext, {}, 'acl')

	await ensureTenantAccess(requestContext, COLLECTION_NAMES.INVOICES)
	const sellingTotalsByCustomerId = await sumPartyInvoiceTotals({
		tenantId,
		kind: 'selling',
		where: whereOf(invoices, warehouseAcl),
	})

	await ensureTenantAccess(requestContext, COLLECTION_NAMES.BUYING_INVOICES)
	const buyingTotalsBySupplierId = await sumPartyInvoiceTotals({
		tenantId,
		kind: 'buying',
		where: whereOf(buyingInvoices, warehouseAcl),
	})

	return {
		dailyActions: dailyActions.data,
		sellingTotalsByCustomerId,
		buyingTotalsBySupplierId,
		rates: await loadCashCurrencyRates(tenantId),
	}
}

/** Still open on one party's invoices: invoiced minus paid. */
const openOnInvoices = (totals: PartyInvoiceTotals | undefined) =>
	totals ? totals.invoiced - totals.paid : 0

/** What the customer owes us, minus what we owe them as a supplier, plus their opening balance. */
export const customerReceivable = (
	customer: Pick<
		CustomerDocument,
		'customerId' | 'internalCode' | 'openingBalances'
	>,
	ledger: PartyLedger,
	rules: Pick<PartyBalanceRules, 'buildCustomerInvoiceSummary'>,
) => {
	const relatedActions = filterCustomerRelatedActions(
		ledger.dailyActions,
		customer,
	)
	// no invoice rows: invoices are already summed in SQL, this adds the entries only
	const { totalReceivable: entriesReceivable } =
		rules.buildCustomerInvoiceSummary([], relatedActions, ledger.rates)

	return {
		relatedActions,
		totalReceivable:
			openOnInvoices(
				ledger.sellingTotalsByCustomerId.get(customer.customerId),
			) +
			entriesReceivable -
			openOnInvoices(ledger.buyingTotalsBySupplierId.get(customer.customerId)) +
			openingBalancePrimary('customer', customer.openingBalances, ledger.rates),
	}
}

/** What we owe the supplier, minus what they owe us as a customer, plus their opening balance. */
export const supplierPayable = (
	supplier: Pick<
		SupplierDocument,
		'supplierId' | 'internalCode' | 'openingBalances'
	>,
	ledger: PartyLedger,
	rules: Pick<PartyBalanceRules, 'buildSupplierInvoiceSummary'>,
) => {
	const actions = filterSupplierRelatedActions(ledger.dailyActions, supplier)
	// no invoice rows: invoices are already summed in SQL, this adds the entries only
	const { totalPayable: entriesPayable } = rules.buildSupplierInvoiceSummary(
		[],
		actions,
		ledger.rates,
	)

	return {
		actions,
		totalPayable:
			openOnInvoices(ledger.buyingTotalsBySupplierId.get(supplier.supplierId)) +
			entriesPayable -
			openOnInvoices(
				ledger.sellingTotalsByCustomerId.get(supplier.supplierId),
			) +
			openingBalancePrimary('supplier', supplier.openingBalances, ledger.rates),
	}
}
