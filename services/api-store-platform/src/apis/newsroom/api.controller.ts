import { v4 as uuidv4 } from 'uuid'

import { ALL_TENANTS, DbTx, inTransaction, isUniqueViolation } from '../../db'
import { insertDoc, insertDocs } from '../../db/docs'
import {
	pgCount,
	pgDeleteMany,
	pgFind,
	pgFindOne,
	pgFindOneAndUpdate,
} from '../../db/filterQuery'
import { BusinessLogicError } from '../../middleware/errorHandler'
import {
	INewsroomAdvertisement,
	INewsroomReleaseNote,
	INewsroomTopic,
	NewsroomAdvertisement,
	NewsroomChange,
	NewsroomReleaseNote,
	NewsroomTopic,
	NewsroomUserState,
} from '../../models/Newsroom'
import { ERROR_CODES } from '../../shared/errorCodes'
import {
	ADVERTISEMENT_STATUS,
	assertReleaseNoteComplete,
	assertReleaseNoteEditable,
	assertTopicUnused,
	DraftNoteInput,
	ensureNewsroomManage,
	ensureNewsroomRead,
	escapeRegex,
	countUnreadNewsroomNotes,
	isNewsroomPubliclyVisible,
	NEWSROOM_FEED_STATE_ID,
	pinnedIdsForUser,
	selectPublicNewsroomNotes,
	NEWSROOM_NOTE_STATUS,
	parseAdvertisement,
	parseDraftReleaseNote,
	parseFeedFilters,
	parseNoteListFilters,
	parseTopicName,
	publicReleaseNoteFilter,
	topicNameKey,
} from '../../shared/newsroom'
import { isPlatformSuperAdmin } from '../../shared/tenant'
import { RequestContext } from '../../shared/types'

export type NewsroomTopicView = {
	topicId: string
	name: string
	createdAt: string
	updatedAt: string
}

export type NewsroomChangeView = {
	changeId: string
	title: string
	type: string
	description: string
	image: string
	topicId: string
	topicName: string
	sortOrder: number
}

export type NewsroomReleaseNoteListItem = {
	releaseNoteId: string
	title: string
	status: string
	releaseDateTime: string | null
	topics: { topicId: string; name: string }[]
	createdAt: string
	updatedAt: string
}

export type NewsroomReleaseNoteView = NewsroomReleaseNoteListItem & {
	description: string
	version: string
	changes: NewsroomChangeView[]
}

export type NewsroomPublicListItem = {
	releaseNoteId: string
	title: string
	description: string
	releaseDateTime: string | null
	image: string
	topicName: string
	topics: { topicId: string; name: string }[]
	pinned: boolean
}

export type NewsroomPublicDetail = NewsroomPublicListItem & {
	version: string
	changes: NewsroomChangeView[]
}

export type NewsroomAdvertisementView = {
	advertisementId: string
	title: string
	body: string
	image: string
	status: string
	createdAt: string
	updatedAt: string
}

/** List rows skip the image (a data URL can be 1.2 MB); GET :id returns it. */
export type NewsroomAdvertisementListItem = Omit<
	NewsroomAdvertisementView,
	'image'
>

const mapAdvertisement = (
	advertisement: INewsroomAdvertisement,
): NewsroomAdvertisementView => ({
	advertisementId: advertisement.advertisementId,
	title: advertisement.title,
	body: advertisement.body,
	image: advertisement.image,
	status: advertisement.status,
	createdAt: advertisement.createdAt.toISOString(),
	updatedAt: advertisement.updatedAt.toISOString(),
})

const advertisementAlreadyLive = () =>
	new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.ADVERTISEMENT_ALREADY_LIVE,
		'Stop the live advertisement before sending another one.',
	)

const advertisementNotLive = () =>
	new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.ADVERTISEMENT_NOT_LIVE,
		'This advertisement is not live.',
	)

const duplicateNameError = () =>
	new BusinessLogicError(
		ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
		'A topic with this name already exists.',
	)

