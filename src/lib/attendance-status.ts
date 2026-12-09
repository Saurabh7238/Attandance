export const attendanceStatusCode: Record<string, string> = {
  Present: 'P',
  'Half Day': 'HD',
  Absent: 'A',
  Leave: 'L',
  'Weekly Off': 'WO',
  Holiday: 'H',
  'Not Marked': '-',
};

export function getAttendanceStatusCode(status: string) {
  return attendanceStatusCode[status] ?? '-';
}
