import { describe, expect, it } from 'vitest'

import { TENANT_ACCESSIBLE_PAGE } from '../shared/constants/tenantAccessiblePages'
import { resolveSeeIds, sanitizeSeeIdsForSave, SEE } from '../shared/seeCatalog'

const withCategoriesPage = [TENANT_ACCESSIBLE_PAGE.CATEGORIES]
const brandAndUnitRights = [
	SEE.brandsAdd,
	SEE.brandsDelete,
	SEE.unitsAdd,
	SEE.unitsDelete,
]

describe('brand and unit rights (under the Categories page)', () => {
	it('gives an owner the brand and unit rights when the shop has the Categories page', () => {
		expect(resolveSeeIds('owner', withCategoriesPage, null)).toEqual(
			expect.arrayContaining(brandAndUnitRights),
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
		expect(see).not.toContain(SEE.unitsDelete)
	})

	it('keeps them on save only while the Categories right is on', () => {
		expect(
			sanitizeSeeIdsForSave(withCategoriesPage, [
				SEE.categories,
				...brandAndUnitRights,
			]),
		).toEqual(expect.arrayContaining(brandAndUnitRights))

		expect(
			sanitizeSeeIdsForSave(withCategoriesPage, brandAndUnitRights),
		).toEqual(expect.not.arrayContaining([SEE.brandsAdd]))

		expect(
			sanitizeSeeIdsForSave([], [SEE.categories, ...brandAndUnitRights]),
		).toEqual(expect.not.arrayContaining([SEE.brandsAdd]))
	})
})
