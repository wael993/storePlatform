import {
	Accordion,
	AccordionButton,
	AccordionIcon,
	AccordionItem,
	AccordionPanel,
	Box,
	Button,
	Checkbox,
	Flex,
	FormControl,
	FormHelperText,
	FormLabel,
	Heading,
	HStack,
	Input,
	Select,
	SimpleGrid,
	Spinner,
	Tab,
	TabList,
	TabPanel,
	TabPanels,
	Tabs,
	Text,
} from '@chakra-ui/react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import useCustomToast from '../common/CustomToast'
import PartyActivityTable from '../common/PartyActivityTable'
import CustomBreadcrumb from '../CustomBreadcrumb'
import {
	useAddEmployeeSalaryMutation,
	useGetDailyActionsQuery,
	useGetEmployeeQuery,
	useUpdateEmployeeMutation,
} from '../../api/apiStore'
import { getTranslatedApiErrorMessage } from '../../offline/getApiErrorMessage'
import { BreadCrumbItem } from '../../shared/globalEnums'
import { generateBreadcrumbs, RoutePaths } from '../../shared/routes'
import {
	EMPLOYEE_STATUSES,
	EMPLOYMENT_TYPES,
	Employee,
	SALARY_TYPES,
	SalaryType,
	todayBusinessDay,
	Weekday,
	WEEKDAYS,
} from '../../shared/employee'
import { hoverFocusActiveButtonStyles } from '../../theme/styles'
import { formatNumber } from '../../shared/utils'
import { PAGE_COLORS } from '../SellingInvoice/constants'
import { EmployeeAttendanceTab, EmployeeLeaveTab } from './EmployeeAttendance'
import {
	EmployeeBalanceCircle,
	EmployeeBalanceText,
	salaryCurrencyName,
} from './EmployeeBalance'

const styles = {
	tab: {
		fontWeight: 600,
		fontSize: '0.95rem',
		color: '#929494',
		_selected: { color: '#376288', borderBottom: '2px solid #376288' },
	},
	header: {
		display: 'grid',
		gridTemplateColumns: 'repeat(auto-fit, minmax(10rem, 1fr))',
		gap: '1rem',
		bg: 'white',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		borderRadius: 'xl',
		boxShadow: PAGE_COLORS.cardShadow,
		p: { base: 4, md: 5 },
		mb: 4,
	},
	label: {
		color: PAGE_COLORS.muted,
		fontSize: '0.75rem',
		fontWeight: 800,
	},
	value: { fontWeight: 700, color: 'gray.900' },
	selectIcon: {
		'& + div': {
			left: '0.75rem',
			right: 'auto',
		},
	},
	section: {
		bg: 'white',
		border: '1px solid',
		borderColor: PAGE_COLORS.border,
		borderRadius: 'xl',
		mb: 3,
		maxW: '90%',
	},
	sectionTitle: { flex: 1, textAlign: 'start', fontWeight: 700 },
} satisfies StylesObject

const OverviewSection = ({
	title,
	children,
}: {
	title: string
	children: React.ReactNode
}) => (
	<AccordionItem sx={styles.section}>
		<AccordionButton py={3}>
			<Box sx={styles.sectionTitle}>{title}</Box>
			<AccordionIcon />
		</AccordionButton>
		<AccordionPanel pb={4}>{children}</AccordionPanel>
	</AccordionItem>
)

const HeaderItem = ({
	label,
	children,
}: {
	label: string
	children: React.ReactNode
}) => (
	<Box>
		<Text sx={styles.label}>{label}</Text>
		{children}
	</Box>
)

/** Read-only strip: name, phone, type, salary and its effective date, balance and circle. No id. */
const EmployeeHeader = ({ employee }: { employee: Employee }) => {
	const { t } = useTranslation()
	const salary = employee.currentSalary
	const per = salary?.type === 'hourly' ? 'perHour' : 'perMonth'

	return (
		<Box sx={styles.header}>
			<HeaderItem label={t('employees.phone')}>
				<Text sx={styles.value}>{employee.phone || '—'}</Text>
			</HeaderItem>
			<HeaderItem label={t('employees.employmentType')}>
				<Text sx={styles.value}>
					{t(`employees.types.${employee.employmentType}`)}
				</Text>
			</HeaderItem>
			<HeaderItem label={t('employees.currentSalary')}>
				<Text sx={styles.value}>
					{salary
						? `${formatNumber(salary.amount) ?? salary.amount} ${salary.currencyName} ${t(`employees.${per}`)}`
						: '—'}
				</Text>
			</HeaderItem>
			<HeaderItem label={t('employees.effectiveDate')}>
				<Text sx={styles.value}>{salary?.effectiveDate ?? '—'}</Text>
			</HeaderItem>
			<HeaderItem label={t('employees.balance')}>
				<HStack spacing={2}>
					<EmployeeBalanceText employee={employee} />
					<EmployeeBalanceCircle employee={employee} />
				</HStack>
			</HeaderItem>
		</Box>
	)
}

