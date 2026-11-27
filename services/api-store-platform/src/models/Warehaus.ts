import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IWarehouse {
	tenantId: string
	warehouseId: string
	name: string
	code?: string
	address?: string
	status?: 'active' | 'inactive'
	description?: string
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

const WarehouseSchema = new Schema({
	warehouseId: {
		type: String,
		required: [true, 'warehouseId is required'],
		trim: true,
	},
	name: {
		type: String,
		required: [true, 'name is required'],
		trim: true,
	},
	code: {
		type: String,
		trim: true,
	},
	address: {
		type: String,
		trim: true,
	},
	status: {
		type: String,
		enum: ['active', 'inactive'],
		default: 'active',
	},
	description: {
		type: String,
		trim: true,
	},
})

tenantScopedSchema(WarehouseSchema)

export const Warehouse = defineModel('Warehouses', WarehouseSchema)
