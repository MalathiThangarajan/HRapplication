import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  CalendarCheck2,
  CalendarPlus,
  CheckCheck,
  Clock,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Settings,
  ShieldCheck,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notificationService';
import type { NotificationItem } from '@/types/hrms';
import { cn } from '@/lib/utils';
import { formatDateTime, getInitials } from '@/utils/formatters';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const employeeNav: NavItem[] = [
  { label: 'Dashboard', to: '/employee/dashboard', icon: LayoutDashboard },
  { label: 'My Attendance', to: '/employee/attendance', icon: Clock },
  { label: 'Apply for Leave', to: '/employee/apply-leave', icon: CalendarPlus },
  { label: 'My Leaves', to: '/employee/leaves', icon: CalendarCheck2 },
  { label: 'My Payslips', to: '/employee/payslips', icon: CreditCard },
  { label: 'My Profile & 2FA', to: '/employee/profile', icon: UserCircle },
  { label: 'Notifications', to: '/notifications', icon: Bell },
];

const hrNav: NavItem[] = [
  { label: 'HR Dashboard', to: '/hr/dashboard', icon: LayoutDashboard },
  { label: 'Leave Approvals', to: '/hr/leaves', icon: CalendarCheck2 },
  { label: 'Employee Directory', to: '/hr/employees', icon: Users },
  { label: 'Attendance', to: '/hr/attendance', icon: Clock },
  { label: 'Payroll & Payslips', to: '/hr/payroll', icon: FileSpreadsheet },
  { label: 'Policies & Settings', to: '/hr/settings', icon: Settings },
  { label: 'Email Log', to: '/hr/email-log', icon: Mail },
  { label: 'Notifications', to: '/notifications', icon: Bell },
];

export function AppShell() {
  const navigate = useNavigate();
  const { user, role, profile, employee, companySettings, mfaStatus, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const isHr = role === 'hr_admin';
  const navItems = isHr ? hrNav : employeeNav;
  const displayName = employee?.full_name || profile?.full_name || user?.email || 'User';
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    if (!user || !supabase) return;

    notificationService
      .listMyNotifications(user.id, 15)
      .then(setNotifications)
      .catch(() => undefined);

    const channel = supabase
      .channel(`notifications:${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_user_id=eq.${user.id}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as NotificationItem;
            setNotifications((prev) => [incoming, ...prev].slice(0, 15));
            toast.info(incoming.title, { description: incoming.message });
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as NotificationItem;
            setNotifications((prev) => prev.map((n) => (n.id === updated.id ? updated : n)));
          }
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [user]);

  const handleMarkAsRead = async (item: NotificationItem) => {
    if (!item.is_read) {
      await notificationService.markAsRead(item.id).catch(() => undefined);
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n))
      );
    }
    setNotifOpen(false);
    if (item.link_path) {
      navigate(item.link_path);
    }
  };

  const handleMarkAllRead = async () => {
    if (!user) return;
    await notificationService.markAllAsRead(user.id).catch(() => undefined);
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await signOut();
      navigate('/login', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to log out');
    } finally {
      setLoggingOut(false);
      setLogoutConfirmOpen(false);
    }
  };

  const SidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-200">
      <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5">
        <Link
          to={isHr ? '/hr/dashboard' : '/employee/dashboard'}
          className="flex items-center gap-2.5"
          onClick={() => setSidebarOpen(false)}
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 font-bold text-white shadow-sm">
            {companySettings?.company_name?.[0] || 'N'}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">
              {companySettings?.company_name || 'NexusHR'}
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              {isHr ? 'HR Admin Portal' : 'Employee Portal'}
            </p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-md p-1 text-slate-400 hover:text-white lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {isHr ? 'Administration' : 'Workspace'}
        </p>
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
              {item.to === '/notifications' && unreadCount > 0 && (
                <span className="ml-auto rounded-full bg-blue-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </NavLink>
          );
        })}

        {isHr && (
          <div className="pt-4 mt-4 border-t border-slate-800">
            <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Personal
            </p>
            <NavLink
              to="/hr/profile"
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                )
              }
            >
              <UserCircle className="h-4 w-4 shrink-0" />
              <span>My Account &amp; 2FA</span>
            </NavLink>
          </div>
        )}
      </nav>

      <div className="border-t border-slate-800 p-4">
        <div className="flex items-center gap-3 rounded-xl bg-slate-800/70 p-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-900 text-xs font-bold text-white">
            {getInitials(displayName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">{displayName}</p>
            <p className="truncate text-[11px] text-slate-400">
              {employee?.employee_code || (isHr ? 'HR Administrator' : 'Employee')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 lg:block no-print">{SidebarContent}</aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[80vw]">{SidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navbar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2">
              <Briefcase className="h-4 w-4 text-blue-900" />
              <span className="text-sm font-semibold text-slate-800">
                {isHr ? 'HR Administration' : 'Employee Self-Service'}
              </span>
              {mfaStatus.hasVerifiedTotp && (
                <Badge variant="success" className="gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  2FA Active
                </Badge>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Notifications Bell */}
            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                className="relative"
              >
                <Bell className="h-5 w-5 text-slate-600" />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </Button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-xl">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <span className="text-sm font-semibold text-slate-900">Notifications</span>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={handleMarkAllRead}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline cursor-pointer"
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-slate-500">
                          You are all caught up. No notifications yet.
                        </div>
                      ) : (
                        notifications.slice(0, 6).map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleMarkAsRead(item)}
                            className={cn(
                              'w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 cursor-pointer',
                              !item.is_read && 'bg-blue-50/40'
                            )}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                              {!item.is_read && (
                                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-blue-700" />
                              )}
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                              {item.message}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-400">
                              {formatDateTime(item.created_at, companySettings?.timezone)}
                            </p>
                          </button>
                        ))
                      )}
                    </div>
                    <div className="border-t border-slate-100 p-2 text-center">
                      <Link
                        to="/notifications"
                        onClick={() => setNotifOpen(false)}
                        className="block rounded-lg py-1.5 text-xs font-semibold text-blue-900 hover:bg-slate-50"
                      >
                        View Notification Center
                      </Link>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Profile Link */}
            <Link
              to={isHr ? '/hr/profile' : '/employee/profile'}
              className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[10px] font-bold text-white">
                {getInitials(displayName)}
              </span>
              <span className="max-w-[130px] truncate">{displayName}</span>
            </Link>

            {/* Logout */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setLogoutConfirmOpen(true)}
              className="gap-1.5"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title="Sign out of NexusHR?"
        description="Your active session will end securely. You will need to re-authenticate (including 2FA if enabled) on your next login."
        confirmLabel="Sign Out"
        variant="destructive"
        loading={loggingOut}
        onConfirm={handleLogout}
      />
    </div>
  );
}
