import Link from 'next/link';
import type { AlertView, CheckView, LinkView, ReportItem, ReportView, SeverityView, StepView, Tone } from '../modules/reports/types.ts';

/**
 * Informe para el comprador. Orden pensado para leer de arriba abajo:
 * 1) qué vehículo es y el veredicto, 2) tablero por categorías,
 * 3) pasos a seguir, 4) ficha técnica, 5) alcance y aviso legal.
 * Cada dato aparece una sola vez.
 */

const MODE_BADGE = { simulado: 'Datos simulados', sandbox: 'Sandbox PlacApi', real: 'Datos reales' } as const;
const ICON: Record<CheckView['answer'], string> = { Sí: '✓', No: '✕', 'Sin dato': '?', 'Por confirmar': '!' };
const GROUPS: Array<{ key: CheckView['group']; title: string; hint: string }> = [
  { key: 'documentos', title: 'Para circular', hint: 'Documentos que el vehículo debe tener al día.' },
  { key: 'legal', title: 'Situación legal', hint: 'Deudas o restricciones que pueden impedir el traspaso.' },
  { key: 'historial', title: 'Historial', hint: 'Hurto, pérdida total y reclamos a aseguradoras.' },
];
const PRIORITY: Record<SeverityView, string> = { critica: 'Urgente', alta: 'Importante', media: 'A revisar', informativa: 'Recomendado' };
const LIGHTS: Tone[] = ['bad', 'warn', 'ok'];

function find(items: ReportItem[], label: string): string | null {
  const it = items.find((i) => i.label === label);
  return it && it.value && it.state !== 'no_disponible' && it.state !== 'no_consultado' ? it.value : null;
}

