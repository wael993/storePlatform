import { randomUUID } from 'crypto'
import { afterAll, describe, expect, it } from 'vitest'

import SellingInvoiceController from '../apis/selling-invoice/api.controller'
import { closeDb } from '../db'
import { insertDoc } from '../db/docs'
import { Category } from '../models/Category'
import { Product } from '../models/Products'
import type { ProductProfitAggregate } from '../shared/sellingInvoiceProfit'
import type { RequestContext } from '../shared/types'

const enabled = Boolean(process.env.DATABASE_URL)
const actor = { _id: 'u-1', displayName: 'Ana', createdAt: new Date() }

const product = (tenantId: string, productId: string, categoryId?: string) =>
	insertDoc(Product, {
		tenantId,
		productId,
		name: productId,
		categoryId,
		price: { retailPrice: 1, currency: 'USD' },
		createdBy: actor,
	})

const aggregate = (productId: string, revenue: number) =>
	[
		productId,
		{
			productId,
			productName: productId,
			quantitySold: 1,
			revenue,
			cogs: 0,
			profit: revenue,
		},
	] as const

describe.skipIf(!enabled)('dashboard sales by category (Postgres)', () => {
	afterAll(closeDb)

	it('groups net sales by live category and puts missing or deleted categories in one slice', async () => {
		const tenantId = `t-${randomUUID()}`

		await insertDoc(Category, {
			tenantId,
			categoryId: 'drinks',
			name: 'Drinks',
			createdBy: actor,
		})

		await product(tenantId, 'coke', 'drinks')
		await product(tenantId, 'tea', 'drinks')
		await product(tenantId, 'old', 'deleted-category')
		await product(tenantId, 'loose')
		await product(tenantId, 'unsold', 'drinks')

		// The controller's collaborators are not used by this read.
		const controller = new SellingInvoiceController({} as never, {} as never)
		const categories = await controller['salesByCategory'](
			{ tenantId, role: 'owner', userId: 'u-1' } as RequestContext,
			new Map<string, ProductProfitAggregate>([
				aggregate('coke', 30),
				aggregate('tea', 20),
				aggregate('old', 15),
				aggregate('loose', 10),
				aggregate('unsold', 0),
			]),
		)

		expect(categories).toEqual([
			{ categoryId: 'drinks', categoryName: 'Drinks', sales: 50 },
			{ categoryId: null, categoryName: '', sales: 25 },
		])
	})
})
