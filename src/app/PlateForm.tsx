'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { normalizePlate } from '../../../poc/src/plate.ts';
import { DEMO_PLATE_PATTERN } from '../modules/providers/scenarios.ts';
import type { UiMode } from '../modules/config/ui-mode.ts';

export function PlateForm({ examples, allowed, confirm = false }: { examples: string[]; allowed: UiMode['allowed']; confirm?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function go(raw: string) {
    const v = normalizePlate(raw);
    if (!v.ok || !v.normalized) {
      setError(`${v.reason ?? 'Formato de placa no reconocido.'} Usa el formato ABC123 (carro) o ABC12D (moto).`);
      return;
    }
    if (!v.inScope) {
      setError(v.reason ?? 'Tipo de placa fuera del alcance.');
      return;
    }
    if (allowed.kind === 'sim' && !DEMO_PLATE_PATTERN.test(v.normalized)) {
      setError('El formato es válido, pero esta demostración solo consulta placas simuladas que empiezan por SIM. Prueba uno de los ejemplos.');
      return;
    }
    if (allowed.kind === 'list' && !allowed.plates.includes(v.normalized)) {
      setError(`El formato es válido, pero solo se pueden consultar las ${allowed.label}.`);
      return;
    }
    setError(null);
    startTransition(() => router.push(`/${confirm ? 'confirmar' : 'informe'}/${v.normalized}`));
  }

  return (
    <form
      className="plate-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        go(value);
      }}
    >
      <label htmlFor="placa">Placa del vehículo</label>
      <div className="plate-row">
        <input
          id="placa"
          name="placa"
          className="plate-input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            if (error) setError(null);
          }}
          placeholder="ABC123"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={10}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'placa-error' : 'placa-ayuda'}
        />
        <button type="submit" className="btn" disabled={pending}>
          {pending ? (confirm ? 'Abriendo…' : 'Consultando…') : confirm ? 'Continuar' : 'Consultar'}
        </button>
      </div>
      {error ? (
        <p id="placa-error" className="field-error" role="alert">
          {error}
        </p>
      ) : (
        <p id="placa-ayuda" className="muted small">
          Carro: ABC123 · Moto: ABC12D. Puedes escribir con espacios o guiones.
        </p>
      )}
      <p className="examples">
        Prueba con:{' '}
        {examples.map((p) => (
          <button
            key={p}
            type="button"
            className="link-btn"
            disabled={pending}
            onClick={() => {
              setValue(p);
              go(p);
            }}
          >
            {p}
          </button>
        ))}
      </p>
    </form>
  );
}
