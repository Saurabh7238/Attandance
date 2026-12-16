import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee } from '@/lib/models';
import { companyName, selectedCompanyId } from '@/lib/companies';

export async function GET(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const companyId = selectedCompanyId(req);
  await connectDB();
  const employees = await Employee.find({
    deletedAt: null,
    $or: [{ companyId }, { companyId: null }, { companyId: { $exists: false } }],
  })
    .select('employeeId name mobile email aadhaar designation siteName joiningDate status bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode')
    .sort({ sequence: 1 })
    .lean();

  const doc = new jsPDF({ orientation: 'landscape', format: 'a3' });
  const generatedAt = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  doc.setFontSize(16);
  doc.text(companyName(companyId) + ' - Employee details', 14, 16);
  doc.setFontSize(9);
  doc.text('Personal and bank details | Generated: ' + generatedAt + ' IST', 14, 22);

  const headers = [
    'Employee ID', 'Name', 'Mobile', 'Email', 'Aadhaar number', 'Designation', 'Site name',
    'Joining date', 'Status', 'Account number', 'Account holder', 'Bank', 'Branch', 'IFSC code',
  ];
  const body = employees.map((employee: any) => [
    employee.employeeId || '-',
    employee.name || '-',
    employee.mobile || '-',
    employee.email || '-',
    employee.aadhaar || '-',
    employee.designation || '-',
    employee.siteName || '-',
    employee.joiningDate ? new Date(employee.joiningDate).toLocaleDateString('en-IN') : '-',
    employee.status || '-',
    employee.bankAccountNumber || '-',
    employee.bankAccountHolderName || '-',
    employee.bankName || '-',
    employee.bankBranch || '-',
    employee.ifscCode || '-',
  ]);

  autoTable(doc, {
    startY: 28,
    head: [headers],
    body: body.length ? body : [['-', 'No employees found', ...Array(12).fill('-')]],
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.5, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: [49, 87, 213], fontSize: 7 },
    margin: { left: 14, right: 14 },
    rowPageBreak: 'avoid',
  });

  const bytes = doc.output('arraybuffer');
  return new NextResponse(bytes, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="employee-details-' + companyId + '.pdf"',
      'Cache-Control': 'no-store',
    },
  });
}