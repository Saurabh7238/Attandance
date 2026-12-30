import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, AuditLog, CorrectionRequest, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await connectDB();
  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 100));
  const rows: any[] = await AuditLog.find({ companyId: selectedCompanyId(req) })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  const employeeIds = [...new Set(rows.flatMap(row =>
    row.action === 'attendance.bulk-save'
      ? (row.changes?.rows || []).map((item: any) => item.employeeId).filter(Boolean)
      : [],
  ))];
  const employees = employeeIds.length
    ? await Employee.find({ employeeId: { $in: employeeIds } }).select('employeeId name').lean() as any[]
    : [];
  const employeeById = new Map(employees.map(employee => [employee.employeeId, employee]));

  const attendanceIds = rows
    .filter(row => row.action === 'attendance.employee-confirm')
    .map(row => row.entityId)
    .filter(Boolean);
  const attendance = attendanceIds.length
    ? await Attendance.find({ _id: { $in: attendanceIds } })
      .populate('employee', 'employeeId name')
      .select('employee')
      .lean() as any[]
    : [];
  const attendanceById = new Map(attendance.map(record => [String(record._id), record]));

  const correctionIds = rows
    .filter(row => row.action?.startsWith('attendance-correction.') && !row.changes?.employeeId)
    .map(row => row.entityId)
    .filter(Boolean);
  const corrections = correctionIds.length
    ? await CorrectionRequest.find({ _id: { $in: correctionIds } })
      .populate('employee', 'employeeId name')
      .lean() as any[]
    : [];
  const correctionById = new Map(corrections.map(correction => [String(correction._id), correction]));

  return NextResponse.json(rows.map(row => {
    if (row.action === 'attendance.bulk-save') {
      return {
        ...row,
        changes: {
          ...row.changes,
          rows: (row.changes?.rows || []).map((item: any) => {
            const attendanceStatus = item.attendanceStatus || item.status || 'Not Marked';
            const changes = { ...(item.changes || {}) };
            if (!Object.keys(changes).length) {
              const previousStatus = item.previousStatus || 'Not Marked';
              if (attendanceStatus !== previousStatus) {
                changes.status = { from: previousStatus, to: attendanceStatus };
              }
              if (Number(item.otHours) > 0) {
                changes.otHours = { from: 'Not recorded', to: Number(item.otHours) };
              }
              if (item.arrivalTime) changes.arrivalTime = { from: 'Not recorded', to: item.arrivalTime };
              if (item.departureTime) changes.departureTime = { from: 'Not recorded', to: item.departureTime };
              if (item.reason) changes.reason = { from: '—', to: item.reason };
            }
            return {
              ...item,
              employeeName: item.employeeName || employeeById.get(item.employeeId)?.name,
              attendanceStatus,
              changes,
            };
          }),
        },
      };
    }

    if (row.action === 'attendance.employee-confirm') {
      const record = attendanceById.get(String(row.entityId));
      if (!record) return row;
      return {
        ...row,
        changes: {
          ...row.changes,
          employeeName: record.employee?.name || 'Employee',
          employeeId: record.employee?.employeeId || row.actor,
        },
      };
    }

    if (row.action?.startsWith('attendance-correction.') && !row.changes?.employeeId) {
      const correction = correctionById.get(String(row.entityId));
      if (!correction) return row;
      return {
        ...row,
        changes: {
          employeeName: correction.employee?.name || 'Employee',
          employeeId: correction.employee?.employeeId || '—',
          date: correction.date,
          request: { from: correction.currentStatus, to: correction.requestedStatus },
          decision: row.action.endsWith('.approved')
            ? 'Approved'
            : row.action.endsWith('.rejected')
              ? 'Rejected'
              : 'Request submitted',
          ...(row.changes?.reviewNote ? { reviewNote: row.changes.reviewNote } : {}),
        },
      };
    }
    return row;
  }));
}
