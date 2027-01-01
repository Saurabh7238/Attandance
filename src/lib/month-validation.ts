import { z } from 'zod';

export function isValidMonth(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  if (Number(value.slice(0, 4)) === 0) return false;
  const date = new Date(`${value}-01T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 7) === value;
}

export const monthSchema = z.string().refine(isValidMonth, 'month must be YYYY-MM');
