import { v4 as uuidv4 } from 'uuid'

import { Report } from '../../models/Report'
import DocumentController from '../../shared/documents/documentController'
import { COLLECTION_NAMES } from '../../shared/general'
import { getTenantContext } from '../../shared/tenant'
import { analyzeBusinessQuestion } from '../../shared/reportAi/chat'
import { runReportTool } from '../../shared/reportAi/tools'
import { ReportAiAuth } from '../../shared/reportAi/types'
import { ensureSeeForResource } from '../../shared/seePermissions'
import { ReportRequestBody, RequestContext } from '../../shared/types'

export default class ReportController {
	public constructor(private documentController: DocumentController) {}

	public async getReports(requestContext: RequestContext) {
		const reports = await this.documentController.getDocuments({
			requestContext,
			collectionName: COLLECTION_NAMES.REPORTS,
			model: Report,
			sort: { createdAt: 'desc' },
		})

		return reports.documents
	}

	public async getReport(reportId: string, requestContext: RequestContext) {
		return this.documentController.getDocumentByField(
			requestContext,
			COLLECTION_NAMES.REPORTS,
			Report,
			{ fieldName: 'reportId', fieldValue: reportId },
		)
	}

	public async postReport(
		requestBody: ReportRequestBody,
		requestContext: RequestContext,
	) {
		const reportData = {
			reportId: uuidv4(),
			name: requestBody.name,
			type: requestBody.type,
			periodStart: requestBody.periodStart,
			periodEnd: requestBody.periodEnd,
			data: requestBody.data,
		}

		const createReportResponse = await this.documentController.createDocument(
			{ collectionName: COLLECTION_NAMES.REPORTS, data: reportData },
			Report,
			requestContext,
		)

		return { _id: createReportResponse._id }
	}

	public async patchReport(
		reportId: string,
		requestBody: Partial<ReportRequestBody>,
		requestContext: RequestContext,
	) {
		return this.documentController.updateDocument(
			{ collectionName: COLLECTION_NAMES.REPORTS, id: reportId },
			requestContext,
			Report,
			requestBody,
		)
	}

	public async deleteReport(reportId: string, requestContext: RequestContext) {
		return this.documentController.deleteDocument(
			{ collectionName: COLLECTION_NAMES.REPORTS, id: reportId },
			requestContext,
			Report,
		)
	}

	public async postReportChat(
		requestBody: Record<string, unknown>,
		requestContext: RequestContext,
	) {
		await ensureSeeForResource(requestContext, COLLECTION_NAMES.REPORTS)
		const tenantId = getTenantContext(requestContext).tenantId
		const auth: ReportAiAuth = {
			role: requestContext.role,
			see: requestContext.see || [],
		}

		return analyzeBusinessQuestion(tenantId, requestBody.messages, auth)
	}

	public async getReportWatch(requestContext: RequestContext) {
		await ensureSeeForResource(requestContext, COLLECTION_NAMES.REPORTS)
		const tenantId = getTenantContext(requestContext).tenantId
		const auth: ReportAiAuth = {
			role: requestContext.role,
			see: requestContext.see || [],
		}

		return runReportTool(tenantId, 'businessWatch', {}, new Date(), auth)
	}
}
