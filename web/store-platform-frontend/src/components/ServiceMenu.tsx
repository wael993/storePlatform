import {
	ArrowForwardIcon,
	CheckIcon,
	CloseIcon,
	HamburgerIcon,
	LockIcon,
} from '@chakra-ui/icons'
import {
	Avatar,
	Badge,
	Box,
	Divider,
	Flex,
	Icon,
	IconButton,
	Portal,
	Text,
	useDisclosure,
} from '@chakra-ui/react'
import { useEffect } from 'react'
import type { IconType } from 'react-icons'
import {
	FiBarChart2,
	FiBell,
	FiBox,
	FiBriefcase,
	FiCheckSquare,
	FiCircle,
	FiFileText,
	FiGrid,
	FiHome,
	FiLayers,
	FiLink,
	FiPieChart,
	FiPlusSquare,
	FiRefreshCw,
	FiSettings,
	FiShield,
	FiSliders,
	FiTag,
	FiTruck,
	FiUpload,
	FiUser,
	FiUserCheck,
	FiUsers,
} from 'react-icons/fi'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { getRouteLabel, RoutePaths } from '../shared/routes'
import { compareLanguage } from '../shared/utils'
import { hoverFocusActiveButtonStyles } from '../theme/styles'
import ChangePasswordModal from './ChangePasswordModal'

interface ServiceMenuProps {
	navItems: {
		label: string
		path: string
	}[]
	activePath: string
	userName: string
	onLogout: () => void | Promise<void>
	isLogoutLoading?: boolean
	isSettingsVisible?: boolean
	showImportProducts?: boolean
	onImportProducts?: () => void
}

const styles = {
	iconButton: {
		boxSize: 6,
		bg: 'transparent',
		fontSize: 'xl',
		color: '#353535',
		...hoverFocusActiveButtonStyles,
	},
	menuItem: {
		px: 5,
		py: 4,
		borderRadius: 'xl',
		fontSize: 'lg',
		fontWeight: 700,
		color: '#353535',
		bg: 'white',
		cursor: 'pointer',
		width: '100%',
		_hover: { bg: '#F7FAFC' },
		_active: { bg: '#F7FAFC' },
	},
	activeMenuItem: {
		bg: '#EBF8FF',
		color: '#1A365D',
	},
	menuIcon: {
		boxSize: 6,
		color: '#6F7173',
		flexShrink: 0,
	},
	activeMenuIcon: {
		color: '#1A365D',
	},
	menuPanel: {
		position: 'fixed',
		top: 'var(--layout-topbar-height, 4rem)',
		width: { base: '100%', md: '22rem' },
		maxW: '100vw',
		height: 'calc(100dvh - var(--layout-topbar-height, 4rem))',
		bg: 'white',
		overflowY: 'auto',
		zIndex: 1500,
		p: 5,
		boxShadow: '0 12px 28px rgba(15, 23, 42, 0.12)',
	},
	backdrop: {
		position: 'fixed',
		top: 'var(--layout-topbar-height, 4rem)',
		left: 0,
		right: 0,
		bottom: 0,
		bg: 'blackAlpha.300',
		zIndex: 1499,
	},
	menuGroupTitle: {
		px: 0,
		mb: 4,
		fontSize: '2xl',
		fontWeight: 800,
		lineHeight: 1.2,
		color: '#1A202C',
	},
} satisfies StylesObject

// One icon per page; the top bar quick nav uses the same icons.
export const navigationIconByPath: Record<string, IconType> = {
	[RoutePaths.ROOT]: FiGrid,
	[RoutePaths.DASHBOARD]: FiBarChart2,
	[RoutePaths.PRODUCTS]: FiBox,
	[RoutePaths.STOCK_COUNT]: FiCheckSquare,
	[RoutePaths.PROJECTS]: FiBriefcase,
	[RoutePaths.CUSTOMERS]: FiUsers,
	[RoutePaths.SUPPLIERS]: FiTruck,
	[RoutePaths.SELLING_INVOICES]: FiFileText,
	[RoutePaths.REPORTS]: FiPieChart,
	[RoutePaths.CATEGORIES]: FiTag,
	[RoutePaths.PARTNERS]: FiLink,
	[RoutePaths.EMPLOYEES]: FiUserCheck,
	[RoutePaths.USERS]: FiUser,
	[RoutePaths.SETTINGS]: FiSettings,
	[RoutePaths.ADD_NEW_TENANT]: FiPlusSquare,
	[RoutePaths.TENANTS_LIST]: FiLayers,
	[RoutePaths.RENEWAL_REQUESTS]: FiRefreshCw,
	[RoutePaths.NEWSROOM_RELEASE_NOTES]: FiBell,
	[RoutePaths.NEWSROOM_SETTINGS]: FiSliders,
}

// Static public pages served from /public, outside the React router.
const publicPageLinks = [
	{ href: '/home.html', labelKey: 'components.topBar.home', icon: FiHome },
	{
		href: '/privacy.html',
		labelKey: 'components.topBar.privacyPolicy',
		icon: FiShield,
	},
]

