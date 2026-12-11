import {
	Box,
	Button,
	Flex,
	FormControl,
	FormLabel,
	Heading,
	HStack,
	Icon,
	Input,
	InputGroup,
	InputLeftElement,
	Modal,
	ModalBody,
	ModalCloseButton,
	ModalContent,
	ModalFooter,
	ModalHeader,
	ModalOverlay,
	Select,
	Spinner,
	Tab,
	Text,
	TabList,
	Tabs,
	useDisclosure,
	VStack,
} from '@chakra-ui/react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { AddSquareIcon } from '../icons/AddSquare'
import CustomBreadcrumb from '../CustomBreadcrumb'
import EmptyState from '../common/EmptyState'
import { AsSearchIcon } from '../../icons/Search'
import {
	useCreateEmployeeMutation,
	useGetCurrencySettingsQuery,
	useGetEmployeesQuery,
} from '../../api/apiStore'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { buildRoutePath, generateBreadcrumbs } from '../../shared/routes'
import {
	defaultSalaryType,
	EMPLOYMENT_TYPES,
	EmploymentType,
	isTerminated,
	SALARY_TYPES,
	SalaryType,
	todayBusinessDay,
} from '../../shared/employee'
import { getTranslatedApiErrorMessage } from '../../offline/getApiErrorMessage'
import { hoverFocusActiveButtonStyles } from '../../theme/styles'
import { compareLanguage } from '../../shared/utils'
import { useSee } from '../../shared/hooks/useSee'
import { SEE } from '../../shared/seeFlags'
import EmployeeList from './EmployeeList'
import TeamAttendance from './TeamAttendance'

const styles = {
	wrapper: { width: '100%', flexDir: 'column', paddingBottom: '1rem' },
	header: { flexDir: 'column', width: '100%', paddingX: '1rem' },
	title: {
		fontSize: '1.5rem',
		fontWeight: 700,
		marginTop: '0.4rem',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		display: 'block',
		whiteSpace: 'nowrap',
		paddingX: '1rem',
	},
	addButton: { ...hoverFocusActiveButtonStyles, gap: '0.25rem' },
	addButtonText: { fontSize: '0.875rem', fontWeight: 700, color: '#1E1E1E' },
	search: {
		borderRadius: 'lg',
		bg: 'gray.50',
		border: '1px solid',
		borderColor: '#EAEAEA',
		pl: 10,
	},
	divider: {
		borderBottom: '1px solid #EAEAEA',
		marginTop: '1px',
		marginRight: { base: '0', md: '0.5rem' },
	},
	selectIcon: {
		'& + div': {
			left: '0.75rem',
			right: 'auto',
		},
	},
} satisfies StylesObject

const PAGE_TABS = ['current', 'terminated', 'attendance'] as const
type PageTab = (typeof PAGE_TABS)[number]

type CurrencyOption = { currencyId: string; name: string }

