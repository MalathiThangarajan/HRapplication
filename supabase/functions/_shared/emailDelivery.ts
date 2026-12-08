// Logged, de-duplicated email delivery on top of the existing Resend helper.
//
// Guarantees
//   * One email_logs row per dedupe_key (UNIQUE in the database).
//   * A row is claimed with a conditional UPDATE before sending, so two
//     concurrent requests cannot both send it.
//   * The row id is used as the Resend Idempotency-Key, so even a crash
//     between "provider accepted" and "row updated" cannot cause a second email
//     within the provider's 24h window.
//   * 'accepted' is recorded when the provider API accepts the message. Only a
//     verified webhook can move a row to 'delivered'.

import { sendResendEmail } from './resend.ts';
import type { BuiltEmail } from './emailTemplates.ts';
import {
  isAlreadySent,
  isRecipientBlocked,
  shouldApplyStatus,
  statusFromProviderEvent,
  type EmailLogStatus,
} from './emailStatus.ts';

// Structural type so this module needs no URL imports (and stays testable).
// deno-lint-ignore no-explicit-any
export type AdminClient = { from: (table: string) => any };

export const MAX_ATTEMPTS = 3;
const STALE_SENDING_MS = 5 * 60 * 1000;

export type DeliveryOutcome =
  | 'accepted' // provider API accepted it (NOT proof of delivery)
  | 'duplicate' // already sent earlier; nothing done
  | 'in_progress' // another request is sending it right now
  | 'blocked' // recipient previously bounced / complained / suppressed
  | 'not_configured' // RESEND_API_KEY missing
  | 'failed';

export interface EmailLogRow {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  recipient_email: string;
  recipient_user_id: string | null;
  status: EmailLogStatus;
  attempts: number;
  provider_message_id: string | null;
  metadata: Record<string, unknown>;
  updated_at: string;
}

export interface EnsureLogInput {
  eventType: string;
  entityType: string;
  entityId: string;
  recipientEmail: string;
  recipientUserId?: string | null;
  dedupeKey: string;
  metadata?: Record<string, unknown>;
  triggeredBy?: string | null;
}

const LOG_COLUMNS =
  'id, event_type, entity_type, entity_id, recipient_email, recipient_user_id, status, attempts, provider_message_id, metadata, updated_at';

function truncate(value: string, max = 300): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/** Returns the existing log row for dedupeKey, or creates a 'pending' one. */
export async function ensureEmailLog(
  admin: AdminClient,
  input: EnsureLogInput,
): Promise<EmailLogRow> {
  const existing = await admin
    .from('email_logs')
    .select(LOG_COLUMNS)
    .eq('dedupe_key', input.dedupeKey)
    .maybeSingle();
  if (existing.error) throw new Error(`email_logs lookup failed: ${existing.error.message}`);
  if (existing.data) return existing.data as EmailLogRow;

  const inserted = await admin
    .from('email_logs')
    .insert({
      event_type: input.eventType,
      entity_type: input.entityType,
      entity_id: input.entityId,
      recipient_email: input.recipientEmail.trim().toLowerCase(),
      recipient_user_id: input.recipientUserId ?? null,
      status: 'pending',
      dedupe_key: input.dedupeKey,
      metadata: input.metadata ?? {},
      triggered_by: input.triggeredBy ?? null,
    })
    .select(LOG_COLUMNS)
    .single();

  if (inserted.error) {
    // Lost a race with a concurrent request: the other row is the one to use.
    if (inserted.error.code === '23505') {
      const again = await admin
        .from('email_logs')
        .select(LOG_COLUMNS)
        .eq('dedupe_key', input.dedupeKey)
        .single();
      if (again.error) throw new Error(`email_logs lookup failed: ${again.error.message}`);
      return again.data as EmailLogRow;
    }
    throw new Error(`email_logs insert failed: ${inserted.error.message}`);
  }
  return inserted.data as EmailLogRow;
}

