import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId, type CompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';
import { buildAttendanceCalendar } from '@/lib/attendance-calendar';
import { attendanceStatusCode } from '@/lib/attendance-status';

const payrollStatusCode = attendanceStatusCode;

const getCachedCompanyDisplayName = unstable_cache(
  async (companyId: CompanyId) => companyDisplayName(companyId),
  ['report-company-name-v1'],
  { revalidate: 300, tags: ['reports'] },
);

const getCachedSiteBelongsToCompany = unstable_cache(
  async (companyId: CompanyId, siteName: string) => siteBelongsToCompany(companyId, siteName),
  ['report-site-v1'],
  { revalidate: 300, tags: ['reports'] },
);

const getCachedEmployeeReportData = unstable_cache(
  async (employeeId: string, month: string) => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
    const end = new Date(Date.UTC(year, selectedMonth, 1));
    const [employee, attendanceRows] = await Promise.all([
      Employee.findById(employeeId).select('_id employeeId name companyId').lean(),
      Attendance.find({ employee: employeeId, date: { $gte: start, $lt: end } })
        .select('employee date status')
        .lean(),
    ]);
    return { employee, attendanceRows };
  },
  ['employee-report-data-v1'],
  { revalidate: 300, tags: ['reports'] },
);

const getCachedAdminAttendanceData = unstable_cache(
  async (companyId: CompanyId, month: string) => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
    const end = new Date(Date.UTC(year, selectedMonth, 1));
    const employees = await Employee.find({ companyId })
      .select('_id employeeId name siteName')
      .lean() as any[];
    const attendanceRows = await Attendance.find({
      employee: { $in: employees.map(employee => employee._id) },
      date: { $gte: start, $lt: end },
    })
      .select('employee date status siteName')
      .lean() as any[];
    return { employees, attendanceRows };
  },
  ['admin-attendance-report-data-v1'],
  { revalidate: 300, tags: ['reports'] },
);

