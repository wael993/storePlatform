import { isUniqueViolation } from '../../db'
import { insertDoc } from '../../db/docs'
import {
	pgDeleteMany,
	pgFindOne,
	pgFindOneAndUpdate,
	pgUpdateMany,
} from '../../db/filterQuery'
import express from 'express'

import {
	AuthorizationError,
	BusinessLogicError,
} from '../../middleware/errorHandler'
import { Currency } from '../../models/Currency'
import CurrencySettings, {
	ICurrencySettingItem,
	ICurrencySettings,
} from '../../models/CurrencySettings'
import InvoiceSettings, { IInvoiceSettings } from '../../models/InvoiceSettings'
import { InvoicePrintFormat } from '../../shared/globalEnums'
import { normalizeStoredImage } from '../../shared/imageValue'
import {
	cloneLabelLayout,
	ILabelTemplate,
	LabelTemplate,
	SYSTEM_LABEL_LAYOUT,
	SYSTEM_LABEL_TEMPLATE_ID,
	systemLabelTemplateDto,
	toLabelTemplateDto,
	validateLabelLayout,
} from '../../models/LabelTemplate'
import UserSettings, {
	COLUMN_CONFIG_LIST_TYPES,
	IColumnConfig,
	IUserSettings,
} from '../../models/UserSettings'
import { ERROR_CODES } from '../../shared/errorCodes'
import logger from '../../shared/logger/logger'
import { redisCache } from '../../shared/cache/redisCache'
import {
	DeleteBlockReason,
	findCurrencyDeleteBlocks,
	stampDeleteAvailability,
} from '../../shared/deleteBlock'
import { getTenantContext } from '../../shared/tenant'
import { ensureSeeIds } from '../../shared/seePermissions'
import { SEE } from '../../shared/seeCatalog'
import { resolveSyncClientId } from '../../shared/uuid'
import {
	CreateCurrencyResponse,
	CurrencyRequestBody,
	RequestContext,
} from '../../shared/types'
import { buildRequestContext } from '../../shared/buildRequestContext'
import { v4 as uuidv4 } from 'uuid'
import { COLLECTION_NAMES } from '../../shared/general'
import DocumentController from '../../shared/documents/documentController'
import {
	LabelTemplateResponse,
	LabelTemplatesResponse,
} from '../../shared/types/api'

export const assertSettingsMutableWhileOnline = (
	request: Pick<express.Request, 'headers'>,
): void => {
	const raw = request.headers['x-work-mode']
	const workMode = String(Array.isArray(raw) ? raw[0] : (raw ?? ''))
		.trim()
		.toLowerCase()

	if (workMode === 'offline') {
		throw new AuthorizationError(
			ERROR_CODES.AUTHORIZATION.FORBIDDEN,
			'Settings cannot be changed while the client is in offline work mode',
		)
	}
}

export type CurrencyCatalogCollaborator = {
	postCurrency(
		requestContext: RequestContext,
		requestBody: CurrencyRequestBody,
	): Promise<CreateCurrencyResponse | null>
}

const COLUMN_CONFIG_LIST_TYPE_SET = new Set<string>(COLUMN_CONFIG_LIST_TYPES)
const MAX_COLUMN_CONFIGS = 50
const COLUMN_COLS_PATTERN = /^[A-Za-z0-9_,]+$/

