import { defineModel, Model, Schema } from '../db/modelSchema'

export const SUBSCRIPTION_PAYMENT_SETTINGS_ID = 'default'

export type SubscriptionPaymentMethod = {
	id: string
	name: string
	details: string
	qrUrl: string
}

export interface ISubscriptionPaymentSettings {
	settingsId: string
	contactName: string
	contactEmail: string
	contactPhone: string
	methods: SubscriptionPaymentMethod[]
	createdAt: Date
	updatedAt: Date
}

const methodSchema = new Schema(
	{
		id: { type: String, required: true, trim: true },
		name: { type: String, required: true, trim: true, maxlength: 80 },
		details: { type: String, default: '', trim: true, maxlength: 500 },
		// no maxlength: an uploaded QR is a whole data URL; normalizeStoredImage caps it at 1.2 MB
		qrUrl: { type: String, default: '', trim: true },
	},
	{ _id: false },
)

const schema = new Schema(
	{
		settingsId: {
			type: String,
			required: true,
			unique: true,
			default: SUBSCRIPTION_PAYMENT_SETTINGS_ID,
		},
		contactName: { type: String, default: '', trim: true, maxlength: 100 },
		contactEmail: { type: String, default: '', trim: true, maxlength: 120 },
		contactPhone: { type: String, default: '', trim: true, maxlength: 40 },
		methods: { type: [methodSchema], default: [] },
	},
	{ timestamps: true, versionKey: false },
)

const SubscriptionPaymentSettings: Model = defineModel(
	'SubscriptionPaymentSettings',
	schema,
)

export default SubscriptionPaymentSettings
