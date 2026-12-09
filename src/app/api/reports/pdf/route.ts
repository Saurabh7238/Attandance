import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';

const payrollStatusCode: Record<string, string> = {
  Present: 'P',
  'Half Day': 'HD',
  Absent: 'A',
  Leave: 'L',
  'Weekly Off': 'WO',
  Holiday: 'H',
  'Not Marked': '-',
};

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
  const doc = new jsPDF({ orientation: 'landscape', format: kind === 'payroll' ? 'a3' : 'a4' });
  doc.setFontSize(18);
  doc.text(kind === 'payroll' ? 'Payroll report' : 'Attendance report', 14, 17);
  let selectedCompany = 'Rosterly Workforce';
  if (session.user.role === 'admin') selectedCompany = await companyDisplayName(selectedCompanyId(req));
  else if (isCompanyId(reportEmployee?.companyId)) selectedCompany = await companyDisplayName(reportEmployee.companyId);
  const requestedSite = session.user.role === 'admin' ? url.searchParams.get('siteName') : null;
  if (requestedSite && !await siteBelongsToCompany(selectedCompanyId(req), requestedSite)) {
    return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  }
  doc.setFontSize(10);
  doc.text(`${selectedCompany}${requestedSite ? `  |  ${requestedSite}` : ''}  |  ${month}`, 14, 24);

  let body: (string | number)[][] = [];
  if (kind === 'payroll') {
    const { daysInMonth, rows } = await getMonthlyPayrollRegister(selectedCompanyId(req), month, requestedSite);
    const headers = [
      'Employee ID',
      'Name',
      'Site',
      ...Array.from({ length: daysInMonth }, (_, index) => String(index + 1).padStart(2, '0')),
      'Total days',
      'Present',
      'Half',
      'Absent',
      'Attendance salary',
      'Per-day salary',
      'Total salary',
      'OT/hour',
      'Total OT',
      'OT amount',
      'Bonus',
      'Advance',
      'Deductions',
      'Net payroll',
      'Paid',
      'Status',
    ];
    body = rows.map(row => [
      row.employeeId,
      row.name,
      row.siteName,
      ...row.days.map(day => `${payrollStatusCode[day.status] || '-'}\n${day.otHours ? day.otHours.toFixed(2) : '0'}`),
      row.totalDays,
      row.present,
      row.half,
      row.absent,
      `INR ${(row.attendancePayPaise / 100).toFixed(2)}`,
      `INR ${(row.perDaySalaryPaise / 100).toFixed(2)}`,
      `INR ${(row.grossPaise / 100).toFixed(2)}`,
      `INR ${(row.otRatePaise / 100).toFixed(2)}`,
      row.totalOtHours.toFixed(2),
      `INR ${(row.otAmountPaise / 100).toFixed(2)}`,
      `INR ${(row.bonusPaise / 100).toFixed(2)}`,
      `INR ${(row.advancesPaise / 100).toFixed(2)}`,
      `INR ${(row.deductionsPaise / 100).toFixed(2)}`,
      `INR ${(row.netPaise / 100).toFixed(2)}`,
      `INR ${(row.paidPaise / 100).toFixed(2)}`,
      row.status,
    ]);
    const pageWidth = doc.internal.pageSize.getWidth();
    const note = "Daily cells show status on line 1 and OT hours on line 2. P=Present, HD=Half Day, A=Absent, L=Leave, WO=Weekly Off, H=Holiday, -=Not Marked. Per-day salary is the month-end rate; attendance salary uses each date's effective rate and paid-day policies. Total salary = attendance salary + OT amount; net includes adjustments.";
    doc.setFontSize(6);
    const noteLines = doc.splitTextToSize(note, pageWidth - 16);
    doc.text(noteLines, 8, 30);
    const summaryWidths = [8, 8, 7, 8, 14, 12, 13, 9, 10, 14, 10, 10, 10, 12, 10, 12];
    const dayColumnStyles = Object.fromEntries(
      Array.from({ length: daysInMonth }, (_, index) => [index + 3, { cellWidth: 5.4, halign: 'center' }]),
    );
    const summaryColumnStyles = Object.fromEntries(
      summaryWidths.map((cellWidth, index) => [index + daysInMonth + 3, { cellWidth, halign: 'right' }]),
    );
    autoTable(doc, {
      startY: 30 + noteLines.length * 3.2,
      head: [headers],
      body,
      margin: { left: 8, right: 8 },
      styles: { fontSize: 5.5, cellPadding: 0.6, overflow: 'linebreak', valign: 'middle' },
      headStyles: { fontSize: 5, cellPadding: 0.6 },
      columnStyles: {
        0: { cellWidth: 16 },
        1: { cellWidth: 25 },
        2: { cellWidth: 18 },
        ...dayColumnStyles,
        ...summaryColumnStyles,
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
      'Content-Disposition': `attachment; filename="${kind}-${month}${requestedSite ? `-${requestedSite.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