const NO_SECTION_OPEN = -1

const EmployeeProfilePage = () => {
	const { t } = useTranslation()
	const { employeeId = '' } = useParams()
	const navigate = useNavigate()
	const showToast = useCustomToast()
	const { data: employee, isLoading, isError } = useGetEmployeeQuery(employeeId)
	const { data: payouts = [] } = useGetDailyActionsQuery(
		{ employee: [employeeId] },
		{ skip: !employeeId },
	)
	const [updateEmployee, { isLoading: isSaving }] = useUpdateEmployeeMutation()
	const [addSalary, { isLoading: isAddingSalary }] =
		useAddEmployeeSalaryMutation()

	const [name, setName] = useState('')
	const [phone, setPhone] = useState('')
	const [address, setAddress] = useState('')
	const [status, setStatus] = useState('active')
	const [employmentType, setEmploymentType] = useState('full_time')
	const [startDate, setStartDate] = useState('')
	const [endDate, setEndDate] = useState('')
	const [workingDays, setWorkingDays] = useState<Weekday[]>([])
	const [workStart, setWorkStart] = useState('')
	const [workEnd, setWorkEnd] = useState('')
	const [countEarlyAsOvertime, setCountEarlyAsOvertime] = useState(false)
	const [salaryType, setSalaryType] = useState<SalaryType>('monthly')
	const [salaryAmount, setSalaryAmount] = useState('')
	const [salaryEffectiveDate, setSalaryEffectiveDate] =
		useState(todayBusinessDay())
	const [overtimeRate, setOvertimeRate] = useState('')
	const [openingAmount, setOpeningAmount] = useState('0')
	// Overview sections start closed and close again after a successful save
	const [openSection, setOpenSection] = useState(NO_SECTION_OPEN)
	const [attendanceMonth, setAttendanceMonth] = useState(
		todayBusinessDay().slice(0, 7),
	)

	useEffect(() => {
		if (!employee) return
		setName(employee.name)
		setPhone(employee.phone ?? '')
		setAddress(employee.address ?? '')
		setStatus(employee.status)
		setEmploymentType(employee.employmentType)
		setStartDate(employee.startDate)
		setEndDate(employee.endDate ?? '')
		setWorkingDays(employee.workingDays)
		setWorkStart(employee.workStart ?? '')
		setWorkEnd(employee.workEnd ?? '')
		setCountEarlyAsOvertime(employee.countEarlyAsOvertime)
		setOpeningAmount(String(employee.openingAmount))
		setSalaryType(employee.currentSalary?.type ?? 'monthly')
		setSalaryAmount(
			employee.currentSalary ? String(employee.currentSalary.amount) : '',
		)
		setOvertimeRate(
			employee.currentSalary?.overtimeRate != null
				? String(employee.currentSalary.overtimeRate)
				: '',
		)
	}, [employee])

	const payoutEntries = useMemo(
		() => payouts.filter(entry => entry.employeeId === employeeId),
		[payouts, employeeId],
	)

	const fail = (err: unknown) =>
		showToast({
			status: 'error',
			title: getTranslatedApiErrorMessage(err, t, t('employees.saveFailed')),
		})

	const ok = () =>
		showToast({ status: 'success', title: t('employees.saveSuccess') })

	const run = async (save: () => Promise<unknown>) => {
		try {
			await save()
			ok()
			setOpenSection(NO_SECTION_OPEN)
		} catch (err) {
			fail(err)
		}
	}

	if (isLoading) return <Spinner m="2rem" />
	if (isError || !employee) {
		return (
			<Text m="2rem" color="red.500">
				{t('employees.notFound')}
			</Text>
		)
	}

	const currencyName = salaryCurrencyName(employee)
	const isHourlySalary = salaryType === 'hourly'

	const saveOverview = () =>
		run(() =>
			updateEmployee({
				employeeId,
				body: {
					name,
					phone,
					address,
					status,
					employmentType,
					startDate,
					endDate: status === 'terminated' ? endDate || todayBusinessDay() : '',
				},
			}).unwrap(),
		)

	const saveSalary = () =>
		run(() =>
			addSalary({
				employeeId,
				body: {
					type: salaryType,
					amount: Number(salaryAmount),
					currencyId: employee.balanceCurrencyId ?? '',
					effectiveDate: salaryEffectiveDate,
					overtimeRate:
						isHourlySalary && overtimeRate !== ''
							? Number(overtimeRate)
							: undefined,
				},
			}).unwrap(),
		)

	const saveOpeningAmount = () =>
		run(() =>
			updateEmployee({
				employeeId,
				body: { openingAmount: Number(openingAmount) },
			}).unwrap(),
		)

	const saveSchedule = () =>
		run(() =>
			updateEmployee({
				employeeId,
				body: {
					workingDays,
					workStart: workStart.slice(0, 5),
					workEnd: workEnd.slice(0, 5),
					countEarlyAsOvertime,
				},
			}).unwrap(),
		)

	const breadcrumb = generateBreadcrumbs({
		id: employee.employeeId,
		name: employee.name,
	})

	return (
		<Flex direction="column" pb="2rem">
			<Box px="1rem">
				<CustomBreadcrumb
					marginTop="2rem"
					items={breadcrumb[BreadCrumbItem.EMPLOYEE]}
				/>
				<HStack justify="space-between" mb={4} flexWrap="wrap" gap={3}>
					<Heading fontSize="1.5rem">{employee.name}</Heading>
					<Button
						variant="ghost"
						onClick={() => navigate(RoutePaths.EMPLOYEES)}
						sx={hoverFocusActiveButtonStyles}
					>
						{t('employees.backToList')}
					</Button>
				</HStack>
				<EmployeeHeader employee={employee} />
			</Box>
			<Tabs px="1rem" isLazy>
				<TabList>
					<Tab sx={styles.tab}>{t('employees.tabs.overview')}</Tab>
					<Tab sx={styles.tab}>{t('employees.tabs.schedule')}</Tab>
					<Tab sx={styles.tab}>{t('employees.tabs.salary')}</Tab>
					<Tab sx={styles.tab}>{t('employees.tabs.attendance')}</Tab>
					<Tab sx={styles.tab}>{t('employees.tabs.leave')}</Tab>
				</TabList>
				<TabPanels>
					<TabPanel px={0}>
						<Accordion
							allowToggle
							index={openSection}
							onChange={index =>
								setOpenSection(
									typeof index === 'number' ? index : NO_SECTION_OPEN,
								)
							}
						>
							<OverviewSection title={t('employees.details')}>
								<SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
									<FormControl isRequired>
										<FormLabel>{t('employees.name')}</FormLabel>
										<Input
											value={name}
											onChange={event => setName(event.target.value)}
										/>
									</FormControl>
									<FormControl>
										<FormLabel>{t('employees.phone')}</FormLabel>
										<Input
											value={phone}
											onChange={event => setPhone(event.target.value)}
										/>
									</FormControl>
									<FormControl>
										<FormLabel>{t('employees.address')}</FormLabel>
										<Input
											value={address}
											onChange={event => setAddress(event.target.value)}
										/>
									</FormControl>
									<FormControl isRequired>
										<FormLabel>{t('employees.employmentType')}</FormLabel>
										<Select
											sx={styles.selectIcon}
											value={employmentType}
											onChange={event => setEmploymentType(event.target.value)}
										>
											{EMPLOYMENT_TYPES.map(type => (
												<option key={type} value={type}>
													{t(`employees.types.${type}`)}
												</option>
											))}
										</Select>
									</FormControl>
									<FormControl>
										<FormLabel>{t('employees.status')}</FormLabel>
										<Select
											sx={styles.selectIcon}
											value={status}
											onChange={event => setStatus(event.target.value)}
										>
											{EMPLOYEE_STATUSES.map(value => (
												<option key={value} value={value}>
													{t(`employees.statuses.${value}`)}
												</option>
											))}
										</Select>
									</FormControl>
									<FormControl isRequired>
										<FormLabel>{t('employees.startDate')}</FormLabel>
										<Input
											type="date"
											value={startDate}
											onChange={event => setStartDate(event.target.value)}
										/>
									</FormControl>
									{status === 'terminated' && (
										<FormControl isRequired>
											<FormLabel>{t('employees.endDate')}</FormLabel>
											<Input
												type="date"
												value={endDate || todayBusinessDay()}
												onChange={event => setEndDate(event.target.value)}
											/>
										</FormControl>
									)}
								</SimpleGrid>
								<Button
									mt={4}
									colorScheme="blue"
									isLoading={isSaving}
									onClick={saveOverview}
								>
									{t('common.save')}
								</Button>
							</OverviewSection>

							<OverviewSection title={t('employees.currentSalary')}>
								<SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
									<FormControl>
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
									<FormControl>
										<FormLabel>
											{isHourlySalary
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
									<FormControl>
										<FormLabel>{t('employees.currency')}</FormLabel>
										<Input value={currencyName} isReadOnly />
										<FormHelperText>
											{t('employees.salaryCurrencyFixedHint')}
										</FormHelperText>
									</FormControl>
									<FormControl>
										<FormLabel>{t('employees.effectiveDate')}</FormLabel>
										<Input
											type="date"
											value={salaryEffectiveDate}
											onChange={event =>
												setSalaryEffectiveDate(event.target.value)
											}
										/>
									</FormControl>
									{isHourlySalary && (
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
								</SimpleGrid>
								<Text fontSize="sm" color="gray.500" mt={2}>
									{t('employees.salaryChangeHint')}
								</Text>
								<Button
									mt={3}
									colorScheme="blue"
									isLoading={isAddingSalary}
									isDisabled={
										!(Number(salaryAmount) > 0) || !employee.balanceCurrencyId
									}
									onClick={saveSalary}
								>
									{t('employees.saveSalary')}
								</Button>
							</OverviewSection>

							<OverviewSection title={t('employees.openingAmount')}>
								<FormControl maxW="24rem">
									<Input
										type="number"
										value={openingAmount}
										onChange={event => setOpeningAmount(event.target.value)}
									/>
									<FormHelperText>
										{t('employees.openingAmountHint', {
											date: employee.openingDate,
											currency: currencyName,
										})}
									</FormHelperText>
								</FormControl>
								<Button
									mt={3}
									colorScheme="blue"
									isLoading={isSaving}
									isDisabled={
										openingAmount.trim() === '' ||
										!Number.isFinite(Number(openingAmount))
									}
									onClick={saveOpeningAmount}
								>
									{t('common.save')}
								</Button>
							</OverviewSection>
						</Accordion>
					</TabPanel>
					<TabPanel>
						<Text mb={3}>{t('employees.workingDays')}</Text>
						<HStack wrap="wrap" mb={4}>
							{WEEKDAYS.map(day => (
								<Checkbox
									key={day}
									isChecked={workingDays.includes(day)}
									onChange={event => {
										setWorkingDays(current =>
											event.target.checked
												? [...current, day]
												: current.filter(value => value !== day),
										)
									}}
								>
									{t(`employees.days.${day}`)}
								</Checkbox>
							))}
						</HStack>
						<HStack maxW="24rem" mb={4}>
							<FormControl>
								<FormLabel>{t('employees.workStart')}</FormLabel>
								<Input
									type="time"
									value={workStart}
									onChange={event => setWorkStart(event.target.value)}
								/>
							</FormControl>
							<FormControl>
								<FormLabel>{t('employees.workEnd')}</FormLabel>
								<Input
									type="time"
									value={workEnd}
									onChange={event => setWorkEnd(event.target.value)}
								/>
							</FormControl>
						</HStack>
						<Checkbox
							mb={1}
							isChecked={countEarlyAsOvertime}
							onChange={event => setCountEarlyAsOvertime(event.target.checked)}
						>
							{t('employees.countEarlyAsOvertime')}
						</Checkbox>
						<Text fontSize="sm" color="gray.500" mb={4}>
							{t('employees.scheduleSnapshotHint')}
						</Text>
						<Button
							colorScheme="blue"
							isLoading={isSaving}
							onClick={saveSchedule}
						>
							{t('common.save')}
						</Button>
					</TabPanel>
					<TabPanel px={0}>
						<PartyActivityTable
							party="employee"
							partyId={employee.employeeId}
							partyName={employee.name}
							entries={payoutEntries}
						/>
					</TabPanel>
					<TabPanel>
						<EmployeeAttendanceTab
							employeeId={employee.employeeId}
							month={attendanceMonth}
							onMonthChange={setAttendanceMonth}
							workingDays={employee.workingDays}
						/>
					</TabPanel>
					<TabPanel>
						<EmployeeLeaveTab
							employeeId={employee.employeeId}
							month={attendanceMonth}
							onMonthChange={setAttendanceMonth}
						/>
					</TabPanel>
				</TabPanels>
			</Tabs>
		</Flex>
	)
}

export default EmployeeProfilePage
