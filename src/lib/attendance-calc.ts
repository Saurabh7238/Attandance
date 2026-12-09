const NO_OT_STATUSES=new Set(['Absent','Leave','Not Marked']);
type PreviousAttendance = { status: string; otHours?: number } | null;

export function isOvertimeAllowed(status: string) {
  return !NO_OT_STATUSES.has(status);
}

export function resolveManualOvertimeHours(
  enteredHours: number | undefined,
  previous: PreviousAttendance,
  status: string,
) {
  if (!isOvertimeAllowed(status)) return 0;
  if (enteredHours !== undefined) return enteredHours;
  return previous?.status === status ? Number(previous.otHours) || 0 : 0;
}
