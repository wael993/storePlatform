import { defineModel, Schema } from '../db/modelSchema'

export interface IRefreshToken {
	tenantId: string
	userId: string
	tokenHash: string
	ip: string
	userAgent: string
	expiresAt: Date
	createdAt: Date
}

const RefreshTokenSchema = new Schema(
	{
		tenantId: {
			type: String,
			required: true,
			index: true,
		},
		userId: {
			type: Schema.Types.ObjectId,
			ref: 'User',
			required: true,
			index: true,
		},
		tokenHash: {
			type: String,
			required: true,
			unique: true,
		},
		ip: {
			type: String,
			required: true,
		},
		userAgent: {
			type: String,
			required: true,
		},
		expiresAt: {
			type: Date,
			required: true,
			index: { expires: 0 }, // ignored; cron/cleanExpiredTokens deletes expired rows
		},
	},
	{ timestamps: true },
)

const RefreshToken = defineModel('RefreshToken', RefreshTokenSchema)

export default RefreshToken
