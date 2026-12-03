import { describe, expect, it } from 'vitest'

import { TENANT_ACCESSIBLE_PAGE } from '../shared/constants/tenantAccessiblePages'
import { resolveSeeIds, sanitizeSeeIdsForSave, SEE } from '../shared/seeCatalog'

const withCategoriesPage = [TENANT_ACCESSIBLE_PAGE.CATEGORIES]
const brandRights = [SEE.brandsAdd, SEE.brandsDelete]

describe('brand rights (under the Categories page)', () => {
	it('gives an owner both brand rights when the shop has the Categories page', () => {
		expect(resolveSeeIds('owner', withCategoriesPage, null)).toEqual(
			expect.arrayContaining(brandRights),
		)
	})

	it('does not give them to an employee whose saved rights predate them', () => {
		const see = resolveSeeIds('employee', withCategoriesPage, [
			SEE.categories,
			SEE.categoriesAdd,
			SEE.categoriesDelete,
		])

		expect(see).not.toContain(SEE.brandsAdd)
		expect(see).not.toContain(SEE.brandsDelete)
	})

	it('keeps them on save only while the Categories right is on', () => {
		expect(
			sanitizeSeeIdsForSave(withCategoriesPage, [
				SEE.categories,
				...brandRights,
			]),
		).toEqual(expect.arrayContaining(brandRights))

		expect(sanitizeSeeIdsForSave(withCategoriesPage, brandRights)).toEqual(
			expect.not.arrayContaining([SEE.brandsAdd]),
		)

		expect(sanitizeSeeIdsForSave([], [SEE.categories, ...brandRights])).toEqual(
			expect.not.arrayContaining([SEE.brandsAdd]),
		)
	})
})
