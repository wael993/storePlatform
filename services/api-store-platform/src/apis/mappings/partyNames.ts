import { pgFind } from '../../db/filterQuery'
import { Customer } from '../../models/Customer'
import { Partner } from '../../models/Partner'
import { Supplier } from '../../models/Supplier'
import { COLLECTION_NAMES } from '../../shared/general'
import { ensureTenantAccess, getTenantContext } from '../../shared/tenant'
import type { RequestContext } from '../../shared/types'

/** `GET /customers|suppliers|partners?view=names`: pickers need the names, not every balance. */
export const PARTY_LIST_VIEW_NAMES = 'names'

const PARTY_NAME_SOURCES = {
	customer: {
		collectionName: COLLECTION_NAMES.CUSTOMERS,
		model: Customer,
		idField: 'customerId',
	},
	supplier: {
		collectionName: COLLECTION_NAMES.SUPPLIERS,
		model: Supplier,
		idField: 'supplierId',
	},
	partner: {
		collectionName: COLLECTION_NAMES.PARTNERS,
		model: Partner,
		idField: 'partnerId',
	},
} as const

type PartyKind = keyof typeof PARTY_NAME_SOURCES

export type PartyNameRow<Kind extends PartyKind> = Record<
	(typeof PARTY_NAME_SOURCES)[Kind]['idField'],
	string
> & { name: string; internalCode?: string }

/**
 * Id, name and internal code of every party of one kind, newest first like the full list.
 * Same access check as the full list; no ledger is read.
 */
export const loadPartyNames = async <Kind extends PartyKind>(
	requestContext: RequestContext,
	kind: Kind,
): Promise<{ data: Array<PartyNameRow<Kind>>; totalCount: number }> => {
	const { collectionName, model, idField } = PARTY_NAME_SOURCES[kind]

	await ensureTenantAccess(requestContext, collectionName)
	const rows = await pgFind<Record<string, string | undefined>>(
		model,
		getTenantContext(requestContext).tenantId,
		{},
		{ select: `${idField} name internalCode`, sort: { createdAt: -1 } },
	)
	// pgFind adds `_id` to every select; the pickers need only these three
	const data = rows.map(
		row =>
			({
				[idField]: row[idField],
				name: row.name,
				internalCode: row.internalCode,
			}) as PartyNameRow<Kind>,
	)

	return { data, totalCount: data.length }
}
