import { useState } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { Box, Flex } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { useDispatch } from 'react-redux'
import { useLogoutCurrentMutation } from '../api/apiStore'
import { logout } from '../store/user/reducer'
import TopBar from './TopBar'
import { layout, layoutCssVars } from '../theme/layout'
import { useUser } from '../shared/hooks/useUser'
import { useSee } from '../shared/hooks/useSee'
import { SEE } from '../shared/seeFlags'
import { useTenantRouteGuard } from '../shared/hooks/useTenantRouteGuard'
import { useProductCatalogSync } from '../shared/hooks/useProductCatalogSync'

import { getEnabledActions, getTenantActions } from '../shared/utils'
import { RoutePaths } from '../shared/routes'
import NoInternetBanner from './NoInternetBanner'
import OfflineSyncBanner from './OfflineSyncBanner'
import SubscriptionRenewalBanner from './SubscriptionRenewalBanner'
import { DemoBanner, DemoGuideModal, useDemoGuide } from './DemoShop'
import { getOfflineState } from '../offline/syncService'
import ProductImportGate from './productImport/ProductImportGate'
import AdvertisementPopup from './newsroom/AdvertisementPopup'

const TenantLayout = () => {
	const { t } = useTranslation()
	const [logoutCurrent, { isLoading }] = useLogoutCurrentMutation()
	const [_error, setError] = useState('')
	const dispatch = useDispatch()
	const navigate = useNavigate()

	const { user } = useUser()
	const { canSee, canSeeAny } = useSee()

	useTenantRouteGuard(user?.accessiblePages)
	useProductCatalogSync()

	const demo = user?.demo ?? null
	const demoGuide = useDemoGuide(user?.tenantId, Boolean(demo))

	const [showImportProducts, setShowImportProducts] = useState(false)
	const [importWizardSignal, setImportWizardSignal] = useState(0)

	const enabledActions = getEnabledActions()
	const tenantActions = getTenantActions(user?.accessiblePages)
	const isSettingsVisible =
		enabledActions.isSettingsEnabled &&
		tenantActions.isTenantSettingsEnabled &&
		canSee(SEE.settings)

	const {
		isProductsEnabled,
		isProjectsEnabled,
		isUsersEnabled,
		isCustomersEnabled,
		isSellingInvoicesEnabled,
		isReportsEnabled,
		isDashboardEnabled,
		isCategoriesEnabled,
		isSuppliersEnabled,
		isPartnersEnabled,
		isEmployeesEnabled,
	} = enabledActions

	const {
		isTenantProductsEnabled,
		isTenantStockCountEnabled,
		isTenantProjectsEnabled,
		isTenantUsersEnabled,
		isTenantCustomersEnabled,
		isTenantDashboardEnabled,
		isTenantSellingInvoicesEnabled,
		isTenantReportsEnabled,
		isTenantCategoriesEnabled,
		isTenantSuppliersEnabled,
		isTenantPartnersEnabled,
		isTenantEmployeesEnabled,
	} = tenantActions

	const userName = [user?.firstName, user?.lastName].filter(Boolean).join(' ')

	const topBarItems = [
		canSee(SEE.welcome) ? { label: 'Welcome', path: RoutePaths.ROOT } : null,
		isDashboardEnabled && isTenantDashboardEnabled && canSee(SEE.dashboard)
			? { label: 'Dashboard', path: RoutePaths.DASHBOARD }
			: null,
		isProductsEnabled && isTenantProductsEnabled && canSee(SEE.products)
			? { label: 'Products', path: RoutePaths.PRODUCTS }
			: null,
		isProductsEnabled &&
		isTenantProductsEnabled &&
		isTenantStockCountEnabled &&
		canSee(SEE.products) &&
		canSee(SEE.productsEditQuantity)
			? { label: 'Stock count', path: RoutePaths.STOCK_COUNT }
			: null,
		isProjectsEnabled && isTenantProjectsEnabled && canSee(SEE.projects)
			? { label: 'Projects', path: RoutePaths.PROJECTS }
			: null,
		isCustomersEnabled && isTenantCustomersEnabled && canSee(SEE.customers)
			? { label: 'Customers', path: RoutePaths.CUSTOMERS }
			: null,
		isSuppliersEnabled && isTenantSuppliersEnabled && canSee(SEE.supplier)
			? { label: 'Suppliers', path: RoutePaths.SUPPLIERS }
			: null,
		isSellingInvoicesEnabled &&
		isTenantSellingInvoicesEnabled &&
		canSee(SEE.invoices)
			? { label: 'Selling Invoices', path: RoutePaths.SELLING_INVOICES }
			: null,
		isReportsEnabled && isTenantReportsEnabled && canSee(SEE.reports)
			? { label: 'Reports', path: RoutePaths.REPORTS }
			: null,
		isCategoriesEnabled && isTenantCategoriesEnabled && canSee(SEE.categories)
			? { label: 'Classifications', path: RoutePaths.CATEGORIES }
			: null,
		isPartnersEnabled && isTenantPartnersEnabled && canSee(SEE.partners)
			? { label: 'Partners', path: RoutePaths.PARTNERS }
			: null,
		isEmployeesEnabled && isTenantEmployeesEnabled && canSee(SEE.employees)
			? { label: 'Employees', path: RoutePaths.EMPLOYEES }
			: null,
		isUsersEnabled &&
		isTenantUsersEnabled &&
		canSeeAny([SEE.usersInvite, SEE.usersList])
			? { label: 'Users', path: RoutePaths.USERS }
			: null,
	].filter(Boolean) as { label: string; path: string }[]

	const handleLogout = async () => {
		const { pendingCount } = getOfflineState()
		if (pendingCount > 0) {
			// TODO: Show a modal instead of a confirm dialog ي
			const confirmed = window.confirm(t('offline.unsyncedLogoutWarning'))
			if (!confirmed) return
		}

		setError('')
		try {
			await logoutCurrent().unwrap()
		} catch (error) {
			const err = error as { data?: { message?: string } }
			setError(err?.data?.message || 'Logout failed.')
		} finally {
			dispatch(logout())
			navigate(RoutePaths.LOGIN, { replace: true })
		}
	}

	return (
		<Flex minH="100dvh" bg="gray.50" overflowX="hidden">
			<Box flex="1" p={0} minW={0} sx={layoutCssVars}>
				<TopBar
					navItems={topBarItems}
					userName={userName || user?.email || 'User'}
					onLogout={handleLogout}
					isLogoutLoading={isLoading}
					isSettingsVisible={isSettingsVisible}
					showImportProducts={showImportProducts}
					onImportProducts={() => setImportWizardSignal(value => value + 1)}
					onDemoBadgeClick={demo ? demoGuide.open : undefined}
				/>
				<ProductImportGate
					onLaterChange={setShowImportProducts}
					openWizardSignal={importWizardSignal}
				/>
				<AdvertisementPopup />
				{/* a demo never renews: its own banner replaces the renewal one */}
				{demo ? (
					<DemoBanner endsOn={demo.endsOn} />
				) : (
					<SubscriptionRenewalBanner />
				)}
				{demo ? (
					<DemoGuideModal
						isOpen={demoGuide.isOpen}
						onClose={demoGuide.close}
						shopType={demo.shopType}
					/>
				) : null}
				<NoInternetBanner />
				<OfflineSyncBanner />
				<Box
					px={layout.contentPaddingX}
					py={layout.contentPaddingY}
					minW={0}
					maxW="100%"
				>
					<Outlet />
				</Box>
			</Box>
		</Flex>
	)
}

export default TenantLayout