const parseColumnConfigs = (input: unknown): IColumnConfig[] => {
	if (!Array.isArray(input)) {
		throw new BusinessLogicError(
			ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
			'columnConfigs must be an array',
		)
	}

	if (input.length > MAX_COLUMN_CONFIGS) {
		throw new BusinessLogicError(
			ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
			'Too many column configs',
		)
	}

	const parsed = input.map(raw => {
		if (!raw || typeof raw !== 'object') {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Invalid column config',
			)
		}

		const item = raw as Record<string, unknown>
		const name = String(item.name ?? '').trim()
		const listType = String(item.listType ?? '').trim()
		const cols = String(item.cols ?? '').trim()

		if (!name || name.length > 80) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Invalid column config name',
			)
		}

		if (!COLUMN_CONFIG_LIST_TYPE_SET.has(listType)) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Invalid column config list type',
			)
		}

		if (!cols || cols.length > 2000 || !COLUMN_COLS_PATTERN.test(cols)) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Invalid column config cols',
			)
		}

		const id = String(item.id ?? '').trim()

		return {
			id: id && id.length <= 80 ? id : uuidv4(),
			listType: listType as IColumnConfig['listType'],
			name,
			cols,
			isDefault: Boolean(item.isDefault),
		}
	})

	const seenIds = new Set<string>()

	for (const config of parsed) {
		if (seenIds.has(config.id)) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				'Duplicate column config id',
			)
		}

		seenIds.add(config.id)
	}

	const seenDefault = new Set<string>()

	for (let index = parsed.length - 1; index >= 0; index -= 1) {
		const config = parsed[index]

		if (!config.isDefault) continue

		if (seenDefault.has(config.listType)) {
			config.isDefault = false

			continue
		}

		seenDefault.add(config.listType)
	}

	return parsed
}

type SettingsHttpRequest = express.Request & {
	user?: RequestContext['user'] & {
		userId?: string
		tenantId?: string
		tenantName?: string
		role?: RequestContext['role']
	}
	allowedFields?: string[]
	see?: string[]
}

export interface InvoiceSettingsUpdateBody {
	noMergeInvoiceLines?: boolean
	allowOversell?: boolean
	displayName?: string
	address?: string
	phone?: string
	email?: string
	taxNumber?: string
	logoUrl?: string
	qrUrl?: string
	footerNote?: string
	printFormat?: unknown
}

const isInvoicePrintFormat = (value: unknown): value is InvoicePrintFormat =>
	Object.values<unknown>(InvoicePrintFormat).includes(value)

export default class SettingController {
	constructor(
		private currencyCatalog: CurrencyCatalogCollaborator,
		private documentController: DocumentController,
	) {}

	private getTenantId(requestContext: RequestContext): string {
		return getTenantContext(requestContext).tenantId
	}

	private escapeRegex(value: string): string {
		return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	}

	private getRequestContext(request: SettingsHttpRequest): RequestContext {
		return buildRequestContext(request)
	}

	public async getUserSettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			const { tenantId, userId } = request.user ?? {}

