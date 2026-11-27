import { defineModel, Schema } from '../db/modelSchema'
import { tenantScopedSchema } from '../shared/documents/tenantScopedModel'

export interface IProduct {
	tenantId: string
	productId: string
	name: string
	latinName?: string
	barcode?: string
	additionalBarcodes?: string[]
	internalCode?: string
	productFactoryCode?: string
	categoryId?: string
	supplierId?: string
	brandId?: string
	taxRate?: string
	unitId?: string
	price: {
		purchasePrice?: number
		retailPrice: number
		wholesalePrice?: number
		semiWholesalePrice?: number
		discount?: number
		currency: string
	}
	status: 'active' | 'inactive'
	attributes?: {
		color?: string
		size?: string
		weight?: string
		length?: string
		width?: string
		height?: string
		flavor?: string
		expiryDate?: string
	}
	images?: string[]
	description?: string
	aliases?: string[]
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

const ProductSchema = new Schema(
	{
		productId: {
			type: String,
			required: true,
			trim: true,
		},
		internalCode: {
			type: String,
			trim: true,
			uppercase: true,
		},
		productFactoryCode: {
			type: String,
			trim: true,
		},
		name: {
			type: String,
			required: [true, 'Product name is required'],
			trim: true,
			maxlength: [100, 'Name cannot exceed 100 characters'],
		},
		latinName: {
			type: String,
			trim: true,
			maxlength: [100, 'Latin name cannot exceed 100 characters'],
		},
		categoryId: { type: String },
		brandId: { type: String },
		supplierId: { type: String },
		barcode: {
			type: String,
		},
		additionalBarcodes: [{ type: String, trim: true }],
		unitId: {
			type: String,
		},
		taxRate: { type: String },
		price: {
			type: {
				purchasePrice: { type: Number, min: 0 },
				wholesalePrice: { type: Number, min: 0 },
				retailPrice: { type: Number, required: true, min: 0 },
				semiWholesalePrice: { type: Number, min: 0 },
				discount: { type: Number, min: 0 },
				currency: { type: String, required: true, default: 'SYP' },
			},
			required: true,
		},
		status: {
			type: String,
			enum: ['active', 'inactive'],
			default: 'active',
			required: true,
		},
		description: {
			type: String,
			trim: true,
			maxlength: [500, 'Description cannot exceed 500 characters'],
		},
		attributes: {
			color: { type: String },
			size: { type: String },
			weight: { type: String },
			length: { type: String },
			width: { type: String },
			height: { type: String },
			flavor: { type: String },
			expiryDate: { type: String },
		},
		images: [{ type: String }],
		aliases: [{ type: String, trim: true, maxlength: 100 }],
	},
	{ timestamps: true },
)

tenantScopedSchema(ProductSchema)

export const Product = defineModel('Products', ProductSchema)
