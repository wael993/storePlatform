import { Text, type TextProps } from '@chakra-ui/react'
import { useTranslation } from 'react-i18next'
import NotificationCircle from '../NotificationCircle'
import StateCircle from '../StateCircle'
import { PAGE_COLORS } from '../SellingInvoice/constants'
import {
	BalanceState,
	Employee,
	employeeBalanceState,
} from '../../shared/employee'
import { formatNumber } from '../../shared/utils'

/** Red: we owe him. Green: settled. Orange: he owes us. Grey: no balance yet. */
const STATE_COLORS: Record<BalanceState, string> = {
	weOwe: PAGE_COLORS.danger,
	settled: PAGE_COLORS.success,
	heOwes: PAGE_COLORS.warning,
	hoursNotRecorded: PAGE_COLORS.muted,
	noSalary: PAGE_COLORS.muted,
	unavailable: PAGE_COLORS.muted,
}

export const salaryCurrencyName = (employee: Employee) =>
	employee.salaries.find(
		salary => salary.currencyId === employee.balanceCurrencyId,
	)?.currencyName ?? ''

export const EmployeeBalanceCircle = ({ employee }: { employee: Employee }) => {
	const state = employeeBalanceState(employee)

	// Same pulsing circle as the customers / suppliers list, pulsing in the state's color
	return (
		<NotificationCircle
			productId={employee.employeeId}
			showIfNoChanges={true}
			customStyles={{
				animationCircle: {
					width: '1.5rem',
					height: '1.5rem',
					backgroundColor: STATE_COLORS[state],
				},
			}}
		>
			<StateCircle
				stateColor={STATE_COLORS[state]}
				stateTitle={`employees.balanceStates.${state}`}
				customStyles={{
					colorCircle: { width: '0.875rem', height: '0.875rem' },
				}}
			/>
		</NotificationCircle>
	)
}

export const EmployeeBalanceText = ({
	employee,
	...textProps
}: { employee: Employee } & TextProps) => {
	const { t } = useTranslation()
	const state = employeeBalanceState(employee)

	if (employee.balance === null) {
		return (
			<Text color={PAGE_COLORS.muted} {...textProps}>
				{t(`employees.balanceStates.${state}`)}
			</Text>
		)
	}

	return (
		<Text fontWeight={600} color={STATE_COLORS[state]} {...textProps}>
			{formatNumber(employee.balance) ?? employee.balance}{' '}
			{salaryCurrencyName(employee)}
		</Text>
	)
}
