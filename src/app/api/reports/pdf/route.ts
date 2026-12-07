import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Attendance, Employee, Payroll } from '@/lib/models';
import { companyName, selectedCompanyId } from '@/lib/companies';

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
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(18);
  doc.text(kind === 'payroll' ? 'Payroll report' : 'Attendance report', 14, 17);
  const selectedCompany = session.user.role === 'admin' ? companyName(selectedCompanyId(req)) : 'Rosterly Workforce';
  doc.setFontSize(10);
  doc.text(`${selectedCompany}  |  ${month}`, 14, 24);

  let body: (string | number)[][] = [];
  if (kind === 'payroll') {
    const companyEmployees = await Employee.find({ companyId: selectedCompanyId(req) }).select('_id').lean();
    const rows = await Payroll.find({ month, employee: { $in: companyEmployees.map(employee => employee._id) } })
      .populate('employee', 'employeeId name')
      .lean() as any[];
    body = rows.map(row => {
      const payroll = row.snapshot || {};
      return [
        payroll.employeeId || row.employee?.employeeId,
        payroll.name || row.employee?.name,
        payroll.present || 0,
        payroll.half || 0,
        (payroll.otHours || 0).toFixed(2),
        `INR ${((row.totalPaise || 0) / 100).toFixed(2)}`,
        row.status,
      ];
    });
    autoTable(doc, {
      startY: 30,
      head: [['Employee ID', 'Name', 'Present', 'Half days', 'OT hours', 'Net salary', 'Status']],
      body,
      styles: { fontSize: 8 },
    });
  } else {
    let employee: any = null;
    if (session.user.role === 'employee') {
      employee = await Employee.findById(session.user.id).select('_id employeeId name').lean();
      if (!employee) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const filter: any = { date: { $gte: start, $lt: end } };
    if (employee) {
      filter.employee = employee._id;
    } else {
      const companyId = selectedCompanyId(req);
      if (url.searchParams.get('employeeId')) {
        const found = await Employee.findOne({ employeeId: url.searchParams.get('employeeId'), companyId }).select('_id').lean() as any;
        if (!found) return NextResponse.json({ error: 'Employee not found in the selected company' }, { status: 404 });
        filter.employee = found._id;
      } else {
        const companyEmployees = await Employee.find({ companyId }).select('_id').lean();
        filter.employee = { $in: companyEmployees.map(record => record._id) };
      }
    }
    const rows = await Attendance.find(filter).populate('employee', 'employeeId name').sort({ date: 1 }).lean() as any[];
    body = rows.map(row => [
      row.employee?.employeeId,
      session.user.role === 'admin' ? row.employee?.name : '',
      new Date(row.date).toISOString().slice(0, 10),
      row.status,
      row.workplaceHours || 0,
      (row.otHours || 0).toFixed(2),
    ]);
    autoTable(doc, {
      startY: 30,
      head: [['Employee ID', 'Employee', 'Date', 'Status', 'Workplace hours', 'OT hours']],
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
      'Content-Disposition': `attachment; filename="${kind}-${month}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
}
