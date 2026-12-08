import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { emailService, type EmailLogItem, type EmailLogStatus } from '@/services/emailService';
import { formatDateTime } from '@/utils/formatters';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/common/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';

const STATUS_LABEL: Record<EmailLogStatus, string> = {
  pending: 'Queued',
  sending: 'Sending',
  accepted: 'Accepted by provider',
  delivered: 'Delivered',
  delivery_delayed: 'Delayed',
  bounced: 'Bounced',
  complained: 'Marked as spam',
  suppressed: 'Suppressed',
  failed: 'Failed',
};

function statusVariant(status: EmailLogStatus) {
  switch (status) {
    case 'delivered':
      return 'success' as const;
    case 'accepted':
    case 'sending':
    case 'pending':
      return 'navy' as const;
    case 'delivery_delayed':
      return 'warning' as const;
    default:
      return 'destructive' as const;
  }
}

function eventLabel(eventType: string): string {
  return eventType.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function HrEmailLogsPage() {
  const [logs, setLogs] = useState<EmailLogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLogs(await emailService.listRecentLogs(100));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load email log');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Email Log</h1>
          <p className="text-sm text-slate-500">
            &ldquo;Accepted by provider&rdquo; means the email service took the message. It is marked
            &ldquo;Delivered&rdquo; only after the provider confirms delivery to the recipient&apos;s mail server.
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent emails (latest 100)</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : logs.length === 0 ? (
            <EmptyState
              icon={Mail}
              title="No emails yet"
              description="Emails sent by NexusHR will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                    <th className="px-3 py-2">When</th>
                    <th className="px-3 py-2">Event</th>
                    <th className="px-3 py-2">Recipient</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100 align-top">
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">
                        {formatDateTime(log.created_at)}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{eventLabel(log.event_type)}</td>
                      <td className="px-3 py-2 text-slate-700">{log.recipient_email}</td>
                      <td className="px-3 py-2">
                        <Badge variant={statusVariant(log.status)}>{STATUS_LABEL[log.status]}</Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">
                        {log.last_error ??
                          (log.delivered_at
                            ? `Delivered ${formatDateTime(log.delivered_at)}`
                            : log.attempts > 1
                              ? `${log.attempts} attempts`
                              : '')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
