import { useEffect, useMemo, useState } from 'react'

import { useGetInventoryQuery, type InventoryItem } from '../../api/apiStore'
import { offlineDb } from '../../offline/db'
import { useUser } from '../../shared/hooks/useUser'
import { getWarehouseScopeIds } from '../../shared/warehouseScope'
import { mapInventoryByProductId } from './invoiceApiMappers'

// One shared empty list: a fresh [] each render re-runs the effect below forever (view mode skips the query).
const NO_INVENTORY: InventoryItem[] = []

export const useInventoryByProductId = (enabled = true) => {
	const { user } = useUser()
	const tenantId = user?.tenantId
	const { data: inventory = NO_INVENTORY } = useGetInventoryQuery(undefined, {
		skip: !enabled || !tenantId,
		refetchOnMountOrArgChange: false,
	})
	const [offlineInventory, setOfflineInventory] =
		useState<InventoryItem[]>(NO_INVENTORY)

	useEffect(() => {
		if (!enabled || !tenantId || inventory.length > 0) {
			setOfflineInventory(NO_INVENTORY)
			return
		}

		let cancelled = false
		const scope = getWarehouseScopeIds()

		void offlineDb.inventory.toArray().then(items => {
			if (cancelled || items.length === 0) return
			const scoped =
				scope.length === 0
					? []
					: items.filter(
							item =>
								Boolean(item.warehouseId) &&
								scope.includes(String(item.warehouseId)),
						)
			setOfflineInventory(scoped as InventoryItem[])
		})

		return () => {
			cancelled = true
		}
	}, [enabled, tenantId, inventory])

	const source = inventory.length > 0 ? inventory : offlineInventory

	return useMemo(() => mapInventoryByProductId(source), [source])
}
