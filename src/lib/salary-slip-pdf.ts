import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { CompanyId } from '@/lib/companies';

export function generateSalarySlipPdf(month: string, row: any, companyId: CompanyId) {
  const doc = new jsPDF({ orientation: 'portrait', format: 'a4' });
  const printedAt = new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
  const logoFile = companyId === 'green-flow-engineers' ? '47955.png' : '47871.png';
  const logoBase64 = readFileSync(join(process.cwd(), 'src', 'lib', logoFile)).toString('base64');
  doc.addImage('data:image/png;base64,' + logoBase64, 'PNG', 74, 6, 62, 30.5);
  doc.setFontSize(15);
  doc.text('Salary slip', 14, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Pay period: ' + month, 14, 61);
  doc.text('Generated: ' + printedAt + ' IST', 14, 67);
  autoTable(doc, {
    startY: 76,
    head: [['Employee details', '']],
    body: [
      ['Employee', row.name],
      ['Employee ID', row.employeeId],
      ['Site', row.siteName || 'Unassigned'],
      ['Present / Half / Absent', row.present + ' / ' + row.half + ' / ' + row.absent],
      ['Total OT hours', row.totalOtHours.toFixed(2)],
    ],
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 3 },
    headStyles: { fillColor: [49, 87, 213] },
    columnStyles: { 0: { cellWidth: 75, fontStyle: 'bold' } },
  });
  autoTable(doc, {
    startY: (doc as any).lastAutoTable.finalY + 8,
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
  return Buffer.from(doc.output('arraybuffer'));
}
