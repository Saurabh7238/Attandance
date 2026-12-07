import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(req.url);
  const month = url.searchParams.get('month');
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'month must be YYYY-MM' }, { status: 400 });
  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  await connectDB();

  const filter: Record<string, any> = { date: { $gte: start, $lt: end } };
  let siteName: string | null = null;
  if (session.user.role === 'employee') {
    const employee = await Employee.findById(session.user.id).select('_id').lean() as any;
    if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    filter.employee = employee._id;
  } else {
    const companyId = selectedCompanyId(req);
    siteName = url.searchParams.get('siteName');
    if (siteName && !await siteBelongsToCompany(companyId, siteName)) {
      return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
    }
    const companyEmployees = await Employee.find({ companyId }).select('_id siteName employeeId').lean() as any[];
    const employeeId = url.searchParams.get('employeeId');
    if (employeeId) {
      const employee = companyEmployees.find(record => record.employeeId === employeeId);
      if (!employee) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
      filter.employee = employee._id;
      if (siteName) filter.$or = [{ siteName }, { siteName: { $exists: false }, employee: employee.siteName === siteName ? employee._id : null }];
    } else {
      filter.employee = { $in: companyEmployees.map(employee => employee._id) };
      if (siteName) {
        const legacyIds = companyEmployees.filter(employee => employee.siteName === siteName).map(employee => employee._id);
        filter.$or = [{ siteName }, { siteName: { $exists: false }, employee: { $in: legacyIds } }];
      }
    }
  }

  const rows = await Attendance.find(filter).populate('employee', 'employeeId name siteName').sort({ date: 1 }).lean() as any[];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Attendance');
  sheet.columns = [
    { header: 'Employee ID', key: 'id', width: 18 },
    { header: 'Employee name', key: 'name', width: 24 },
    { header: 'Site', key: 'site', width: 22 },
    { header: 'Date', key: 'date', width: 16 },
    { header: 'Arrival', key: 'arrival', width: 12 },
    { header: 'Departure', key: 'departure', width: 12 },
    { header: 'Status', key: 'status', width: 18 },
    { header: 'Workplace hours', key: 'hours', width: 18 },
    { header: 'OT hours', key: 'ot', width: 14 },
    { header: 'Remarks', key: 'remarks', width: 32 },
  ];
  for (const row of rows) {
    sheet.addRow({
      id: row.employee?.employeeId,
      name: session.user.role === 'admin' ? row.employee?.name : '',
      site: session.user.role === 'admin' ? row.siteName || row.employee?.siteName || '' : '',
      date: new Date(row.date).toISOString().slice(0, 10),
      arrival: session.user.role === 'admin' ? row.arrivalTime || '' : '',
      departure: session.user.role === 'admin' ? row.departureTime || '' : '',
      status: row.status,
      hours: row.workplaceHours,
      ot: row.otHours,
      remarks: row.remarks || '',
    });
  }
  sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  sheet.autoFilter = 'A1:J1';
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const buffer = await workbook.xlsx.writeBuffer();
  const suffix = siteName ? `-${siteName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : '';
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="attendance-${month}${suffix}.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
