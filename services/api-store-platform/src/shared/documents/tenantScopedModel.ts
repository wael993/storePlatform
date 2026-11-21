import { Schema } from '../../db/modelSchema'

/** Tenant id and audit fields every tenant-owned document carries. */
export const tenantScopedSchema = (schema: Schema) => {
	schema.add({
		tenantId: {
			type: String,
			required: [true, 'tenantId is required'],
			trim: true,
		},
		createdBy: {
			type: new Schema(
				{
					_id: { type: String, required: true },
					displayName: { type: String, required: true },
					role: { type: String },
					createdAt: { type: Date, required: true },
				},
				{ _id: false },
			),
			required: true,
		},
		updatedBy: {
			_id: { type: String },
			displayName: { type: String },
			role: { type: String },
			updatedAt: { type: Date },
		},
	})
}
