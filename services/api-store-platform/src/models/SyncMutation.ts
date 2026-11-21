import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface ISyncMutation {
	tenantId: string
	clientMutationId: string
	entity: string
	operation: string
	result?: Record<string, unknown>
	error?: string
	processedAt: Date
}

const SyncMutationSchema = new Schema(
	{
		clientMutationId: {
			type: String,
			required: true,
			trim: true,
		},
		entity: { type: String, required: true, trim: true },
		operation: { type: String, required: true, trim: true },
		result: { type: Schema.Types.Mixed },
		error: { type: String, trim: true },
		processedAt: { type: Date, default: Date.now },
	},
	{ timestamps: true },
)

tenantScopedSchema(SyncMutationSchema)

export const SyncMutation = defineModel('SyncMutation', SyncMutationSchema)

export default SyncMutation
