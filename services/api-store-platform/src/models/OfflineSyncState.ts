import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IOfflineSyncState {
	tenantId: string
	nextBlockStart: number
	minOnlineInvoiceNumber: number
	buyingNextBlockStart?: number
	minOnlineBuyingInvoiceNumber?: number
}

const OfflineSyncStateSchema = new Schema(
	{
		nextBlockStart: {
			type: Number,
			required: true,
			default: 1,
		},
		minOnlineInvoiceNumber: {
			type: Number,
			required: true,
			default: 1,
		},
		buyingNextBlockStart: {
			type: Number,
			required: false,
		},
		minOnlineBuyingInvoiceNumber: {
			type: Number,
			required: false,
		},
	},
	{ timestamps: true },
)

tenantScopedSchema(OfflineSyncStateSchema)

export const OfflineSyncState = defineModel(
	'OfflineSyncState',
	OfflineSyncStateSchema,
)

export default OfflineSyncState
