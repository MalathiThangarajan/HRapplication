import { getSupabase } from '@/lib/supabase';
import type { NotificationItem } from '@/types/hrms';

export const notificationService = {
  async listMyNotifications(userId: string, limit = 50): Promise<NotificationItem[]> {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('recipient_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    return (data ?? []) as NotificationItem[];
  },

  async markAsRead(notificationId: string): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId);
    if (error) throw error;
  },

  async markAllAsRead(userId: string): Promise<void> {
    const supabase = getSupabase();
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_user_id', userId)
      .eq('is_read', false);
    if (error) throw error;
  },
};
