import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IInventory {
	tenantId: string
	inventoryId: string
	productId: string
	warehouseId: string
	shelfId?: string
	quantity?: number
	averageCost?: number
	minQuantity?: number // low stock alert
	maxQuantity?: number // overstock alert
	reservedQuantity?: number // reserved for pending projects
	availableQuantity?: number // quantity - reserved
	lastCountDate?: Date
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

const InventorySchema = new Schema(
	{
		inventoryId: {
			type: String,
			required: [true, 'inventoryId is required'],
			unique: true,
			trim: true,
			index: true,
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
		shelfId: {
			type: String,
		},
		quantity: {
			type: Number,
		},
		averageCost: {
			type: Number,
		},
		minQuantity: {
			type: Number,
		},
		maxQuantity: {
			type: Number,
		},
		reservedQuantity: {
			type: Number,
		},
		availableQuantity: {
			type: Number,
		},
		lastCountDate: {
			type: Date,
		},
	},
	{ timestamps: true },
)

tenantScopedSchema(InventorySchema)

// note: one stock row per product per warehouse. Ceiling: no cross-warehouse aggregate index; upgrade if reporting needs sum-by-product.

export const Inventory = defineModel('Inventory', InventorySchema)
