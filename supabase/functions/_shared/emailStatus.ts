// Pure delivery-status rules shared by the sender and the webhook receiver.

export type EmailLogStatus =
  | 'pending'
  | 'sending'
  | 'accepted'
  | 'delivery_delayed'
  | 'delivered'
  | 'bounced'
  | 'complained'
  | 'suppressed'
  | 'failed';

// Higher rank wins. Out-of-order webhooks can therefore never downgrade a
// row (for example "email.sent" arriving after "email.delivered").
const RANK: Record<EmailLogStatus, number> = {
  pending: 0,
  sending: 1,
  accepted: 2,
  delivery_delayed: 3,
  delivered: 4,
  failed: 5,
  suppressed: 5,
  bounced: 5,
  complained: 6,
};

/** Maps a Resend webhook event type to a log status. Engagement events return null. */
export function statusFromProviderEvent(eventType: string): EmailLogStatus | null {
  switch (eventType) {
    case 'email.sent':
      return 'accepted';
    case 'email.delivered':
      return 'delivered';
    case 'email.delivery_delayed':
      return 'delivery_delayed';
    case 'email.bounced':
      return 'bounced';
    case 'email.complained':
      return 'complained';
    case 'email.failed':
      return 'failed';
    case 'email.suppressed':
      return 'suppressed';
    default:
      // email.opened, email.clicked, email.scheduled, email.received ...
      return null;
  }
}

export function shouldApplyStatus(current: EmailLogStatus, next: EmailLogStatus): boolean {
  return RANK[next] > RANK[current];
}

/** Statuses meaning the provider already took responsibility; never send again. */
export function isAlreadySent(status: EmailLogStatus): boolean {
  return status === 'accepted' || status === 'delivered' || status === 'delivery_delayed';
}

/** Statuses meaning the address is bad or the recipient objected; never auto-retry. */
export function isRecipientBlocked(status: EmailLogStatus): boolean {
  return status === 'bounced' || status === 'complained' || status === 'suppressed';
}
