import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface ICurrency {
	_id: string
	currencyId: string
	tenantId: string
	name: string
	internalCode?: string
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

const CurrencySchema = new Schema({
	_id: { type: String, required: true },
	currencyId: { type: String, required: true, index: true },
	internalCode: { type: String, uppercase: true },
	name: { type: String, required: true, index: true },
})

tenantScopedSchema(CurrencySchema)

export const Currency = defineModel('Currency', CurrencySchema)
