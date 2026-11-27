import { config } from '../../config/config'
import { BusinessLogicError } from '../../middleware/errorHandler'
import {
	pgCount,
	pgFind,
	pgFindOne,
	pgFindOneAndUpdate,
} from '../../db/filterQuery'
import { BuyingInvoice } from '../../models/BuyingInvoices'
import { Customer, type ICustomer } from '../../models/Customer'
import { Supplier } from '../../models/Supplier'
import { DailyAction } from '../../models/DailyAction'
import { Invoice } from '../../models/Invoice'
import { SellingInvoiceItem } from '../../models/SellingInvoices'
import { ERROR_CODES } from '../../shared/errorCodes'
import logger, { EntityType } from '../../shared/logger/logger'
import DocumentController from '../../shared/documents/documentController'
import { filterByWarehouseAcl } from '../../shared/warehouseAccess'
import { loadCashCurrencyRates } from '../../shared/cashAccounts/posting'
import CurrencySettings from '../../models/CurrencySettings'
import {
	normalizeOpeningBalances,
	openingBalancePrimary,
	ratesFromCurrencySettings,
} from '../../shared/inventoryCost'
import { COLLECTION_NAMES } from '../../shared/general'
import {
	businessDayEnd,
	businessDayKey,
	businessDayStart,
	splitPartyBalances,
	toBusinessDayKey,
} from '../../shared/store-domain'
import { SEE } from '../../shared/seeCatalog'
import { canSeeResource, ensureSeeIds } from '../../shared/seePermissions'
import { renameRecord } from '../../shared/renameRecord'
import {
	DeleteBlockReason,
	stampDeleteAvailability,
} from '../../shared/deleteBlock'
import { getTenantContext } from '../../shared/tenant'
import { resolveSyncClientId } from '../../shared/uuid'
import {
	CreateCustomerResponse,
	CustomerDocument,
	CustomerRequestBody,
	DashboardCustomerCounts,
	DashboardPartyBalances,
	RequestContext,
	SupplierDocument,
} from '../../shared/types'
import {
	CustomerResponse,
	CustomersResponse,
	DailyActionResponse,
} from '../../shared/types/api'
import { mapCustomer, mapCustomers } from '../mappings/mapper'
import {
	customerReceivable,
	loadPartyLedger,
	supplierPayable,
	type PartyBalanceRules,
} from '../mappings/partyLedger'

export type CustomerInvoiceCollaborator = PartyBalanceRules & {
	getPartyEntries(
		requestContext: RequestContext,
		ids: string[],
		fields: Array<'customerId' | 'supplierId' | 'partnerId'>,
	): Promise<DailyActionResponse['data']>
}

const canSeeReceivable = (requestContext: RequestContext) =>
	(requestContext.see || []).includes('customers.totalReceivable')

export const omitReceivableIfHidden = (
	customer: CustomerResponse,
	requestContext: RequestContext,
): CustomerResponse => {
	if (canSeeReceivable(requestContext)) return customer

	const row = { ...customer }

	delete row.totalReceivable
	delete row.openingBalances

	return row
}

export default class CustomerController {
	constructor(
		private documentController: DocumentController,
		private invoiceCollaborator: CustomerInvoiceCollaborator,
	) {}

	private getTenantId(requestContext: RequestContext): string {
		return requestContext.tenantId || 'global'
	}

	private escapeRegex(value: string): string {
		return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	}

