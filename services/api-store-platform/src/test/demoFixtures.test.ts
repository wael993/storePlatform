import { describe, expect, it } from 'vitest'

import {
	DEMO_CUSTOMER_NAMES,
	DEMO_FIXTURES,
	DEMO_SALES,
} from '../apis/tenant/demoFixtures'
import { DEMO_SHOP_TYPE } from '../shared/constants/tenant.constants'

const soldQuantity = (productIndex: number) =>
	DEMO_SALES.flatMap(sale => sale.lines)
		.filter(line => line.productIndex === productIndex)
		.reduce((total, line) => total + line.quantity, 0)

describe('demo fixtures', () => {
	it('has a fixture for every shop type', () => {
		expect(Object.keys(DEMO_FIXTURES).sort()).toEqual(
			Object.values(DEMO_SHOP_TYPE).sort(),
		)
	})

	it('gives a credit sale a customer that exists', () => {
		for (const sale of DEMO_SALES.filter(sale => sale.isCredit)) {
			expect(sale.customerIndex).toBeDefined()
			expect(DEMO_CUSTOMER_NAMES[sale.customerIndex ?? -1]).toBeDefined()
		}
	})

	for (const [shopType, fixture] of Object.entries(DEMO_FIXTURES)) {
		describe(shopType, () => {
			it('has 20 to 40 products with unique names', () => {
				const { products } = fixture

				expect(products.length).toBeGreaterThanOrEqual(20)
				expect(products.length).toBeLessThanOrEqual(40)
				// product and latin names are refused when duplicated
				expect(new Set(products.map(p => p.name)).size).toBe(products.length)
				expect(new Set(products.map(p => p.latinName)).size).toBe(
					products.length,
				)
			})

			it('sells only products it bought, never more than it bought, above cost', () => {
				fixture.products.forEach((product, index) => {
					expect(product.purchasePrice, product.latinName).toBeGreaterThan(0)
					expect(product.retailPrice, product.latinName).toBeGreaterThan(
						product.purchasePrice,
					)

					expect(
						product.purchaseQuantity,
						product.latinName,
					).toBeGreaterThanOrEqual(soldQuantity(index))
				})

				for (const line of DEMO_SALES.flatMap(sale => sale.lines)) {
					expect(fixture.products[line.productIndex]).toBeDefined()
				}
			})
		})
	}
})
