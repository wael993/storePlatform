import { defineModel, Schema } from '../db/modelSchema'
import { InvoicePrintFormat } from '../shared/globalEnums'

export interface IInvoiceSettings {
	tenantId: string
	noMergeInvoiceLines: boolean
	allowOversell: boolean
	displayName?: string
	address?: string
	phone?: string
	email?: string
	taxNumber?: string
	logoUrl?: string
	qrUrl?: string
	footerNote?: string
	printFormat: InvoicePrintFormat
	createdAt: Date
	updatedAt: Date
}

const InvoiceSettingsSchema = new Schema(
	{
		tenantId: {
			type: String,
			required: [true, 'tenantId is required'],
			trim: true,
			index: true,
			unique: true,
		},
		noMergeInvoiceLines: {
			type: Boolean,
			default: false,
		},
		allowOversell: {
			type: Boolean,
			default: false,
		},
		displayName: {
			type: String,
			trim: true,
			default: '',
		},
		address: {
			type: String,
			trim: true,
			default: '',
		},
		phone: {
			type: String,
			trim: true,
			default: '',
		},
		email: {
			type: String,
			trim: true,
			default: '',
		},
		taxNumber: {
			type: String,
			trim: true,
			default: '',
		},
		logoUrl: {
			type: String,
			trim: true,
			default: '',
		},
		qrUrl: {
			type: String,
			trim: true,
			default: '',
		},
		footerNote: {
			type: String,
			trim: true,
			default: '',
		},
		printFormat: {
			type: String,
			enum: Object.values(InvoicePrintFormat),
			default: InvoicePrintFormat.A4,
		},
	},
	{ timestamps: true },
)

export default defineModel('InvoiceSettings', InvoiceSettingsSchema)
