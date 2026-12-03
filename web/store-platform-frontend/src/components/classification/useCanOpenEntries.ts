import { useSee } from '../../shared/hooks/useSee'
import { useUser } from '../../shared/hooks/useUser'
import { SEE } from '../../shared/seeFlags'
import { getEnabledActions, getTenantActions } from '../../shared/utils'

/**
 * Entries live on the selling invoices page: that page on for the app and the shop, and the entries right.
 * The server reads expense types and entries with the same right (`seePermissions.ts`).
 */
export const useCanOpenEntries = (): boolean => {
	const { canSee } = useSee()
	const { user } = useUser()

	return (
		getEnabledActions().isSellingInvoicesEnabled &&
		getTenantActions(user?.accessiblePages).isTenantSellingInvoicesEnabled &&
		canSee(SEE.sellingInvoicesEntriesButton)
	)
}
