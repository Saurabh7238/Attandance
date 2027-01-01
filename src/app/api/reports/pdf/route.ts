import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll, SalaryTransaction, Setting } from '@/lib/models';
import { isCompanyId, selectedCompanyId, companySettingKey, type CompanyId } from '@/lib/companies';
import { companyDisplayName } from '@/lib/company-display-name';
import { siteBelongsToCompany } from '@/lib/sites';
import { getMonthlyPayrollRegister } from '@/lib/payroll-register';
import { buildAttendanceCalendar } from '@/lib/attendance-calendar';
import { attendanceStatusCode } from '@/lib/attendance-status';
import { assignmentOverlaps, assignmentForDate, attendanceBelongsToCompany, employeeAssignments, transactionBelongsToCompany } from '@/lib/employee-assignments';
import { payrollReportTotals } from '@/lib/payroll-report-totals';
import { isValidMonth } from '@/lib/month-validation';

const payrollStatusCode = attendanceStatusCode;

function salarySlipResponse(month: string, row: any, companyId: CompanyId) {
  const slipDoc = new jsPDF({ orientation: 'portrait', format: 'a4' });
  const printedAt = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
  const logoFile = companyId === 'green-flow-engineers' ? '47955.png' : '47871.png';
  const logoBase64 = readFileSync(join(process.cwd(), 'src', 'lib', logoFile)).toString('base64');
  slipDoc.addImage(`data:image/png;base64,${logoBase64}`, 'PNG', 74, 6, 62, 30.5);
  slipDoc.setFontSize(15);
  slipDoc.text('Salary slip', 14, 52);
  slipDoc.setFont('helvetica', 'normal');
  slipDoc.setFontSize(10);
  slipDoc.text(`Pay period: ${month}`, 14, 61);
  slipDoc.text(`Generated: ${printedAt} IST`, 14, 67);
  autoTable(slipDoc, {
    startY: 76,
    head: [['Employee details', '']],
    body: [
      ['Employee', row.name],
      ['Employee ID', row.employeeId],
      ['Site', row.siteName || 'Unassigned'],
      ['Present / Half / Absent', `${row.present} / ${row.half} / ${row.absent}`],
      ['Total OT hours', Number(row.totalOtHours || 0).toFixed(2)],
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 3 },
    headStyles: { fillColor: [49, 87, 213] },
    columnStyles: { 0: { cellWidth: 75, fontStyle: 'bold' } },
  });
  autoTable(slipDoc, {
    startY: (slipDoc as any).lastAutoTable.finalY + 8,
    head: [['Salary details', 'Amount (INR)']],
    body: [
      ['Attendance salary', (row.attendancePayPaise / 100).toFixed(2)],
      ['Overtime pay', (row.otAmountPaise / 100).toFixed(2)],
      ['Total salary', (row.totalSalaryPaise / 100).toFixed(2)],
      ['Advance', (row.advancesPaise / 100).toFixed(2)],
      ['Paid', (row.paidPaise / 100).toFixed(2)],
      ['Net balance', (row.netPaise / 100).toFixed(2)],
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 3 },
    headStyles: { fillColor: [49, 87, 213] },
    columnStyles: { 0: { cellWidth: 75, fontStyle: 'bold' }, 1: { halign: 'right' } },
    didParseCell: data => {
      if (data.section === 'body' && data.row.index === 5) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [4, 120, 87];
      }
    },
  });
  return new NextResponse(slipDoc.output('arraybuffer'), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="salary-slip-${row.employeeId}-${month}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}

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
      Employee.findById(employeeId).select('_id employeeId name companyId siteName joiningDate assignments').lean(),
      Attendance.find({ employee: employeeId, date: { $gte: start, $lt: end } })
        .select('employee companyId date status otHours siteName')
        .lean(),
    ]);
    return { employee, attendanceRows };
  },
  ['employee-report-data-v2'],
  { revalidate: 300, tags: ['reports'] },
);

