'use client';

import { useActionState } from 'react';
import { ingresar, type LoginState } from './actions.ts';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(ingresar, {});
  return (
    <form action={action} className="plate-form">
      <input type="hidden" name="next" value={next} />
      <label htmlFor="codigo">Código de acceso</label>
      <div className="plate-row">
        <input
          id="codigo"
          name="codigo"
          className="plate-input"
          type="password"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          required
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'codigo-error' : 'codigo-ayuda'}
        />
        <button type="submit" className="btn" disabled={pending}>
          {pending ? 'Verificando…' : 'Entrar'}
        </button>
      </div>
      {state.error ? (
        <p id="codigo-error" className="field-error" role="alert">
          {state.error}
        </p>
      ) : (
        <p id="codigo-ayuda" className="muted small">
          Lo muestra la consola al iniciar con <code>npm run iniciar</code>. Cambia cada vez que reinicias el servidor.
        </p>
      )}
    </form>
  );
}
