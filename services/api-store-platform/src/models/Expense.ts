import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IExpense {
	_id: string
	expenseId: string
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

const ExpenseSchema = new Schema(
	{
		_id: { type: String, required: true },
		expenseId: { type: String, required: true, index: true },
		name: { type: String, required: true, trim: true, index: true },
		internalCode: { type: String, uppercase: true },
	},
	{ timestamps: true },
)

tenantScopedSchema(ExpenseSchema)

export const Expense = defineModel('Expense', ExpenseSchema)
