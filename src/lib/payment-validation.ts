export function paymentExceedsPayroll(totalPaidPaise: number, amountPaise: number, payrollTotalPaise: number) {
  return totalPaidPaise + amountPaise > payrollTotalPaise;
}
