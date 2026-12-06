import { describe, expect, it } from 'vitest';
import {
  calculateSalaryBreakdown,
  calculateWorkingLeaveDays,
  getAvailableBalance,
  getTotalAvailablePaidLeave,
} from './leaveCalculations';
import type { LeaveBalance } from '@/types/hrms';

describe('calculateWorkingLeaveDays', () => {
  it('excludes configured weekends (Sat/Sun)', () => {
    // 2026-12-07 (Mon) to 2026-12-13 (Sun) => 5 working days
    const days = calculateWorkingLeaveDays({
      startDate: '2026-12-07',
      endDate: '2026-12-13',
      weekendDays: [0, 6],
      holidays: [],
    });
    expect(days).toBe(5);
  });

  it('excludes public holidays falling on weekdays', () => {
    const days = calculateWorkingLeaveDays({
      startDate: '2026-12-21',
      endDate: '2026-12-25',
      weekendDays: [0, 6],
      holidays: [{ date: '2026-12-25', name: 'Christmas Day' }],
    });
    expect(days).toBe(4);
  });

  it('returns 0.5 for valid single-day half-day leave', () => {
    const days = calculateWorkingLeaveDays({
      startDate: '2026-12-08',
      endDate: '2026-12-08',
      isHalfDay: true,
      weekendDays: [0, 6],
      holidays: [],
    });
    expect(days).toBe(0.5);
  });

  it('returns 0 when start date is after end date', () => {
    const days = calculateWorkingLeaveDays({
      startDate: '2026-12-10',
      endDate: '2026-12-08',
    });
    expect(days).toBe(0);
  });

  it('returns 0 when range falls exclusively on a weekend or holiday', () => {
    const days = calculateWorkingLeaveDays({
      startDate: '2026-12-12', // Saturday
      endDate: '2026-12-13',   // Sunday
      weekendDays: [0, 6],
    });
    expect(days).toBe(0);
  });
});

describe('leave balance helpers', () => {
  const sampleBalance: LeaveBalance = {
    id: 'bal-1',
    employee_id: 'emp-1',
    year: 2026,
    casual_total: 12,
    casual_used: 3,
    sick_total: 12,
    sick_used: 2.5,
    earned_total: 15,
    earned_used: 5,
    unpaid_used: 1,
    updated_at: '2026-12-01T00:00:00Z',
  };

  it('calculates remaining balances accurately per leave type', () => {
    expect(getAvailableBalance(sampleBalance, 'casual')).toBe(9);
    expect(getAvailableBalance(sampleBalance, 'sick')).toBe(9.5);
    expect(getAvailableBalance(sampleBalance, 'earned')).toBe(10);
    expect(getAvailableBalance(sampleBalance, 'unpaid')).toBe(Number.POSITIVE_INFINITY);
    expect(getTotalAvailablePaidLeave(sampleBalance)).toBe(28.5);
  });
});

describe('calculateSalaryBreakdown', () => {
  it('computes Gross, LOP, and Net Salary accurately', () => {
    const res = calculateSalaryBreakdown({
      basicSalary: 4000,
      hra: 1200,
      allowances: 300,
      deductions: 500,
      workingDays: 22,
      unpaidLeaveDays: 2,
    });
    // Gross = 5500; LOP = (5500/22)*2 = 500; Net = 5500 - 500 - 500 = 4500
    expect(res.grossSalary).toBe(5500);
    expect(res.lopAmount).toBe(500);
    expect(res.netSalary).toBe(4500);
  });

  it('clamps Net Salary at 0 if deductions exceed gross', () => {
    const res = calculateSalaryBreakdown({
      basicSalary: 1000,
      hra: 0,
      allowances: 0,
      deductions: 1500,
      workingDays: 20,
      unpaidLeaveDays: 0,
    });
    expect(res.netSalary).toBe(0);
  });
});