	public async getCustomers(
		requestContext: RequestContext,
	): Promise<CustomersResponse> {
		// not cached: totals depend on the caller's warehouse scope
		const tenantId = this.getTenantId(requestContext)

		const customers = await this.documentController.getDocuments({
			requestContext,
			collectionName: COLLECTION_NAMES.CUSTOMERS,
			model: Customer,
			sort: { createdAt: 'desc' },
		})

		const ledger = await loadPartyLedger(
			requestContext,
			this.invoiceCollaborator,
		)

		const data = customers.documents.map((customer: CustomerDocument) => {
			const { relatedActions, totalReceivable } = customerReceivable(
				customer,
				ledger,
				this.invoiceCollaborator,
			)

			return {
				customerId: customer.customerId,
				name: customer.name,
				internalCode: customer.internalCode,
				openingBalances: customer.openingBalances,
				createdAt: customer.createdAt?.toISOString(),
				updatedAt: customer.updatedAt?.toISOString(),
				totalReceivable,
				createdBy: customer.createdBy
					? {
							...customer.createdBy,
							createdAt:
								customer.createdBy.createdAt instanceof Date
									? customer.createdBy.createdAt.toISOString()
									: (customer.createdAt?.toISOString() ?? ''),
						}
					: undefined,
				updatedBy: customer.updatedBy
					? {
							...customer.updatedBy,
							updatedAt: customer.updatedBy.updatedAt.toISOString(),
						}
					: undefined,
				customerEntries: relatedActions,
			}
		})

		const mappedCustomers = mapCustomers(data)
		const response: CustomersResponse = {
			data: mappedCustomers,
			totalCount: mappedCustomers.length,
		}

		const visible = response.data.map(customer =>
			omitReceivableIfHidden(customer, requestContext),
		)

		return {
			...response,
			data: await this.withCustomerDeleteFlags(tenantId, visible),
		}
	}

	/** Dashboard: registered and new customers as SQL counts. Cheap, so it alone follows the picked dates. */
	public async getDashboardCustomerCounts(
		requestContext: RequestContext,
		{ dateFrom, dateTo }: { dateFrom?: string; dateTo?: string },
	): Promise<DashboardCustomerCounts> {
		if (!(await canSeeResource(requestContext, COLLECTION_NAMES.CUSTOMERS))) {
			return { registeredCustomers: null, newCustomers: null }
		}

		const { tenantId } = getTenantContext(requestContext)
		// Picked dates are business days: midnight to midnight in the shop's zone. Missing → today.
		const timeZone = config.businessTimeZone
		const today = businessDayKey(new Date(), timeZone)
		const start = businessDayStart(
			toBusinessDayKey(dateFrom, timeZone) ?? today,
			timeZone,
		)
		const end = businessDayEnd(
			toBusinessDayKey(dateTo, timeZone) ?? today,
			timeZone,
		)
		const [registeredCustomers, newCustomers] = await Promise.all([
			pgCount(Customer, tenantId),
			pgCount(Customer, tenantId, { createdAt: { $gte: start, $lte: end } }),
		])

		return { registeredCustomers, newCustomers }
	}

	/**
	 * Dashboard: the two balance totals with the same rules as the customer and supplier lists, from one load,
	 * without sending every party and its entries to the browser. No date input, so the browser caches it once.
	 */
	public async getDashboardPartyBalances(
		requestContext: RequestContext,
	): Promise<DashboardPartyBalances> {
		const { tenantId } = getTenantContext(requestContext)
		const see = requestContext.see || []
		const [canSeeCustomers, canSeeSuppliers] = await Promise.all([
			canSeeResource(requestContext, COLLECTION_NAMES.CUSTOMERS),
			canSeeResource(requestContext, COLLECTION_NAMES.SUPPLIERS),
		])
		const hasCustomerBalances =
			canSeeCustomers && see.includes(SEE.customersTotalReceivable)
		const hasSupplierBalances =
			canSeeSuppliers && see.includes(SEE.suppliersTotalPayable)

		if (!hasCustomerBalances && !hasSupplierBalances) {
			return { owedToUs: null, weOwe: null }
		}

		const [customers, suppliers, ledger] = await Promise.all([
			hasCustomerBalances
				? (pgFind(Customer, tenantId, {}) as Promise<CustomerDocument[]>)
				: [],
			hasSupplierBalances
				? (pgFind(Supplier, tenantId, {}) as Promise<SupplierDocument[]>)
				: [],
			loadPartyLedger(requestContext, this.invoiceCollaborator),
		])

		return splitPartyBalances(
			customers.map(customer =>
				customerReceivable(customer, ledger, this.invoiceCollaborator),
			),
			suppliers.map(supplier =>
				supplierPayable(supplier, ledger, this.invoiceCollaborator),
			),
		)
	}

