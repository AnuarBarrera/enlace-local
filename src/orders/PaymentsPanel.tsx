import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { centsToMXN, PAYMENT_KIND_LABELS, PAYMENT_STATUS_LABELS } from '../lib/format';
import type { PaymentRequest } from '../lib/types';

interface Props {
  payments: PaymentRequest[];
  isBuyer: boolean;
  isParticipant: boolean;
  busy: boolean;
  onCreateCharges: () => void;
  onMockPay: (paymentRequestId: string) => void;
  onReconcile: () => void;
}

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
  return <img className="qr" src={src} alt="QR de pago CoDi" width={220} height={220} />;
}

export default function PaymentsPanel({
  payments,
  isBuyer,
  isParticipant,
  busy,
  onCreateCharges,
  onMockPay,
  onReconcile,
}: Props) {
  if (payments.length === 0) return null;

  const paidCount = payments.filter((p) => p.status === 'paid').length;
  const partial = payments.length === 2 && paidCount === 1;
  const needsReview = payments.some((p) => p.status === 'reconciliation_required');
  const canCreate = isBuyer && payments.some((p) => ['pending_creation', 'failed', 'expired'].includes(p.status));

  return (
    <div className="card stack">
      <h2>Pagos</h2>
      {partial && (
        <div className="alert warn">Pago parcial: 1 de 2 obligaciones pagadas — la entrega no se libera</div>
      )}
      {needsReview && <div className="alert error">Pago requiere revisión manual</div>}

      {payments.map((p) => (
        <div key={p.id} className="payment">
          <div className="row-between">
            <strong>{PAYMENT_KIND_LABELS[p.kind]}</strong>
            <span className="badge">{PAYMENT_STATUS_LABELS[p.status]}</span>
          </div>
          <div>{centsToMXN(p.amount_cents)} MXN</div>
          {p.provider === 'mock' && <div className="stamp">SIMULADO — no es CoDi</div>}
          {p.status === 'awaiting_payment' && p.qr_string && <QrImage text={p.qr_string} />}
          {p.failure_reason && <div className="small muted">Motivo: {p.failure_reason}</div>}
          {isBuyer && p.provider === 'mock' && p.status === 'awaiting_payment' && (
            <button type="button" disabled={busy} onClick={() => onMockPay(p.id)}>
              Simular pago
            </button>
          )}
        </div>
      ))}

      <div className="row-actions">
        {canCreate && (
          <button type="button" disabled={busy} onClick={onCreateCharges}>
            Generar QR
          </button>
        )}
        {isParticipant && (
          <button type="button" className="secondary" disabled={busy} onClick={onReconcile}>
            Verificar pagos
          </button>
        )}
      </div>
    </div>
  );
}
