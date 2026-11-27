import { defineModel, Schema } from '../db/modelSchema'

import {
	ADVERTISEMENT_STATUS,
	AdvertisementStatus,
	NEWSROOM_CHANGE_TYPE,
	NEWSROOM_NOTE_STATUS,
	NewsroomChangeType,
	NewsroomNoteStatus,
} from '../shared/newsroom'

type NewsroomActor = {
	_id: string
	displayName: string
	role?: string
	createdAt?: Date
	updatedAt?: Date
}

export interface INewsroomTopic {
	topicId: string
	name: string
	nameKey: string
	createdAt: Date
	updatedAt: Date
}

export interface INewsroomReleaseNote {
	releaseNoteId: string
	title: string
	description: string
	version: string
	contentType: string
	status: NewsroomNoteStatus
	releaseDateTime?: Date
	releaseDate?: string
	createdBy: NewsroomActor
	updatedBy?: NewsroomActor
	createdAt: Date
	updatedAt: Date
}

export interface INewsroomChange {
	changeId: string
	releaseNoteId: string
	title: string
	type?: NewsroomChangeType
	description: string
	image: string
	topicId: string
	sortOrder: number
	createdAt: Date
	updatedAt: Date
}

export interface INewsroomUserState {
	userId: string
	newsroomItemId: string
	pinned: boolean
	lastVisitedAt?: Date
	acknowledged: boolean
	createdAt: Date
	updatedAt: Date
}

export interface INewsroomAdvertisement {
	advertisementId: string
	title: string
	body: string
	image: string
	status: AdvertisementStatus
	createdAt: Date
	updatedAt: Date
}

const TopicSchema = new Schema(
	{
		topicId: { type: String, required: true, unique: true },
		name: { type: String, required: true, trim: true },
		nameKey: { type: String, required: true, unique: true },
	},
	{ timestamps: true },
)

const ReleaseNoteSchema = new Schema(
	{
		releaseNoteId: { type: String, required: true, unique: true },
		title: { type: String, required: true, trim: true },
		description: { type: String, default: '' },
		version: { type: String, default: '', trim: true },
		contentType: { type: String, required: true, default: 'release_note' },
		status: {
			type: String,
			required: true,
			enum: Object.values(NEWSROOM_NOTE_STATUS),
			default: NEWSROOM_NOTE_STATUS.DRAFT,
		},
		releaseDateTime: { type: Date },
		releaseDate: { type: String },
		createdBy: {
			_id: String,
			displayName: String,
			role: String,
			createdAt: Date,
		},
		updatedBy: {
			_id: String,
			displayName: String,
			role: String,
			updatedAt: Date,
		},
	},
	{ timestamps: true },
)

const ChangeSchema = new Schema(
	{
		changeId: { type: String, required: true, unique: true },
		releaseNoteId: { type: String, required: true, index: true },
		title: { type: String, default: '', trim: true },
		type: {
			type: String,
			enum: Object.values(NEWSROOM_CHANGE_TYPE),
		},
		description: { type: String, default: '' },
		image: { type: String, default: '' },
		topicId: { type: String, default: '', index: true },
		sortOrder: { type: Number, required: true, default: 0 },
	},
	{ timestamps: true },
)

const UserStateSchema = new Schema(
	{
		userId: { type: String, required: true, trim: true },
		newsroomItemId: { type: String, required: true, trim: true },
		pinned: { type: Boolean, required: true, default: false },
		lastVisitedAt: { type: Date },
		acknowledged: { type: Boolean, required: true, default: false },
	},
	{ timestamps: true },
)

// "I have seen" reuses UserStateSchema: newsroomItemId = advertisementId, acknowledged = true.
const AdvertisementSchema = new Schema(
	{
		advertisementId: { type: String, required: true, unique: true },
		title: { type: String, required: true, trim: true },
		body: { type: String, required: true },
		image: { type: String, default: '' },
		status: {
			type: String,
			required: true,
			enum: Object.values(ADVERTISEMENT_STATUS),
			default: ADVERTISEMENT_STATUS.DRAFT,
		},
	},
	{ timestamps: true },
)

export const NewsroomTopic = defineModel('NewsroomTopic', TopicSchema)
export const NewsroomReleaseNote = defineModel(
	'NewsroomReleaseNote',
	ReleaseNoteSchema,
)
export const NewsroomChange = defineModel('NewsroomChange', ChangeSchema)
export const NewsroomUserState = defineModel(
	'NewsroomUserState',
	UserStateSchema,
)
export const NewsroomAdvertisement = defineModel(
	'NewsroomAdvertisement',
	AdvertisementSchema,
)
