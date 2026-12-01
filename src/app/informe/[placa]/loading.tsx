import { QueryProgress } from '../../QueryProgress.tsx';

export default function Loading() {
  return (
    <section className="card loading-card">
      <div>
        <h1>Consultando las fuentes…</h1>
        <QueryProgress />
      </div>
    </section>
  );
}
