import { pgFind } from '../../db/filterQuery'
import { BuyingInvoice } from '../../models/BuyingInvoices'
import { Invoice } from '../../models/Invoice'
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
	groupInvoicesByPartyId,
} from './mapper'

type InvoiceRows = Array<Record<string, unknown>>

/** Everything a customer or supplier balance reads. Load it once per request, then compute every party from it. */
export type PartyLedger = {
	dailyActions: DailyActionResponse['data']
	sellingInvoicesByCustomerId: Map<string, InvoiceRows>
	buyingInvoicesBySupplierId: Map<string, InvoiceRows>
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
	const sellingInvoices = (await pgFind(Invoice, tenantId, warehouseAcl, {
		sort: { createdAt: 'desc' },
	})) as InvoiceRows

	await ensureTenantAccess(requestContext, COLLECTION_NAMES.BUYING_INVOICES)
	const buyingInvoices = (await pgFind(BuyingInvoice, tenantId, warehouseAcl, {
		sort: { createdAt: 'desc' },
	})) as InvoiceRows

	return {
		dailyActions: dailyActions.data,
		sellingInvoicesByCustomerId: groupInvoicesByPartyId(
			sellingInvoices,
			'customerId',
		),
		buyingInvoicesBySupplierId: groupInvoicesByPartyId(
			buyingInvoices,
			'supplierId',
		),
		rates: await loadCashCurrencyRates(tenantId),
	}
}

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
	const { totalReceivable: sellingReceivable } =
		rules.buildCustomerInvoiceSummary(
			ledger.sellingInvoicesByCustomerId.get(customer.customerId) ?? [],
			relatedActions,
			ledger.rates,
		)
	const buyingOwed = rules.buildCustomerInvoiceSummary(
		ledger.buyingInvoicesBySupplierId.get(customer.customerId) ?? [],
		[],
	)

	return {
		relatedActions,
		totalReceivable:
			sellingReceivable -
			(buyingOwed.totalInvoiced - buyingOwed.totalPaid) +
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
	const { totalPayable: buyingPayable } = rules.buildSupplierInvoiceSummary(
		ledger.buyingInvoicesBySupplierId.get(supplier.supplierId) ?? [],
		actions,
		ledger.rates,
	)
	const sellingOwed = rules.buildSupplierInvoiceSummary(
		ledger.sellingInvoicesByCustomerId.get(supplier.supplierId) ?? [],
		[],
	)

	return {
		actions,
		totalPayable:
			buyingPayable -
			(sellingOwed.totalInvoiced - sellingOwed.totalPaid) +
			openingBalancePrimary('supplier', supplier.openingBalances, ledger.rates),
	}
}
