import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import {
	Box,
	Button,
	Divider,
	Flex,
	Heading,
	Stack,
	Text,
} from '@chakra-ui/react'
import { useDispatch } from 'react-redux'
import { useLogoutCurrentMutation } from '../api/apiStore'
import { logout } from '../store/user/reducer'
import { getEnabledActions, getTenantActions } from '../shared/utils'
import { RoutePaths, routeLabelKeys } from '../shared/routes'
import TopBar from './TopBar'
import { layout, layoutCssVars } from '../theme/layout'
import { useUser } from '../shared/hooks/useUser'
import { useTenantRouteGuard } from '../shared/hooks/useTenantRouteGuard'
import { useTranslation } from 'react-i18next'

const navStyle = ({ isActive }: { isActive: boolean }) => ({
	display: 'block',
	padding: '0.9rem 1rem',
	borderRadius: '0.9rem',
	fontWeight: 600,
	border: '1px solid',
	borderColor: isActive ? 'rgba(144, 205, 244, 1)' : 'transparent',
	background: isActive ? 'rgba(235, 248, 255, 1)' : 'transparent',
	color: isActive ? '#1A365D' : '#2D3748',
})

const disabledNavStyle = {
	display: 'block',
	padding: '0.9rem 1rem',
	borderRadius: '0.9rem',
	fontWeight: 600,
	color: '#A0AEC0',
	cursor: 'not-allowed',
}

/** Heading above each sidebar group (Tenants, Newsroom). */
const sectionTitleProps = {
	fontSize: '2xl',
	textTransform: 'uppercase',
	color: 'gray.500',
	mb: 2,
	px: 1,
} as const

const SuperAdminLayout = () => {
	const { t } = useTranslation()
	const [logoutCurrent, { isLoading }] = useLogoutCurrentMutation()
	const [error, setError] = useState('')
	const dispatch = useDispatch()
	const navigate = useNavigate()
	const { user } = useUser()
	useTenantRouteGuard(user?.accessiblePages)

	const { isAddNewTenantEnabled, isTenantsListEnabled } = getEnabledActions()
	const { isTenantAddNewTenantEnabled, isTenantTenantsListEnabled } =
		getTenantActions(user?.accessiblePages)

	const tenantItems = [
		isAddNewTenantEnabled && isTenantAddNewTenantEnabled
			? {
					label: t(routeLabelKeys.ADD_NEW_TENANT),
					path: RoutePaths.ADD_NEW_TENANT,
				}
			: null,
		isTenantsListEnabled && isTenantTenantsListEnabled
			? { label: t(routeLabelKeys.TENANTS_LIST), path: RoutePaths.TENANTS_LIST }
			: null,
		isTenantsListEnabled && isTenantTenantsListEnabled
			? {
					label: t(routeLabelKeys.RENEWAL_REQUESTS),
					path: RoutePaths.RENEWAL_REQUESTS,
				}
			: null,
		isTenantsListEnabled && isTenantTenantsListEnabled
			? {
					label: t(routeLabelKeys.DEMO_TENANTS),
					path: RoutePaths.DEMO_TENANTS,
				}
			: null,
	].filter(Boolean) as { label: string; path: string }[]
	const newsroomLinks = [
		{
			label: t('newsroom.releaseNotes'),
			path: RoutePaths.NEWSROOM_RELEASE_NOTES,
		},
		{
			label: t('newsroom.advertisements.title'),
			path: RoutePaths.NEWSROOM_ADVERTISEMENTS,
		},
		{ label: t('newsroom.settings'), path: RoutePaths.NEWSROOM_SETTINGS },
	]
	const topBarItems = [...tenantItems, ...newsroomLinks]
	const userName = [user?.firstName, user?.lastName].filter(Boolean).join(' ')

	const handleLogout = async () => {
		setError('')

		try {
			await logoutCurrent().unwrap()
		} catch (error) {
			const err = error as { data?: { message?: string } }
			setError(err?.data?.message || t('common.logoutFailed'))
		} finally {
			dispatch(logout())
			navigate(RoutePaths.LOGIN, { replace: true })
		}
	}

	return (
		<Flex minH="100dvh" bg="gray.50" overflowX="hidden">
			<Box
				display={{ base: 'none', md: 'flex' }}
				w="280px"
				flexShrink={0}
				bg="white"
				borderEndWidth="1px"
				px={5}
				py={6}
				flexDir="column"
				gap={6}
			>
				<Box>
					<Text fontSize="xs" textTransform="uppercase" color="gray.500">
						{t('appTitle')}
					</Text>
					<Heading size="md" mt={1}>
						{t('common.superAdmin')}
					</Heading>
				</Box>

				<Divider />

				<Box>
					<Text {...sectionTitleProps}>{t('tenants.sectionTitle')}</Text>
					<Stack gap={1}>
						{tenantItems.map(item => (
							<Box as={NavLink} key={item.path} to={item.path} style={navStyle}>
								{item.label}
							</Box>
						))}
					</Stack>
				</Box>

				<Box>
					<Text {...sectionTitleProps}>{t('newsroom.title')}</Text>
					<Stack gap={1}>
						<Box style={disabledNavStyle} aria-disabled="true">
							{t('newsroom.news')}
						</Box>
						<Box
							as={NavLink}
							to={RoutePaths.NEWSROOM_RELEASE_NOTES}
							style={navStyle}
						>
							{t('newsroom.releaseNotes')}
						</Box>
						<Box
							as={NavLink}
							to={RoutePaths.NEWSROOM_ADVERTISEMENTS}
							style={navStyle}
						>
							{t('newsroom.advertisements.title')}
						</Box>
						<Box style={disabledNavStyle} aria-disabled="true">
							{t('newsroom.welcomePage')}
						</Box>
						<Box
							as={NavLink}
							to={RoutePaths.NEWSROOM_SETTINGS}
							style={navStyle}
						>
							{t('newsroom.settings')}
						</Box>
					</Stack>
				</Box>

				<Box mt="auto">
					{error ? (
						<Text color="red.500" fontSize="sm" mb={3}>
							{error}
						</Text>
					) : null}
					<Button
						w="full"
						colorScheme="gray"
						onClick={handleLogout}
						isLoading={isLoading}
					>
						{t('components.topBar.logout')}
					</Button>
				</Box>
			</Box>

			<Box flex="1" p={0} minW={0} w="full" sx={layoutCssVars}>
				<TopBar
					navItems={topBarItems}
					userName={userName || user?.email || 'User'}
					onLogout={handleLogout}
					isLogoutLoading={isLoading}
				/>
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

export default SuperAdminLayout
