import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface ICashLedgerEntry {
	tenantId: string
	ledgerEntryId: string
	warehouseId: string
	cashAccountId: string
	accountType: string
	/** Currency of `amount`. */
	currencyId: string
	/** Signed amount in `currencyId`. */
	amount: number
	movementType: string
	referenceType: string
	referenceId: string
	idempotencyKey: string
	transferGroupId?: string
	reversesLedgerEntryId?: string
	reason?: string
	/** Exchange only: settings rates (primary → currency) at create time. */
	fromExchangeRateToPrimary?: number
	toExchangeRateToPrimary?: number
	createdBy: {
		_id: string
		displayName: string
		role?: string
		createdAt: Date
	}
	createdAt: Date
	updatedAt: Date
}

const CashLedgerEntrySchema = new Schema(
	{
		ledgerEntryId: {
			type: String,
			required: true,
			trim: true,
		},
		warehouseId: {
			type: String,
			required: true,
			trim: true,
		},
		cashAccountId: {
			type: String,
			required: true,
			trim: true,
		},
		accountType: {
			type: String,
			required: true,
			trim: true,
		},
		currencyId: {
			type: String,
			required: true,
			trim: true,
		},
		amount: {
			type: Number,
			required: true,
		},
		movementType: {
			type: String,
			required: true,
			trim: true,
		},
		referenceType: {
			type: String,
			required: true,
			trim: true,
		},
		referenceId: {
			type: String,
			required: true,
			trim: true,
		},
		idempotencyKey: {
			type: String,
			required: true,
			trim: true,
		},
		transferGroupId: {
			type: String,
			trim: true,
		},
		reversesLedgerEntryId: {
			type: String,
			trim: true,
		},
		reason: {
			type: String,
			trim: true,
		},
		fromExchangeRateToPrimary: Number,
		toExchangeRateToPrimary: Number,
	},
	{ timestamps: true },
)

tenantScopedSchema(CashLedgerEntrySchema)

export const CashLedgerEntry = defineModel(
	'CashLedgerEntry',
	CashLedgerEntrySchema,
)