const getCachedAdminAttendanceData = unstable_cache(
  async (companyId: CompanyId, month: string) => {
    const [year, selectedMonth] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
    const end = new Date(Date.UTC(year, selectedMonth, 1));
    const allEmployees = await Employee.find()
      .select('_id employeeId name siteName companyId joiningDate leavingDate assignments')
      .lean() as any[];
    const employees = allEmployees.filter(employee => assignmentOverlaps(employee, companyId, start, end));
    const attendanceRows = await Attendance.find({
      employee: { $in: employees.map(employee => employee._id) },
      date: { $gte: start, $lt: end },
    })
      .select('employee date status otHours siteName')
      .lean() as any[];
    const employeeById = new Map(employees.map(employee => [String(employee._id), employee]));
    return {
      employees,
      attendanceRows: attendanceRows.filter(row =>
        attendanceBelongsToCompany(employeeById.get(String(row.employee)), row, companyId),
      ),
    };
  },
  ['admin-attendance-report-data-v2'],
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
  const slip = kind === 'payroll' && url.searchParams.get('slip') === '1';
  const requestedEmployeeId = url.searchParams.get('employeeId');
  const requestedCompanyId = url.searchParams.get('companyId');
  if (!isValidMonth(month) || !['attendance', 'payroll'].includes(kind)) {
    return NextResponse.json({ error: 'Valid month and report kind required' }, { status: 400 });
  }
  if (kind === 'payroll' && session.user.role !== 'admin' && !(session.user.role === 'employee' && slip)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  if (slip && !requestedEmployeeId) return NextResponse.json({ error: 'employeeId is required for a salary slip' }, { status: 400 });
  await connectDB();

  const [year, selectedMonth] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, selectedMonth - 1, 1));
  const end = new Date(Date.UTC(year, selectedMonth, 1));
  let companyId = selectedCompanyId(req);
  if (slip) {
    if (session.user.role === 'employee') {
      if (!requestedCompanyId || !isCompanyId(requestedCompanyId)) {
        return NextResponse.json({ error: 'Choose a valid company for this salary slip.' }, { status: 400 });
      }
      companyId = requestedCompanyId;
    }
    const employee = session.user.role === 'employee'
      ? await Employee.findById(session.user.id).select('_id employeeId name companyId siteName joiningDate assignments').lean() as any
      : await Employee.findOne({ employeeId: requestedEmployeeId, $or: [{ companyId }, { 'assignments.companyId': companyId }] }).select('_id employeeId name companyId siteName joiningDate assignments').lean() as any;
    if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
    if (session.user.role === 'employee' && employee.employeeId !== requestedEmployeeId) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (!assignmentOverlaps(employee, companyId, start, end)) {
      return NextResponse.json({ error: 'Employee had no assignment to this company during this month.' }, { status: 404 });
    }

    const [setting, payroll, paymentRows] = await Promise.all([
      Setting.findOne({ key: companySettingKey('application', companyId) }).select('value').lean() as any,
      Payroll.findOne({
        employee: employee._id,
        month,
        $or: [{ companyId }, { companyId: { $exists: false } }],
        finalizedAt: { $exists: true, $ne: null },
      }).select('companyId snapshot totalPaise status').lean() as any,
      SalaryTransaction.find({ employee: employee._id, month, kind: 'Payment' }).select('companyId date month amountPaise').lean(),
    ]);
    let legacySetting: any = null;
    if (!setting && companyId === 'green-flow-engineers') {
      legacySetting = await Setting.findOne({ key: 'application' }).select('value').lean();
    }
    if (session.user.role === 'employee' && (setting || legacySetting)?.value?.showEmployeeSalarySlips !== true) {
      return NextResponse.json({ error: 'Salary slips are not enabled for your account' }, { status: 403 });
    }
    if (!payroll?.snapshot) return NextResponse.json({ error: 'Finalized salary slip not found' }, { status: 404 });

    const snapshot = payroll.snapshot;
    const attendancePayPaise = Number(snapshot.basicPaise || 0);
    const otAmountPaise = Number(snapshot.otPaise || 0);
    const advancesPaise = Number(snapshot.advancesPaise || 0);
    const totalSalaryPaise = attendancePayPaise + otAmountPaise + Number(snapshot.bonusPaise || 0) - Number(snapshot.deductionsPaise || 0);
    const paidPaise = paymentRows
      .filter((payment: any) => transactionBelongsToCompany(employee, payment, companyId))
      .reduce((total: number, payment: any) => total + Number(payment.amountPaise || 0), 0);
    const assignment = assignmentForDate(employee, start);
    const row = {
      employeeId: employee.employeeId,
      name: employee.name,
      siteName: snapshot.siteName || assignment?.siteName || employee.siteName || '',
      present: Number(snapshot.present || 0),
      half: Number(snapshot.half || 0),
      absent: Number(snapshot.absent || 0),
      totalOtHours: Number(snapshot.otHours || 0),
      attendancePayPaise,
      otAmountPaise,
      totalSalaryPaise,
      advancesPaise,
      paidPaise,
      netPaise: Math.max(0, Number(payroll.totalPaise ?? snapshot.totalPaise ?? (totalSalaryPaise - advancesPaise)) - paidPaise),
    };
    return salarySlipResponse(month, row, companyId);
  }
  const requestedSite = session.user.role === 'admin' ? url.searchParams.get('siteName') : null;
  let reportEmployee: any = null;
  let attendanceRows: any[] = [];

  if (kind === 'attendance' && session.user.role === 'employee') {
    const cached = await getCachedEmployeeReportData(session.user.id, month);
    reportEmployee = cached.employee;
    attendanceRows = cached.attendanceRows;
    if (!reportEmployee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const displayCompanyId = reportEmployee
    ? assignmentForDate(reportEmployee, start)?.companyId || companyId
    : companyId;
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
    const totals = payrollReportTotals(rows);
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
    body.push([
      'TOTAL',
      '',
      '',
      '',
      ...Array.from({ length: daysInMonth }, () => ''),
      String(totals.totalDays),
      String(totals.present),
      String(totals.half),
      String(totals.absent),
      (totals.attendancePayPaise / 100).toFixed(2),
      '',
      totals.totalOtHours.toFixed(2),
      (totals.otAmountPaise / 100).toFixed(2),
      (totals.advancesPaise / 100).toFixed(2),
      '',
      (totals.totalSalaryPaise / 100).toFixed(2),
      (totals.paidPaise / 100).toFixed(2),
      (totals.netPaise / 100).toFixed(2),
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
      didParseCell: data => {
        if (data.section === 'body' && data.row.index === rows.length) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fillColor = [234, 240, 255];
          data.cell.styles.textColor = [23, 52, 92];
        }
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
        return !row.siteName && assignmentForDate(employeeRecord, row.date)?.siteName === requestedSite;
      });
    }
    if (requestedSite && session.user.role === 'admin') {
      employees = employees.filter(record => employeeAssignments(record).some(assignment =>
        assignment.companyId === companyId
        && assignment.siteName === requestedSite
        && new Date(assignment.effectiveFrom) < end
        && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= start),
      ));
    }
    const reportEmployees = session.user.role === 'admin'
      ? employees.map(record => ({
        ...record,
        siteName: requestedSite || employeeAssignments(record)
          .filter(assignment => assignment.companyId === companyId
            && new Date(assignment.effectiveFrom) < end
            && (!assignment.effectiveTo || new Date(assignment.effectiveTo) >= start))
          .sort((left, right) => new Date(right.effectiveFrom).getTime() - new Date(left.effectiveFrom).getTime())[0]?.siteName || '',
      }))
      : employees;
    const { daysInMonth, rows } = buildAttendanceCalendar(reportEmployees, attendanceRows, month);
    const dayColumnStyles = Object.fromEntries(
      Array.from({ length: daysInMonth }, (_, index) => [index + 3, { cellWidth: 8.5, halign: 'center' }]),
    );
    const note = 'Daily cells show attendance status on line 1 and OT hours on line 2: P=Present, HD=Half Day, A=Absent, L=Leave, WO=Weekly Off, H=Holiday, -=Not Marked.';
    doc.setFontSize(7);
    doc.text(note, 8, 30);
    body = rows.map(row => [
      row.employeeId,
      session.user.role === 'admin' ? row.name : '',
      session.user.role === 'admin' ? row.siteName : '',
      ...row.days.map(day => `${payrollStatusCode[day.status] || '-'}\n${day.otHours.toFixed(2)}`),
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
