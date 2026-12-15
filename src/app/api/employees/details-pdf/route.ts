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
    .select('employeeId name mobile email aadhaar designation joiningDate status bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode')
    .sort({ sequence: 1 })
    .lean();

  const doc = new jsPDF({ orientation: 'portrait', format: 'a4' });
  const generatedAt = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());

  if (!employees.length) {
    doc.setFontSize(16);
    doc.text(companyName(companyId) + ' - Employee details', 14, 20);
    doc.setFontSize(11);
    doc.text('No employees found.', 14, 34);
  }

  employees.forEach((employee: any, index: number) => {
    if (index > 0) doc.addPage();

    doc.setFontSize(15);
    doc.text(companyName(companyId) + ' - Employee details', 14, 18);
    doc.setFontSize(9);
    doc.text('Generated: ' + generatedAt + ' IST', 14, 25);
    doc.setFontSize(12);
    doc.text(employee.name + ' (' + employee.employeeId + ')', 14, 35);
    doc.setFontSize(10);
    doc.text('Personal details', 14, 43);

    autoTable(doc, {
      startY: 46,
      head: [['Field', 'Details']],
      body: [
        ['Employee ID', employee.employeeId || '-'],
        ['Name', employee.name || '-'],
        ['Mobile', employee.mobile || '-'],
        ['Email', employee.email || '-'],
        ['Aadhaar number', employee.aadhaar || '-'],
        ['Designation', employee.designation || '-'],
        ['Joining date', employee.joiningDate ? new Date(employee.joiningDate).toLocaleDateString('en-IN') : '-'],
        ['Status', employee.status || '-'],
      ],
      theme: 'grid',
      styles: { fontSize: 10, cellPadding: 3 },
      headStyles: { fillColor: [49, 87, 213] },
      columnStyles: { 0: { cellWidth: 65, fontStyle: 'bold' } },
    });

    const bankStart = (doc as any).lastAutoTable.finalY + 9;
    doc.text('Bank details', 14, bankStart);
    autoTable(doc, {
      startY: bankStart + 3,
      head: [['Field', 'Details']],
      body: [
        ['Account number', employee.bankAccountNumber || '-'],
        ['Account holder', employee.bankAccountHolderName || '-'],
        ['Bank', employee.bankName || '-'],
        ['Branch', employee.bankBranch || '-'],
        ['IFSC code', employee.ifscCode || '-'],
      ],
      theme: 'grid',
      styles: { fontSize: 10, cellPadding: 3 },
      headStyles: { fillColor: [49, 87, 213] },
      columnStyles: { 0: { cellWidth: 65, fontStyle: 'bold' } },
    });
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