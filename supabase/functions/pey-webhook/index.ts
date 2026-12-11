import { Webhook } from 'npm:standardwebhooks@1';
import { handlePeyWebhook } from '../_shared/payments/webhook.ts';
import { PeyProvider } from '../_shared/payments/pey.ts';
import { preflight, json, serviceClient } from '../_shared/http.ts';

// Public endpoint: authenticated only by the Standard Webhooks signature.
Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return preflight();
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const secret = Deno.env.get('PEY_WEBHOOK_SECRET');
  const apiKey = Deno.env.get('PEY_API_KEY');
  if (!secret || !apiKey) return json({ error: 'not_configured' }, 500);

  const raw = await req.text();
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k.toLowerCase()] = v));

  const supabase = serviceClient();
  const provider = new PeyProvider({ apiKey, fetch });
  const webhook = new Webhook(secret);

  try {
    const result = await handlePeyWebhook(
      {
        verify: (body, h) => {
          webhook.verify(body, h);
        },
        insertEventOnce: async (eventKey) => {
          const { error } = await supabase.from('webhook_events').insert({
            provider: 'pey',
            environment: 'live',
            event_key: eventKey,
            processed_at: new Date().toISOString(),
          });
          if (!error) return true;
          if (error.code === '23505') return false;
          throw new Error('webhook_events insert failed');
        },
        releaseEvent: async (eventKey) => {
          await supabase
            .from('webhook_events')
            .delete()
            .eq('provider', 'pey')
            .eq('environment', 'live')
            .eq('event_key', eventKey);
        },
        provider,
        recordTx: async (tx) => {
          const { error } = await supabase.rpc('record_payment_transaction', {
            p_provider: 'pey',
            p_environment: 'live',
            p_external_request_id: tx.externalRequestId,
            p_external_transaction_id: tx.externalTransactionId,
            p_bank_account_external_id: tx.bankAccountExternalId,
            p_received_cents: tx.receivedCents,
            p_received_at: tx.receivedAt,
          });
          if (error) throw new Error('record_payment_transaction failed');
        },
        activateAccount: async (bankAccountId) => {
          const { error } = await supabase
            .from('payment_accounts')
            .update({ status: 'active', verified_at: new Date().toISOString() })
            .eq('provider', 'pey')
            .eq('environment', 'live')
            .eq('external_account_id', bankAccountId);
          if (error) throw new Error('payment_accounts update failed');
        },
      },
      raw,
      headers,
    );
    console.log(`pey-webhook status=${result.status} reason=${result.reason ?? 'ok'}`);
    return json(result.reason ? { reason: result.reason } : { ok: true }, result.status);
  } catch (err) {
    console.error(`pey-webhook internal error: ${(err as Error).message}`);
    return json({ error: 'internal' }, 500);
  }
});