const noteNotFound = (action: 'update' | 'read' | 'delete') =>
	new BusinessLogicError(
		action === 'read'
			? ERROR_CODES.DOCUMENTS.DOCUMENT_READ_ERROR
			: action === 'delete'
				? ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR
				: ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
		'Release note not found.',
	)

const mapTopic = (topic: INewsroomTopic): NewsroomTopicView => ({
	topicId: topic.topicId,
	name: topic.name,
	createdAt: topic.createdAt.toISOString(),
	updatedAt: topic.updatedAt.toISOString(),
})

const toIso = (value?: Date | null): string | null =>
	value ? value.toISOString() : null

const uniqueTopics = (
	changes: { topicId: string; topicName: string }[],
): { topicId: string; name: string }[] => {
	const seen = new Set<string>()
	const topics: { topicId: string; name: string }[] = []

	for (const change of changes) {
		if (!change.topicId || seen.has(change.topicId)) continue

		seen.add(change.topicId)
		topics.push({ topicId: change.topicId, name: change.topicName })
	}

	return topics
}

const newsroomActor = (
	requestContext: RequestContext,
	kind: 'create' | 'update',
) => {
	const actor = {
		_id: requestContext.userId ?? '',
		displayName:
			`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim(),
		role: requestContext.user?.role ?? requestContext.role,
	}

	return kind === 'create'
		? { ...actor, createdAt: new Date() }
		: { ...actor, updatedAt: new Date() }
}

export default class NewsroomController {
	public async listTopics(
		requestContext: RequestContext,
	): Promise<{ data: NewsroomTopicView[] }> {
		await ensureNewsroomRead(requestContext)

		const topics = await pgFind<INewsroomTopic>(
			NewsroomTopic,
			ALL_TENANTS,
			{},
			{ sort: { name: 1 } },
		)

		return { data: topics.map(mapTopic) }
	}

	public async createTopic(
		requestBody: { name?: unknown },
		requestContext: RequestContext,
	): Promise<NewsroomTopicView> {
		await ensureNewsroomManage(requestContext)

		const name = parseTopicName(requestBody.name)
		const nameKey = topicNameKey(name)

		try {
			const topic = await insertDoc(NewsroomTopic, {
				topicId: uuidv4(),
				name,
				nameKey,
			})

			return mapTopic(topic as unknown as INewsroomTopic)
		} catch (error: unknown) {
			if (isUniqueViolation(error)) {
				throw duplicateNameError()
			}

			throw error
		}
	}

	public async updateTopic(
		topicId: string,
		requestBody: { name?: unknown },
		requestContext: RequestContext,
	): Promise<NewsroomTopicView> {
		await ensureNewsroomManage(requestContext)

		const name = parseTopicName(requestBody.name)
		const nameKey = topicNameKey(name)
		let topic: INewsroomTopic | null

		try {
			topic = await pgFindOneAndUpdate(
				NewsroomTopic,
				ALL_TENANTS,
				{ topicId },
				{ $set: { name, nameKey } },
				{ new: true },
			)
		} catch (error: unknown) {
			if (isUniqueViolation(error)) {
				throw duplicateNameError()
			}

			throw error
		}

		if (!topic) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Topic not found.',
			)
		}

		return mapTopic(topic)
	}

	public async deleteTopic(
		topicId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureNewsroomManage(requestContext)

		const topic = await pgFindOne(NewsroomTopic, ALL_TENANTS, { topicId })

		if (!topic) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_DELETE_ERROR,
				'Topic not found.',
			)
		}

		assertTopicUnused(await pgCount(NewsroomChange, ALL_TENANTS, { topicId }))

		await pgDeleteMany(NewsroomTopic, ALL_TENANTS, { topicId })
	}

	public async listReleaseNotes(
		query: Record<string, unknown>,
		requestContext: RequestContext,
	): Promise<{ data: NewsroomReleaseNoteListItem[] }> {
		await ensureNewsroomManage(requestContext)

		const filters = parseNoteListFilters(query)
		const noteFilter: Record<string, unknown> = {}

		if (filters.title) {
			noteFilter.title = { $regex: escapeRegex(filters.title), $options: 'i' }
		}

		if (filters.status) {
			noteFilter.status = filters.status
		}

		if (filters.releaseDate) {
			noteFilter.releaseDate = filters.releaseDate
		}

		if (filters.topicId) {
			const matching = await pgFind<{ releaseNoteId: string }>(
				NewsroomChange,
				ALL_TENANTS,
				{ topicId: filters.topicId },
				{ select: 'releaseNoteId' },
			)
			const ids = [...new Set(matching.map(change => change.releaseNoteId))]

			noteFilter.releaseNoteId = { $in: ids }
		}

		const notes = await pgFind<INewsroomReleaseNote>(
			NewsroomReleaseNote,
			ALL_TENANTS,
			noteFilter,
			{ sort: { releaseDateTime: -1, createdAt: -1 } },
		)

		return { data: await this.toListItems(notes) }
	}

	public async getReleaseNote(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		return this.toDetail(await this.requireNote(releaseNoteId, 'read'))
	}

	public async createReleaseNote(
		requestBody: unknown,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		const parsed = parseDraftReleaseNote(requestBody)

		await this.assertTopicsExist(parsed.changes)

		const releaseNoteId = uuidv4()
		const note = await inTransaction(undefined, async tx => {
			const created = await insertDoc(
				NewsroomReleaseNote,
				{
					releaseNoteId,
					title: parsed.title,
					description: parsed.description,
					version: parsed.version,
					contentType: 'release_note',
					status: NEWSROOM_NOTE_STATUS.DRAFT,
					releaseDateTime: parsed.releaseDateTime ?? undefined,
					releaseDate: parsed.releaseDate ?? undefined,
					createdBy: newsroomActor(requestContext, 'create'),
				},
				tx,
			)

			await this.replaceChanges(releaseNoteId, parsed, tx)

			return created as unknown as INewsroomReleaseNote
		})

		return this.toDetail(note)
	}

	public async updateReleaseNote(
		releaseNoteId: string,
		requestBody: unknown,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		const note = await this.requireNote(releaseNoteId, 'update')

		assertReleaseNoteEditable(note.status)

		const parsed = parseDraftReleaseNote(requestBody)

		await this.assertTopicsExist(parsed.changes)

		const updated = await inTransaction(undefined, async tx => {
			const saved = await this.updateNote(
				releaseNoteId,
				{
					title: parsed.title,
					description: parsed.description,
					version: parsed.version,
					releaseDateTime: parsed.releaseDateTime,
					releaseDate: parsed.releaseDate,
					updatedBy: newsroomActor(requestContext, 'update'),
				},
				tx,
			)

			await this.replaceChanges(releaseNoteId, parsed, tx)

			return saved
		})

		return this.toDetail(updated)
	}

	public async publishReleaseNote(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		const note = await this.requireNote(releaseNoteId, 'update')
		const changes = await this.loadChangeViews(releaseNoteId)

		assertReleaseNoteComplete({
			title: note.title,
			description: note.description ?? '',
			version: note.version ?? '',
			releaseDateTime: note.releaseDateTime,
			changes,
		})

		await this.assertTopicsExist(changes)

		if (note.status === NEWSROOM_NOTE_STATUS.PUBLISHED) {
			return this.toDetail(note)
		}

		return this.toDetail(
			await this.updateNote(releaseNoteId, {
				status: NEWSROOM_NOTE_STATUS.PUBLISHED,
				updatedBy: newsroomActor(requestContext, 'update'),
			}),
		)
	}

	public async unpublishReleaseNote(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		const note = await this.requireNote(releaseNoteId, 'update')

		if (note.status !== NEWSROOM_NOTE_STATUS.PUBLISHED) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Only published release notes can be unpublished.',
			)
		}

		return this.toDetail(
			await this.updateNote(releaseNoteId, {
				status: NEWSROOM_NOTE_STATUS.UNPUBLISHED,
				updatedBy: newsroomActor(requestContext, 'update'),
			}),
		)
	}

	public async deleteReleaseNote(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureNewsroomManage(requestContext)

		await this.requireNote(releaseNoteId, 'delete')
		await inTransaction(undefined, async tx => {
			await pgDeleteMany(NewsroomChange, ALL_TENANTS, { releaseNoteId }, tx)
			await pgDeleteMany(
				NewsroomUserState,
				ALL_TENANTS,
				{ newsroomItemId: releaseNoteId },
				tx,
			)

			await pgDeleteMany(
				NewsroomReleaseNote,
				ALL_TENANTS,
				{ releaseNoteId },
				tx,
			)
		})
	}

	public async duplicateReleaseNote(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<NewsroomReleaseNoteView> {
		await ensureNewsroomManage(requestContext)

		const note = await this.requireNote(releaseNoteId, 'read')
		const changes = await this.loadChangeViews(releaseNoteId)
		const copyId = uuidv4()
		const copy = await inTransaction(undefined, async tx => {
			const created = await insertDoc(
				NewsroomReleaseNote,
				{
					releaseNoteId: copyId,
					title: `${note.title} (copy)`,
					description: note.description,
					version: note.version,
					contentType: note.contentType,
					status: NEWSROOM_NOTE_STATUS.DRAFT,
					releaseDateTime: note.releaseDateTime,
					releaseDate: note.releaseDate,
					createdBy: newsroomActor(requestContext, 'create'),
				},
				tx,
			)

			await insertDocs(
				NewsroomChange,
				changes.map((change, sortOrder) => ({
					changeId: uuidv4(),
					releaseNoteId: copyId,
					title: change.title,
					...(change.type ? { type: change.type } : {}),
					description: change.description,
					image: change.image,
					topicId: change.topicId,
					sortOrder,
				})),
				tx,
			)

			return created as unknown as INewsroomReleaseNote
		})

		return this.toDetail(copy)
	}

	public async listPublicFeed(
		query: Record<string, unknown>,
		requestContext: RequestContext,
	): Promise<{ data: NewsroomPublicListItem[] }> {
		await ensureNewsroomRead(requestContext)

		const filters = parseFeedFilters(query)
		const noteFilter: Record<string, unknown> = {
			...publicReleaseNoteFilter(),
		}
		let scopedIds: string[] | undefined

		if (filters.title) {
			const rx = { $regex: escapeRegex(filters.title), $options: 'i' }

			noteFilter.$or = [{ title: rx }, { description: rx }]
		}

		if (filters.topicId) {
			const matching = await pgFind<{ releaseNoteId: string }>(
				NewsroomChange,
				ALL_TENANTS,
				{ topicId: filters.topicId },
				{ select: 'releaseNoteId' },
			)

			scopedIds = [...new Set(matching.map(change => change.releaseNoteId))]
		}

		if (filters.pinned) {
			const pins = await pgFind(
				NewsroomUserState,
				ALL_TENANTS,
				{ userId: requestContext.userId },
				{ select: 'userId newsroomItemId pinned' },
			)
			const pinIds = pinnedIdsForUser(pins, requestContext.userId ?? '')

			scopedIds = scopedIds
				? scopedIds.filter(id => pinIds.includes(id))
				: pinIds
		}

		if (scopedIds) {
			noteFilter.releaseNoteId = { $in: scopedIds }
		}

		const notes = selectPublicNewsroomNotes(
			await pgFind<INewsroomReleaseNote>(
				NewsroomReleaseNote,
				ALL_TENANTS,
				noteFilter,
				{ sort: { releaseDateTime: -1 } },
			),
		)

		return {
			data: await this.toPublicItems(notes, requestContext.userId ?? ''),
		}
	}

	public async getPublicFeedItem(
		releaseNoteId: string,
		requestContext: RequestContext,
	): Promise<NewsroomPublicDetail> {
		await ensureNewsroomRead(requestContext)

		const note = await this.requirePublicNote(releaseNoteId)
		const detail = await this.toDetail(note)
		const pin = await pgFindOne(NewsroomUserState, ALL_TENANTS, {
			userId: requestContext.userId,
			newsroomItemId: releaseNoteId,
		})

		return {
			releaseNoteId: detail.releaseNoteId,
			title: detail.title,
			description: detail.description,
			releaseDateTime: detail.releaseDateTime,
			image: detail.changes.find(change => change.image)?.image ?? '',
			topicName: detail.topics[0]?.name ?? '',
			topics: detail.topics,
			pinned: Boolean(pin?.pinned),
			version: detail.version,
			changes: detail.changes,
		}
	}

	public async pinPublicFeedItem(
		releaseNoteId: string,
		pinned: boolean,
		requestContext: RequestContext,
	): Promise<{ pinned: boolean }> {
		await ensureNewsroomRead(requestContext)
		await this.requirePublicNote(releaseNoteId)
		await pgFindOneAndUpdate(
			NewsroomUserState,
			ALL_TENANTS,
			{ userId: requestContext.userId, newsroomItemId: releaseNoteId },
			{ $set: { pinned } },
			{ upsert: true },
		)

		return { pinned }
	}

	public async visitNewsroom(
		requestContext: RequestContext,
	): Promise<{ lastVisitedAt: string }> {
		await ensureNewsroomRead(requestContext)

		const lastVisitedAt = new Date()

		await pgFindOneAndUpdate(
			NewsroomUserState,
			ALL_TENANTS,
			{ userId: requestContext.userId, newsroomItemId: NEWSROOM_FEED_STATE_ID },
			{ $set: { lastVisitedAt, pinned: false } },
			{ upsert: true },
		)

		return { lastVisitedAt: lastVisitedAt.toISOString() }
	}

	public async unreadNewsroomCount(
		requestContext: RequestContext,
	): Promise<{ count: number }> {
		await ensureNewsroomRead(requestContext)

		const visit = await pgFindOne(NewsroomUserState, ALL_TENANTS, {
			userId: requestContext.userId,
			newsroomItemId: NEWSROOM_FEED_STATE_ID,
		})
		const notes = await pgFind(
			NewsroomReleaseNote,
			ALL_TENANTS,
			publicReleaseNoteFilter(),
			{ select: 'status releaseDateTime' },
		)

		return {
			count: countUnreadNewsroomNotes(notes, visit?.lastVisitedAt),
		}
	}

	public async listAdvertisements(
		requestContext: RequestContext,
	): Promise<{ data: NewsroomAdvertisementListItem[] }> {
		await ensureNewsroomManage(requestContext)

		const advertisements = await pgFind<INewsroomAdvertisement>(
			NewsroomAdvertisement,
			ALL_TENANTS,
			{},
			{ sort: { createdAt: -1 }, select: '-image' },
		)

		return {
			data: advertisements.map(advertisement => ({
				advertisementId: advertisement.advertisementId,
				title: advertisement.title,
				body: advertisement.body,
				status: advertisement.status,
				createdAt: advertisement.createdAt.toISOString(),
				updatedAt: advertisement.updatedAt.toISOString(),
			})),
		}
	}

	public async getAdvertisement(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)

		return mapAdvertisement(await this.requireAdvertisement(advertisementId))
	}

	public async createAdvertisement(
		requestBody: unknown,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)

		const parsed = parseAdvertisement(requestBody)
		const created = await insertDoc(NewsroomAdvertisement, {
			advertisementId: uuidv4(),
			...parsed,
			status: ADVERTISEMENT_STATUS.DRAFT,
		})

		return mapAdvertisement(created as unknown as INewsroomAdvertisement)
	}

	/** Editing a live advertisement (typo fix) keeps who already saw it. */
	public async updateAdvertisement(
		advertisementId: string,
		requestBody: unknown,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)

		const parsed = parseAdvertisement(requestBody)

		return mapAdvertisement(
			await this.updateAdvertisementFields(advertisementId, parsed),
		)
	}

	public async sendAdvertisement(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)

		const advertisement = await this.requireAdvertisement(advertisementId)

		if (advertisement.status === ADVERTISEMENT_STATUS.LIVE) {
			return mapAdvertisement(advertisement)
		}

		const live = await pgFindOne(NewsroomAdvertisement, ALL_TENANTS, {
			status: ADVERTISEMENT_STATUS.LIVE,
		})

		if (live) throw advertisementAlreadyLive()

		try {
			return mapAdvertisement(
				await this.updateAdvertisementFields(advertisementId, {
					status: ADVERTISEMENT_STATUS.LIVE,
				}),
			)
		} catch (error: unknown) {
			// a parallel send won the partial unique index on status = 'live'
			if (isUniqueViolation(error)) throw advertisementAlreadyLive()

			throw error
		}
	}

	public async stopAdvertisement(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)
		await this.requireLiveAdvertisement(advertisementId)

		return mapAdvertisement(
			await this.updateAdvertisementFields(advertisementId, {
				status: ADVERTISEMENT_STATUS.STOPPED,
			}),
		)
	}

	/** Clears "seen" for everyone, so the popup comes back on each user's next load. */
	public async showAdvertisementAgain(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<NewsroomAdvertisementView> {
		await ensureNewsroomManage(requestContext)

		const advertisement = await this.requireLiveAdvertisement(advertisementId)

		await pgDeleteMany(NewsroomUserState, ALL_TENANTS, {
			newsroomItemId: advertisementId,
		})

		return mapAdvertisement(advertisement)
	}

	/** Removes the advertisement and its "seen" rows; a live one stops showing at once. */
	public async deleteAdvertisement(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<void> {
		await ensureNewsroomManage(requestContext)
		await this.requireAdvertisement(advertisementId)
		await inTransaction(undefined, async tx => {
			await pgDeleteMany(
				NewsroomUserState,
				ALL_TENANTS,
				{ newsroomItemId: advertisementId },
				tx,
			)

			await pgDeleteMany(
				NewsroomAdvertisement,
				ALL_TENANTS,
				{ advertisementId },
				tx,
			)
		})
	}

	/** The popup for this user: the live advertisement unless they confirmed it. */
	public async getCurrentAdvertisement(
		requestContext: RequestContext,
	): Promise<{ advertisement: NewsroomAdvertisementView | null }> {
		if (isPlatformSuperAdmin(requestContext.role, requestContext.tenantId)) {
			return { advertisement: null }
		}

		await ensureNewsroomRead(requestContext)

		const live = await pgFindOne<INewsroomAdvertisement>(
			NewsroomAdvertisement,
			ALL_TENANTS,
			{ status: ADVERTISEMENT_STATUS.LIVE },
		)

		if (!live) return { advertisement: null }

		const seen = await pgFindOne(NewsroomUserState, ALL_TENANTS, {
			userId: requestContext.userId,
			newsroomItemId: live.advertisementId,
			acknowledged: true,
		})

		return { advertisement: seen ? null : mapAdvertisement(live) }
	}

	public async confirmAdvertisementSeen(
		advertisementId: string,
		requestContext: RequestContext,
	): Promise<{ acknowledged: boolean }> {
		await ensureNewsroomRead(requestContext)
		await this.requireLiveAdvertisement(advertisementId)
		// upsert on the (userId, newsroomItemId) unique index: two clicks = one row
		await pgFindOneAndUpdate(
			NewsroomUserState,
			ALL_TENANTS,
			{ userId: requestContext.userId, newsroomItemId: advertisementId },
			{ $set: { acknowledged: true } },
			{ upsert: true },
		)

		return { acknowledged: true }
	}

	private async requireAdvertisement(
		advertisementId: string,
	): Promise<INewsroomAdvertisement> {
		const advertisement = await pgFindOne<INewsroomAdvertisement>(
			NewsroomAdvertisement,
			ALL_TENANTS,
			{ advertisementId },
		)

		if (!advertisement) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_READ_ERROR,
				'Advertisement not found.',
			)
		}

		return advertisement
	}

	private async requireLiveAdvertisement(
		advertisementId: string,
	): Promise<INewsroomAdvertisement> {
		const advertisement = await this.requireAdvertisement(advertisementId)

		if (advertisement.status !== ADVERTISEMENT_STATUS.LIVE) {
			throw advertisementNotLive()
		}

		return advertisement
	}

	private async updateAdvertisementFields(
		advertisementId: string,
		changes: Record<string, unknown>,
	): Promise<INewsroomAdvertisement> {
		const advertisement: INewsroomAdvertisement | null =
			await pgFindOneAndUpdate(
				NewsroomAdvertisement,
				ALL_TENANTS,
				{ advertisementId },
				{ $set: changes },
				{ new: true },
			)

		if (!advertisement) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_UPDATE_ERROR,
				'Advertisement not found.',
			)
		}

		return advertisement
	}

	private async requirePublicNote(
		releaseNoteId: string,
	): Promise<INewsroomReleaseNote> {
		const note = await pgFindOne<INewsroomReleaseNote>(
			NewsroomReleaseNote,
			ALL_TENANTS,
			{ releaseNoteId },
		)

		if (
			!note ||
			!isNewsroomPubliclyVisible(note.status, note.releaseDateTime)
		) {
			throw noteNotFound('read')
		}

		return note
	}

	private async requireNote(
		releaseNoteId: string,
		action: 'update' | 'read' | 'delete',
	): Promise<INewsroomReleaseNote> {
		const note = await pgFindOne<INewsroomReleaseNote>(
			NewsroomReleaseNote,
			ALL_TENANTS,
			{ releaseNoteId },
		)

		if (!note) {
			throw noteNotFound(action)
		}

		return note
	}

	private async updateNote(
		releaseNoteId: string,
		changes: Record<string, unknown>,
		tx?: DbTx,
	): Promise<INewsroomReleaseNote> {
		const note = await pgFindOneAndUpdate(
			NewsroomReleaseNote,
			ALL_TENANTS,
			{ releaseNoteId },
			{ $set: changes },
			{ new: true, tx },
		)

		if (!note) {
			throw noteNotFound('update')
		}

		return note
	}

	private async assertTopicsExist(
		changes: { topicId: string }[],
	): Promise<void> {
		const ids = [
			...new Set(changes.map(change => change.topicId).filter(Boolean)),
		]

		if (ids.length === 0) return

		const found = await pgFind<{ topicId: string }>(
			NewsroomTopic,
			ALL_TENANTS,
			{ topicId: { $in: ids } },
			{ select: 'topicId' },
		)
		const foundIds = new Set(found.map(topic => topic.topicId))
		const fields: Record<string, string> = {}

		changes.forEach((change, index) => {
			if (change.topicId && !foundIds.has(change.topicId)) {
				fields[`changes.${index}.topicId`] = 'Topic not found.'
			}
		})

		if (Object.keys(fields).length > 0) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Topic not found.',
				undefined,
				fields,
			)
		}
	}

	private async replaceChanges(
		releaseNoteId: string,
		parsed: DraftNoteInput,
		tx: DbTx,
	): Promise<void> {
		const incoming = parsed.changes.map((change, sortOrder) => ({
			changeId: uuidv4(),
			releaseNoteId,
			title: change.title,
			...(change.type ? { type: change.type } : {}),
			description: change.description,
			image: change.image,
			topicId: change.topicId,
			sortOrder,
		}))

		await pgDeleteMany(NewsroomChange, ALL_TENANTS, { releaseNoteId }, tx)
		await insertDocs(NewsroomChange, incoming, tx)
	}

	private async loadChangeViews(
		releaseNoteId: string,
	): Promise<NewsroomChangeView[]> {
		const changes = await pgFind(
			NewsroomChange,
			ALL_TENANTS,
			{ releaseNoteId },
			{ sort: { sortOrder: 1 } },
		)
		const topicIds = [
			...new Set(changes.map(change => change.topicId).filter(Boolean)),
		]
		const topics = topicIds.length
			? await pgFind(NewsroomTopic, ALL_TENANTS, { topicId: { $in: topicIds } })
			: []
		const names = new Map(topics.map(topic => [topic.topicId, topic.name]))

		return changes.map(change => this.mapChange(change, names))
	}

	private mapChange(
		change: {
			changeId: string
			title: string
			type?: string
			description: string
			image: string
			topicId: string
			sortOrder: number
		},
		names: Map<string, string>,
	): NewsroomChangeView {
		return {
			changeId: change.changeId,
			title: change.title,
			type: change.type ?? '',
			description: change.description,
			image: change.image,
			topicId: change.topicId,
			topicName: names.get(change.topicId) ?? '',
			sortOrder: change.sortOrder,
		}
	}

	private async toListItems(
		notes: INewsroomReleaseNote[],
	): Promise<NewsroomReleaseNoteListItem[]> {
		if (notes.length === 0) return []

		const ids = notes.map(note => note.releaseNoteId)
		const changes = await pgFind(
			NewsroomChange,
			ALL_TENANTS,
			{ releaseNoteId: { $in: ids } },
			{ sort: { sortOrder: 1 } },
		)
		const topicIds = [
			...new Set(changes.map(change => change.topicId).filter(Boolean)),
		]
		const topics = topicIds.length
			? await pgFind(NewsroomTopic, ALL_TENANTS, { topicId: { $in: topicIds } })
			: []
		const names = new Map(topics.map(topic => [topic.topicId, topic.name]))
		const byNote = new Map<string, NewsroomChangeView[]>()

		for (const change of changes) {
			const list = byNote.get(change.releaseNoteId) ?? []

			list.push(this.mapChange(change, names))
			byNote.set(change.releaseNoteId, list)
		}

		return notes.map(note => {
			const noteChanges = byNote.get(note.releaseNoteId) ?? []

			return {
				releaseNoteId: note.releaseNoteId,
				title: note.title,
				status: note.status,
				releaseDateTime: toIso(note.releaseDateTime),
				topics: uniqueTopics(noteChanges),
				createdAt: note.createdAt.toISOString(),
				updatedAt: note.updatedAt.toISOString(),
			}
		})
	}

	private async toDetail(
		note: INewsroomReleaseNote,
	): Promise<NewsroomReleaseNoteView> {
		const changes = await this.loadChangeViews(note.releaseNoteId)

		return {
			releaseNoteId: note.releaseNoteId,
			title: note.title,
			status: note.status,
			releaseDateTime: toIso(note.releaseDateTime),
			topics: uniqueTopics(changes),
			createdAt: note.createdAt.toISOString(),
			updatedAt: note.updatedAt.toISOString(),
			description: note.description,
			version: note.version,
			changes,
		}
	}

	private async toPublicItems(
		notes: INewsroomReleaseNote[],
		userId: string,
	): Promise<NewsroomPublicListItem[]> {
		if (notes.length === 0) return []

		const list = await this.toListItems(notes)
		const byId = new Map(notes.map(note => [note.releaseNoteId, note]))
		const ids = notes.map(note => note.releaseNoteId)
		const changes = await pgFind(
			NewsroomChange,
			ALL_TENANTS,
			{ releaseNoteId: { $in: ids } },
			{ sort: { sortOrder: 1 } },
		)
		const firstImage = new Map<string, string>()

		for (const change of changes) {
			if (change.image && !firstImage.has(change.releaseNoteId)) {
				firstImage.set(change.releaseNoteId, change.image)
			}
		}

		const pins = userId
			? await pgFind(
					NewsroomUserState,
					ALL_TENANTS,
					{ userId, pinned: true, newsroomItemId: { $in: ids } },
					{ select: 'newsroomItemId' },
				)
			: []
		const pinSet = new Set(pins.map(pin => pin.newsroomItemId))

		return list.map(item => {
			const note = byId.get(item.releaseNoteId)

			return {
				releaseNoteId: item.releaseNoteId,
				title: item.title,
				description: note?.description ?? '',
				releaseDateTime: item.releaseDateTime,
				image: firstImage.get(item.releaseNoteId) ?? '',
				topicName: item.topics[0]?.name ?? '',
				topics: item.topics,
				pinned: pinSet.has(item.releaseNoteId),
			}
		})
	}
}
