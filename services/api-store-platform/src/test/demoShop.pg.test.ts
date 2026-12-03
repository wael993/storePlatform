import { randomUUID } from 'crypto'
import { and, count, eq } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { afterAll, describe, expect, it } from 'vitest'

import {
	DEMO_CUSTOMER_NAMES,
	DEMO_FIXTURES,
	DEMO_SALES,
	DEMO_SECONDARY_CURRENCY,
	DemoFixture,
} from '../apis/tenant/demoFixtures'
import { seedDemoShop } from '../apis/tenant/demoShop'
import { closeDb, getDb } from '../db'
import { buildDemoShopControllers } from './demoShopControllers'
import { deleteTenantRows, TENANT_TABLES } from '../db/repos/tenants'
import {
	buyingInvoiceCurrencyAmounts,
	cashAccountBalances,
	cashAccounts,
	currencySettingItems,
	inventories,
	invoiceCurrencyAmounts,
	products,
	stockMovings,
	tenants,
	units,
	users,
} from '../db/schema'
import {
	DEMO_SHOP_TYPE,
	DemoShopType,
} from '../shared/constants/tenant.constants'
import { DEMO_ACCESSIBLE_PAGES } from '../shared/constants/tenantAccessiblePages'
import { invoiceRequestTotals } from '../shared/invoiceMoney'
import { getSeeSet } from '../shared/seePermissions'
import { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const createdTenantIds: string[] = []

const createEmptyDemoTenant = async (shopType: DemoShopType) => {
	const tenantId = `demo-shop-${randomUUID()}`
	const userId = randomUUID()
	const email = `owner@${tenantId}.demo`

	createdTenantIds.push(tenantId)
	await getDb()
		.insert(tenants)
		.values({
			id: randomUUID(),
			tenantId,
			name: tenantId,
			domain: `${tenantId}.demo`,
			status: 'active',
			isDemo: true,
			shopType,
			offlineEnabled: false,
			accessiblePages: DEMO_ACCESSIBLE_PAGES,
		})

	await getDb().insert(users).values({
		id: userId,
		tenantId,
		userId,
		displayName: 'Demo Owner',
		email,
		password: 'hash',
		role: 'owner',
	})

	return { tenantId, tenantName: tenantId, userId, email }
}

const saleTotal = (fixture: DemoFixture, sale: (typeof DEMO_SALES)[number]) =>
	invoiceRequestTotals({
		items: sale.lines.map(line => ({
			quantity: line.quantity,
			unitPrice: fixture.products[line.productIndex].retailPrice,
		})),
	}).grandTotal

const sumOf = (values: Array<string | null>) =>
	values.reduce((total, value) => total + Number(value ?? 0), 0)

describe.skipIf(!enabled)('seedDemoShop (Postgres)', () => {
	const controllers = buildDemoShopControllers()

	afterAll(async () => {
		for (const tenantId of createdTenantIds) {
			await deleteTenantRows(tenantId)
		}

		await closeDb()
	})

	for (const shopType of Object.values(DEMO_SHOP_TYPE)) {
		it(`fills a ${shopType} shop whose cash, stock, cost and debts agree`, async () => {
			const fixture = DEMO_FIXTURES[shopType]
			const owner = await createEmptyDemoTenant(shopType)
			const { tenantId } = owner

			await seedDemoShop({ owner, shopType, controllers })

			const db = getDb()
			const cashSalesTotal = DEMO_SALES.filter(sale => !sale.isCredit).reduce(
				(total, sale) => total + saleTotal(fixture, sale),
				0,
			)
			const creditSalesTotal = DEMO_SALES.filter(sale => sale.isCredit).reduce(
				(total, sale) => total + saleTotal(fixture, sale),
				0,
			)
			const purchaseTotal = invoiceRequestTotals({
				items: fixture.products.map(product => ({
					quantity: product.purchaseQuantity,
					unitPrice: product.purchasePrice,
				})),
			}).grandTotal

			// cash: only the cash sales reached the drawer
			const dailyCash = await db
				.select({ amount: cashAccountBalances.amount })
				.from(cashAccountBalances)
				.innerJoin(
					cashAccounts,
					and(
						eq(cashAccounts.tenantId, cashAccountBalances.tenantId),
						eq(cashAccounts.cashAccountId, cashAccountBalances.cashAccountId),
					),
				)
				.where(
					and(
						eq(cashAccountBalances.tenantId, tenantId),
						eq(cashAccounts.type, 'daily_cash'),
					),
				)

			expect(sumOf(dailyCash.map(row => row.amount))).toBeCloseTo(
				cashSalesTotal,
				3,
			)

			// debts: the first customer owes the credit sale, the shop owes the supplier
			const saleAmounts = await db
				.select()
				.from(invoiceCurrencyAmounts)
				.where(eq(invoiceCurrencyAmounts.tenantId, tenantId))
			const purchaseAmounts = await db
				.select()
				.from(buyingInvoiceCurrencyAmounts)
				.where(eq(buyingInvoiceCurrencyAmounts.tenantId, tenantId))
			const usdSaleAmounts = saleAmounts.filter(row => row.isPrimary)
			const sypSaleAmounts = saleAmounts.filter(row => !row.isPrimary)

			// every invoice carries USD and SYP at the demo rate
			expect(usdSaleAmounts).toHaveLength(DEMO_SALES.length)
			expect(sypSaleAmounts).toHaveLength(DEMO_SALES.length)
			expect(
				sypSaleAmounts.every(
					row => Number(row.exchangeRate) === DEMO_SECONDARY_CURRENCY.sypPerUsd,
				),
			).toBe(true)

			expect(sumOf(usdSaleAmounts.map(row => row.remainingAmount))).toBeCloseTo(
				creditSalesTotal,
				3,
			)

			expect(
				sumOf(
					purchaseAmounts
						.filter(row => row.isPrimary)
						.map(row => row.remainingAmount),
				),
			).toBeCloseTo(purchaseTotal, 3)

			// stock and cost: bought minus sold, at the purchase price
			const stock = await db
				.select()
				.from(inventories)
				.where(eq(inventories.tenantId, tenantId))
			const sales = await db
				.select()
				.from(stockMovings)
				.where(
					and(
						eq(stockMovings.tenantId, tenantId),
						eq(stockMovings.type, 'sale'),
					),
				)

			expect(stock).toHaveLength(fixture.products.length)
			expect(sales).toHaveLength(DEMO_SALES.flatMap(sale => sale.lines).length)

			const firstSale = DEMO_SALES[0].lines[0]
			const soldProduct = fixture.products[firstSale.productIndex]
			const soldStock = stock.find(
				row =>
					Number(row.averageCost) === soldProduct.purchasePrice &&
					Number(row.quantity) ===
						soldProduct.purchaseQuantity - firstSale.quantity,
			)

			expect(soldStock, soldProduct.latinName).toBeDefined()

			// "Add product" needs a currency, a warehouse and a unit (ProductsPage)
			const shopUnits = await db
				.select({ unitId: units.unitId })
				.from(units)
				.where(eq(units.tenantId, tenantId))
			const productUnits = await db
				.select({ unitId: products.unitId })
				.from(products)
				.where(eq(products.tenantId, tenantId))

			expect(shopUnits).toHaveLength(1)
			expect(
				productUnits.every(row => row.unitId === shopUnits[0].unitId),
			).toBe(true)

			// COGS: every sold line is costed at its product's purchase price
			const catalog = await db
				.select({
					productId: products.productId,
					latinName: products.latinName,
				})
				.from(products)
				.where(eq(products.tenantId, tenantId))
			const purchasePriceOf = (productId: string) => {
				const latinName = catalog.find(
					row => row.productId === productId,
				)?.latinName
				const fixtureProduct = fixture.products.find(
					product => product.latinName === latinName,
				)

				return fixtureProduct?.purchasePrice ?? Number.NaN
			}

			for (const sale of sales) {
				expect(Number(sale.unitCost)).toBeCloseTo(
					purchasePriceOf(sale.productId),
					3,
				)
			}

			// cash: Daily cash holds only the primary currency (USD)
			const [usd] = await db
				.select({ currencyId: currencySettingItems.currencyId })
				.from(currencySettingItems)
				.where(
					and(
						eq(currencySettingItems.tenantId, tenantId),
						eq(currencySettingItems.isPrimary, true),
					),
				)
			const dailyCashCurrencies = await db
				.select({ currencyId: cashAccountBalances.currencyId })
				.from(cashAccountBalances)
				.innerJoin(
					cashAccounts,
					and(
						eq(cashAccounts.tenantId, cashAccountBalances.tenantId),
						eq(cashAccounts.cashAccountId, cashAccountBalances.cashAccountId),
					),
				)
				.where(
					and(
						eq(cashAccountBalances.tenantId, tenantId),
						eq(cashAccounts.type, 'daily_cash'),
					),
				)

			expect(dailyCashCurrencies.map(row => row.currencyId)).toEqual([
				usd.currencyId,
			])

			// debts through the screens' own read paths: customer list, supplier list, dashboard
			// `see` filled like the auth middleware does, from the demo's pages
			const readContext = {
				tenantId,
				userId: owner.userId,
				role: 'owner',
				allowedFields: [],
				see: [...(await getSeeSet(tenantId, 'owner'))],
			} as RequestContext
			const customerRows = (
				await controllers.customerController.getCustomers(readContext)
			).data
			const supplierRows = (
				await controllers.supplierController.getSuppliers(readContext)
			).data
			const owedBy = (name: string) =>
				customerRows.find(row => row.name === name)?.totalReceivable

			expect(owedBy(DEMO_CUSTOMER_NAMES[0])).toBeCloseTo(creditSalesTotal, 3)
			expect(owedBy(DEMO_CUSTOMER_NAMES[1])).toBe(0)
			expect(supplierRows).toHaveLength(1)
			expect(supplierRows[0].totalPayable).toBeCloseTo(purchaseTotal, 3)
			expect(
				await controllers.customerController.getDashboardPartyBalances(
					readContext,
				),
			).toEqual({
				owedToUs: expect.closeTo(creditSalesTotal, 3),
				weOwe: expect.closeTo(purchaseTotal, 3),
			})
		}, 60_000)
	}

	it('leaves no row behind when a seeded demo is deleted', async () => {
		const owner = await createEmptyDemoTenant(DEMO_SHOP_TYPE.MINIMARKET)

		await seedDemoShop({
			owner,
			shopType: DEMO_SHOP_TYPE.MINIMARKET,
			controllers,
		})

		await deleteTenantRows(owner.tenantId)

		for (const { table, tenantIdColumn } of TENANT_TABLES) {
			const [row] = await getDb()
				.select({ rows: count() })
				.from(table)
				.where(eq(tenantIdColumn, owner.tenantId))

			expect(row.rows, getTableConfig(table).name).toBe(0)
		}
	}, 60_000)
})
