import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IUnit {
	tenantId: string
	unitId: string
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

const UnitSchema = new Schema({
	unitId: { type: String, required: true },
	name: { type: String, required: true, trim: true, index: true },
	internalCode: { type: String, uppercase: true },
})

tenantScopedSchema(UnitSchema)

export const Unit = defineModel('Unit', UnitSchema)
