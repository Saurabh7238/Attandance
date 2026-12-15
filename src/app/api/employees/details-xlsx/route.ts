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
    .select('employeeId name mobile email aadhaar designation joiningDate status bankAccountNumber bankAccountHolderName bankName bankBranch ifscCode')
    .sort({ sequence: 1 })
    .lean();

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Register';
  workbook.subject = 'Employee personal and bank details';
  const sheet = workbook.addWorksheet('Employee details');
  const headers = ['Field', ...employees.map((employee: any) => employee.name + ' (' + employee.employeeId + ')')];
  const headerRow = sheet.addRow(headers);
  headerRow.height = 34;
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3157D5' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  const fields: [string, (employee: any) => string][] = [
    ['Employee ID', employee => employee.employeeId || '-'],
    ['Name', employee => employee.name || '-'],
    ['Mobile', employee => employee.mobile || '-'],
    ['Email', employee => employee.email || '-'],
    ['Aadhaar number', employee => employee.aadhaar || '-'],
    ['Designation', employee => employee.designation || '-'],
    ['Joining date', employee => employee.joiningDate ? new Date(employee.joiningDate).toLocaleDateString('en-IN') : '-'],
    ['Status', employee => employee.status || '-'],
    ['Account number', employee => employee.bankAccountNumber || '-'],
    ['Account holder', employee => employee.bankAccountHolderName || '-'],
    ['Bank', employee => employee.bankName || '-'],
    ['Branch', employee => employee.bankBranch || '-'],
    ['IFSC code', employee => employee.ifscCode || '-'],
  ];

  for (const [label, getValue] of fields) {
    const row = sheet.addRow([label, ...employees.map(getValue)]);
    row.alignment = { vertical: 'middle', wrapText: true };
    row.getCell(1).font = { bold: true };
    row.height = 24;
  }

  sheet.getColumn(1).width = 24;
  for (let column = 2; column <= employees.length + 1; column++) {
    sheet.getColumn(column).width = 28;
  }
  sheet.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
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