const ServiceMenu = ({
	navItems,
	activePath,
	userName,
	onLogout,
	isLogoutLoading = false,
	isSettingsVisible = false,
	showImportProducts = false,
	onImportProducts,
}: ServiceMenuProps) => {
	const navigate = useNavigate()
	const location = useLocation()
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const { isOpen, onToggle, onClose } = useDisclosure()
	const {
		isOpen: isPwOpen,
		onOpen: onPwOpen,
		onClose: onPwClose,
	} = useDisclosure()

	useEffect(() => {
		onClose()
	}, [location.pathname, onClose])

	useEffect(() => {
		if (!isOpen) return

		const previousOverflow = document.body.style.overflow
		document.body.style.overflow = 'hidden'
		const closeOnEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') onClose()
		}
		document.addEventListener('keydown', closeOnEscape)

		return () => {
			document.body.style.overflow = previousOverflow
			document.removeEventListener('keydown', closeOnEscape)
		}
	}, [isOpen, onClose])

	const handleNavigate = (path: string) => {
		onClose()
		navigate(path)
	}

	const handleLogout = () => {
		onClose()
		void onLogout()
	}

	const handleChangePassword = () => {
		onClose()
		onPwOpen()
	}

	return (
		<>
			<IconButton
				aria-label={t('components.topBar.menu')}
				aria-expanded={isOpen}
				icon={
					isOpen ? <CloseIcon boxSize={4} /> : <HamburgerIcon boxSize={5} />
				}
				onClick={onToggle}
				sx={styles.iconButton}
				position="relative"
				zIndex={1501}
			/>

			{isOpen && (
				<Portal>
					<Box sx={styles.backdrop} onClick={onClose} aria-hidden />
					<Box
						sx={styles.menuPanel}
						left={{ base: 0, md: isArabic ? 0 : 'auto' }}
						right={{ base: 0, md: isArabic ? 'auto' : 0 }}
						dir={isArabic ? 'rtl' : 'ltr'}
						role="dialog"
						aria-modal="true"
						aria-label={t('components.topBar.menu')}
					>
						<Text sx={styles.menuGroupTitle}>{t('appTitle')}</Text>

						{navItems.length === 0 ? (
							<Box sx={styles.menuItem} opacity={0.6}>
								{t('components.topBar.noNavigationItems')}
							</Box>
						) : (
							navItems.map(item => {
								const isActive = item.path === activePath

								return (
									<Box
										key={item.path}
										as="button"
										type="button"
										onClick={() => handleNavigate(item.path)}
										sx={{
											...styles.menuItem,
											...(isActive ? styles.activeMenuItem : {}),
										}}
										aria-current={isActive ? 'page' : undefined}
									>
										<Flex
											align="center"
											justify="space-between"
											w="full"
											gap={4}
										>
											<Flex align="center" gap={4} minW={0}>
												<Icon
													as={navigationIconByPath[item.path] ?? FiCircle}
													sx={{
														...styles.menuIcon,
														...(isActive ? styles.activeMenuIcon : {}),
													}}
												/>
												<Flex align="center" gap={2} minW={0}>
													<Text noOfLines={1}>
														{getRouteLabel(item.path, item.label)}
													</Text>
													{item.path === RoutePaths.DASHBOARD && (
														<Badge
															colorScheme="purple"
															variant="subtle"
															fontSize="0.65rem"
															borderRadius="full"
															px={2}
															flexShrink={0}
														>
															{t('common.beta')}
														</Badge>
													)}
												</Flex>
											</Flex>
											{isActive && (
												<CheckIcon boxSize={4} sx={styles.activeMenuIcon} />
											)}
										</Flex>
									</Box>
								)
							})
						)}

						<Divider my={5} />

						<Flex align="center" justify="space-between" mb={8}>
							<Flex align="center" gap={3} minW={0}>
								<Avatar
									name={userName}
									size="sm"
									bg="#E071D4"
									color="black"
									fontWeight={800}
								/>
								<Text
									fontSize="sm"
									fontWeight={500}
									color="#6F7173"
									noOfLines={1}
								>
									{t('components.topBar.greeting', { userName })}
								</Text>
							</Flex>
						</Flex>

						{showImportProducts ? (
							<Box
								as="button"
								type="button"
								onClick={() => {
									onClose()
									onImportProducts?.()
								}}
								sx={styles.menuItem}
							>
								<Flex align="center" w="full" gap={4}>
									<Icon as={FiUpload} sx={styles.menuIcon} />
									<Text>{t('productImport.topBarButton')}</Text>
								</Flex>
							</Box>
						) : null}
						{isSettingsVisible ? (
							<Box
								as="button"
								type="button"
								onClick={() => handleNavigate(RoutePaths.SETTINGS)}
								sx={styles.menuItem}
							>
								<Flex align="center" w="full" gap={4}>
									<Icon as={FiSettings} sx={styles.menuIcon} />
									<Text>{t('components.topBar.settings')}</Text>
								</Flex>
							</Box>
						) : null}
						{publicPageLinks.map(link => (
							<Box
								key={link.href}
								as="a"
								href={link.href}
								display="block"
								sx={styles.menuItem}
							>
								<Flex align="center" w="full" gap={4}>
									<Icon as={link.icon} sx={styles.menuIcon} />
									<Text>{t(link.labelKey)}</Text>
								</Flex>
							</Box>
						))}

						<Divider my={5} />
						<Box
							as="button"
							type="button"
							onClick={handleChangePassword}
							sx={styles.menuItem}
						>
							<Flex align="center" w="full" gap={4}>
								<LockIcon sx={styles.menuIcon} />
								<Text>{t('components.topBar.changePassword')}</Text>
							</Flex>
						</Box>
						<Box
							as="button"
							type="button"
							onClick={handleLogout}
							sx={styles.menuItem}
							opacity={isLogoutLoading ? 0.6 : 1}
							pointerEvents={isLogoutLoading ? 'none' : 'auto'}
						>
							<Flex align="center" w="full" gap={4}>
								<ArrowForwardIcon
									sx={{
										...styles.menuIcon,
										transform: isArabic ? 'scaleX(-1)' : undefined,
									}}
								/>
								<Text>{t('components.topBar.logout')}</Text>
							</Flex>
						</Box>
					</Box>
				</Portal>
			)}

			<ChangePasswordModal isOpen={isPwOpen} onClose={onPwClose} />
		</>
	)
}

export default ServiceMenu
