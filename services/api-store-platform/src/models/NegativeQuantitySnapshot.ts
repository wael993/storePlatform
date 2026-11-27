import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export const NEGATIVE_QUANTITY_DIGEST = 'NEGATIVE_QUANTITY_DIGEST'
export const MISSING_PURCHASE_PRICE_DIGEST = 'MISSING_PURCHASE_PRICE_DIGEST'
export const MISSING_RETAIL_PRICE_DIGEST = 'MISSING_RETAIL_PRICE_DIGEST'
export const RETAIL_BELOW_PURCHASE_DIGEST = 'RETAIL_BELOW_PURCHASE_DIGEST'
export const LOW_STOCK_DIGEST = 'LOW_STOCK_DIGEST'

export const PRODUCT_DIGEST_TYPES = [
	NEGATIVE_QUANTITY_DIGEST,
	MISSING_PURCHASE_PRICE_DIGEST,
	MISSING_RETAIL_PRICE_DIGEST,
	RETAIL_BELOW_PURCHASE_DIGEST,
	LOW_STOCK_DIGEST,
] as const

export type ProductDigestType = (typeof PRODUCT_DIGEST_TYPES)[number]

export const isProductDigestType = (
	value: unknown,
): value is ProductDigestType =>
	typeof value === 'string' &&
	PRODUCT_DIGEST_TYPES.includes(value as ProductDigestType)

export interface INegativeQuantitySnapshot {
	tenantId: string
	type: ProductDigestType
	runAt: Date
	productIds: string[]
	count: number
	createdBy: {
		_id: string
		displayName: string
		role?: string
		createdAt: Date
	}
}

const NegativeQuantitySnapshotSchema = new Schema(
	{
		type: {
			type: String,
			required: true,
			enum: PRODUCT_DIGEST_TYPES,
		},
		runAt: {
			type: Date,
			required: true,
		},
		productIds: {
			type: [String],
			required: true,
		},
		count: {
			type: Number,
			required: true,
			min: 1,
		},
	},
	{ timestamps: true },
)

tenantScopedSchema(NegativeQuantitySnapshotSchema)

export const NegativeQuantitySnapshot = defineModel(
	'NegativeQuantitySnapshot',
	NegativeQuantitySnapshotSchema,
)
