import { randomUUID } from 'crypto'

import type ProductController from '../api.controller'
import type BuyingInvoiceController from '../buying-invoice/api.controller'
import type CustomerController from '../customer/api.controller'
import type SellingInvoiceController from '../selling-invoice/api.controller'
import type SettingController from '../setting/api.controller'
import type SupplierController from '../supplier/api.controller'
import { DemoShopType } from '../../shared/constants/tenant.constants'
import type { ITenant } from '../../models/Tenant'
import { businessDayKey } from '../../shared/store-domain'
import { InvoicePaymentType } from '../../shared/globalEnums'
import { invoiceRequestTotals } from '../../shared/invoiceMoney'
import { RequestContext } from '../../shared/types'
import {
	DEMO_CUSTOMER_NAMES,
	DEMO_FIXTURES,
	DEMO_PRIMARY_CURRENCY,
	DEMO_SALES,
	DEMO_SECONDARY_CURRENCY,
	DEMO_UNIT,
	DEMO_WAREHOUSE_NAME,
	DemoProduct,
} from './demoFixtures'

export type DemoShopControllers = {
	productController: ProductController
	settingController: SettingController
	customerController: CustomerController
	supplierController: SupplierController
	buyingInvoiceController: BuyingInvoiceController
	sellingInvoiceController: SellingInvoiceController
}

type InvoiceLine = {
	productId: string
	name: string
	quantity: number
	unitPrice: number
}

export const DEMO_OWNER_FIRST_NAME = 'Demo'
export const DEMO_OWNER_LAST_NAME = 'Owner'

export type DemoShopOwner = {
	tenantId: string
	tenantName: string
	userId: string
	email: string
}

/**
 * The owner of the new shop. `see` stays unset so the SEE checks load the owner's
 * set from the tenant's pages; an empty array would deny everything.
 */
const ownerContext = (
	owner: DemoShopOwner,
	warehouseScope: string[] | null,
): RequestContext => ({
	tenantId: owner.tenantId,
	tenantName: owner.tenantName,
	userId: owner.userId,
	role: 'owner',
	user: {
		...owner,
		firstName: DEMO_OWNER_FIRST_NAME,
		lastName: DEMO_OWNER_LAST_NAME,
		role: 'owner',
		permissions: {},
	},
	allowedFields: [],
	warehouseScope,
})

/**
 * Every currency row (USD, and SYP at today's rate) built by the server's own builder,
 * so the money check finds today's rates. Cash posts in the primary currency.
 */
const invoiceCurrencyAmounts = (
	controllers: DemoShopControllers,
	context: RequestContext,
	{ lines, isPaid }: { lines: InvoiceLine[]; isPaid: boolean },
) => {
	const totals = invoiceRequestTotals({ items: lines })

	return controllers.productController.buildInvoiceCurrencyAmounts(
		context.tenantId ?? '',
		{
			...totals,
			paidAmount: isPaid ? totals.grandTotal : 0,
			remainingAmount: isPaid ? 0 : totals.grandTotal,
		},
	)
}

/** USD as primary, SYP as secondary priced per 1 USD. */
const setUpCurrencies = async (
	controllers: DemoShopControllers,
	context: RequestContext,
): Promise<void> => {
	const usdCurrencyId = randomUUID()
	const { sypPerUsd, ...syp } = DEMO_SECONDARY_CURRENCY

	await controllers.settingController.applyCurrencySettingsUpdate(context, {
		primaryCurrency: { currencyId: usdCurrencyId, ...DEMO_PRIMARY_CURRENCY },
		secondaryCurrencies: [
			{
				currencyId: randomUUID(),
				...syp,
				exchangeRate: sypPerUsd,
				exchangeRateUnitCurrencyId: usdCurrencyId,
			},
		],
	})
}

const createUnit = async (
	controllers: DemoShopControllers,
	context: RequestContext,
): Promise<string> => {
	const unitId = randomUUID()

	await controllers.productController.postUnit(context, {
		unitId,
		...DEMO_UNIT,
	})

	return unitId
}

/** Products start at 0: the sample purchase brings the stock in with real stock movements. */
const createProducts = async (
	controllers: DemoShopControllers,
	context: RequestContext,
	{
		products,
		warehouseId,
		unitId,
	}: { products: DemoProduct[]; warehouseId: string; unitId: string },
): Promise<string[]> => {
	const productIds: string[] = []

	for (const demoProduct of products) {
		const productId = randomUUID()

		await controllers.productController.postProduct(
			{
				productId,
				name: demoProduct.name,
				latinName: demoProduct.latinName,
				barcode: '',
				price: {
					purchasePrice: demoProduct.purchasePrice,
					retailPrice: demoProduct.retailPrice,
					currency: DEMO_PRIMARY_CURRENCY.internalCode,
				},
				unitId,
				unitName: DEMO_UNIT.name,
				quantity: 0,
				warehouseId,
				status: 'active',
			},
			context,
		)

		productIds.push(productId)
	}

	return productIds
}

