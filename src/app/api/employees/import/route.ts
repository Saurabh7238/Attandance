import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { connectDB } from '@/lib/db';
import { AuditLog, Counter, Employee } from '@/lib/models';
import { isCompanyId, selectedCompanyId } from '@/lib/companies';
import { siteBelongsToCompany } from '@/lib/sites';

const employeeRow = z.object({
  name: z.string().trim().min(1).max(120),
  mobile: z.string().trim().min(7).max(20),
  email: z.string().trim().email().optional().or(z.literal('')),
  designation: z.string().trim().max(80).optional(),
  joiningDate: z.date(),
  dailySalaryPaise: z.number().int().nonnegative(),
  otRatePaise: z.number().int().nonnegative(),
});

function headerName(value: unknown) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cellValue(value: unknown): unknown {
  if (value && typeof value === 'object') {
    const record = value as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (typeof record.text === 'string') return record.text;
    if (typeof record.result === 'string' || typeof record.result === 'number') return record.result;
    if (Array.isArray(record.richText)) return record.richText.map(part => part.text).join('');
  }
  return value;
}

function dateValue(value: unknown): Date | null {
  const raw = cellValue(value);
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return new Date(Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate()));
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(raw) * 86400000);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) return null;
  const [year, month, day] = raw.trim().split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export async function POST(req: Request) {
  const session = await auth();
  if (session?.user?.role !== 'admin') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const form = await req.formData();
  const file = form.get('file');
  const siteName = String(form.get('siteName') || '').trim();
  const companyId = selectedCompanyId(req);
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'Choose a CSV or Excel file.' }, { status: 400 });
  if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: 'The file must be 5 MB or smaller.' }, { status: 400 });
  if (!isCompanyId(companyId) || !await siteBelongsToCompany(companyId, siteName)) {
    return NextResponse.json({ error: 'Choose a valid company and site before importing.' }, { status: 400 });
  }

  const extension = file.name.toLowerCase().split('.').pop();
  if (extension !== 'csv' && extension !== 'xlsx') return NextResponse.json({ error: 'Upload a .csv or .xlsx file.' }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const workbook = new ExcelJS.Workbook();
  if (extension === 'csv') {
    await workbook.csv.read(Readable.from([bytes.toString('utf8')]));
  } else {
    await workbook.xlsx.read(Readable.from([bytes]));
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 2) return NextResponse.json({ error: 'The file needs a header row and at least one employee.' }, { status: 400 });
  if (sheet.rowCount > 201) return NextResponse.json({ error: 'Import up to 200 employees at a time.' }, { status: 400 });

  const headers = sheet.getRow(1).values as unknown[];
  const headerIndexes = new Map<string, number>();
  headers.forEach((value, index) => {
    const normalized = headerName(cellValue(value));
    if (normalized) headerIndexes.set(normalized, index);
  });
  const aliases: Record<string, string[]> = {
    name: ['name', 'fullname'],
    mobile: ['mobile', 'mobilenumber', 'phone', 'phonenumber'],
    email: ['email', 'emailaddress'],
    designation: ['designation', 'jobtitle'],
    joiningDate: ['joiningdate', 'startdate'],
    dailySalary: ['dailysalary', 'dailywage', 'salaryperday'],
    otRate: ['otrate', 'overtimehourlyrate', 'overtimeperhour'],
  };
  const column = (key: string) => aliases[key].map(alias => headerIndexes.get(alias)).find(index => index !== undefined);
  const required = ['name', 'mobile', 'joiningDate', 'dailySalary', 'otRate'];
  const missing = required.filter(key => column(key) === undefined);
  if (missing.length) {
    return NextResponse.json({ error: `Missing required columns: ${missing.join(', ')}. Include name, mobile, joiningDate, dailySalary, and otRate.` }, { status: 400 });
  }

  const parsedRows: { rowNumber: number; data?: z.infer<typeof employeeRow>; error?: string }[] = [];
  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
    const row = sheet.getRow(rowNumber);
    if (row.actualCellCount === 0) continue;
    const raw = (key: string) => {
      const index = column(key);
      return index === undefined ? undefined : cellValue(row.getCell(index).value);
    };
    const date = dateValue(raw('joiningDate'));
    const dailySalary = Number(raw('dailySalary'));
    const otRate = Number(raw('otRate'));
    const parsed = employeeRow.safeParse({
      name: String(raw('name') ?? ''),
      mobile: String(raw('mobile') ?? ''),
      email: raw('email') ? String(raw('email')).trim() : '',
      designation: raw('designation') ? String(raw('designation')).trim() : '',
      joiningDate: date || new Date(Number.NaN),
      dailySalaryPaise: Number.isFinite(dailySalary) ? Math.round(dailySalary * 100) : Number.NaN,
      otRatePaise: Number.isFinite(otRate) ? Math.round(otRate * 100) : Number.NaN,
    });
    parsedRows.push(parsed.success
      ? { rowNumber, data: parsed.data }
      : { rowNumber, error: 'Check the name, mobile, email, joining date, daily salary, and OT rate.' });
  }
  if (!parsedRows.length) return NextResponse.json({ error: 'The file contains no employee rows.' }, { status: 400 });

  const seenMobiles = new Set<string>();
  const seenEmails = new Set<string>();
  for (const row of parsedRows) {
    if (!row.data) continue;
    const mobile = row.data.mobile;
    const email = (row.data.email || '').toLowerCase();
    if (seenMobiles.has(mobile) || (email && seenEmails.has(email))) {
      row.error = 'This mobile number or email is repeated in the file.';
      row.data = undefined;
      continue;
    }
    seenMobiles.add(mobile);
    if (email) seenEmails.add(email);
  }

  await connectDB();
  const last = await Employee.findOne().sort({ sequence: -1 }).select('sequence').lean() as any;
  if (!(await Counter.exists({ key: 'employee' }))) {
    try {
      await Counter.create({ key: 'employee', value: Math.max(1000, last?.sequence ?? 1000) });
    } catch {
      if (!(await Counter.exists({ key: 'employee' }))) throw new Error('Employee ID counter could not be initialized.');
    }
  }

  const credentials: { rowNumber: number; employeeId: string; name: string; password: string }[] = [];
  for (const row of parsedRows) {
    if (!row.data) continue;
    const email = (row.data.email || '').toLowerCase();
    const duplicate = await Employee.exists({
      companyId,
      deletedAt: null,
      $or: [{ mobile: row.data.mobile }, ...(email ? [{ email }] : [])],
    });
    if (duplicate) {
      row.error = 'An employee with this mobile number or email already exists in this company.';
      continue;
    }
    const counter = await Counter.findOneAndUpdate({ key: 'employee' }, { $inc: { value: 1 } }, { upsert: true, new: true });
    const employeeId = `EMP-${counter.value}`;
    const password = randomBytes(12).toString('base64url');
    await Employee.create({
      ...row.data,
      email: email || undefined,
      companyId,
      siteName,
      sequence: counter.value,
      employeeId,
      passwordHash: await bcrypt.hash(password, 12),
      rates: [{ dailySalaryPaise: row.data.dailySalaryPaise, otRatePaise: row.data.otRatePaise, effectiveFrom: row.data.joiningDate }],
    });
    credentials.push({ rowNumber: row.rowNumber, employeeId, name: row.data.name, password });
  }

  if (credentials.length) {
    await AuditLog.create({
      actor: session.user.email || session.user.id,
      action: 'employee.import',
      entity: 'Employee',
      companyId,
      changes: { siteName, imported: credentials.length, skipped: parsedRows.length - credentials.length },
    });
  }
  return NextResponse.json({
    imported: credentials.length,
    skipped: parsedRows.length - credentials.length,
    credentials,
    errors: parsedRows.filter(row => row.error).map(row => ({ row: row.rowNumber, error: row.error })),
  }, { status: credentials.length ? 201 : 400 });
}
