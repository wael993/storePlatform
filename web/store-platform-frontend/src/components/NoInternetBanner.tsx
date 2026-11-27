import { Alert, AlertDescription, Box, Icon } from '@chakra-ui/react'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { FiWifiOff } from 'react-icons/fi'

import {
	getIsNetworkOnline,
	subscribeNetworkOnline,
} from '../offline/connectivity'
import { useWorkMode } from '../shared/hooks/useWorkMode'

/** Network lost while working online. Offline work mode has its own banner. */
const NoInternetBanner = () => {
	const { t } = useTranslation()
	const { workMode } = useWorkMode()
	const isNetworkOnline = useSyncExternalStore(
		subscribeNetworkOnline,
		getIsNetworkOnline,
	)

	if (isNetworkOnline || workMode === 'offline') return null

	return (
		<Box px={{ base: 3, md: 4 }} pt={2}>
			<Alert status="error" borderRadius="md" variant="left-accent">
				<Icon as={FiWifiOff} boxSize={5} me={3} aria-hidden />
				<AlertDescription>{t('offline.noInternet')}</AlertDescription>
			</Alert>
		</Box>
	)
}

export default NoInternetBanner
