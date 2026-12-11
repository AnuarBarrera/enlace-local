import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { centsToMXN, PAYMENT_KIND_LABELS, PAYMENT_STATUS_LABELS } from '../lib/format';
import type { PaymentRequest, PaymentStatus } from '../lib/types';

interface Props {
  payments: PaymentRequest[];
  names: Record<string, string>;
  isBuyer: boolean;
  isParticipant: boolean;
  busy: boolean;
  onCreateCharge: (paymentRequestId: string, method: 'qr' | 'push', phone?: string) => void;
  onMockPay: (paymentRequestId: string) => void;
  onReconcile: () => void;
}

const STATUS_TONE: Record<PaymentStatus, string> = {
  pending_creation: 'neutral',
  awaiting_payment: 'warn',
  paid: 'ok',
  expired: 'error',
  failed: 'error',
  reconciliation_required: 'error',
};

function QrImage({ text }: { text: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(text, { width: 220, margin: 1 })
      .then((url) => {
        if (!cancelled) setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [text]);
  if (!src) return <p className="muted small">Generando QR…</p>;
  return (
    <img className="qr" src={src} alt="QR de pago CoDi" width={220} height={220} />
  );
}

function ChargeChooser({ busy, onCreate }: { busy: boolean; onCreate: (method: 'qr' | 'push', phone?: string) => void }) {
  const [method, setMethod] = useState<'qr' | 'push'>('qr');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  function submit() {
    if (method === 'push' && !/^[0-9]{10}$/.test(phone)) {
      setErr('Ingresa un celular de 10 dígitos.');
      return;
    }
    setErr(null);
    onCreate(method, method === 'push' ? phone : undefined);
  }
  return (
    <div className="stack">
      <select aria-label="Método de cobro" value={method} onChange={(e) => setMethod(e.target.value as 'qr' | 'push')}>
        <option value="qr">Código QR</option>
        <option value="push">Notificación push (CoDi)</option>
      </select>
      {method === 'push' && (
        <input
          type="tel"
          inputMode="numeric"
          placeholder="Celular (10 dígitos)"
          aria-label="Celular"
          value={phone}
          maxLength={10}
          onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
        />
      )}
      {err && <div className="small muted">{err}</div>}
      <button type="button" disabled={busy} onClick={submit}>
        {method === 'qr' ? 'Generar QR' : 'Enviar solicitud push'}
      </button>
    </div>
  );
}

export default function PaymentsPanel({
  payments,
  names,
  isBuyer,
  isParticipant,
  busy,
  onCreateCharge,
  onMockPay,
  onReconcile,
}: Props) {
  const total = payments.length;
  const paidCount = payments.filter((p) => p.status === 'paid').length;
  const partial = total === 2 && paidCount === 1;
  const needsReview = payments.some((p) => p.status === 'reconciliation_required');
  const liveWaiting = payments.some((p) => p.environment === 'live' && p.status === 'awaiting_payment');
  useEffect(() => {
    if (!liveWaiting || !isParticipant) return;
    const t = window.setInterval(onReconcile, 5000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveWaiting, isParticipant]);

  if (payments.length === 0) return null;

  return (
    <section className="card payments-panel" aria-label="Panel de pagos">
      <div className="row-between">
        <h2>Pagos</h2>
        <span className="small muted">Pagos conciliados {paidCount} de {total}</span>
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-label="Pagos conciliados"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={paidCount}
      >
        <span style={{ width: `${total ? (paidCount / total) * 100 : 0}%` }} />
      </div>

      {partial && total > 1 && <div className="alert warn">Pago parcial: 1 de 2 obligaciones pagadas. La entrega no se libera.</div>}
      {needsReview && <div className="alert error">Pago requiere revisión manual.</div>}

      <div className="payment-grid">
        {payments.map((p) => {
          const beneficiary = names[p.beneficiary_id] ?? (p.kind === 'goods' ? 'proveedor' : 'transportista');
          return (
            <article key={p.id} className={`payment-card${p.status === 'paid' ? ' is-paid' : ''}`}>
              <div className="row-between">
                <strong className="payment-title">
                  {total === 1 ? 'Pedido + flete' : p.kind === 'goods' ? 'Mercancía' : 'Flete'} → {beneficiary}
                </strong>
              </div>
              <span className={`badge tone-${STATUS_TONE[p.status]}`}>
                {PAYMENT_STATUS_LABELS[p.status]}
                {p.status === 'paid' ? ' ✓' : ''}
              </span>
              <div className="payment-amount">{centsToMXN(p.amount_cents)} MXN</div>
              <div className="small muted">{total === 1 ? 'Un solo pago directo al proveedor, que liquida el flete' : PAYMENT_KIND_LABELS[p.kind]}</div>
              {p.environment === 'live' ? (
                <span className="badge tone-warn">CoDi REAL · dinero real</span>
              ) : (
                <div className="stamp">SIMULADO — no es CoDi</div>
              )}
              {p.status === 'awaiting_payment' && p.method === 'push' && (
                <div className="alert warn">Revisa tu app bancaria: llegó la solicitud de cobro</div>
              )}
              {p.status === 'awaiting_payment' && p.method !== 'push' && p.qr_string && <QrImage text={p.qr_string} />}
              {isBuyer && ['pending_creation', 'failed', 'expired'].includes(p.status) && (
                <ChargeChooser busy={busy} onCreate={(m, ph) => onCreateCharge(p.id, m, ph)} />
              )}
              {p.failure_reason && <div className="small muted">Motivo: {p.failure_reason}</div>}
              {isBuyer && p.environment !== 'live' && p.provider === 'mock' && p.status === 'awaiting_payment' && (
                <button type="button" disabled={busy} onClick={() => onMockPay(p.id)}>
                  Simular pago
                </button>
              )}
            </article>
          );
        })}
      </div>

      <p className="payments-note">Cada cobro va directo a la cuenta de su dueño. La plataforma nunca toca el dinero.</p>

      <div className="row-actions">
        {isParticipant && (
          <button type="button" className="secondary" disabled={busy} onClick={onReconcile}>
            Verificar pagos
          </button>
        )}
      </div>
    </section>
  );
}
