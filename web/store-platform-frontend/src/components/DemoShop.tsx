import { useState } from 'react'
import {
	Alert,
	AlertDescription,
	AlertIcon,
	Badge,
	Button,
	ListItem,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	OrderedList,
	Text,
} from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import { compareLanguage } from '../shared/utils'
import { formatRenewalDate } from './SubscriptionRenewalBanner'

/** Demo shop UI (docs/backlog/demo-tenant.md); paying shops never render any of it. */

const GUIDE_STEP_KEYS = [
	'demo.guide.stepDashboard',
	'demo.guide.stepProduct',
	'demo.guide.stepSale',
	'demo.guide.stepCheck',
	'demo.guide.stepCustomer',
] as const

const guideSeenKey = (tenantId: string) => `demo-guide-seen:${tenantId}`

// storage can be blocked (private mode); then the guide shows again, which is harmless
const hasSeenGuide = (tenantId: string): boolean => {
	try {
		return localStorage.getItem(guideSeenKey(tenantId)) === '1'
	} catch {
		return false
	}
}

const markGuideSeen = (tenantId: string) => {
	try {
		localStorage.setItem(guideSeenKey(tenantId), '1')
	} catch {
		// see hasSeenGuide
	}
}

/** Open on the first demo login of this shop; the badge opens it again. */
export const useDemoGuide = (tenantId: string | undefined, isDemo: boolean) => {
	const [isOpen, setIsOpen] = useState(
		() => isDemo && Boolean(tenantId) && !hasSeenGuide(tenantId ?? ''),
	)

	const close = () => {
		if (tenantId) markGuideSeen(tenantId)
		setIsOpen(false)
	}

	return { isOpen, open: () => setIsOpen(true), close }
}

export const DemoBadge = ({ onClick }: { onClick: () => void }) => {
	const { t } = useTranslation()

	return (
		<Badge
			as="button"
			colorScheme="purple"
			fontSize="sm"
			px={2}
			py={1}
			borderRadius="md"
			flexShrink={0}
			onClick={event => {
				// the logo next to it navigates home
				event.stopPropagation()
				onClick()
			}}
		>
			{t('demo.badge')}
		</Badge>
	)
}

export const DemoBanner = ({ endsOn }: { endsOn: string }) => {
	const { t, i18n } = useTranslation()

	return (
		<Alert status="warning" variant="left-accent">
			<AlertIcon />
			<AlertDescription>
				{t('demo.banner', { date: formatRenewalDate(endsOn, i18n.language) })}
			</AlertDescription>
		</Alert>
	)
}

export const DemoGuideModal = ({
	isOpen,
	onClose,
	shopType,
}: {
	isOpen: boolean
	onClose: () => void
	shopType: DemoShopType
}) => {
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	return (
		<Modal isOpen={isOpen} onClose={onClose} size="lg">
			<ModalOverlay />
			<ModalContent>
				<ModalHeader>{t('demo.guide.title')}</ModalHeader>
				<ModalCloseButton
					size="lg"
					sx={{
						left: isArabic ? '0.4rem' : 'auto',
						right: isArabic ? 'auto' : '0.4rem',
						marginRight: 0,
					}}
				/>
				<ModalBody>
					<Text mb={4}>
						{t('demo.guide.shopType', {
							shopType: t(`demoTenants.shopTypes.${shopType}`),
						})}
					</Text>
					<OrderedList spacing={2}>
						{GUIDE_STEP_KEYS.map(stepKey => (
							<ListItem key={stepKey}>{t(stepKey)}</ListItem>
						))}
					</OrderedList>
				</ModalBody>
				<ModalFooter>
					<Button colorScheme="blue" onClick={onClose}>
						{t('demo.guide.start')}
					</Button>
				</ModalFooter>
			</ModalContent>
		</Modal>
	)
}