const EmployeesPage = () => {
	const { t, i18n } = useTranslation()
	const { isArabic } = compareLanguage(i18n.language)
	const navigate = useNavigate()
	const breadCrumbItems = generateBreadcrumbs()
	const { canSee } = useSee()
	const { isOpen, onOpen, onClose } = useDisclosure()
	const { data: employees = [], isLoading } = useGetEmployeesQuery()
	const [createEmployee, { isLoading: isCreating }] =
		useCreateEmployeeMutation()
	const { data: currencySettings } = useGetCurrencySettingsQuery(undefined, {
		skip: !isOpen,
	})
	const [tab, setTab] = useState<PageTab>('current')
	const [search, setSearch] = useState('')
	const [name, setName] = useState('')
	const [employmentType, setEmploymentType] =
		useState<EmploymentType>('full_time')
	const [startDate, setStartDate] = useState(todayBusinessDay())
	const [phone, setPhone] = useState('')
	const [address, setAddress] = useState('')
	const [salaryType, setSalaryType] = useState<SalaryType>('monthly')
	const [salaryAmount, setSalaryAmount] = useState('')
	const [salaryCurrencyId, setSalaryCurrencyId] = useState('')
	const [overtimeRate, setOvertimeRate] = useState('')
	const [workStart, setWorkStart] = useState('')
	const [workEnd, setWorkEnd] = useState('')
	const [error, setError] = useState('')

	const currencies = useMemo(
		() =>
			[
				currencySettings?.primaryCurrency,
				...(currencySettings?.secondaryCurrencies ?? []),
			].filter(Boolean) as CurrencyOption[],
		[currencySettings],
	)
	const selectedCurrencyId = salaryCurrencyId || currencies[0]?.currencyId || ''
	const isHourly = salaryType === 'hourly'

	const rows = useMemo(() => {
		const needle = search.trim().toLowerCase()
		const filtered = employees.filter(employee => {
			const onTerminatedTab = tab === 'terminated'
			if (isTerminated(employee) !== onTerminatedTab) return false
			if (!needle) return true
			return [employee.name, employee.phone ?? ''].some(value =>
				value.toLowerCase().includes(needle),
			)
		})
		if (tab === 'terminated') {
			return [...filtered].sort((left, right) =>
				(right.endDate ?? '').localeCompare(left.endDate ?? ''),
			)
		}
		return filtered
	}, [employees, search, tab])

	const resetModal = () => {
		setName('')
		setEmploymentType('full_time')
		setStartDate(todayBusinessDay())
		setPhone('')
		setAddress('')
		setSalaryType('monthly')
		setSalaryAmount('')
		setSalaryCurrencyId('')
		setOvertimeRate('')
		setWorkStart('')
		setWorkEnd('')
		setError('')
	}

	const closeModal = () => {
		resetModal()
		onClose()
	}

	const handleCreate = async () => {
		setError('')
		try {
			const created = await createEmployee({
				name,
				employmentType,
				startDate,
				phone: phone || undefined,
				address: address || undefined,
				workStart: isHourly ? workStart.slice(0, 5) : undefined,
				workEnd: isHourly ? workEnd.slice(0, 5) : undefined,
				salary: {
					type: salaryType,
					amount: Number(salaryAmount),
					currencyId: selectedCurrencyId,
					overtimeRate:
						isHourly && overtimeRate !== '' ? Number(overtimeRate) : undefined,
				},
			}).unwrap()
			closeModal()
			navigate(buildRoutePath.employeeById(created.employeeId))
		} catch (err) {
			setError(getTranslatedApiErrorMessage(err, t, t('employees.saveFailed')))
		}
	}

	const isCreateDisabled =
		!name.trim() ||
		!startDate ||
		!(Number(salaryAmount) > 0) ||
		!selectedCurrencyId ||
		(isHourly && (!workStart || !workEnd))

	return (
		<Flex sx={styles.wrapper}>
			<Flex sx={styles.header}>
				<CustomBreadcrumb
					marginTop="2rem"
					items={breadCrumbItems[BreadCrumbItem.EMPLOYEES]}
				/>
			</Flex>
			<HStack
				justify="space-between"
				mb={{ base: '1.5rem', md: '4rem' }}
				flexWrap={{ base: 'wrap', md: 'nowrap' }}
				gap={{ base: 3, md: 0 }}
			>
				<Heading sx={styles.title} variant="h5">
					{t('components.pageHeaders.employees')}
				</Heading>
				{canSee(SEE.employeesAdd) && (
					<Button
						leftIcon={<AddSquareIcon />}
						onClick={onOpen}
						sx={styles.addButton}
						variant="ghost"
					>
						<Text sx={styles.addButtonText}>{t('employees.add')}</Text>
					</Button>
				)}
			</HStack>
			{isLoading && <Spinner ml="1rem" />}
			<Box sx={styles.divider} />
			<VStack w="100%" p={0} align="stretch">
				<Tabs
					size="sm"
					index={PAGE_TABS.indexOf(tab)}
					onChange={index => setTab(PAGE_TABS[index])}
					paddingX="1rem"
					mb={2}
				>
					<TabList>
						<Tab>{t('employees.currentTab')}</Tab>
						<Tab>{t('employees.terminatedTab')}</Tab>
						<Tab>{t('employees.tabs.attendance')}</Tab>
					</TabList>
				</Tabs>
				{tab === 'attendance' ? (
					<TeamAttendance employees={employees} />
				) : (
					<>
						<Box px={4} mb={3} maxW={{ base: '100%', md: '21rem' }}>
							<InputGroup size="sm">
								<InputLeftElement pointerEvents="none">
									<Icon as={AsSearchIcon} color="#929494" boxSize={5} />
								</InputLeftElement>
								<Input
									sx={styles.search}
									value={search}
									onChange={event => setSearch(event.target.value)}
									placeholder={t('employees.search')}
									autoComplete="off"
									spellCheck={false}
								/>
							</InputGroup>
						</Box>
						{!isLoading && rows.length === 0 ? (
							<EmptyState
								title={t('common.emptyStateTitle')}
								description={t('employees.empty')}
							/>
						) : (
							<EmployeeList employees={rows} isLoading={isLoading} />
						)}
					</>
				)}
			</VStack>
			<Modal isOpen={isOpen} onClose={closeModal}>
				<ModalOverlay />
				<ModalContent>
					<ModalHeader>{t('employees.add')}</ModalHeader>
					<ModalCloseButton
						sx={{
							left: isArabic ? '0.4rem' : 'auto',
							right: isArabic ? 'auto' : '0.4rem',
							marginRight: 0,
						}}
					/>
					<ModalBody>
						<FormControl mb={3} isRequired>
							<FormLabel>{t('employees.name')}</FormLabel>
							<Input
								value={name}
								onChange={event => setName(event.target.value)}
							/>
						</FormControl>
						<FormControl mb={3} isRequired>
							<FormLabel>{t('employees.employmentType')}</FormLabel>
							<Select
								sx={styles.selectIcon}
								value={employmentType}
								onChange={event => {
									const nextType = event.target.value as EmploymentType
									setEmploymentType(nextType)
									setSalaryType(defaultSalaryType(nextType))
								}}
							>
								{EMPLOYMENT_TYPES.map(type => (
									<option key={type} value={type}>
										{t(`employees.types.${type}`)}
									</option>
								))}
							</Select>
						</FormControl>
						<FormControl mb={3} isRequired>
							<FormLabel>{t('employees.startDate')}</FormLabel>
							<Input
								type="date"
								value={startDate}
								onChange={event => setStartDate(event.target.value)}
							/>
						</FormControl>
						<FormControl mb={3}>
							<FormLabel>{t('employees.phone')}</FormLabel>
							<Input
								value={phone}
								onChange={event => setPhone(event.target.value)}
							/>
						</FormControl>
						<FormControl mb={3}>
							<FormLabel>{t('employees.address')}</FormLabel>
							<Input
								value={address}
								onChange={event => setAddress(event.target.value)}
							/>
						</FormControl>
						<Text fontWeight={700} mt={4} mb={2}>
							{t('employees.currentSalary')}
						</Text>
						<HStack mb={3} align="flex-end">
							<FormControl isRequired>
								<FormLabel>{t('employees.salaryType')}</FormLabel>
								<Select
									sx={styles.selectIcon}
									value={salaryType}
									onChange={event =>
										setSalaryType(event.target.value as SalaryType)
									}
								>
									{SALARY_TYPES.map(type => (
										<option key={type} value={type}>
											{t(`employees.salaryTypes.${type}`)}
										</option>
									))}
								</Select>
							</FormControl>
							<FormControl isRequired>
								<FormLabel>{t('employees.currency')}</FormLabel>
								<Select
									sx={styles.selectIcon}
									value={selectedCurrencyId}
									onChange={event => setSalaryCurrencyId(event.target.value)}
								>
									{currencies.map(currency => (
										<option
											key={currency.currencyId}
											value={currency.currencyId}
										>
											{currency.name}
										</option>
									))}
								</Select>
							</FormControl>
						</HStack>
						<HStack mb={3} align="flex-end">
							<FormControl isRequired>
								<FormLabel>
									{isHourly
										? t('employees.amountPerHour')
										: t('employees.amountPerMonth')}
								</FormLabel>
								<Input
									type="number"
									min={0}
									value={salaryAmount}
									onChange={event => setSalaryAmount(event.target.value)}
								/>
							</FormControl>
							{isHourly && (
								<FormControl>
									<FormLabel>{t('employees.overtimeRate')}</FormLabel>
									<Input
										type="number"
										min={0}
										value={overtimeRate}
										onChange={event => setOvertimeRate(event.target.value)}
									/>
								</FormControl>
							)}
						</HStack>
						{isHourly && (
							<HStack mb={3}>
								<FormControl isRequired>
									<FormLabel>{t('employees.workStart')}</FormLabel>
									<Input
										type="time"
										value={workStart}
										onChange={event => setWorkStart(event.target.value)}
									/>
								</FormControl>
								<FormControl isRequired>
									<FormLabel>{t('employees.workEnd')}</FormLabel>
									<Input
										type="time"
										value={workEnd}
										onChange={event => setWorkEnd(event.target.value)}
									/>
								</FormControl>
							</HStack>
						)}
						<Text fontSize="sm" color="gray.500" mb={3}>
							{t('employees.salaryCurrencyFixedHint')}
						</Text>
						{error && (
							<Text color="red.500" fontSize="sm">
								{error}
							</Text>
						)}
					</ModalBody>
					<ModalFooter>
						<Button mr={3} onClick={closeModal}>
							{t('common.cancel')}
						</Button>
						<Button
							colorScheme="blue"
							isLoading={isCreating}
							isDisabled={isCreateDisabled}
							onClick={handleCreate}
						>
							{t('common.save')}
						</Button>
					</ModalFooter>
				</ModalContent>
			</Modal>
		</Flex>
	)
}

export default EmployeesPage