	public async getCustomer(
		customerId: string,
		requestContext: RequestContext,
	): Promise<CustomerResponse | null> {
		const customer =
			await this.documentController.getDocumentByField<CustomerDocument>(
				requestContext,
				COLLECTION_NAMES.CUSTOMERS,
				Customer,
				{ fieldName: 'customerId', fieldValue: customerId },
			)

		if (!customer) {
			return null
		}

		const ids = [customer.customerId, customer.internalCode].filter(
			(id): id is string => Boolean(id),
		)
		const tenantId = this.getTenantId(requestContext)
		const [customerEntries, sellingInvoices, buyingInvoices, rates] =
			await Promise.all([
				this.invoiceCollaborator.getPartyEntries(requestContext, ids, [
					'customerId',
					'supplierId',
				]),
				pgFind(
					Invoice,
					tenantId,
					{ customerId: { $in: ids } },
					{
						sort: {
							createdAt: 'desc',
						},
					},
				) as unknown as Promise<
					Array<Record<string, unknown> & { warehouseId?: string }>
				>,
				pgFind(
					BuyingInvoice,
					tenantId,
					{ supplierId: { $in: ids } },
					{
						sort: {
							createdAt: 'desc',
						},
					},
				) as unknown as Promise<
					Array<Record<string, unknown> & { warehouseId?: string }>
				>,
				loadCashCurrencyRates(tenantId),
			])

		const invoices = filterByWarehouseAcl(requestContext, sellingInvoices)
		const buyingInvoicesInScope = filterByWarehouseAcl(
			requestContext,
			buyingInvoices,
		)
		const own = this.invoiceCollaborator.buildCustomerInvoiceSummary(
			invoices,
			customerEntries,
			rates,
		)
		const buyingOwed = this.invoiceCollaborator.buildCustomerInvoiceSummary(
			buyingInvoicesInScope,
			[],
		)

		return omitReceivableIfHidden(
			{
				...mapCustomer(customer, customerEntries),
				invoices,
				buyingInvoices: buyingInvoicesInScope,
				invoiceSummary: {
					totalInvoiced: own.totalInvoiced,
					totalPaid: own.totalPaid,
					outstanding:
						own.totalReceivable -
						(buyingOwed.totalInvoiced - buyingOwed.totalPaid) +
						openingBalancePrimary('customer', customer.openingBalances, rates),
				},
			},
			requestContext,
		)
	}

	public async postCustomer(
		requestContext: RequestContext,
		requestBody: CustomerRequestBody,
	): Promise<CreateCustomerResponse | null> {
		await ensureSeeIds(requestContext, [SEE.customersAdd])
		const { name } = requestBody
		const tenantContext = getTenantContext(requestContext)

		if (!name || !name.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Customer name is required',
			)
		}

		const existing = await pgFindOne(Customer, tenantContext.tenantId, {
			name: new RegExp(`^${this.escapeRegex(name)}$`, 'i'),
		})

