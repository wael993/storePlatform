import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface ICategory {
	tenantId: string
	name: string
	categoryId: string
	description?: string
	parentCategoryId?: string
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

const CategorySchema = new Schema({
	name: { type: String, required: true, index: true },
	categoryId: { type: String, required: true, index: true },
	description: { type: String },
	parentCategoryId: { type: String, index: true },
})

tenantScopedSchema(CategorySchema)

export const Category = defineModel('Category', CategorySchema)
