import { useState, type FormEvent } from 'react';
import { errMsg, rpcOrThrow } from '../lib/api';

interface Props {
  orderId: string;
  targetId: string;
  label: string;
  onDone: () => void;
}

export default function ReviewForm({ orderId, targetId, label, onDone }: Props) {
  const [rating, setRating] = useState('5');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await rpcOrThrow('create_review', {
        p_order_id: orderId,
        p_target_id: targetId,
        p_rating: Number(rating),
        p_comment: comment.trim(),
      });
      onDone();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="stack card">
      <strong>Califica a {label}</strong>
      <label>
        Calificación
        <select value={rating} onChange={(e) => setRating(e.target.value)}>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'estrella' : 'estrellas'}
            </option>
          ))}
        </select>
      </label>
      <label>
        Comentario
        <textarea maxLength={500} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      {error && <div className="alert error">{error}</div>}
      <button type="submit" disabled={busy}>
        {busy ? 'Enviando…' : 'Enviar reseña'}
      </button>
    </form>
  );
}
