import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'
import { InvoicePaymentStatus, InvoiceStatus } from '../shared/globalEnums'

export interface ISellingInvoiceItem {
	tenantId: string
	sellingInvoiceId: string
	customerId?: string
	invoiceNumber: string
	items: Array<{
		productId: string
		name: string
		quantity: number
		unitPrice: number
	}>
	status: `${InvoiceStatus}`
	paymentStatus: `${InvoicePaymentStatus}`
	paidAmount?: number
	remainingAmount?: number
	totalAmount: number
	totalTax: number
	totalDiscount: number
	totalAmountAfterDiscount: number
	totalAmountAfterTax: number
	totalAmountAfterDiscountAndTax: number
	warehouseId?: string
	notes?: string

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

const SellingInvoiceItemSchema = new Schema({
	sellingInvoiceId: { type: String, required: true, index: true },
	customerId: { type: String },
	invoiceNumber: { type: String, required: true, index: true },
	items: [
		{
			productId: { type: String },
			name: { type: String },
			quantity: { type: Number, min: 1 },
			unitPrice: { type: Number, min: 0 },
		},
	],
	totalAmount: { type: Number, required: true },
	totalTax: { type: Number, required: true },
	totalDiscount: { type: Number, required: true },
	totalAmountAfterDiscount: { type: Number, required: true },
	totalAmountAfterTax: { type: Number, required: true },
	totalAmountAfterDiscountAndTax: { type: Number, required: true },
})

tenantScopedSchema(SellingInvoiceItemSchema)

export const SellingInvoiceItem = defineModel(
	'SellingInvoiceItem',
	SellingInvoiceItemSchema,
)