		if (existing) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Customer already exists in this tenant.',
			)
		}

		const customerId = resolveSyncClientId(requestBody.customerId)

		const existingById = await pgFindOne(Customer, tenantContext.tenantId, {
			customerId,
		})

		if (existingById) {
			return {
				_id: String(existingById._id),
				customerId: existingById.customerId,
			}
		}

		const internalCode = requestBody.internalCode?.trim()
		const customerData: Record<string, unknown> = {
			customerId,
			name,
			...(internalCode ? { internalCode } : {}),
		}

		logger.info('Saving customer to database.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			customerId,
			name,
		})

		const createCustomerResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.CUSTOMERS, data: customerData },
			Customer,
			requestContext,
		)

		logger.info('Customer created successfully.', {
			entity: EntityType.DATABASE,
			tenantId: tenantContext.tenantId,
			customerId,
			name,
		})

		return {
			_id: createCustomerResponse._id,
		}
	}

	public async patchOpeningBalance(
		customerId: string,
		requestBody: { openingBalances?: unknown },
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.customersAdd])
		const tenantId = this.getTenantId(requestContext)
		const settings = await pgFindOne(
			CurrencySettings,
			tenantId,
			{ tenantId },
			{ select: 'primaryCurrency secondaryCurrencies' },
		)
		const currencies = ratesFromCurrencySettings(settings).map(rate => ({
			currencyId: rate.currencyId,
			code: rate.label,
		}))

		let openingBalances

		try {
			openingBalances = normalizeOpeningBalances(
				requestBody?.openingBalances,
				currencies,
			)
		} catch (error) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				error instanceof Error ? error.message : 'Opening balance is invalid.',
			)
		}

		const updated = (await pgFindOneAndUpdate(
			Customer,
			tenantId,
			{ customerId },
			{
				$set: {
					openingBalances,
					updatedBy: {
						_id: requestContext.userId as string,
						displayName:
							`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim(),
						updatedAt: new Date(),
					},
				},
			},
			{ new: true },
		)) as ICustomer | null

		if (!updated) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Customer not found.',
			)
		}

		return {
			customerId: updated.customerId,
			openingBalances: updated.openingBalances ?? [],
		}
	}

	public async renameCustomer(
		customerId: string,
		name: unknown,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureSeeIds(requestContext, [SEE.customersAdd])
		await renameRecord({
			model: Customer,
			idField: 'customerId',
			id: customerId,
			name,
			requestContext,
		})
	}

	private async findCustomerDeleteBlocks(tenantId: string, ids: string[]) {
		const uniqueIds = [...new Set(ids.filter(Boolean))]
		const blocked = new Map<string, string>()
		const reason = DeleteBlockReason.invoice
		const [invoices, sellingItems, buyingInvoices, actions] = await Promise.all(
			[
				pgFind(
					Invoice,
					tenantId,
					{ customerId: { $in: uniqueIds } },
					{ select: { customerId: 1 } },
				),
				pgFind(
					SellingInvoiceItem,
					tenantId,
					{ customerId: { $in: uniqueIds } },
					{ select: { customerId: 1 } },
				),
				pgFind(
					BuyingInvoice,
					tenantId,
					{ supplierId: { $in: uniqueIds } },
					{ select: { supplierId: 1 } },
				),
				pgFind(
					DailyAction,
					tenantId,
					{ customerId: { $in: uniqueIds } },
					{ select: { customerId: 1 } },
				),
			],
		)

		for (const row of [...invoices, ...sellingItems]) {
			if (row.customerId && !blocked.has(row.customerId)) {
				blocked.set(row.customerId, reason)
			}
		}

		for (const row of buyingInvoices) {
			if (row.supplierId && !blocked.has(row.supplierId)) {
				blocked.set(row.supplierId, DeleteBlockReason.buyingInvoice)
			}
		}

		for (const row of actions) {
			if (row.customerId && !blocked.has(row.customerId)) {
				blocked.set(row.customerId, DeleteBlockReason.dailyAction)
			}
		}

		return blocked
	}

	private async withCustomerDeleteFlags<T extends { customerId: string }>(
		tenantId: string,
		rows: T[],
	) {
		const blocked = await this.findCustomerDeleteBlocks(
			tenantId,
			rows.map(row => row.customerId),
		)

		return stampDeleteAvailability(rows, row => row.customerId, blocked)
	}

	public async deleteCustomer(
		customerId: string,
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.customersDelete])

		const tenantContext = getTenantContext(requestContext)
		const blocked = await this.findCustomerDeleteBlocks(
			tenantContext.tenantId,
			[customerId],
		)
		const reason = blocked.get(customerId)

		if (reason) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				reason,
			)
		}

		const deleteResponse = await this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.CUSTOMERS, id: customerId },
			requestContext,
			Customer,
		)

		return deleteResponse
	}

	public async bulkDeleteCustomers(
		customerIds: string[],
		requestContext: RequestContext,
	) {
		await ensureSeeIds(requestContext, [SEE.customersDelete])

		const tenantContext = getTenantContext(requestContext)
		const ids = [...new Set(customerIds.filter(Boolean))]
		const blocked = await this.findCustomerDeleteBlocks(
			tenantContext.tenantId,
			ids,
		)
		const deleted: string[] = []
		const blockedRows: Array<{ customerId: string; reason: string }> = []

		for (const customerId of ids) {
			const reason = blocked.get(customerId)

			if (reason) {
				blockedRows.push({ customerId, reason })

				continue
			}

			try {
				await this.documentController.deleteDocument(
					{ collectionName: COLLECTION_NAMES.CUSTOMERS, id: customerId },
					requestContext,
					Customer,
				)

				deleted.push(customerId)
			} catch {
				blockedRows.push({
					customerId,
					reason: 'Customer could not be deleted.',
				})
			}
		}

		return { deleted, blocked: blockedRows }
	}
}
