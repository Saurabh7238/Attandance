import nodemailer from 'nodemailer';
import type { CompanyId } from '@/lib/companies';

const senders: Record<CompanyId, { email: string; displayName: string; passwordEnv: string }> = {
  'green-flow-engineers': { email: 'greenflowengineers@gmail.com', displayName: 'Green Flow Engineers', passwordEnv: 'GREEN_FLOW_GMAIL_APP_PASSWORD' },
  'shree-engineering': { email: 'saurabh13623@gmail.com', displayName: 'Shree Engineering', passwordEnv: 'PAYSLIP_GMAIL_APP_PASSWORD' },
};

export async function emailPaymentPayslip(input: {
  companyId: CompanyId;
  to: string;
  employeeName: string;
  employeeId: string;
  month: string;
  amountPaise: number;
  paymentDate: Date;
  method?: string;
  pdf: Buffer;
}) {
  const sender = senders[input.companyId];
  const appPassword = process.env[sender.passwordEnv];
  if (!appPassword) return { sent: false as const, reason: 'not_configured' as const };

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: sender.email, pass: appPassword },
  });
  await transporter.sendMail({
    from: sender.displayName + ' <' + sender.email + '>',
    to: input.to,
    subject: 'Salary payment receipt and payslip - ' + input.month,
    text: [
      'Dear ' + input.employeeName + ',',
      '',
      'Your salary payment of INR ' + (input.amountPaise / 100).toFixed(2) + ' was recorded on ' + input.paymentDate.toLocaleDateString('en-IN') + (input.method ? ' by ' + input.method : '') + '.',
      'Your payslip for ' + input.month + ' is attached.',
      '',
      'Green Flow Engineers',
    ].join('\n'),
    attachments: [{
      filename: 'salary-slip-' + input.employeeId + '-' + input.month + '.pdf',
      content: input.pdf,
      contentType: 'application/pdf',
    }],
  });
  return { sent: true as const };
}
