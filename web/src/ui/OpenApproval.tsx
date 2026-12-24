import { useState } from 'react';
import type { Store } from '../store.ts';

/** For the leaver on their own computer: the new admin sends the approval as text. */
export function OpenApproval({ store }: { store: Store }) {
  const { busy, actions } = store;
  const [pasted, setPasted] = useState('');
  return (
    <details className="open-approval">
      <summary>I am leaving, and was sent an approval</summary>
      <textarea
        aria-label="Approval sent by the new admin"
        rows={3}
        value={pasted}
        onChange={(event) => setPasted(event.target.value)}
      />
      <button onClick={() => actions.openApproval(pasted)} disabled={!!busy || !pasted}>
        Open it
      </button>
    </details>
  );
}
