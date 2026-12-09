export type AttendanceCalendarRow = {
  employeeId: string;
  name: string;
  siteName: string;
  days: string[];
};

export function buildAttendanceCalendar(
  employees: any[],
  attendanceRows: any[],
  month: string,
) {
  const [year, selectedMonth] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, selectedMonth, 0)).getUTCDate();
  const attendanceByEmployee = new Map<string, Map<number, string>>();

  for (const attendance of attendanceRows) {
    const employeeId = String(attendance.employee?._id ?? attendance.employee);
    const employeeDays = attendanceByEmployee.get(employeeId) || new Map<number, string>();
    employeeDays.set(new Date(attendance.date).getUTCDate(), attendance.status);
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
        (_, index) => attendanceByDay?.get(index + 1) || 'Not Marked',
      ),
    };
  });

  return { daysInMonth, rows };
}