const createParties = async (
	controllers: DemoShopControllers,
	context: RequestContext,
	supplierName: string,
) => {
	const supplierId = randomUUID()
	const customerIds: string[] = []

	await controllers.supplierController.postSupplier(context, {
		supplierId,
		name: supplierName,
	})

	for (const name of DEMO_CUSTOMER_NAMES) {
		const customerId = randomUUID()

		await controllers.customerController.postCustomer(context, {
			customerId,
			name,
		})

		customerIds.push(customerId)
	}

	return { supplierId, customerIds }
}

type SampleInvoicesInput = {
	controllers: DemoShopControllers
	context: RequestContext
	warehouseId: string
	products: DemoProduct[]
	productIds: string[]
}

/** On supplier credit: a new shop's cash drawer is empty, and a cash purchase would overdraw it. */
const postSamplePurchase = async (
	{
		controllers,
		context,
		warehouseId,
		products,
		productIds,
	}: SampleInvoicesInput,
	supplier: { supplierId: string; supplierName: string },
) => {
	const lines = products.map((demoProduct, index) => ({
		productId: productIds[index],
		name: demoProduct.name,
		quantity: demoProduct.purchaseQuantity,
		unitPrice: demoProduct.purchasePrice,
	}))

	await controllers.buyingInvoiceController.postBuyingInvoice(
		{
			clientMutationId: randomUUID(),
			warehouseId,
			...supplier,
			paymentType: InvoicePaymentType.CREDIT,
			items: lines,
			currencyAmounts: await invoiceCurrencyAmounts(controllers, context, {
				lines,
				isPaid: false,
			}),
		},
		context,
	)
}

const postSampleSales = async (
	{
		controllers,
		context,
		warehouseId,
		products,
		productIds,
	}: SampleInvoicesInput,
	customerIds: string[],
) => {
	for (const sale of DEMO_SALES) {
		const lines = sale.lines.map(({ productIndex, quantity }) => ({
			productId: productIds[productIndex],
			name: products[productIndex].name,
			quantity,
			unitPrice: products[productIndex].retailPrice,
		}))
		const customer =
			sale.customerIndex === undefined
				? {}
				: {
						customerId: customerIds[sale.customerIndex],
						customerName: DEMO_CUSTOMER_NAMES[sale.customerIndex],
					}

		await controllers.sellingInvoiceController.postInvoice(
			{
				clientMutationId: randomUUID(),
				warehouseId,
				...customer,
				paymentType: sale.isCredit
					? InvoicePaymentType.CREDIT
					: InvoicePaymentType.CASH,
				items: lines,
				currencyAmounts: await invoiceCurrencyAmounts(controllers, context, {
					lines,
					isPaid: !sale.isCredit,
				}),
			},
			context,
		)
	}
}

/**
 * Fills a new, empty demo tenant with its type's sample data through the real write
 * paths. The tenant must already have the demo pages (DEMO_ACCESSIBLE_PAGES) and its
 * owner. Each write runs its own transaction: on a throw the caller deletes the tenant.
 */
export const seedDemoShop = async ({
	owner,
	shopType,
	controllers,
}: {
	owner: DemoShopOwner
	shopType: DemoShopType
	controllers: DemoShopControllers
}): Promise<void> => {
	const fixture = DEMO_FIXTURES[shopType]
	const warehouseId = randomUUID()

	await controllers.productController.postWarehouse(
		{ warehouseId, name: DEMO_WAREHOUSE_NAME },
		ownerContext(owner, null),
	)

	// invoices and stock need exactly one warehouse in scope
	const context = ownerContext(owner, [warehouseId])

	await setUpCurrencies(controllers, context)
	const unitId = await createUnit(controllers, context)
	const productIds = await createProducts(controllers, context, {
		products: fixture.products,
		warehouseId,
		unitId,
	})
	const { supplierId, customerIds } = await createParties(
		controllers,
		context,
		fixture.supplierName,
	)
	const invoicesInput = {
		controllers,
		context,
		warehouseId,
		products: fixture.products,
		productIds,
	}

	await postSamplePurchase(invoicesInput, {
		supplierId,
		supplierName: fixture.supplierName,
	})

	await postSampleSales(invoicesInput, customerIds)
}

/** What login and refresh tell the web about a demo: badge, banner and guide need these. */
export type DemoSession = { shopType: DemoShopType; endsOn: string }

/** `null` for a paying tenant, so the web shows no demo UI. */
export const demoSessionOf = (
	tenant: Pick<ITenant, 'isDemo' | 'shopType' | 'subscription'>,
	timeZone: string,
): DemoSession | null => {
	if (!tenant.isDemo || !tenant.shopType || !tenant.subscription) return null

	return {
		shopType: tenant.shopType,
		endsOn: businessDayKey(tenant.subscription.renewalDate, timeZone),
	}
}
