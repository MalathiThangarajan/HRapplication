import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PayslipRecord } from '@/types/hrms';
import { formatCurrency, formatDate, getMonthLabel } from '@/utils/formatters';

export function downloadPayslipPdf(payslip: PayslipRecord): void {
  const snap = payslip.snapshot_data;
  const currency = snap.currency_symbol || '$';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header Banner (Navy)
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 88, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(snap.company_name || 'NexusHR Technologies', 40, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(203, 213, 225);
  doc.text('CONFIDENTIAL SALARY PAYSLIP', 40, 62);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(getMonthLabel(snap.pay_month, snap.pay_year).toUpperCase(), pageWidth - 40, 42, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(`Payslip #: ${payslip.payslip_number}`, pageWidth - 40, 62, { align: 'right' });

  // Employee Details Box
  doc.setTextColor(15, 23, 42);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(40, 110, pageWidth - 80, 92, 6, 6, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(40, 110, pageWidth - 80, 92, 6, 6, 'S');

  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('EMPLOYEE NAME', 56, 130);
  doc.text('EMPLOYEE ID', 240, 130);
  doc.text('DEPARTMENT', 390, 130);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(snap.employee_name, 56, 145);
  doc.text(snap.employee_code, 240, 145);
  doc.text(snap.department || 'General', 390, 145);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('DESIGNATION', 56, 170);
  doc.text('WORKING DAYS / UNPAID LEAVE', 240, 170);
  doc.text('GENERATED DATE', 390, 170);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(snap.designation || 'Employee', 56, 185);
  doc.text(`${snap.working_days} days (${snap.unpaid_leave_days} LOP days)`, 240, 185);
  doc.text(formatDate(snap.generated_at), 390, 185);

  // Earnings & Deductions Table
  autoTable(doc, {
    startY: 224,
    margin: { left: 40, right: 40 },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 10,
    },
    bodyStyles: {
      fontSize: 10,
      textColor: [30, 41, 59],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    head: [['Component', 'Category', 'Amount']],
    body: [
      ['Basic Salary', 'Earnings', formatCurrency(snap.basic_salary, currency)],
      ['House Rent Allowance (HRA)', 'Earnings', formatCurrency(snap.hra, currency)],
      ['Other Allowances', 'Earnings', formatCurrency(snap.allowances, currency)],
      ['Gross Salary', 'Subtotal', formatCurrency(snap.gross_salary, currency)],
      ['Standard Deductions', 'Deduction', `- ${formatCurrency(snap.deductions, currency)}`],
      [
        `Loss of Pay (${snap.unpaid_leave_days} unpaid day(s))`,
        'Deduction',
        `- ${formatCurrency(snap.lop_amount, currency)}`,
      ],
    ],
    columnStyles: {
      2: { halign: 'right', fontStyle: 'bold' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 420;

  // Net Salary Summary Banner
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(40, finalY + 20, pageWidth - 80, 56, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(30, 58, 138);
  doc.text('NET PAYABLE SALARY', 56, finalY + 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Gross (${formatCurrency(snap.gross_salary, currency)}) - Deductions - LOP`, 56, finalY + 60);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 23, 42);
  doc.text(formatCurrency(snap.net_salary, currency), pageWidth - 56, finalY + 53, { align: 'right' });

  // Compliance Disclaimer Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'This is a system-generated payslip from ' +
      (snap.company_name || 'NexusHR') +
      '. Configurable payroll figures do not constitute statutory tax/PF/ESI compliance advice unless configured by your organization.',
    40,
    doc.internal.pageSize.getHeight() - 42,
    { maxWidth: pageWidth - 80 }
  );

  doc.save(`${payslip.payslip_number}_${snap.employee_code}.pdf`);
}
