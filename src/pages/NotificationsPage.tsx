import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { notificationService } from '@/services/notificationService';
import type { NotificationItem } from '@/types/hrms';
import { formatDateTime } from '@/utils/formatters';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function NotificationsPage() {
  const navigate = useNavigate();
  const { user, companySettings } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const list = await notificationService.listMyNotifications(user.id, 100);
      setItems(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    if (!user || !supabase) return;
    const channel = supabase
      .channel(`notif-center-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_user_id=eq.${user.id}`,
        },
        () => loadNotifications()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [user, loadNotifications]);

  const handleMarkRead = async (n: NotificationItem) => {
    if (!n.is_read) {
      await notificationService.markAsRead(n.id).catch(() => undefined);
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
    }
  };

  const handleMarkAll = async () => {
    if (!user) return;
    await notificationService.markAllAsRead(user.id).catch(() => undefined);
    setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
    toast.success('All notifications marked as read');
  };

  const visible = filter === 'unread' ? items.filter((i) => !i.is_read) : items;
  const unreadCount = items.filter((i) => !i.is_read).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Notification Center
          </h1>
          <p className="text-sm text-slate-500">
            Real-time alerts for leave workflows, payroll publications, and login security.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={filter === 'all' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setFilter('all')}
          >
            All ({items.length})
          </Button>
          <Button
            variant={filter === 'unread' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setFilter('unread')}
          >
            Unread ({unreadCount})
          </Button>
          {unreadCount > 0 && (
            <Button variant="outline" size="sm" onClick={handleMarkAll}>
              <CheckCheck className="h-4 w-4" />
              Mark All Read
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Activity Feed</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading notifications...</div>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={Bell}
              title="No Notifications"
              description={
                filter === 'unread'
                  ? 'You have no unread notifications.'
                  : 'Notifications will appear here in real time.'
              }
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {visible.map((item) => (
                <div
                  key={item.id}
                  className={`flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between px-3 rounded-lg ${
                    !item.is_read ? 'bg-blue-50/40' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                      <Badge variant={item.is_read ? 'secondary' : 'navy'}>
                        {item.type.replace('_', ' ')}
                      </Badge>
                      {!item.is_read && (
                        <span className="h-2 w-2 rounded-full bg-blue-700" title="Unread" />
                      )}
                    </div>
                    <p className="text-sm text-slate-600">{item.message}</p>
                    <p className="text-xs text-slate-400">
                      {formatDateTime(item.created_at, companySettings?.timezone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {!item.is_read && (
                      <Button variant="ghost" size="sm" onClick={() => handleMarkRead(item)}>
                        Mark Read
                      </Button>
                    )}
                    {item.link_path && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          handleMarkRead(item);
                          navigate(item.link_path!);
                        }}
                      >
                        Open
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
