'use client';

import { useEffect, useState } from 'react';

/**
 * Pasos de la consulta mientras se espera la respuesta. La consulta es una sola
 * llamada al servidor, así que el avance es estimado por tiempo: se detiene en
 * el último paso hasta que llega el informe.
 */
const STEPS: Array<{ at: number; text: string }> = [
  { at: 0, text: 'Verificando la placa' },
  { at: 1, text: 'Consultando el RUNT: matrícula, SOAT, revisión, prendas y embargos' },
  { at: 10, text: 'Consultando pérdida total con aseguradoras' },
  { at: 18, text: 'Consultando reportes de hurto' },
  { at: 24, text: 'Armando tu informe' },
];

export function QueryProgress({ warnLeave = false }: { warnLeave?: boolean }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const id = setInterval(() => setElapsed((Date.now() - start) / 1000), 500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!warnLeave) return;
    // En modo real, salir o recargar podría llevar a pagar dos veces.
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [warnLeave]);

  const current = STEPS.reduce((idx, s, i) => (elapsed >= s.at ? i : idx), 0);
  return (
    <div className="qp" role="status" aria-live="polite">
      <ol className="qp-steps">
        {STEPS.map((s, i) => (
          <li key={s.text} className={i < current ? 'done' : i === current ? 'now' : 'next'}>
            <span className="qp-mark" aria-hidden="true">
              {i < current ? '✓' : ''}
            </span>
            {s.text}
          </li>
        ))}
      </ol>
      <p className="muted small">
        Suele tardar entre 10 segundos y 1 minuto ({Math.floor(elapsed)} s).
        {warnLeave ? ' No recargues ni cierres la página: podrías pagar dos veces.' : ''}
      </p>
    </div>
  );
}
