import { useEffect, useState } from 'react'
import { getIsOnline, subscribeConnectivity } from '../../offline/connectivity'

/**
 * Online state only. Use this instead of useOfflineSync in list rows:
 * useOfflineSync per row stops the shared offline refresh timer on unmount.
 */
export const useIsOnline = (): boolean => {
	const [isOnline, setIsOnline] = useState(getIsOnline)

	useEffect(() => subscribeConnectivity(setIsOnline), [])

	return isOnline
}
