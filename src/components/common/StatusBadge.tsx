import { Badge } from '@/components/ui/badge';
import type { AttendanceStatus, EmploymentStatus, LeaveStatus, LeaveType } from '@/types/hrms';

export function LeaveStatusBadge({ status }: { status: LeaveStatus }) {
  switch (status) {
    case 'APPROVED':
      return <Badge variant="success">Approved</Badge>;
    case 'REJECTED':
      return <Badge variant="destructive">Rejected</Badge>;
    default:
      return <Badge variant="warning">Pending</Badge>;
  }
}

export function LeaveTypeBadge({ type }: { type: LeaveType }) {
  const labels: Record<LeaveType, string> = {
    casual: 'Casual Leave',
    sick: 'Sick Leave',
    earned: 'Earned Leave',
    unpaid: 'Unpaid Leave',
  };
  return <Badge variant={type === 'unpaid' ? 'secondary' : 'navy'}>{labels[type] ?? type}</Badge>;
}

export function AttendanceStatusBadge({ status }: { status: AttendanceStatus }) {
  switch (status) {
    case 'present':
      return <Badge variant="success">Present</Badge>;
    case 'half_day':
      return <Badge variant="warning">Half Day</Badge>;
    case 'absent':
      return <Badge variant="destructive">Absent</Badge>;
    default:
      return <Badge variant="secondary">Incomplete</Badge>;
  }
}

export function EmploymentStatusBadge({ status }: { status: EmploymentStatus }) {
  switch (status) {
    case 'active':
      return <Badge variant="success">Active</Badge>;
    case 'probation':
      return <Badge variant="navy">Probation</Badge>;
    case 'on_leave':
      return <Badge variant="warning">On Leave</Badge>;
    case 'terminated':
      return <Badge variant="destructive">Terminated</Badge>;
    default:
      return <Badge variant="secondary">Inactive</Badge>;
  }
}
