import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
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
    .select('employeeId name mobile email aadhaar designation siteName joiningDate status bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode')
    .sort({ sequence: 1 })
    .lean();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Register';
  workbook.subject = 'Employee personal and bank details';
  const sheet = workbook.addWorksheet('Employee details');
  const headers = [
    'Employee ID', 'Name', 'Mobile', 'Email', 'Aadhaar number', 'Designation', 'Site name',
    'Joining date', 'Status', 'Account number', 'Account holder', 'Bank', 'Branch', 'IFSC code',
  ];
  const headerRow = sheet.addRow(headers);
  headerRow.height = 32;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  for (const employee of employees as any[]) {
    const row = sheet.addRow([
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
    row.height = 30;
    row.alignment = { vertical: 'middle', wrapText: true };
  }

  const widths = [18, 24, 16, 30, 18, 20, 22, 16, 13, 22, 24, 22, 20, 16];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.autoFilter = 'A1:N' + Math.max(1, employees.length + 1);
  sheet.pageSetup.orientation = 'landscape';
  sheet.pageSetup.fitToPage = true;
  sheet.pageSetup.fitToWidth = 1;
  sheet.pageSetup.fitToHeight = 0;

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="employee-details-' + companyId + '.xlsx"',
      'Cache-Control': 'no-store',
    },
  });
}