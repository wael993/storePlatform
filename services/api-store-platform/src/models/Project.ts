import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IProject {
	_id: string
	tenantId: string
	projectId: string
	internalCode?: string
	name: string
	contractCost?: number
	createdAt?: Date
	updatedAt?: Date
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

const ProjectSchema = new Schema(
	{
		projectId: { type: String, required: true, index: true, unique: true },
		internalCode: { type: String, uppercase: true },
		name: { type: String, required: true, index: true },
		contractCost: { type: Number, min: 0 },
	},
	{ timestamps: true },
)

tenantScopedSchema(ProjectSchema)

export const Project = defineModel('Project', ProjectSchema)
