import { useSee } from '../../shared/hooks/useSee'
import { useUser } from '../../shared/hooks/useUser'
import { SEE } from '../../shared/seeFlags'
import { getEnabledActions, getTenantActions } from '../../shared/utils'

/** Same rule as the products routes in App.tsx: product pages on for the app and the shop, and the right to see them. */
export const useCanOpenProducts = (): boolean => {
	const { canSee } = useSee()
	const { user } = useUser()

	return (
		getEnabledActions().isProductsEnabled &&
		getTenantActions(user?.accessiblePages).isTenantProductsEnabled &&
		canSee(SEE.products)
	)
}
