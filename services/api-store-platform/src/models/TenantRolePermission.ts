import { defineModel, Model, Schema } from '../db/modelSchema'
import { TenantRole } from '../shared/tenant'

export interface ITenantRolePermission {
	tenantId: string
	role: Exclude<TenantRole, 'owner'>
	see: string[]
	createdAt: Date
	updatedAt: Date
}

const TenantRolePermissionSchema = new Schema(
	{
		tenantId: { type: String, required: true, index: true, trim: true },
		role: {
			type: String,
			required: true,
			enum: ['admin', 'cashier', 'employee'],
		},
		see: { type: [String], default: [] },
	},
	{ timestamps: true },
)

const TenantRolePermission: Model = defineModel(
	'TenantRolePermission',
	TenantRolePermissionSchema,
)

export default TenantRolePermission
