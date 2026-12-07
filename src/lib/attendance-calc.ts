const NO_OT_STATUSES=new Set(['Absent','Leave','Weekly Off','Holiday','Not Marked']);
type PreviousAttendance = { status: string; otHours?: number } | null;

export function resolveManualOvertimeHours(
  enteredHours: number | undefined,
  previous: PreviousAttendance,
  status: string,
) {
  if (enteredHours !== undefined) return enteredHours;
  return previous?.status === status ? Number(previous.otHours) || 0 : 0;
}
