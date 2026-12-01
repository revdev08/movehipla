'use client';

import { useFormStatus } from 'react-dom';
import { QueryProgress } from '../../QueryProgress.tsx';

export function ConfirmButton({ cost }: { cost: number }) {
  const { pending } = useFormStatus();
  return (
    <>
      <button type="submit" className="btn btn-danger" disabled={pending}>
        {pending ? 'Consultando…' : `Consultar y gastar hasta ${cost} créditos`}
      </button>
      {pending ? <QueryProgress warnLeave /> : null}
    </>
  );
}
