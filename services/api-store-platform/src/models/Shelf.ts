import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export const ShelfSchema = new Schema({
	shelfId: { type: String, required: true, unique: true, index: true },
	name: { type: String, required: true, index: true },
	description: { type: String },
})

tenantScopedSchema(ShelfSchema)

export const Shelf = defineModel('Shelf', ShelfSchema)
