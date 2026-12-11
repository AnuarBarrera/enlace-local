import type { ReactNode } from 'react';

// Tarjeta destacada "Tu siguiente paso" (guía la demo según rol y estado).
export function NextStep({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <aside className="next-step" aria-label="Tu siguiente paso">
      <span className="eyebrow">Tu siguiente paso</span>
      <strong className="next-step-title">{title}</strong>
      {hint && <p className="next-step-hint">{hint}</p>}
    </aside>
  );
}

// Estado vacío amable con emoji e instrucción.
export function EmptyState({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        {icon}
      </span>
      <p>{children}</p>
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" />
      ))}
    </div>
  );
}
