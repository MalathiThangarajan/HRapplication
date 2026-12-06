import type { HolidayItem, LeaveBalance, LeaveType } from '@/types/hrms';

/**
 * Computes working days between startDate and endDate (YYYY-MM-DD),
 * excluding configured weekend days (0=Sunday..6=Saturday) and company holidays.
 */
export function calculateWorkingLeaveDays(params: {
  startDate: string;
  endDate: string;
  isHalfDay?: boolean;
  weekendDays?: number[];
  holidays?: HolidayItem[];
}): number {
  const { startDate, endDate, isHalfDay = false, weekendDays = [0, 6], holidays = [] } = params;
  if (!startDate || !endDate) return 0;

  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return 0;
  }

  if (isHalfDay && startDate !== endDate) {
    return 0;
  }

  const holidaySet = new Set(holidays.map((h) => h.date));
  const weekendSet = new Set(weekendDays);

  let workingDays = 0;
  const cursor = new Date(start);
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    if (!weekendSet.has(dow) && !holidaySet.has(iso)) {
      workingDays += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  if (isHalfDay) {
    return workingDays >= 1 ? 0.5 : 0;
  }

  return workingDays;
}

export function getAvailableBalance(balance: LeaveBalance | null, leaveType: LeaveType): number {
  if (leaveType === 'unpaid') return Number.POSITIVE_INFINITY;
  if (!balance) return 0;
  switch (leaveType) {
    case 'casual':
      return Math.max(0, Number(balance.casual_total) - Number(balance.casual_used));
    case 'sick':
      return Math.max(0, Number(balance.sick_total) - Number(balance.sick_used));
    case 'earned':
      return Math.max(0, Number(balance.earned_total) - Number(balance.earned_used));
    default:
      return 0;
  }
}

export function getTotalAvailablePaidLeave(balance: LeaveBalance | null): number {
  if (!balance) return 0;
  return (
    getAvailableBalance(balance, 'casual') +
    getAvailableBalance(balance, 'sick') +
    getAvailableBalance(balance, 'earned')
  );
}

export interface SalaryCalculationInput {
  basicSalary: number;
  hra: number;
  allowances: number;
  deductions: number;
  workingDays: number;
  unpaidLeaveDays: number;
}

export interface SalaryCalculationResult {
  grossSalary: number;
  lopAmount: number;
  netSalary: number;
}

export function calculateSalaryBreakdown(input: SalaryCalculationInput): SalaryCalculationResult {
  const basic = Math.max(0, Number(input.basicSalary) || 0);
  const hra = Math.max(0, Number(input.hra) || 0);
  const allowances = Math.max(0, Number(input.allowances) || 0);
  const deductions = Math.max(0, Number(input.deductions) || 0);
  const workingDays = Math.max(1, Number(input.workingDays) || 22);
  const unpaidDays = Math.max(0, Number(input.unpaidLeaveDays) || 0);

  const grossSalary = Math.round((basic + hra + allowances) * 100) / 100;
  const lopAmount = Math.round(((grossSalary / workingDays) * unpaidDays) * 100) / 100;
  const netSalary = Math.max(0, Math.round((grossSalary - deductions - lopAmount) * 100) / 100);

  return { grossSalary, lopAmount, netSalary };
}
