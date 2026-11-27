import { defineModel, Schema } from '../db/modelSchema'
import {
	PRODUCT_DIGEST_TYPES,
	ProductDigestType,
} from './NegativeQuantitySnapshot'

export interface INotificationRead {
	tenantId: string
	userId: string
	runAt: Date
	type: ProductDigestType
}

const NotificationReadSchema = new Schema(
	{
		tenantId: {
			type: String,
			required: [true, 'tenantId is required'],
			trim: true,
			index: true,
		},
		userId: {
			type: String,
			required: [true, 'userId is required'],
			trim: true,
		},
		runAt: {
			type: Date,
			required: true,
		},
		type: {
			type: String,
			required: [true, 'type is required'],
			enum: PRODUCT_DIGEST_TYPES,
			trim: true,
		},
	},
	{ timestamps: true },
)

export const NotificationRead = defineModel(
	'NotificationRead',
	NotificationReadSchema,
)