			if (!tenantId || !userId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId or userId',
				)
			}

			let userSettings = await pgFindOne(UserSettings, tenantId, {
				tenantId,
				userId,
			})

			if (!userSettings) {
				userSettings = await insertDoc(UserSettings, {
					tenantId,
					userId,
					productsPerPage: 20,
					displayLanguage: 'ar',
				})
			}

			response.status(200).json(userSettings)
		} catch (error: unknown) {
			logger.error('Error fetching user settings', error)

			throw error
		}
	}

	public async patchUserSettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			assertSettingsMutableWhileOnline(request)

			const { tenantId, userId } = request.user ?? {}
			const {
				productsPerPage,
				displayLanguage,
				defaultInvoiceCurrencyId,
				columnConfigs,
			} = request.body

			if (!tenantId || !userId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId or userId',
				)
			}

			const updateData: Partial<IUserSettings> = {}

			if (productsPerPage !== undefined) {
				updateData.productsPerPage = productsPerPage
			}

			if (displayLanguage !== undefined) {
				updateData.displayLanguage = displayLanguage
			}

			if (defaultInvoiceCurrencyId !== undefined) {
				updateData.defaultInvoiceCurrencyId =
					defaultInvoiceCurrencyId?.trim() || undefined
			}

			if (columnConfigs !== undefined) {
				updateData.columnConfigs = parseColumnConfigs(columnConfigs)
			}

			const userSettings = await pgFindOneAndUpdate(
				UserSettings,
				tenantId,
				{ userId },
				updateData,
				{ new: true, upsert: true },
			)

			response.status(200).json(userSettings)
		} catch (error: unknown) {
			logger.error('Error updating user settings', error)

			throw error
		}
	}

	public async getCurrencySettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			const { tenantId } = request.user ?? {}

			if (!tenantId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId',
				)
			}

			let currencySettings = await pgFindOne<ICurrencySettings>(
				CurrencySettings,
				tenantId,
				{
					tenantId,
				},
			)

			if (!currencySettings) {
				currencySettings = (await insertDoc(CurrencySettings, {
					tenantId,
					primaryCurrency: null,
					secondaryCurrencies: [],
				})) as unknown as ICurrencySettings
			}

			const plain = currencySettings
			const secondaryIds = (plain.secondaryCurrencies ?? []).map(
				item => item.currencyId,
			)
			const blocked = await findCurrencyDeleteBlocks(tenantId, secondaryIds)

			response.status(200).json({
				...plain,
				primaryCurrency: plain.primaryCurrency
					? {
							...plain.primaryCurrency,
							isDeletable: false,
							deleteBlockReason: DeleteBlockReason.primaryCurrency,
						}
					: null,
				secondaryCurrencies: stampDeleteAvailability(
					plain.secondaryCurrencies ?? [],
					item => item.currencyId,
					blocked,
				),
			})
		} catch (error: unknown) {
			logger.error('Error fetching currency settings', error)

			throw error
		}
	}

	public async patchCurrencySettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			assertSettingsMutableWhileOnline(request)

			const { tenantId, userId } = request.user ?? {}
			const { primaryCurrency, secondaryCurrencies } = request.body

			if (!tenantId || !userId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId or userId',
				)
			}

			const currencySettings = await this.applyCurrencySettingsUpdate(
				this.getRequestContext(request),
				{ primaryCurrency, secondaryCurrencies },
			)

			response.status(200).json(currencySettings)
		} catch (error: unknown) {
			logger.error('Error updating currency settings', error)

			throw error
		}
	}

	public async applyCurrencySettingsUpdate(
		requestContext: RequestContext,
		body: {
			primaryCurrency?: ICurrencySettingItem | null
			secondaryCurrencies?: ICurrencySettingItem[]
		},
	): Promise<ICurrencySettings> {
		// REST and sync replay both land here; the UI hides the tab without this SEE
		await ensureSeeIds(requestContext, [SEE.settingsCurrencies])

		const tenantId = this.getTenantId(requestContext)
		const { primaryCurrency, secondaryCurrencies } = body

		if (primaryCurrency && !primaryCurrency.name?.trim()) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Primary currency name is required',
			)
		}

		const normalizedPrimary: ICurrencySettingItem | null = primaryCurrency
			? {
					currencyId: resolveSyncClientId(primaryCurrency.currencyId),
					name: primaryCurrency.name.trim(),
					internalCode: primaryCurrency.internalCode?.trim() || undefined,
				}
			: null

		const normalizedSecondary: ICurrencySettingItem[] = Array.isArray(
			secondaryCurrencies,
		)
			? secondaryCurrencies
					.filter(
						(item: ICurrencySettingItem) =>
							item?.name?.trim() && Number(item.exchangeRate) > 0,
					)
					.map((item: ICurrencySettingItem) => ({
						currencyId: resolveSyncClientId(item.currencyId),
						name: item.name.trim(),
						internalCode: item.internalCode?.trim() || undefined,
						exchangeRate: Number(item.exchangeRate),
						exchangeRateUnitCurrencyId:
							item.exchangeRateUnitCurrencyId?.trim() || undefined,
					}))
			: []

		const existingSettings = await pgFindOne<ICurrencySettings>(
			CurrencySettings,
			tenantId,
			{
				tenantId,
			},
		)
		const previousSecondaryIds =
			existingSettings?.secondaryCurrencies?.map(item => item.currencyId) ?? []
		const nextSecondaryIds = new Set(
			(Array.isArray(secondaryCurrencies) ? secondaryCurrencies : [])
				.filter(
					(item: ICurrencySettingItem) =>
						item?.name?.trim() && Number(item.exchangeRate) > 0,
				)
				.map((item: ICurrencySettingItem) => item.currencyId?.trim())
				.filter((currencyId): currencyId is string => Boolean(currencyId)),
		)
		const removedSecondaryIds = previousSecondaryIds.filter(
			currencyId => currencyId && !nextSecondaryIds.has(currencyId),
		)

		if (removedSecondaryIds.length > 0) {
			const blocked = await findCurrencyDeleteBlocks(
				tenantId,
				removedSecondaryIds,
			)
			const blockedId = removedSecondaryIds.find(currencyId =>
				blocked.has(currencyId),
			)

			if (blockedId) {
				throw new BusinessLogicError(
					ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
					blocked.get(blockedId)!,
				)
			}
		}

		let resolvedPrimary: ICurrencySettingItem | null = null

		if (normalizedPrimary) {
			resolvedPrimary = await this.syncCurrencyFromSettings(
				requestContext,
				normalizedPrimary,
			)
		}

		const resolvedAll: ICurrencySettingItem[] = await Promise.all(
			normalizedSecondary.map(async item => {
				const resolved = await this.syncCurrencyFromSettings(
					requestContext,
					item,
				)

				return {
					...resolved,
					exchangeRate: item.exchangeRate,
					exchangeRateUnitCurrencyId: item.exchangeRateUnitCurrencyId,
				}
			}),
		)

		// one row per currency (primary key tenant + currency): "EUR" and "eur", or the
		// primary listed again as a secondary, resolve to the same currencyId
		const keptIds = new Set(resolvedPrimary ? [resolvedPrimary.currencyId] : [])
		const resolvedSecondary = resolvedAll.filter(item => {
			if (keptIds.has(item.currencyId)) return false

			keptIds.add(item.currencyId)

			return true
		})
		const idsToDelete = removedSecondaryIds.filter(
			currencyId => !keptIds.has(currencyId), // never delete the primary
		)

		if (idsToDelete.length > 0) {
			await this.deleteCurrenciesByIds(requestContext, idsToDelete)
		}

		const updateData: Partial<ICurrencySettings> = {
			primaryCurrency: resolvedPrimary,
			secondaryCurrencies: resolvedSecondary,
		}

		const currencySettings = await pgFindOneAndUpdate(
			CurrencySettings,
			tenantId,
			{ tenantId },
			updateData,
			{ new: true, upsert: true },
		)

		await redisCache.invalidate(tenantId)

		return currencySettings!
	}

	public async getInvoiceSettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			const { tenantId } = request.user ?? {}

			if (!tenantId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId',
				)
			}

			let invoiceSettings = await pgFindOne(InvoiceSettings, tenantId, {
				tenantId,
			})

			if (!invoiceSettings) {
				invoiceSettings = await insertDoc(InvoiceSettings, {
					tenantId,
					noMergeInvoiceLines: false,
					allowOversell: false,
				})
			}

			response.status(200).json(invoiceSettings)
		} catch (error: unknown) {
			logger.error('Error fetching invoice settings', error)

			throw error
		}
	}

	public async patchInvoiceSettings(
		request: SettingsHttpRequest,
		response: express.Response,
	): Promise<void> {
		try {
			assertSettingsMutableWhileOnline(request)

			const { tenantId, userId } = request.user ?? {}

			if (!tenantId || !userId) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
					'Missing tenantId or userId',
				)
			}

			const invoiceSettings = await this.applyInvoiceSettingsUpdate(
				this.getRequestContext(request),
				request.body,
			)

			response.status(200).json(invoiceSettings)
		} catch (error: unknown) {
			logger.error('Error updating invoice settings', error)

			throw error
		}
	}

	public async applyInvoiceSettingsUpdate(
		requestContext: RequestContext,
		body: InvoiceSettingsUpdateBody,
	): Promise<IInvoiceSettings> {
		await ensureSeeIds(requestContext, [SEE.settingsInvoice])

		const tenantId = this.getTenantId(requestContext)
		const updateData: Partial<IInvoiceSettings> = {}

		if (body.noMergeInvoiceLines !== undefined) {
			updateData.noMergeInvoiceLines = Boolean(body.noMergeInvoiceLines)
		}

		if (body.allowOversell !== undefined) {
			updateData.allowOversell = Boolean(body.allowOversell)
		}

		if (body.printFormat !== undefined) {
			if (!isInvoicePrintFormat(body.printFormat)) {
				throw new BusinessLogicError(
					ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
					`Unknown print format: ${String(body.printFormat)}`,
				)
			}

			updateData.printFormat = body.printFormat
		}

		const stringFields = [
			'displayName',
			'address',
			'phone',
			'email',
			'taxNumber',
			'logoUrl',
			'qrUrl',
			'footerNote',
		] as const

		for (const field of stringFields) {
			if (body[field] === undefined) continue

			const raw = String(body[field]).trim()

			if (field === 'logoUrl' || field === 'qrUrl') {
				const image = normalizeStoredImage(raw)

				if (raw && !image) {
					throw new BusinessLogicError(
						ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
						'Image is too large or not a direct image. Upload an image file.',
					)
				}

				updateData[field] = image

				continue
			}

			updateData[field] = raw
		}

		const invoiceSettings = await pgFindOneAndUpdate(
			InvoiceSettings,
			tenantId,
			{ tenantId },
			updateData,
			{ new: true, upsert: true },
		)

		return invoiceSettings!
	}

	public async updateUserSettingsFromSync(
		requestContext: RequestContext,
		payload: Partial<
			Pick<
				IUserSettings,
				'productsPerPage' | 'displayLanguage' | 'defaultInvoiceCurrencyId'
			>
		>,
	): Promise<Record<string, unknown>> {
		const tenantContext = getTenantContext(requestContext)
		const updateData: Partial<IUserSettings> = {}

		if (payload.productsPerPage !== undefined) {
			updateData.productsPerPage = payload.productsPerPage
		}

		if (payload.displayLanguage !== undefined) {
			updateData.displayLanguage = payload.displayLanguage
		}

		if (payload.defaultInvoiceCurrencyId !== undefined) {
			updateData.defaultInvoiceCurrencyId =
				payload.defaultInvoiceCurrencyId?.trim() || undefined
		}

		const userSettings = await pgFindOneAndUpdate(
			UserSettings,
			tenantContext.tenantId,
			{ userId: requestContext.userId },
			updateData,
			{ new: true, upsert: true },
		)

		return (userSettings ?? {}) as Record<string, unknown>
	}

	private async syncCurrencyFromSettings(
		requestContext: RequestContext,
		currency: Pick<
			ICurrencySettingItem,
			'currencyId' | 'name' | 'internalCode'
		>,
	): Promise<
		Pick<ICurrencySettingItem, 'currencyId' | 'name' | 'internalCode'>
	> {
		const tenantContext = getTenantContext(requestContext)
		const normalizedName = currency.name.trim()
		const normalizedCode =
			currency.internalCode?.trim().toUpperCase() || undefined

		const existing =
			(await this.findCurrencyForSettings(
				tenantContext.tenantId,
				currency.currencyId,
				normalizedCode,
				normalizedName,
			)) ?? null

		if (existing) {
			const nameChanged = existing.name !== normalizedName
			const codeChanged =
				(existing.internalCode ?? undefined) !== normalizedCode

			if (nameChanged || codeChanged) {
				if (normalizedCode) {
					const conflictingCode = await pgFindOne(
						Currency,
						tenantContext.tenantId,
						{
							internalCode: normalizedCode,
							currencyId: { $ne: existing.currencyId },
						},
					)

					if (conflictingCode) {
						throw new BusinessLogicError(
							ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
							'Currency code already exists in this tenant.',
						)
					}
				}

				await pgFindOneAndUpdate(
					Currency,
					tenantContext.tenantId,
					{ currencyId: existing.currencyId },
					{
						$set: {
							name: normalizedName,
							internalCode: normalizedCode,
							updatedBy: {
								_id: requestContext.userId ?? '',
								displayName:
									`${requestContext.user?.firstName ?? ''} ${requestContext.user?.lastName ?? ''}`.trim(),
								updatedAt: new Date(),
							},
						},
					},
					{ new: true },
				)
			}

			return {
				currencyId: existing.currencyId,
				name: normalizedName,
				internalCode: normalizedCode,
			}
		}

		await this.currencyCatalog.postCurrency(requestContext, {
			currencyId: currency.currencyId,
			name: normalizedName,
			internalCode: normalizedCode,
		})

		return {
			currencyId: currency.currencyId,
			name: normalizedName,
			internalCode: normalizedCode,
		}
	}

	private async findCurrencyForSettings(
		tenantId: string,
		currencyId: string,
		internalCode?: string,
		name?: string,
	) {
		const existingById = await pgFindOne(Currency, tenantId, { currencyId })

		if (existingById) {
			return existingById
		}

		if (internalCode) {
			const existingByCode = await pgFindOne(Currency, tenantId, {
				internalCode,
			})

			if (existingByCode) {
				return existingByCode
			}
		}

		if (name) {
			const existingByName = await pgFindOne(Currency, tenantId, {
				name: new RegExp(`^${this.escapeRegex(name)}$`, 'i'),
			})

			if (existingByName) {
				return existingByName
			}
		}

		return null
	}

	private async deleteCurrenciesByIds(
		requestContext: RequestContext,
		currencyIds: string[],
	): Promise<void> {
		const tenantContext = getTenantContext(requestContext)

		await pgDeleteMany(Currency, tenantContext.tenantId, {
			currencyId: { $in: currencyIds },
		})
	}

	private assertOwnerOrAdmin(requestContext: RequestContext): void {
		if (!(requestContext.see || []).includes('settings.products')) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'Role cannot see product settings.',
			)
		}
	}

	private parseTemplateLayout(layout: unknown) {
		try {
			return validateLabelLayout(layout)
		} catch (error: unknown) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.FIELD_IN_NOT_VALID_FORMAT,
				error instanceof Error ? error.message : 'Invalid layout',
			)
		}
	}

	private async listCustomTemplates(requestContext: RequestContext) {
		const templates = await this.documentController.getDocuments({
			requestContext,
			collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
			model: LabelTemplate,
			sort: { createdAt: 1 },
		})

		return templates.documents as ILabelTemplate[]
	}

	private async requireCustomTemplate(
		requestContext: RequestContext,
		templateId: string,
	): Promise<ILabelTemplate> {
		const template =
			await this.documentController.getDocumentByField<ILabelTemplate>(
				requestContext,
				COLLECTION_NAMES.LABEL_TEMPLATES,
				LabelTemplate,
				{ fieldName: 'templateId', fieldValue: templateId },
			)

		if (!template) {
			throw new BusinessLogicError(
				ERROR_CODES.DOCUMENTS.DOCUMENT_READ_ERROR,
				'Label template not found',
			)
		}

		return template
	}

	public async getLabelTemplates(
		requestContext: RequestContext,
	): Promise<LabelTemplatesResponse> {
		this.getTenantId(requestContext)

		const templates = await this.documentController.getDocuments({
			requestContext,
			collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
			model: LabelTemplate,
			sort: { createdAt: 1 },
		})

		const isDefault = templates.documents.some(template => template.isDefault)
		const data = [
			systemLabelTemplateDto(!isDefault),
			...templates.documents.map(toLabelTemplateDto),
		]
		const response: LabelTemplatesResponse = {
			data,
			totalCount: templates.documents.length,
		}

		return {
			data: response.data,
			totalCount: response.totalCount,
		}
	}

	public async createLabelTemplate(
		requestContext: RequestContext,
		body: { name?: unknown; layout?: unknown },
	): Promise<LabelTemplateResponse> {
		this.assertOwnerOrAdmin(requestContext)
		this.getTenantId(requestContext)

		const name = String(body?.name ?? '').trim()

		if (!name) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Template name is required',
			)
		}

		const templateId = uuidv4()

		await this.documentController.createDocument(
			{
				collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
				data: {
					templateId,
					name,
					isDefault: false,
					layout: this.parseTemplateLayout(
						body?.layout ?? cloneLabelLayout(SYSTEM_LABEL_LAYOUT),
					),
				},
			},
			LabelTemplate,
			requestContext,
		)

		return toLabelTemplateDto(
			await this.requireCustomTemplate(requestContext, templateId),
		)
	}

	public async patchLabelTemplate(
		requestContext: RequestContext,
		templateId: string,
		body: { name?: unknown; layout?: unknown },
	): Promise<LabelTemplateResponse> {
		this.assertOwnerOrAdmin(requestContext)
		this.getTenantId(requestContext)

		if (!templateId) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Missing tenantId or templateId',
			)
		}

		if (templateId === SYSTEM_LABEL_TEMPLATE_ID) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'System default template cannot be edited',
			)
		}

		const template = await this.requireCustomTemplate(
			requestContext,
			templateId,
		)
		const name =
			body?.name !== undefined ? String(body.name).trim() : template.name

		if (!name) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Template name is required',
			)
		}

		await this.documentController.updateDocument(
			{
				collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
				id: templateId,
			},
			requestContext,
			LabelTemplate,
			{
				name,
				layout:
					body?.layout !== undefined
						? this.parseTemplateLayout(body.layout)
						: template.layout,
			},
		)

		return toLabelTemplateDto(
			await this.requireCustomTemplate(requestContext, templateId),
		)
	}

	public async deleteLabelTemplate(
		requestContext: RequestContext,
		templateId: string,
	): Promise<void> {
		this.assertOwnerOrAdmin(requestContext)
		this.getTenantId(requestContext)

		if (!templateId) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Missing tenantId or templateId',
			)
		}

		if (templateId === SYSTEM_LABEL_TEMPLATE_ID) {
			throw new AuthorizationError(
				ERROR_CODES.AUTHORIZATION.FORBIDDEN,
				'System default template cannot be deleted',
			)
		}

		const template = await this.requireCustomTemplate(
			requestContext,
			templateId,
		)

		if (template.isDefault) {
			throw new BusinessLogicError(
				ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
				'Default template cannot be deleted',
			)
		}

		await this.documentController.deleteDocument(
			{
				collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
				id: templateId,
			},
			requestContext,
			LabelTemplate,
		)
	}

	public async duplicateLabelTemplate(
		requestContext: RequestContext,
		templateId: string,
	): Promise<LabelTemplateResponse> {
		this.assertOwnerOrAdmin(requestContext)
		this.getTenantId(requestContext)

		if (!templateId) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Missing tenantId or templateId',
			)
		}

		const source: LabelTemplateResponse =
			templateId === SYSTEM_LABEL_TEMPLATE_ID
				? systemLabelTemplateDto(false)
				: toLabelTemplateDto(
						await this.requireCustomTemplate(requestContext, templateId),
					)

		const copyId = uuidv4()

		await this.documentController.createDocument(
			{
				collectionName: COLLECTION_NAMES.LABEL_TEMPLATES,
				data: {
					templateId: copyId,
					name: `${source.name} copy`,
					isDefault: false,
					layout: cloneLabelLayout(source.layout),
				},
			},
			LabelTemplate,
			requestContext,
		)

		return toLabelTemplateDto(
			await this.requireCustomTemplate(requestContext, copyId),
		)
	}

	public async setDefaultLabelTemplate(
		requestContext: RequestContext,
		templateId: string,
	): Promise<{ templates: LabelTemplateResponse[] }> {
		this.assertOwnerOrAdmin(requestContext)

		const tenantId = this.getTenantId(requestContext)

		if (!templateId) {
			throw new BusinessLogicError(
				ERROR_CODES.VALIDATION.REQUIRED_FIELD_MISSING,
				'Missing tenantId or templateId',
			)
		}

		if (templateId === SYSTEM_LABEL_TEMPLATE_ID) {
			await pgUpdateMany(
				LabelTemplate,
				tenantId,
				{},
				{ $set: { isDefault: false } },
			)
		} else {
			await this.requireCustomTemplate(requestContext, templateId)
			await pgUpdateMany(
				LabelTemplate,
				tenantId,
				{},
				{ $set: { isDefault: false } },
			)

			try {
				await pgUpdateMany(
					LabelTemplate,
					tenantId,
					{ templateId },
					{ $set: { isDefault: true } },
				)
			} catch (error: unknown) {
				// partial unique index: one default template per tenant
				if (isUniqueViolation(error)) {
					throw new BusinessLogicError(
						ERROR_CODES.BUSINESS_LOGIC.GENERAL_BUSINESS_LOGIC_ERROR,
						'Another template is already the default',
					)
				}

				throw error
			}
		}

		const templates = await this.listCustomTemplates(requestContext)
		const hasCustomDefault = templates.some(template => template.isDefault)

		return {
			templates: [
				systemLabelTemplateDto(!hasCustomDefault),
				...templates.map(toLabelTemplateDto),
			],
		}
	}
}
