import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { payrollReportSummary } from '@/lib/payroll-report';

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(req.url);
  const month = url.searchParams.get('month');
  const kind = url.searchParams.get('kind') || 'attendance';
  if (!month || !/^[0-9]{4}-[0-9]{2}$/.test(month) || !['attendance', 'payroll'].includes(kind)) {
    return NextResponse.json({ error: 'Valid month and report kind required' }, { status: 400 });
  }
  if (kind === 'payroll' && session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  await connectDB();

  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  let reportEmployee: any = null;
  if (kind === 'attendance' && session.user.role === 'employee') {
    reportEmployee = await Employee.findById(session.user.id).select('_id employeeId name companyId').lean();
    if (!reportEmployee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(18);
  doc.text(kind === 'payroll' ? 'Payroll report' : 'Attendance report', 14, 17);
  let selectedCompany = 'Rosterly Workforce';
  if (session.user.role === 'admin') selectedCompany = await companyDisplayName(selectedCompanyId(req));
  else if (isCompanyId(reportEmployee?.companyId)) selectedCompany = await companyDisplayName(reportEmployee.companyId);
  const requestedSite = url.searchParams.get('siteName');
  if (requestedSite && kind === 'attendance' && session.user.role === 'admin' && !await siteBelongsToCompany(selectedCompanyId(req), requestedSite)) {
    return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  }
  doc.setFontSize(10);
  doc.text(`${selectedCompany}${requestedSite && kind === 'attendance' ? `  |  ${requestedSite}` : ''}  |  ${month}`, 14, 24);

  let body: (string | number)[][] = [];
  if (kind === 'payroll') {
    const companyEmployees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
    const rows = await Payroll.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
      .populate('employee', 'employeeId name dailySalaryPaise rates')
      .lean() as any[];
    body = rows.map(row => {
      const payroll = row.snapshot || {};
      const summary = payrollReportSummary(payroll, row.employee || {}, month);
      return [
        payroll.employeeId || row.employee?.employeeId,
        payroll.name || row.employee?.name,
        summary.present,
        summary.absent,
        summary.half,
        `INR ${(summary.dailySalaryPaise / 100).toFixed(2)}`,
        `INR ${(summary.otRatePaise / 100).toFixed(2)}`,
        summary.otHours.toFixed(2),
        `INR ${(summary.formulaSalaryPaise / 100).toFixed(2)}`,
        `INR ${((row.totalPaise || 0) / 100).toFixed(2)}`,
        row.status,
      ];
    });
    doc.setFontSize(7);
    doc.text(
      'OT pay uses daily salary / 8 per recorded OT hour. Payroll net includes paid-day policies and adjustments.',
      14,
      30,
    );
    autoTable(doc, {
      startY: 34,
      head: [[
        'Employee ID',
        'Name',
        'Present days',
        'Absent days',
        'Half days',
        'Per-day salary',
        'OT per hour',
        'Total OT hours',
        'Formula total salary',
        'Payroll net',
        'Status',
      ]],
      body,
      styles: { fontSize: 7, cellPadding: 1.5 },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 31 },
        2: { cellWidth: 17 },
        3: { cellWidth: 16 },
        4: { cellWidth: 14 },
        5: { cellWidth: 25 },
        6: { cellWidth: 23 },
        7: { cellWidth: 19 },
        8: { cellWidth: 27 },
        9: { cellWidth: 25 },
        10: { cellWidth: 22 },
      },
    });
  } else {
    const employee = reportEmployee;
    const filter: any = { date: { $gte: start, $lt: end } };
    if (employee) {
      filter.employee = employee._id;
    } else {
      const companyId = selectedCompanyId(req);
      const companyEmployees = await Employee.find({ companyId }).select('_id employeeId siteName').lean() as any[];
      const employeeId = url.searchParams.get('employeeId');
      if (employeeId) {
        const found = companyEmployees.find(record => record.employeeId === employeeId);
        if (!found) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
        filter.employee = found._id;
        if (requestedSite) filter.$or = [{ siteName: requestedSite }, { siteName: { $exists: false }, employee: found.siteName === requestedSite ? found._id : null }];
      } else {
        filter.employee = { $in: companyEmployees.map(record => record._id) };
        if (requestedSite) {
          const legacyIds = companyEmployees.filter(record => record.siteName === requestedSite).map(record => record._id);
          filter.$or = [{ siteName: requestedSite }, { siteName: { $exists: false }, employee: { $in: legacyIds } }];
        }
      }
    }
    const rows = await Attendance.find(filter).populate('employee', 'employeeId name siteName').sort({ date: 1 }).lean() as any[];
    body = rows.map(row => [
      row.employee?.employeeId,
      session.user.role === 'admin' ? row.employee?.name : '',
      session.user.role === 'admin' ? row.siteName || row.employee?.siteName || '' : '',
      new Date(row.date).toISOString().slice(0, 10),
      session.user.role === 'admin' ? row.arrivalTime || '' : '',
      session.user.role === 'admin' ? row.departureTime || '' : '',
      row.status,
      (row.otHours || 0).toFixed(2),
    ]);
    autoTable(doc, {
      startY: 30,
      head: [['Employee ID', 'Employee', 'Site', 'Date', 'Arrival', 'Departure', 'Status', 'OT hours']],
      body,
      styles: { fontSize: 8 },
    });
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFontSize(8);
    doc.text(`Page ${page} of ${pages}  |  Signature: ____________________`, 14, doc.internal.pageSize.getHeight() - 8);
  }
  const bytes = doc.output('arraybuffer');
  return new NextResponse(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${kind}-${month}${requestedSite && kind === 'attendance' ? `-${requestedSite.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
