import { Navigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { personaByEmail } from '../lib/personas';
import { RolePicker } from '../auth/Login';
import { BRAND, DISCLAIMER } from '../lib/brand';

const STEPS = [
  { t: 'Catálogo', d: 'El proveedor publica sus productos y precios.' },
  { t: 'Pedido', d: 'El comercio arma su compra y la confirma.' },
  { t: 'Flete', d: 'Transportistas de la ciudad ofertan el envío.' },
  { t: 'Dos pagos', d: 'Mercancía al proveedor, flete al transportista, por CoDi.' },
  { t: 'Entrega y reseña', d: 'El comprador confirma la entrega y ambos lados se califican.' },
];

const TECH = [
  { n: 'Supabase', d: 'Auth por rol, Postgres con RLS, Realtime para ver cada cambio al instante, Edge Functions para pagos y Storage para las fotos.' },
  { n: 'Claude Haiku 5.5', d: 'Lee la foto de una lista de precios y la convierte en catálogo estructurado. Una persona siempre lo aprueba.' },
  { n: 'Pey CoDi', d: 'Genera los cobros QR que van directo de cuenta a cuenta, sin pasar por nosotros.' },
];

const FLAGS = Array.from({ length: 28 }, (_, i) => i);

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function PhoneMock() {
  return (
    <div className="phone" role="img" aria-label="Vista previa de un pedido con línea de tiempo y dos pagos">
      <div className="phone-notch" />
      <div className="phone-head">
        <span className="phone-id">Pedido #1042</span>
        <span className="badge tone-ok">En camino</span>
      </div>
      <ul className="mock-steps">
        <li className="done"><i />Pedido confirmado</li>
        <li className="done"><i />Flete asignado</li>
        <li className="done"><i />Pagos recibidos</li>
        <li className="cur"><i />En ruta</li>
        <li><i />Entregado</li>
      </ul>
      <div className="mock-pay">
        <div className="mock-card paid">
          <span>Mercancía a Cajas del Bajío</span>
          <strong>$4,820.00</strong>
          <em>Pagado</em>
        </div>
        <div className="mock-card paid">
          <span>Flete a Fletes Rápidos Juan</span>
          <strong>$650.00</strong>
          <em>Pagado</em>
        </div>
      </div>
      <p className="mock-foot">Dinero directo a cada cuenta</p>
    </div>
  );
}

export default function Landing() {
  const { session, profile, loading } = useAuth();
  if (!loading && session) {
    const persona = personaByEmail(session.user.email);
    return <Navigate to={profile ? (persona?.home ?? '/catalogo') : '/onboarding'} replace />;
  }

  return (
    <div className="lp">
      <div className="papel" aria-hidden="true">
        {FLAGS.map((i) => (
          <span key={i} />
        ))}
      </div>
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-in">
          <a className="logo" href="/">
            <span className="logo-mark" aria-hidden="true" />
            {BRAND}
          </a>
          <nav className="lp-links" aria-label="Principal">
            <a href="#como-funciona">Cómo funciona</a>
            <a href="#tecnologia">Tecnología</a>
            <a className="btn-nav" href="#demo">Probar demo</a>
          </nav>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap hero-grid">
            <div>
              <h1>Compra local.<br />Flete directo.<br />Cobro sin intermediarios.</h1>
              <p className="hero-sub">
                {BRAND} junta a proveedores mayoristas, tienditas y transportistas independientes de tu ciudad. Piden, fletan y pagan sin que nadie retenga su dinero.
              </p>
              <div className="hero-cta">
                <button type="button" className="btn-lg" onClick={() => goTo('demo')}>Probar la demo en vivo</button>
                <button type="button" className="btn-ghost" onClick={() => goTo('como-funciona')}>Ver cómo funciona</button>
              </div>
              <p className="hero-note">Sin registro. Entras con un clic como proveedor, comprador o transportista.</p>
            </div>
            <PhoneMock />
          </div>
        </section>

        <section className="lp-sec lp-alt">
          <div className="lp-wrap">
            <h2>El problema</h2>
            <div className="trio">
              <article><h3>Pedidos por WhatsApp</h3><p>Listas de precios en fotos, audios y capturas. Nadie sabe qué hay ni cuánto cuesta hoy.</p></article>
              <article><h3>Fletes a ciegas</h3><p>Conseguir transporte implica llamar a conocidos y regatear sin comparar ofertas.</p></article>
              <article><h3>Cobros que se pierden</h3><p>Efectivo y transferencias sueltas, sin saber quién pagó qué ni cuándo.</p></article>
            </div>
          </div>
        </section>

        <section className="lp-sec" id="como-funciona">
          <div className="lp-wrap">
            <h2>Cómo funciona</h2>
            <p className="sec-sub">Cinco pasos, tres personas, una sola pantalla compartida en tiempo real.</p>
            <ol className="flow">
              {STEPS.map((s, i) => (
                <li key={s.t}>
                  <span className="flow-n">{i + 1}</span>
                  <h3>{s.t}</h3>
                  <p>{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-sec lp-dark">
          <div className="lp-wrap split">
            <div>
              <h2>Dos cobros, cero custodia</h2>
              <p className="sec-sub">La plataforma nunca toca el dinero. Cada quien cobra directo en su cuenta, con un QR de CoDi distinto.</p>
            </div>
            <div className="money">
              <div className="money-box">Comprador</div>
              <div className="money-lines">
                <div><span>Mercancía</span><b>QR 1</b><span>Proveedor</span></div>
                <div><span>Flete</span><b>QR 2</b><span>Transportista</span></div>
              </div>
              <div className="money-box ghost">{BRAND}<small>solo coordina, no retiene</small></div>
            </div>
          </div>
        </section>

        <section className="lp-sec">
          <div className="lp-wrap split">
            <div className="ai-flow" aria-hidden="true">
              <div className="ai-photo"><span>Lista de precios</span><i /><i /><i /><i /></div>
              <div className="ai-arrow" />
              <div className="ai-table">
                <div><b>Caja chica</b><span>$18.50 / pza</span></div>
                <div><b>Caja mediana</b><span>$27.00 / pza</span></div>
                <div><b>Cinta 48 mm</b><span>$22.00 / rollo</span></div>
              </div>
            </div>
            <div>
              <h2>Catálogo con IA</h2>
              <p className="sec-sub">El proveedor sube una foto de su lista de precios. Claude la convierte en productos con nombre, unidad y precio.</p>
              <p className="sec-sub">Nada se publica solo: el proveedor revisa, corrige y aprueba cada renglón.</p>
            </div>
          </div>
        </section>

        <section className="lp-sec lp-alt" id="tecnologia">
          <div className="lp-wrap">
            <h2>Tecnología</h2>
            <div className="trio">
              {TECH.map((t) => (
                <article key={t.n}><h3>{t.n}</h3><p>{t.d}</p></article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-sec" id="demo">
          <div className="lp-wrap demo-wrap">
            <h2>Prueba la demo</h2>
            <p className="sec-sub">Elige un papel y entra con un clic. Los datos son de ejemplo.</p>
            <RolePicker />
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap">
          <span className="logo"><span className="logo-mark" aria-hidden="true" />{BRAND}</span>
          <p>{DISCLAIMER}</p>
        </div>
      </footer>
    </div>
  );
}
