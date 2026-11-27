import { randomBytes, randomUUID } from 'crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { closeDb, getDb } from '../db'
import { Doc, MapResult, mapDocs, SPECS } from '../db/docRows'
import { pgFind, pgUpdateMany } from '../db/filterQuery'
import { DailyAction } from '../models/DailyAction'
import { Invoice } from '../models/Invoice'
import { Supplier } from '../models/Supplier'
import { Product } from '../models/Products'
import { Customer } from '../models/Customer'

/**
 * pgFind / pgUpdateMany answer Mongo filters like Mongo did. The expected results
 * were recorded from a real Mongo 7 with these fixtures (PG-MIG-6, 2026-11-21).
 */
const enabled = Boolean(process.env.DATABASE_URL)
const tenantId = `t-${randomUUID()}`
const at = (day: number) => new Date(Date.UTC(2026, 0, day))

const FIXTURES: Record<string, Doc[]> = {
	DailyAction: [
		{
			actionId: 'a1',
			entryType: 'RECEIPT_ENTRY',
			customerId: 'c1',
			customerName: 'Ali',
			invoiceDate: at(1),
			exchangeRateToPrimary: 1,
		},
		{
			actionId: 'a2',
			entryType: 'PAYMENT_ENTRY',
			supplierId: 's1',
			supplierName: 'beta',
			invoiceDate: at(3),
			exchangeRateToPrimary: 2.5,
		},
		{
			actionId: 'a3',
			entryType: 'EXPENSE_ENTRY',
			invoiceDate: at(2),
			note: null,
		},
		{
			actionId: 'a4',
			entryType: 'RECEIPT_ENTRY',
			customerId: 'c2',
			customerName: 'ALINA',
		},
		{
			actionId: 'a5',
			entryType: 'OTHER_COST',
			customerId: null,
			invoiceDate: at(3),
			exchangeRateToPrimary: 0.5,
		},
	],
	Products: [
		{
			productId: 'pr1',
			name: 'Tea',
			status: 'active',
			price: { retailPrice: 5, purchasePrice: 3, currency: 'USD' },
		},
		{
			productId: 'pr2',
			name: 'pot',
			status: 'active',
			price: { retailPrice: 2, purchasePrice: 4, currency: 'SYP' },
		},
		{
			productId: 'pr3',
			name: 'Pot',
			status: 'inactive',
			price: { retailPrice: 9, currency: 'USD' },
		},
	],
	Customer: [
		{
			customerId: 'cu1',
			name: 'Ali',
			openingBalances: [
				{
					currencyId: 'usd',
					currencyCode: 'USD',
					amount: 10,
					direction: 'owed_to_us',
				},
			],
		},
		{
			customerId: 'cu2',
			name: 'Bea',
			openingBalances: [
				{
					currencyId: 'syp',
					currencyCode: 'SYP',
					amount: 5,
					direction: 'we_owe',
				},
			],
		},
		{ customerId: 'cu3', name: 'Cem' },
	],
	Supplier: [
		{ supplierId: 's1', name: 'One', aliases: ['x', 'y'] },
		{ supplierId: 's2', name: 'Two', aliases: [] },
		{ supplierId: 's3', name: 'Three' },
	],
	Invoice: [
		{
			invoiceId: 'i1',
			status: 'paid',
			items: [{ productId: 'p1', name: 'P1', quantity: 1, unitPrice: 2 }],
			currencyAmounts: [],
			tenders: [
				{
					currencyId: 'usd',
					tenderedAmount: 5,
					appliedAmount: 5,
					changeAmount: 0,
				},
			],
		},
		{
			invoiceId: 'i2',
			status: 'draft',
			items: [{ productId: 'p2', name: 'P2', quantity: 1, unitPrice: 2 }],
			currencyAmounts: [],
		},
		{ invoiceId: 'i3', items: [], currencyAmounts: [] },
	],
}

