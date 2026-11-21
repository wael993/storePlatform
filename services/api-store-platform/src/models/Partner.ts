import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IPartner {
	_id: string
	tenantId: string
	name: string
	partnerId: string
	internalCode?: string
	email?: string
	phone?: string
	country?: string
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

const PartnerSchema = new Schema({
	_id: { type: String, required: true },
	name: { type: String, required: true, index: true },
	partnerId: { type: String, required: true, index: true },
	internalCode: { type: String, uppercase: true },
	email: { type: String },
	phone: { type: String },
	country: { type: String },
})

tenantScopedSchema(PartnerSchema)

export const Partner = defineModel('Partner', PartnerSchema)