/** Sends the email for an existing log row, honouring de-duplication rules. */
export async function sendLoggedEmail(
  admin: AdminClient,
  row: EmailLogRow,
  build: () => BuiltEmail,
): Promise<DeliveryOutcome> {
  if (isAlreadySent(row.status) || row.status === 'delivered') return 'duplicate';
  if (isRecipientBlocked(row.status)) return 'blocked';
  if (row.status === 'failed' && row.attempts >= MAX_ATTEMPTS) return 'failed';
  // The provider itself reported failure for an accepted message. Re-sending with
  // the same idempotency key would just return the original id, so do not retry.
  if (row.status === 'failed' && row.provider_message_id) return 'failed';
  if (
    row.status === 'sending' &&
    Date.now() - new Date(row.updated_at).getTime() < STALE_SENDING_MS
  ) {
    return 'in_progress';
  }

  // Atomically claim the row. If another request changed it first, we get 0 rows.
  const claim = await admin
    .from('email_logs')
    .update({ status: 'sending', attempts: row.attempts + 1, last_error: null })
    .eq('id', row.id)
    .eq('status', row.status)
    .eq('attempts', row.attempts)
    .select('id');
  if (claim.error) throw new Error(`email_logs claim failed: ${claim.error.message}`);
  if (!claim.data || claim.data.length === 0) return 'in_progress';

  let built: BuiltEmail;
  try {
    built = build();
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Template error';
    await admin
      .from('email_logs')
      .update({ status: 'failed', last_error: truncate(`Template error: ${message}`) })
      .eq('id', row.id);
    return 'failed';
  }

  const result = await sendResendEmail({
    to: row.recipient_email,
    subject: built.subject,
    html: built.html,
    text: built.text,
    idempotencyKey: row.id,
    tags: [{ name: 'event', value: row.event_type.replace(/[^A-Za-z0-9_-]/g, '_') }],
  });

  if (result.sent && result.id) {
    const upd = await admin
      .from('email_logs')
      .update({
        status: 'accepted',
        provider_message_id: result.id,
        subject: built.subject,
        accepted_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('id', row.id);
    if (upd.error) {
      // Mail is on its way. The row stays 'sending'; a later retry reuses the
      // same Idempotency-Key so it cannot send a second copy.
      console.error('email_logs update after send failed:', upd.error.message);
    } else {
      await reconcileEarlyEvents(admin, row.id, result.id);
    }
    return 'accepted';
  }

  if (result.skipped) {
    await admin
      .from('email_logs')
      .update({
        status: 'failed',
        attempts: row.attempts, // misconfiguration does not use up retries
        last_error: truncate(result.reason ?? 'Email provider is not configured'),
      })
      .eq('id', row.id);
    return 'not_configured';
  }

  await admin
    .from('email_logs')
    .update({ status: 'failed', last_error: truncate(result.reason ?? 'Send failed') })
    .eq('id', row.id);
  return 'failed';
}

/**
 * A provider webhook can arrive before we stored the message id. Those events
 * were saved without a log id; attach them now and apply the strongest status.
 */
async function reconcileEarlyEvents(
  admin: AdminClient,
  logId: string,
  providerMessageId: string,
): Promise<void> {
  const events = await admin
    .from('email_delivery_events')
    .select('id, event_type, occurred_at')
    .eq('provider_message_id', providerMessageId)
    .order('occurred_at', { ascending: true });
  if (events.error || !events.data || events.data.length === 0) return;

  await admin
    .from('email_delivery_events')
    .update({ email_log_id: logId })
    .eq('provider_message_id', providerMessageId)
    .is('email_log_id', null);

  for (const ev of events.data as { event_type: string; occurred_at: string }[]) {
    await applyStatusToLog(admin, logId, ev.event_type, ev.occurred_at, null);
  }
}

async function applyStatusToLog(
  admin: AdminClient,
  logId: string,
  providerEventType: string,
  occurredAt: string,
  detailMessage: string | null,
): Promise<void> {
  const next = statusFromProviderEvent(providerEventType);
  if (!next) return;

  const cur = await admin.from('email_logs').select('status').eq('id', logId).maybeSingle();
  if (cur.error || !cur.data) return;
  if (!shouldApplyStatus(cur.data.status as EmailLogStatus, next)) return;

  const patch: Record<string, unknown> = { status: next };
  if (next === 'delivered') patch.delivered_at = occurredAt;
  if (['bounced', 'complained', 'failed', 'suppressed'].includes(next)) {
    patch.last_error = truncate(detailMessage || `Provider reported: ${next}`);
  }
  await admin.from('email_logs').update(patch).eq('id', logId);
}

export interface ProviderEventInput {
  providerEventId: string;
  providerMessageId: string;
  eventType: string;
  occurredAt: string;
  details: Record<string, unknown>;
}

/** Stores a verified provider webhook event (idempotent) and updates the matching log. */
export async function recordProviderEvent(
  admin: AdminClient,
  ev: ProviderEventInput,
): Promise<{ stored: boolean; matched: boolean }> {
  const log = await admin
    .from('email_logs')
    .select('id')
    .eq('provider_message_id', ev.providerMessageId)
    .maybeSingle();
  const logId: string | null = log.data?.id ?? null;

  const ins = await admin.from('email_delivery_events').insert({
    email_log_id: logId,
    provider_message_id: ev.providerMessageId,
    provider_event_id: ev.providerEventId,
    event_type: ev.eventType,
    occurred_at: ev.occurredAt,
    details: ev.details,
  });
  if (ins.error) {
    if (ins.error.code === '23505') return { stored: false, matched: Boolean(logId) }; // retry of a known event
    throw new Error(`email_delivery_events insert failed: ${ins.error.message}`);
  }

  if (logId) {
    const bounce = ev.details?.bounce as { message?: string } | undefined;
    await applyStatusToLog(
      admin,
      logId,
      ev.eventType,
      ev.occurredAt,
      typeof bounce?.message === 'string' ? bounce.message : null,
    );
  }
  return { stored: true, matched: Boolean(logId) };
}