const CASES: Array<{
	model: string
	filter: Doc
	sort?: Doc
	select?: string
	/** business ids, in order; recorded from a real Mongo before it was removed */
	expected: string[]
}> = [
	{
		model: 'DailyAction',
		filter: {},
		sort: { invoiceDate: -1 },
		expected: ['a2', 'a5', 'a3', 'a1', 'a4'],
	},
	{
		model: 'DailyAction',
		filter: {},
		sort: { invoiceDate: 1 },
		expected: ['a4', 'a1', 'a3', 'a2', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { customerId: null },
		expected: ['a2', 'a3', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { customerId: { $ne: 'c1' } },
		expected: ['a2', 'a3', 'a4', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { customerId: { $in: ['c1', null] } },
		expected: ['a1', 'a2', 'a3', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { customerId: { $nin: ['c1'] } },
		expected: ['a2', 'a3', 'a4', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { supplierId: { $exists: true } },
		expected: ['a2'],
	},
	{
		model: 'DailyAction',
		filter: { supplierId: { $exists: false } },
		expected: ['a1', 'a3', 'a4', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { invoiceDate: { $gte: at(2), $lte: at(3) } },
		expected: ['a2', 'a3', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { exchangeRateToPrimary: { $gt: 0.5 } },
		expected: ['a1', 'a2'],
	},
	{ model: 'DailyAction', filter: { entryType: { $in: [] } }, expected: [] },
	{
		model: 'DailyAction',
		filter: { entryType: { $nin: [] } },
		expected: ['a1', 'a2', 'a3', 'a4', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { $or: [{ customerId: 'c1' }, { supplierId: 's1' }] },
		expected: ['a1', 'a2'],
	},
	{
		model: 'DailyAction',
		filter: { $nor: [{ entryType: 'RECEIPT_ENTRY' }] },
		expected: ['a2', 'a3', 'a5'],
	},
	{
		model: 'DailyAction',
		filter: { customerName: { $regex: '^ali', $options: 'i' } },
		expected: ['a1', 'a4'],
	},
	{
		model: 'DailyAction',
		filter: { 'createdBy._id': 'u-1' },
		select: 'actionId customerName',
		expected: ['a1', 'a2', 'a3', 'a4', 'a5'],
	},
	{
		model: 'Products',
		filter: { 'price.retailPrice': { $gte: 5 } },
		sort: { 'price.retailPrice': -1 },
		expected: ['pr3', 'pr1'],
	},
	{
		model: 'Products',
		filter: { 'price.purchasePrice': { $exists: false } },
		expected: ['pr3'],
	},
	{
		model: 'Products',
		filter: { 'price.currency': 'USD', status: 'active' },
		expected: ['pr1'],
	},
	// byte order like Mongo: 'Pot' < 'Tea' < 'pot' (language order would put 'pot' first)
	{
		model: 'Products',
		filter: {},
		sort: { name: 1 },
		expected: ['pr3', 'pr1', 'pr2'],
	},
	{
		model: 'Products',
		filter: {},
		sort: { name: -1 },
		expected: ['pr2', 'pr1', 'pr3'],
	},
	{
		model: 'Customer',
		filter: { 'openingBalances.direction': 'we_owe' },
		expected: ['cu2'],
	},
	{
		model: 'Customer',
		filter: { 'openingBalances.currencyId': { $in: ['usd', 'syp'] } },
		expected: ['cu1', 'cu2'],
	},
	// RegExp values are pattern matches (barcode collision check uses them)
	{ model: 'Products', filter: { name: /^TEA$/i }, expected: ['pr1'] },
	{
		model: 'Products',
		filter: { $or: [{ name: /^pot$/i }, { name: /^zzz$/ }] },
		expected: ['pr2', 'pr3'],
	},
	{ model: 'Products', filter: { name: /^nothing-matches$/i }, expected: [] },
	// Today's Actions filters entry types this way (buildCaseInsensitiveRegexList)
	{
		model: 'DailyAction',
		filter: {
			entryType: { $in: [/^receipt_entry$/i, /^PAYMENT_ENTRY$/i] },
		},
		expected: ['a1', 'a2', 'a4'],
	},
	{
		model: 'DailyAction',
		filter: { entryType: { $nin: [/^receipt_entry$/i] } },
		expected: ['a2', 'a3', 'a5'],
	},
	{
		model: 'Supplier',
		filter: { aliases: { $in: [/^X$/i] } },
		expected: ['s1'],
	},
	{ model: 'Supplier', filter: { aliases: /^X$/i }, expected: ['s1'] },
	{
		model: 'Supplier',
		filter: { aliases: { $regex: '^y', $options: 'i' } },
		expected: ['s1'],
	},
	{ model: 'Supplier', filter: { aliases: 'x' }, expected: ['s1'] },
	{
		model: 'Supplier',
		filter: { aliases: { $in: ['y', 'z'] } },
		expected: ['s1'],
	},
	{
		model: 'Invoice',
		filter: { 'items.productId': { $in: ['p1', 'p9'] } },
		expected: ['i1'],
	},
	{
		model: 'Invoice',
		filter: { 'tenders.currencyId': 'usd' },
		expected: ['i1'],
	},
	{
		model: 'Invoice',
		filter: { status: { $nin: ['draft', 'cancelled'] } },
		expected: ['i1', 'i3'],
	},
]

const MODELS = { DailyAction, Supplier, Invoice, Products: Product, Customer }

const BUSINESS_ID: Record<keyof typeof MODELS, string> = {
	DailyAction: 'actionId',
	Supplier: 'supplierId',
	Invoice: 'invoiceId',
	Products: 'productId',
	Customer: 'customerId',
}

describe.skipIf(!enabled)(
	'filterQuery answers Mongo filters like Mongo',
	() => {
		beforeAll(async () => {
			for (const [name, docs] of Object.entries(FIXTURES)) {
				const createdBy = { _id: 'u-1', displayName: 'Ana', createdAt: at(1) }
				const stored = docs.map(doc => ({
					_id: randomBytes(12).toString('hex'),
					tenantId,
					createdBy,
					...doc,
				}))
				const result: MapResult = {
					rows: new Map(),
					unmapped: new Map(),
					errors: [],
				}

				mapDocs(SPECS.find(s => s.model === name)!, stored, result)

				for (const [table, rows] of result.rows) {
					if (rows.length)
						await getDb()
							.insert(table)
							.values(rows as never)
				}
			}
		})

		afterAll(async () => {
			await closeDb()
		})

		it.each(CASES)(
			'$model $filter',
			async ({ model, filter, sort, select, expected }) => {
				const name = model as keyof typeof MODELS
				const found = await pgFind(MODELS[name], tenantId, filter, {
					sort,
					select,
				})

				expect(found.map(doc => doc[BUSINESS_ID[name]])).toEqual(expected)
			},
		)

		it('returns only the selected fields plus _id', async () => {
			const found = await pgFind(
				DailyAction,
				tenantId,
				{},
				{ select: 'actionId customerName' },
			)

			expect(found.map(({ _id, ...rest }) => [typeof _id, rest])).toEqual([
				['string', { actionId: 'a1', customerName: 'Ali' }],
				['string', { actionId: 'a2' }],
				['string', { actionId: 'a3' }],
				['string', { actionId: 'a4', customerName: 'ALINA' }],
				['string', { actionId: 'a5' }],
			])
		})

		it('$addToSet appends only when missing', async () => {
			for (const alias of ['y', 'z']) {
				await pgUpdateMany(
					Supplier,
					tenantId,
					{ supplierId: { $in: ['s1', 's3'] } },
					{ $addToSet: { aliases: alias } },
				)
			}

			const suppliers = await pgFind(
				Supplier,
				tenantId,
				{},
				{ sort: { supplierId: 1 } },
			)

			expect(suppliers.map(doc => doc.aliases ?? null)).toEqual([
				['x', 'y', 'z'],
				[],
				['y', 'z'],
			])
		})

		it('refuses what it cannot translate', async () => {
			await expect(
				pgFind(DailyAction, tenantId, { $where: 'x' }),
			).rejects.toThrow('unsupported')

			await expect(
				pgFind(DailyAction, tenantId, { 'foo.bar': 1 }),
			).rejects.toThrow('unsupported field')

			await expect(
				pgFind(DailyAction, tenantId, { note: { $size: 1 } }),
			).rejects.toThrow('unsupported operator')

			await expect(pgFind(DailyAction, tenantId, { note: {} })).rejects.toThrow(
				'empty operator object',
			)
		})
	},
)
