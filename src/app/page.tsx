import Link from 'next/link';
import { DEMO_SCENARIOS, SANDBOX_PLATES, SCENARIO_GROUPS, type DemoScenario, type ScenarioGroup } from '../modules/providers/scenarios.ts';
import { uiMode } from '../modules/config/ui-mode.ts';
import { PlateForm } from './PlateForm.tsx';

const WHAT_WE_CHECK: Array<{ icon: string; title: string; text: string }> = [
  { icon: '🪪', title: 'Matrícula', text: 'Si está activa o fue cancelada.' },
  { icon: '🛡️', title: 'SOAT', text: 'Si está vigente y hasta cuándo.' },
  { icon: '🔧', title: 'Revisión técnico-mecánica', text: 'Si está al día y cuándo vence.' },
  { icon: '🏦', title: 'Prendas', text: 'Si respalda un crédito con un banco.' },
  { icon: '⚖️', title: 'Embargos y limitaciones', text: 'Si algo impide el traspaso.' },
  { icon: '🚨', title: 'Hurto', text: 'Si tiene una denuncia de robo.' },
  { icon: '💥', title: 'Pérdida total', text: 'Si una aseguradora lo declaró irreparable.' },
  { icon: '📋', title: 'Siniestros', text: 'Reclamos a aseguradoras por choques.' },
];

const STEPS = [
  { title: 'Escribe la placa', text: 'Carro (ABC123) o moto (ABC12D). No necesitas datos del dueño.' },
  { title: 'Mira el semáforo', text: 'Verde, amarillo o rojo, con lo que está bien y lo que no.' },
  { title: 'Sigue los pasos', text: 'Te decimos qué pedir al vendedor y dónde verificarlo. Descarga el PDF.' },
];

export default function Home() {
  const ui = uiMode();
  const byGroup = (g: ScenarioGroup) => DEMO_SCENARIOS.filter((s) => s.group === g);
  const extra: ScenarioGroup[] = ['riesgos', 'datos', 'errores'];
  return (
    <div className="home">
      <section className="home-hero">
        <div className="home-hero-main">
          <p className="home-kicker">Antes de comprar un carro o una moto usada</p>
          <h1>Conoce la historia del vehículo con solo la placa</h1>
          <p className="lead">
            Te mostramos si tiene prendas o embargos, si el SOAT y la revisión están al día, si fue reportado como hurtado o pérdida
            total, y qué hacer antes de pagar.
          </p>
          <PlateForm examples={ui.examples} allowed={ui.allowed} confirm={ui.mode === 'real'} />
          <ul className="home-trust">
            <li>Registros oficiales (RUNT y aseguradoras)</li>
            <li>Informe en PDF</li>
            <li>Sin datos personales del dueño</li>
          </ul>
        </div>
        <aside className="home-preview" aria-label="Así se ve un informe">
          <p className="home-preview-tag">Así se ve tu informe</p>
          <div className="home-preview-card">
            <div className="home-preview-top">
              <span className="plate-chip">ABC123</span>
              <span className="muted small">Automóvil · 2017</span>
            </div>
            <div className="home-preview-verdict">
              <span className="dot dot-warn" aria-hidden="true" />
              <strong>Revisa antes de comprar</strong>
            </div>
            <ul className="home-preview-list">
              <li className="ok">SOAT vigente</li>
              <li className="ok">Sin reporte de hurto</li>
              <li className="bad">Prenda activa</li>
              <li className="ok">Revisión al día</li>
            </ul>
            <p className="home-preview-next">
              <strong>Siguiente paso:</strong> pedir el paz y salvo del banco antes de pagar.
            </p>
          </div>
          {ui.mode === 'simulado' ? (
            <Link href="/informe/SIM003" prefetch={false} className="home-preview-link">
              Ver un informe de ejemplo completo →
            </Link>
          ) : null}
        </aside>
      </section>

      <section className="home-section">
        <h2>Qué revisamos</h2>
        <ul className="home-checks">
          {WHAT_WE_CHECK.map((c) => (
            <li key={c.title}>
              <span className="home-icon" aria-hidden="true">
                {c.icon}
              </span>
              <strong>{c.title}</strong>
              <span className="muted small">{c.text}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-section">
        <h2>Cómo funciona</h2>
        <ol className="home-steps">
          {STEPS.map((s) => (
            <li key={s.title}>
              <strong>{s.title}</strong>
              <span className="muted">{s.text}</span>
            </li>
          ))}
        </ol>
      </section>

      {ui.mode === 'simulado' ? (
        <section className="card">
          <h2>Escenarios de demostración</h2>
          <p className="muted">Cada placa simulada recorre un caso distinto del flujo.</p>
          <h3>{SCENARIO_GROUPS.principal}</h3>
          <ScenarioList items={byGroup('principal')} />
          <details className="more">
            <summary>Más casos simulados ({extra.reduce((n, g) => n + byGroup(g).length, 0)})</summary>
            {extra.map((g) => (
              <div key={g}>
                <h3>{SCENARIO_GROUPS[g]}</h3>
                <ScenarioList items={byGroup(g)} />
              </div>
            ))}
          </details>
        </section>
      ) : null}
      {ui.mode === 'sandbox' ? (
        <section className="card">
          <h2>Placas de prueba del sandbox</h2>
          <p className="muted">El sandbox de PlacApi solo responde estas placas y no cobra créditos.</p>
          <ul className="scenarios">
            {SANDBOX_PLATES.map((p) => (
              <li key={p.plate}>
                <Link href={`/informe/${p.plate}`} className="scenario" prefetch={false}>
                  <span className="plate-chip">{p.plate}</span>
                  <span className="muted">{p.note}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ui.mode === 'real' ? (
        <section className="card live-warning">
          <h2>Prueba con datos reales</h2>
          <p>
            Cada informe nuevo cobra hasta 13 créditos. Antes de consultar verás el costo y tendrás que confirmarlo. Abrir de nuevo un
            informe ya consultado no cobra.
          </p>
        </section>
      ) : null}

      <p className="home-disclaimer">
        El informe resume registros documentales. No evalúa el estado mecánico ni reemplaza el certificado de tradición ni el peritaje.
      </p>
    </div>
  );
}

function ScenarioList({ items }: { items: DemoScenario[] }) {
  return (
    <ul className="scenarios">
      {items.map((s) => (
        <li key={s.plate}>
          <Link href={`/informe/${s.plate}`} className="scenario" prefetch={false}>
            <span className="plate-chip">{s.plate}</span>
            <span>
              <strong>{s.title}</strong>
              <span className="muted block">{s.expected}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
