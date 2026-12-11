import { and, eq, gte, lte } from 'drizzle-orm'

import { anyOf, getDb, requireTenantId } from '..'
import type {
	AttendanceDay,
	LeaveReason,
} from '../../apis/employee/employeeBalance'
import { employeeAttendance as attendance } from '../schema'

/** Hand-entered attendance, one row per employee per day; rules in docs/reference/employees.md. */

export type AttendanceRow = AttendanceDay & { employeeId: string }

const columns = {
	employeeId: attendance.employeeId,
	date: attendance.date,
	clockIn: attendance.clockIn,
	clockOut: attendance.clockOut,
	isWorked: attendance.isWorked,
	leaveReason: attendance.leaveReason,
	scheduledStart: attendance.scheduledStart,
	scheduledEnd: attendance.scheduledEnd,
	countEarlyAsOvertime: attendance.countEarlyAsOvertime,
}

const asRow = (row: {
	employeeId: string
	date: string
	clockIn: string | null
	clockOut: string | null
	isWorked: boolean
	leaveReason: string | null
	scheduledStart: string | null
	scheduledEnd: string | null
	countEarlyAsOvertime: boolean
}): AttendanceRow => ({
	...row,
	// only values the API validated are stored
	leaveReason: row.leaveReason as LeaveReason | null,
})

/** Days of the given employees, optionally limited to `from`–`to` (inclusive business days). */
export const listAttendance = async (params: {
	tenantId: string
	employeeIds: string[]
	from?: string
	to?: string
}): Promise<AttendanceRow[]> => {
	if (params.employeeIds.length === 0) return []

	const rows = await getDb()
		.select(columns)
		.from(attendance)
		.where(
			and(
				eq(attendance.tenantId, requireTenantId(params.tenantId)),
				anyOf(attendance.employeeId, params.employeeIds),
				params.from ? gte(attendance.date, params.from) : undefined,
				params.to ? lte(attendance.date, params.to) : undefined,
			),
		)
		.orderBy(attendance.date)

	return rows.map(asRow)
}

/** Writes the whole day: a later save replaces times, leave, and the schedule snapshot. */
export const saveAttendanceDay = async (
	tenantId: string,
	day: AttendanceRow,
): Promise<void> => {
	const values = {
		clockIn: day.clockIn ?? null,
		clockOut: day.clockOut ?? null,
		isWorked: day.isWorked,
		leaveReason: day.leaveReason ?? null,
		scheduledStart: day.scheduledStart ?? null,
		scheduledEnd: day.scheduledEnd ?? null,
		countEarlyAsOvertime: day.countEarlyAsOvertime,
		updatedAt: new Date(),
	}

	await getDb()
		.insert(attendance)
		.values({
			tenantId: requireTenantId(tenantId),
			employeeId: day.employeeId,
			date: day.date,
			...values,
		})
		.onConflictDoUpdate({
			target: [attendance.tenantId, attendance.employeeId, attendance.date],
			set: values,
		})
}

/**
 * Adds the days that have no row yet and returns them. One statement with ON CONFLICT DO NOTHING,
 * so a day someone entered meanwhile (or a double click) is never overwritten.
 */
export const insertMissingAttendanceDays = async (
	tenantId: string,
	days: AttendanceRow[],
): Promise<AttendanceRow[]> => {
	if (days.length === 0) return []

	const scopedTenantId = requireTenantId(tenantId)
	const rows = await getDb()
		.insert(attendance)
		.values(
			days.map(day => ({
				tenantId: scopedTenantId,
				employeeId: day.employeeId,
				date: day.date,
				clockIn: day.clockIn ?? null,
				clockOut: day.clockOut ?? null,
				isWorked: day.isWorked,
				leaveReason: day.leaveReason ?? null,
				scheduledStart: day.scheduledStart ?? null,
				scheduledEnd: day.scheduledEnd ?? null,
				countEarlyAsOvertime: day.countEarlyAsOvertime,
			})),
		)
		.onConflictDoNothing({
			target: [attendance.tenantId, attendance.employeeId, attendance.date],
		})
		.returning(columns)

	return rows.map(asRow)
}

export const deleteAttendanceDay = async (params: {
	tenantId: string
	employeeId: string
	date: string
}): Promise<void> => {
	await getDb()
		.delete(attendance)
		.where(
			and(
				eq(attendance.tenantId, requireTenantId(params.tenantId)),
				eq(attendance.employeeId, params.employeeId),
				eq(attendance.date, params.date),
			),
		)
}