const getCachedPayrollRegister = unstable_cache(
  async (companyId: CompanyId, month: string, siteName: string | null) =>
    getMonthlyPayrollRegister(companyId, month, siteName),
  ['payroll-report-data-v1'],
  { revalidate: 300, tags: ['reports'] },
);

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!session.user.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(req.url);
  const month = url.searchParams.get('month');
  const kind = url.searchParams.get('kind') || 'attendance';
  const preview = url.searchParams.get('preview') === '1';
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
  const companyId = selectedCompanyId(req);
  const requestedSite = session.user.role === 'admin' ? url.searchParams.get('siteName') : null;
  let reportEmployee: any = null;
  let attendanceRows: any[] = [];

  if (kind === 'attendance' && session.user.role === 'employee') {
    const cached = await getCachedEmployeeReportData(session.user.id, month);
    reportEmployee = cached.employee;
    attendanceRows = cached.attendanceRows;
    if (!reportEmployee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const displayCompanyId = isCompanyId(reportEmployee?.companyId) ? reportEmployee.companyId : companyId;
  const employeeListPromise = kind === 'attendance' && session.user.role === 'admin'
    ? getCachedAdminAttendanceData(companyId, month).then(data => data.employees)
    : Promise.resolve([]);
  const payrollRegisterPromise = kind === 'payroll'
    ? getCachedPayrollRegister(companyId, month, requestedSite)
    : null;
  const [selectedCompany, validSite, companyEmployees] = await Promise.all([
    getCachedCompanyDisplayName(displayCompanyId),
    requestedSite ? getCachedSiteBelongsToCompany(companyId, requestedSite) : Promise.resolve(true),
    employeeListPromise,
  ]);
  if (!validSite) {
    return NextResponse.json({ error: 'Choose a site belonging to the selected company' }, { status: 400 });
  }

  const doc = new jsPDF({ orientation: 'landscape', format: 'a3' });
  doc.setFontSize(18);
  doc.text(kind === 'payroll' ? 'Payroll report' : 'Attendance report', 14, 17);
  doc.setFontSize(10);
  doc.text(`${selectedCompany}${requestedSite ? `  |  ${requestedSite}` : ''}  |  ${month}`, 14, 24);

  let body: (string | number)[][] = [];
  if (kind === 'payroll') {
    const { daysInMonth, rows } = await payrollRegisterPromise!;
    const headers = [
      'Employee ID',
      'Name',
      'Salary/day',
      'Site',
      ...Array.from({ length: daysInMonth }, (_, index) => {
        const date = new Date(Date.UTC(year, selectedMonth - 1, index + 1));
        return `${String(index + 1).padStart(2, '0')}/${String(selectedMonth).padStart(2, '0')}/${year}`;
      }),
      'Total days',
      'Present',
      'Half',
      'Absent',
      'Attendance salary',
      'OT/hour',
      'Total OT',
      'OT amount',
      'Advance',
      'Advance date',
      'Total salary',
      'Paid',
      'Net balance',
    ];
    body = rows.map(row => [
      row.employeeId,
      row.name,
      (row.perDaySalaryPaise / 100).toFixed(2),
      row.siteName,
      ...row.days.map(day => `${payrollStatusCode[day.status] || '-'}\n${day.otHours ? day.otHours.toFixed(2) : '0'}`),
      row.totalDays,
      row.present,
      row.half,
      row.absent,
      (row.attendancePayPaise / 100).toFixed(2),
      (row.otRatePaise / 100).toFixed(2),
      row.totalOtHours.toFixed(2),
      (row.otAmountPaise / 100).toFixed(2),
      (row.advancesPaise / 100).toFixed(2),
      row.advanceDates.join('\n') || '-',
      (row.totalSalaryPaise / 100).toFixed(2),
      (row.paidPaise / 100).toFixed(2),
      (row.netPaise / 100).toFixed(2),
    ]);
    const pageWidth = doc.internal.pageSize.getWidth();
    const note = "Daily cells show status on line 1 and OT hours on line 2. P=Present, HD=Half Day, A=Absent, L=Leave, WO=Weekly Off, H=Holiday, -=Not Marked. Salary per day is the month-end rate; attendance salary uses each date's effective rate and paid-day policies. Total salary includes attendance salary, OT amount, bonus, and deductions. Net balance is total salary minus all advances and payments already made.";
    doc.setFontSize(6);
    const noteLines = doc.splitTextToSize(note, pageWidth - 16);
    doc.text(noteLines, 8, 30);
    const summaryWidths = [8, 8, 7, 8, 14, 10, 10, 15, 12, 22, 14, 12, 14];
    const dayColumnStyles = Object.fromEntries(
      Array.from({ length: daysInMonth }, (_, index) => [index + 4, { cellWidth: 5.4, halign: 'center' }]),
    );
    const summaryColumnStyles = Object.fromEntries(
      summaryWidths.map((cellWidth, index) => [index + daysInMonth + 4, { cellWidth, halign: 'center' }]),
    );
    autoTable(doc, {
      startY: 30 + noteLines.length * 3.2,
      head: [headers],
      body,
      rowPageBreak: 'avoid',
      margin: { left: 8, right: 8 },
      styles: { fontSize: 5.5, cellPadding: 0.6, overflow: 'linebreak', valign: 'middle', halign: 'center' },
      headStyles: { fontSize: 5, cellPadding: 0.6, halign: 'center' },
      columnStyles: {
        0: { cellWidth: 16 },
        1: { cellWidth: 25, textColor: [49, 87, 213], fontStyle: 'bold' },
        2: { cellWidth: 14 },
        3: { cellWidth: 18 },
        ...dayColumnStyles,
        ...summaryColumnStyles,
        [headers.length - 1]: { cellWidth: 14, halign: 'center', textColor: [4, 120, 87], fontStyle: 'bold', fillColor: [231, 247, 238] },
      },
    });
  } else {
    const employee = reportEmployee;
    const filter: any = { date: { $gte: start, $lt: end } };
    let employees: any[] = [];
    if (employee) {
      employees = [employee];
      filter.employee = employee._id;
    } else {
      employees = companyEmployees;
      const employeeId = url.searchParams.get('employeeId');
      if (employeeId) {
        const found = companyEmployees.find(record => record.employeeId === employeeId);
        if (!found) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
        employees = [found];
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
    if (!employee) {
      const cached = await getCachedAdminAttendanceData(companyId, month);
      const selectedEmployeeIds = new Set(employees.map(record => String(record._id)));
      attendanceRows = cached.attendanceRows.filter(row => {
        if (!selectedEmployeeIds.has(String(row.employee))) return false;
        if (!requestedSite) return true;
        if (row.siteName === requestedSite) return true;
        const employeeRecord = companyEmployees.find(record => String(record._id) === String(row.employee));
        return !row.siteName && employeeRecord?.siteName === requestedSite;
      });
    }
    if (requestedSite && session.user.role === 'admin') {
      const employeesWithSiteRecords = new Set(attendanceRows.map(row => String(row.employee)));
      employees = employees.filter(record => record.siteName === requestedSite || employeesWithSiteRecords.has(String(record._id)));
    }
    const { daysInMonth, rows } = buildAttendanceCalendar(employees, attendanceRows, month);
    const dayColumnStyles = Object.fromEntries(
      Array.from({ length: daysInMonth }, (_, index) => [index + 3, { cellWidth: 8.5, halign: 'center' }]),
    );
    const note = 'Daily cells show attendance status: P=Present, HD=Half Day, A=Absent, L=Leave, WO=Weekly Off, H=Holiday, -=Not Marked.';
    doc.setFontSize(7);
    doc.text(note, 8, 30);
    body = rows.map(row => [
      row.employeeId,
      session.user.role === 'admin' ? row.name : '',
      session.user.role === 'admin' ? row.siteName : '',
      ...row.days.map(status => payrollStatusCode[status] || '-'),
    ]);
    autoTable(doc, {
      startY: 34,
      head: [[
        'Employee ID',
        'Employee',
        'Site',
        ...Array.from({ length: daysInMonth }, (_, index) => String(index + 1).padStart(2, '0')),
      ]],
      body,
      rowPageBreak: 'avoid',
      margin: { left: 8, right: 8 },
      styles: { fontSize: 6.5, cellPadding: 1, overflow: 'linebreak', valign: 'middle', halign: 'center' },
      headStyles: { halign: 'center' },
      columnStyles: {
        0: { cellWidth: 18 },
        1: { cellWidth: 28 },
        2: { cellWidth: 22 },
        ...dayColumnStyles,
      },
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
      'Content-Disposition': `${preview ? 'inline' : 'attachment'}; filename="${kind}-${month}${requestedSite ? `-${requestedSite.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
