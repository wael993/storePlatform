import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IStockMoving {
	tenantId: string
	stockMovingId: string
	productId: string
	warehouseId: string
	type?:
		| 'purchase'
		| 'sale'
		| 'return_in'
		| 'return_out'
		| 'transfer_in'
		| 'transfer_out'
		| 'adjustment_in'
		| 'adjustment_out'
	quantity: number
	unitCost?: number
	referenceType: string //buying_invoice//selling_invoice
	referenceId: string //BI-1001//SI-1001
	note?: string
	createdBy: {
		_id: string
		displayName: string
		role?: string
		createdAt: Date
	}
	updatedBy?: {
		_id: string
		displayName: string
		role?: string
		updatedAt: Date
	}
}

const StockMovingSchema = new Schema({
	stockMovingId: {
		type: String,
		required: [true, 'stockMovingId is required'],
		unique: true,
		trim: true,
	},
	productId: {
		type: String,
		required: [true, 'productId is required'],
		trim: true,
	},
	warehouseId: {
		type: String,
		required: [true, 'warehouseId is required'],
		trim: true,
	},
	type: {
		type: String,
		enum: [
			'purchase',
			'sale',
			'return_in',
			'return_out',
			'transfer_in',
			'transfer_out',
			'adjustment_in',
			'adjustment_out',
		],
		required: [true, 'type is required'],
	},
	quantity: {
		type: Number,
		required: [true, 'quantity is required'],
		validate: {
			validator: (value: number) => value > 0,
			message: 'quantity must be greater than 0',
		},
	},
	unitCost: {
		type: Number,
		min: 0,
	},
	referenceType: {
		type: String,
		required: [true, 'referenceType is required'],
	},
	referenceId: {
		type: String,
		required: [true, 'referenceId is required'],
		trim: true,
	},
	note: {
		type: String,
		trim: true,
	},
})

tenantScopedSchema(StockMovingSchema)

export const StockMoving = defineModel('StockMovings', StockMovingSchema)
