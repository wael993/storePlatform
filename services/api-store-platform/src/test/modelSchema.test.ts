import { describe, expect, it } from 'vitest'

import {
	buildDocument,
	defineModel,
	isObjectId,
	Schema,
	ValidationError,
} from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

const Line = new Schema({
	productId: { type: String, required: true, trim: true },
	quantity: { type: Number, required: true, min: 0 },
})

const Order = defineModel(
	'ModelSchemaTestOrder',
	new Schema(
		{
			code: { type: String, required: true, trim: true, uppercase: true },
			email: { type: String, lowercase: true, trim: true },
			status: { type: String, enum: ['open', 'paid'], default: 'open' },
			total: { type: Number, min: 0 },
			isLocked: { type: Boolean, default: false },
			tags: { type: [String] },
			lines: { type: [Line] },
			price: { retail: { type: Number, min: 0 }, currency: String },
			balances: { type: Map, of: Number, default: {} },
		},
		{ timestamps: true },
	),
)

const build = (payload: Record<string, unknown>) =>
	buildDocument(Order, payload, { isNew: true })

describe('buildDocument', () => {
	it('trims, changes case, casts and fills defaults', () => {
		const doc = build({
			code: '  ab-1 ',
			email: ' Ana@Example.COM ',
			total: '12.50',
			isLocked: 'yes',
		})

		expect(doc).toMatchObject({
			code: 'AB-1',
			email: 'ana@example.com',
			total: 12.5,
			isLocked: true,
			status: 'open',
			tags: [],
			lines: [],
		})

		expect(isObjectId(doc._id)).toBe(true)
		expect(doc.createdAt).toBeInstanceOf(Date)
		expect(doc.updatedAt).toEqual(doc.createdAt)
	})

	it('drops fields the schema does not know and empty nested objects', () => {
		const doc = build({ code: 'A', hacker: true, price: { secret: 1 } })

		expect(doc).not.toHaveProperty('hacker')
		expect(doc).not.toHaveProperty('price')
		expect(doc.balances).toEqual({}) // a map stays, like in Mongoose
	})

	it('gives every array subdocument its own id and keeps a given one', () => {
		const keptId = '507f1f77bcf86cd799439011'
		const doc = build({
			code: 'A',
			lines: [
				{ productId: ' p1 ', quantity: 1 },
				{ _id: keptId, productId: 'p2', quantity: '2' },
			],
		})
		const lines = doc.lines as Array<Record<string, unknown>>

		expect(lines[0]).toMatchObject({ productId: 'p1', quantity: 1 })
		expect(isObjectId(lines[0]._id)).toBe(true)
		expect(lines[1]).toEqual({ _id: keptId, productId: 'p2', quantity: 2 })
	})

	it('expands dotted keys into nested fields', () => {
		expect(build({ code: 'A', 'price.retail': '3' }).price).toEqual({
			retail: 3,
		})
	})

	it('refuses a negative amount, an unknown status and a missing code', () => {
		const attempt = () =>
			build({ total: -1, status: 'stolen', lines: [{ quantity: -2 }] })

		expect(attempt).toThrow(ValidationError)

		try {
			attempt()
		} catch (error) {
			expect(
				(error as ValidationError).issues.map(issue => issue.path).sort(),
			).toEqual([
				'code',
				'lines.0.productId',
				'lines.0.quantity',
				'status',
				'total',
			])
		}
	})

	it('refuses a value that cannot be cast', () => {
		expect(() => build({ code: 'A', total: 'abc' })).toThrow(
			'Cast to Number failed',
		)

		expect(() => build({ code: 'A', isLocked: 'maybe' })).toThrow(
			'Cast to Boolean failed',
		)
	})

	it('on update checks only the changed paths, so old records stay editable', () => {
		const oldRecordWithoutCode = { total: 5 }

		expect(
			buildDocument(
				Order,
				{ ...oldRecordWithoutCode, total: 7 },
				{ isNew: false, onlyPaths: ['total'] },
			),
		).toMatchObject({ total: 7 })

		expect(() =>
			buildDocument(
				Order,
				{ ...oldRecordWithoutCode, total: -7 },
				{ isNew: false, onlyPaths: ['total'] },
			),
		).toThrow(ValidationError)
	})

	it('refuses a schema option it does not implement', () => {
		expect(
			() => new Schema({ name: { type: String, get: () => 'x' } }),
		).toThrow('unsupported option "get" at name')
	})

	it('keeps the UUID id of a row the SQL stock code created', () => {
		const id = '0b9c6f0e-3a7e-4f6b-9a63-2f1d8c4e5a71'

		expect(build({ _id: id, code: 'A' })._id).toBe(id)
	})

	it('keeps a plain user id in createdBy when the model declares it as a string', () => {
		const schema = new Schema({ createdBy: { type: String, required: true } })

		tenantScopedSchema(schema)
		const Note = defineModel('ModelSchemaTestNote', schema)

		const doc = buildDocument(
			Note,
			{ tenantId: 't1', createdBy: 'user-1' },
			{ isNew: true },
		)

		expect(doc.createdBy).toBe('user-1')
	})
})
