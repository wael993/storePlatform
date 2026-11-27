import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface ICashAccount {
	tenantId: string
	cashAccountId: string
	warehouseId: string
	/** Extensible type code, e.g. daily_cash | cash_reserve | online */
	type: string
	name: string
	isActive: boolean
	allowNegativeBalance: boolean
	/** Denormalized balances by currencyId. A missing key is zero. Must match the ledger. */
	balances: Map<string, number>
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
	createdAt: Date
	updatedAt: Date
}

const CashAccountSchema = new Schema(
	{
		cashAccountId: {
			type: String,
			required: true,
			trim: true,
		},
		warehouseId: {
			type: String,
			required: true,
			trim: true,
		},
		type: {
			type: String,
			required: true,
			trim: true,
		},
		name: {
			type: String,
			required: true,
			trim: true,
		},
		isActive: {
			type: Boolean,
			default: true,
		},
		allowNegativeBalance: {
			type: Boolean,
			default: false,
		},
		balances: {
			type: Map,
			of: Number,
			default: {},
		},
	},
	{ timestamps: true },
)

tenantScopedSchema(CashAccountSchema)

export const CashAccount = defineModel('CashAccount', CashAccountSchema)
