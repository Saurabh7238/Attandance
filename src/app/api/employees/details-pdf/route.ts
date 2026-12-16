import { NextResponse } from 'next/server';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { Employee } from '@/lib/models';
import { selectedCompanyId } from '@/lib/companies';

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
    .select('employeeId name mobile email aadhaar siteName joiningDate status bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode')
    .sort({ sequence: 1 })
    .lean();

  const doc = new jsPDF({ orientation: 'landscape', format: 'a3' });
  const generatedAt = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  const logoFile = companyId === 'green-flow-engineers' ? '47955.png' : '47871.png';
  const logoBase64 = readFileSync(join(process.cwd(), 'src', 'lib', logoFile)).toString('base64');
  const logoWidth = 50;
  const logoHeight = companyId === 'green-flow-engineers' ? logoWidth * 724 / 2172 : logoWidth * 542 / 1102;
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.addImage('data:image/png;base64,' + logoBase64, 'PNG', (pageWidth - logoWidth) / 2, 6, logoWidth, logoHeight);
  const logoCenterY = 6 + logoHeight / 2;
  const labelX = (pageWidth - logoWidth) / 2 - 8;
  doc.setFontSize(16);
  doc.text('Employee details', labelX, logoCenterY + 2, { align: 'right' });
  doc.setFontSize(9);
  doc.text('Generated: ' + generatedAt + ' IST', labelX, logoCenterY + 8, { align: 'right' });

  const headers = [
    'Employee ID', 'Name', 'Mobile', 'Email', 'Aadhaar number', 'Site name',
    'Joining date', 'Status', 'Account number', 'Account holder', 'Bank', 'Branch', 'IFSC code',
  ];
  const body = employees.map((employee: any) => [
    employee.employeeId || '-',
    employee.name || '-',
    employee.mobile || '-',
    employee.email || '-',
    employee.aadhaar || '-',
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
    startY: 50,
    head: [headers],
    body: body.length ? body : [['-', 'No employees found', ...Array(11).fill('-')]],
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