/** `validarHref`: solo si hay respuesta completa guardada (modo validación). */
export function Report({ report: r, validarHref }: { report: ReportView; validarHref?: string }) {
  const risk = r.alerts.filter((a) => a.kind !== 'vacio_de_informacion');
  const gaps = r.alerts.filter((a) => a.kind === 'vacio_de_informacion');
  const name = [find(r.vehicle, 'Marca'), find(r.vehicle, 'Línea')].filter(Boolean).join(' ') || 'Vehículo';
  const year = find(r.vehicle, 'Año modelo');
  const kicker = [find(r.vehicle, 'Clase'), find(r.vehicle, 'Servicio')].filter(Boolean).join(' · ');
  const specs = [find(r.vehicle, 'Color'), find(r.vehicle, 'Cilindraje'), find(r.vehicle, 'Combustible')].filter(Boolean) as string[];
  const lit = r.verdict.tone === 'ok' ? 'ok' : r.verdict.tone === 'bad' ? 'bad' : 'warn';
  const pdfHref = `/informe/${r.plate}/pdf`;

  return (
    <article className="rp">
      <section className="rp-hero card">
        <div className="rp-id">
          <span className="plate-big" aria-label={`Placa ${r.plate}`}>
            {r.plate}
          </span>
          <div className="rp-id-text">
            {kicker ? <p className="rp-kicker">{kicker}</p> : null}
            <h1 className="rp-name">
              {name} {year ? <span className="rp-year">{year}</span> : null}
            </h1>
            {specs.length > 0 ? (
              <ul className="rp-specs">
                {specs.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ) : null}
          </div>
          <span className={`badge badge-${r.dataMode === 'simulado' ? 'sim' : r.dataMode}`}>{MODE_BADGE[r.dataMode]}</span>
        </div>

        <div className={`rp-verdict tone-${r.verdict.tone}`} role="status">
          <div className="rp-light" aria-hidden="true">
            {LIGHTS.map((l) => (
              <span key={l} className={`lamp lamp-${l}${l === lit ? ' on' : ''}${r.verdict.tone === 'unknown' && l === 'warn' ? ' unknown' : ''}`} />
            ))}
          </div>
          <div className="rp-verdict-body">
            <p className="rp-verdict-label">{r.verdict.label}</p>
            <p className="rp-verdict-text">{r.headline.text}</p>
            <div className="rp-score" aria-label={`${r.score.ok} de ${r.score.total} verificaciones en orden`}>
              <div className="rp-bar">
                {r.checks.map((c) => (
                  <span key={c.key} className={`seg tone-${c.tone}`} title={`${c.title}: ${c.status}`} />
                ))}
              </div>
              <span>
                <strong>
                  {r.score.ok} de {r.score.total}
                </strong>{' '}
                verificaciones en orden
              </span>
            </div>
          </div>
          <div className="rp-actions">
            <a className="btn" href={pdfHref} download>
              Descargar PDF
            </a>
            {validarHref ? (
              <Link href={validarHref} className="btn btn-ghost">
                Ver JSON completo
              </Link>
            ) : null}
            <Link href="/" className="btn btn-ghost">
              Nueva consulta
            </Link>
          </div>
        </div>
        <p className="rp-meta">
          Consultado el {r.generatedAtLabel} · {r.sourceLabel}
          {r.dataMode !== 'real' ? ` · ${r.dataNotice}` : ''}
        </p>
        {r.savedNotice ? <p className="rp-saved">{r.savedNotice}</p> : null}
      </section>

      <section className="rp-section">
        <h2>Estado del vehículo</h2>
        {r.completeness === 'incompleto' ? (
          <p className="rp-notice" role="note">
            <strong>Faltan datos.</strong> Donde veas «Sin dato» la fuente no respondió: no sabemos qué hay. No lo tomes como si
            estuviera limpio y verifícalo por otro medio antes de comprar.
          </p>
        ) : null}
        <div className="rp-groups">
          {GROUPS.map((g) => (
            <div key={g.key} className="rp-group">
              <h3>{g.title}</h3>
              <p className="rp-hint">{g.hint}</p>
              <ul className="rp-tiles">
                {r.checks
                  .filter((c) => c.group === g.key)
                  .map((c) => (
                    <Tile key={c.key} c={c} />
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="rp-section card">
        <h2>Qué hacer antes de pagar</h2>
        {risk.length === 0 ? <p className="rp-hint">{r.noRiskText}</p> : null}
        {risk.length > 0 ? (
          <ol className="rp-steps">
            {risk.map((a, i) => (
              <Step key={`${a.code}-${i}`} a={a} />
            ))}
          </ol>
        ) : null}
        <h3 className="rp-sub">{risk.length > 0 ? 'Y además, como en toda compra' : 'Como en toda compra'}</h3>
        <ul className="rp-always">
          {r.beforeBuying.map((s) => (
            <AlwaysStep key={s.text} s={s} />
          ))}
        </ul>
        {gaps.length > 0 ? (
          <details className="rp-more" open={r.completeness === 'incompleto'}>
            <summary>Datos que faltan y límites del informe ({gaps.length})</summary>
            <ul className="rp-gaps">
              {gaps.map((a, i) => (
                <li key={`${a.code}-${i}`}>
                  <strong>{a.title}.</strong> {a.detail} <span className="rp-hint">{a.action}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="rp-section card">
        <h2>Ficha técnica</h2>
        <dl className="rp-spec-grid">
          {[...r.vehicle, ...r.registration].map((it) => (
            <div key={it.label} className={`rp-spec tone-${it.tone}`}>
              <dt>{it.label}</dt>
              <dd className={it.value ? undefined : 'missing'}>{it.value ?? 'Sin dato'}</dd>
              {it.state === 'en_conflicto' || (it.note && !it.value) ? <dd className="rp-hint">{it.note ?? it.stateLabel}</dd> : null}
            </div>
          ))}
        </dl>
      </section>

      <section className="rp-section rp-scope">
        <div>
          <h2>Este informe no incluye</h2>
          <ul>
            {r.notCovered.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <p className="rp-legal">{r.legalNotice}</p>
      </section>

      <div className="rp-bottom">
        <a className="btn" href={pdfHref} download>
          Descargar PDF
        </a>
        <Link href="/">← Consultar otra placa</Link>
      </div>
    </article>
  );
}

/** Oculta el detalle cuando solo repite el estado (p. ej. "Prenda reportada" junto a "Prenda activa"). */
function showDetail(c: CheckView): boolean {
  if (c.answer !== 'Sí' && c.answer !== 'No') return true;
  return /\d/.test(c.detail) || c.detail.length > 40;
}

function Tile({ c }: { c: CheckView }) {
  return (
    <li className={`rp-tile tone-${c.tone}`}>
      <div className="rp-tile-head">
        <span className="rp-icon" aria-hidden="true">
          {ICON[c.answer]}
        </span>
        <span className="rp-tile-title">{c.title}</span>
        <span className={`rp-status tone-${c.tone}`}>{c.status}</span>
      </div>
      {showDetail(c) ? <p className="rp-tile-detail">{c.detail}</p> : null}
      <details className="rp-help">
        <summary>¿Qué significa?</summary>
        <p>{c.help}</p>
      </details>
    </li>
  );
}

function Step({ a }: { a: AlertView }) {
  return (
    <li className={`rp-step sev-${a.severity}`}>
      <span className={`prio prio-${a.severity}`}>{PRIORITY[a.severity]}</span>
      <p className="rp-step-title">{a.action}</p>
      <p className="rp-step-why">
        <strong>{a.title}.</strong> {a.detail}
      </p>
      {a.how ? <p className="rp-how">{a.how}</p> : null}
      {a.link ? <OfficialLink l={a.link} /> : null}
    </li>
  );
}

function AlwaysStep({ s }: { s: StepView }) {
  return (
    <li>
      <span className="rp-always-text">{s.text}</span>
      <span className="rp-how">{s.how}</span>
      {s.link ? <OfficialLink l={s.link} /> : null}
    </li>
  );
}

function OfficialLink({ l }: { l: LinkView }) {
  return (
    <a className="rp-link" href={l.url} target="_blank" rel="noopener noreferrer">
      {l.label} ↗
    </a>
  );
}
