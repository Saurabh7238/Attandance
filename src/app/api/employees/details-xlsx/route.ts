import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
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

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Register';
  workbook.subject = 'Employee personal and bank details';
  const sheet = workbook.addWorksheet('Employee details');
  for (let index = 0; index < 6; index += 1) sheet.addRow([]);
  const logoFile = companyId === 'green-flow-engineers' ? '47955.png' : '47871.png';
  const logoBase64 = readFileSync(join(process.cwd(), 'src', 'lib', logoFile)).toString('base64');
  const logoId = workbook.addImage({ base64: logoBase64, extension: 'png' });
  const logoWidth = 200;
  const logoHeight = companyId === 'green-flow-engineers' ? logoWidth * 724 / 2172 : logoWidth * 542 / 1102;
  sheet.getRow(1).height = logoHeight * 0.75;
  sheet.addImage(logoId, {
    tl: { col: 5.46, row: 0 },
    ext: { width: logoWidth, height: logoHeight },
  });
  const titleCell = sheet.getCell('I1');
  titleCell.value = 'Employee details';
  titleCell.font = { bold: true, size: 16 };
  titleCell.alignment = { vertical: 'middle' };
  const headers = [
    'Employee ID', 'Name', 'Mobile', 'Email', 'Aadhaar number', 'Site name',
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

  const widths = [18, 24, 16, 30, 18, 22, 16, 13, 22, 24, 22, 20, 16];
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });
  sheet.views = [{ state: 'frozen', ySplit: 7 }];
  sheet.autoFilter = 'A7:M' + Math.max(7, employees.length + 6);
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