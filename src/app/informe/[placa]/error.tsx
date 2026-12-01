'use client';

import Link from 'next/link';

export default function InformeError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="card state-card tone-warn" role="alert">
      <h1>Algo salió mal al generar el informe</h1>
      <p>Fue un error inesperado de la aplicación, no del vehículo. No se muestra ningún dato parcial.</p>
      <p>
        <button type="button" className="btn" onClick={reset}>
          Intentar de nuevo
        </button>{' '}
        <Link href="/">Volver al inicio</Link>
      </p>
    </section>
  );
}
