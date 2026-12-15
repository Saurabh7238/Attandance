import nodemailer from 'nodemailer';

const sender = 'saurabh13623@gmail.com';

export async function emailPaymentPayslip(input: {
  to: string;
  employeeName: string;
  employeeId: string;
  month: string;
  amountPaise: number;
  paymentDate: Date;
  method?: string;
  pdf: Buffer;
}) {
  const appPassword = process.env.PAYSLIP_GMAIL_APP_PASSWORD;
  if (!appPassword) return { sent: false as const, reason: 'not_configured' as const };

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: sender, pass: appPassword },
  });
  await transporter.sendMail({
    from: 'Green Flow Engineers <' + sender + '>',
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
