export type AttendanceCalendarRow = {
  employeeId: string;
  name: string;
  siteName: string;
  days: { status: string; otHours: number }[];
};

export function buildAttendanceCalendar(
  employees: any[],
  attendanceRows: any[],
  month: string,
) {
  const [year, selectedMonth] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
  const attendanceByEmployee = new Map<string, Map<number, { status: string; otHours: number }>>();

  for (const attendance of attendanceRows) {
    const employeeId = String(attendance.employee?._id ?? attendance.employee);
    const employeeDays = attendanceByEmployee.get(employeeId) || new Map<number, { status: string; otHours: number }>();
    employeeDays.set(new Date(attendance.date).getUTCDate(), {
      status: attendance.status,
      otHours: Number(attendance.otHours) || 0,
    });
    attendanceByEmployee.set(employeeId, employeeDays);
  }

  const rows: AttendanceCalendarRow[] = employees.map(employee => {
    const employeeId = String(employee._id);
    const attendanceByDay = attendanceByEmployee.get(employeeId);
    return {
      employeeId: employee.employeeId,
      name: employee.name || '',
      siteName: employee.siteName || '',
      days: Array.from(
        { length: daysInMonth },
        (_, index) => attendanceByDay?.get(index + 1) || { status: 'Not Marked', otHours: 0 },
      ),
    };
  });

  return { daysInMonth, rows };
}
