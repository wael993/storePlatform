import {
	Box,
	Icon,
	Input,
	InputGroup,
	InputLeftElement,
	VStack,
} from '@chakra-ui/react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import PartnerListActionBar from './PartnerListActionBar'
import PartnerListDesktop from './PartnerListDesktop'
import EmptyState from '../../common/EmptyState'
import { compareBreakpoint } from '../../../shared/utils'
import { useBreakpoints } from '../../../shared/hooks/useBreakpoints'
import PartnerListMobil from './PartnerListMobil'
import { matchesNameOrCode } from '../../list/shared/utils'
import { AsSearchIcon } from '../../../icons/Search'
import { useSee } from '../../../shared/hooks/useSee'
import { SEE } from '../../../shared/seeFlags'

interface PartnerListWithActionBarProps {
	partners?: Partner[]
	isLoading: boolean
}

const PartnerListWithActionBar = ({
	partners,
	isLoading,
}: PartnerListWithActionBarProps) => {
	const { t } = useTranslation()
	const { canSee } = useSee()
	const canDelete = canSee(SEE.partnersDelete)
	const { isMobile } = compareBreakpoint(useBreakpoints())
	const [searchText, setSearchText] = useState('')
	const [selectedPartnerIds, setSelectedPartnerIds] = useState<string[]>([])
	const partnerElements: Partner[] = useMemo(() => {
		return (
			partners?.map((partner: Partner) => {
				return {
					...partner,
					isSelectable: true,
				}
			}) || []
		)
	}, [partners])

	const filteredPartners = useMemo(
		() =>
			partnerElements.filter(partner => matchesNameOrCode(partner, searchText)),
		[partnerElements, searchText],
	)

	const onSelect = useCallback((id: string) => {
		setSelectedPartnerIds(prev =>
			prev.includes(id)
				? prev.filter(selectedId => selectedId !== id)
				: [...prev, id],
		)
	}, [])

	const onAllItemsSelectedChange = useCallback(() => {
		setSelectedPartnerIds(prevSelectedIds =>
			prevSelectedIds.length === filteredPartners.length
				? []
				: filteredPartners.map(a => a.partnerId),
		)
	}, [filteredPartners])

	useEffect(() => {
		setSelectedPartnerIds(prevSelectedIds =>
			prevSelectedIds.filter(id =>
				filteredPartners.some(partner => partner.partnerId === id),
			),
		)
	}, [filteredPartners])

	if ((!partnerElements || partnerElements.length === 0) && !isLoading) {
		return (
			<EmptyState
				title={t('common.emptyStateTitle')}
				description={t('common.emptyStateDescription')}
			/>
		)
	}

	return (
		<VStack w="100%" p={0} align="stretch">
			<Box px={4} mb={3} maxW={{ base: '100%', md: '21rem' }}>
				<InputGroup size="sm">
					<InputLeftElement pointerEvents="none">
						<Icon as={AsSearchIcon} color="#929494" boxSize={5} />
					</InputLeftElement>
					<Input
						value={searchText}
						onChange={event => setSearchText(event.target.value)}
						placeholder={t('components.filters.nameOrCodeSearchPlaceholder')}
						borderRadius="lg"
						bg="gray.50"
						border="1px solid"
						borderColor="#EAEAEA"
						pl={10}
						autoComplete="off"
						spellCheck={false}
					/>
				</InputGroup>
			</Box>

			{canDelete && selectedPartnerIds.length > 0 && (
				<PartnerListActionBar
					selectedPartners={
						(selectedPartnerIds
							.map(id =>
								filteredPartners.find(partner => partner.partnerId === id),
							)
							.filter(Boolean) as Partner[]) ?? []
					}
				/>
			)}

			{filteredPartners.length === 0 && !isLoading ? (
				<EmptyState
					title={t('common.emptyStateTitle')}
					description={t('common.emptyStateDescription')}
				/>
			) : isMobile ? (
				<PartnerListMobil
					partners={filteredPartners}
					isLoading={isLoading}
					onSelect={onSelect}
					selectedPartners={selectedPartnerIds}
					areAllItemsSelected={
						filteredPartners.length > 0 &&
						selectedPartnerIds.length === filteredPartners.length
					}
					onAllItemsSelectedChange={onAllItemsSelectedChange}
				/>
			) : (
				<PartnerListDesktop
					partners={filteredPartners}
					isLoading={isLoading}
					onSelect={onSelect}
					selectedPartners={selectedPartnerIds}
					areAllItemsSelected={
						filteredPartners.length > 0 &&
						selectedPartnerIds.length === filteredPartners.length
					}
					onAllItemsSelectedChange={onAllItemsSelectedChange}
				/>
			)}
		</VStack>
	)
}

export default PartnerListWithActionBar
