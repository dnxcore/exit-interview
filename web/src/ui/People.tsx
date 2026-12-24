import { useState } from 'react';
import type { Role, Store } from '../store.ts';
import { Link } from './Link.tsx';

const ROLES = {
  leaver: { title: 'Leaving', fallback: 'Dev' },
  successor: { title: 'Taking over', fallback: 'Sam' },
} as const;

export function People({ store }: { store: Store }) {
  return (
    <section className="people" aria-label="The two keys">
      <PersonCard store={store} role="leaver" />
      <span className="arrow" aria-hidden="true">
        →
      </span>
      <PersonCard store={store} role="successor" />
    </section>
  );
}

function PersonCard({ store, role }: { store: Store; role: Role }) {
  const { saved, busy, actions } = store;
  const person = saved[role];
  const { title, fallback } = ROLES[role];
  const [address, setAddress] = useState('');
  const name = person?.name || fallback;
  const source = {
    test: 'test key made in this browser',
    freighter: 'Freighter wallet',
    address: 'signs on their own computer',
  };

  return (
    <div className={`person ${role}`} data-testid={`person-${role}`}>
      <span className="role">{title}</span>
      {person ? (
        <>
          <input
            className="name"
            aria-label={`${title}: name`}
            value={person.name}
            maxLength={20}
            onChange={(event) => actions.rename(role, event.target.value)}
          />
          <span className="key">
            <Link kind="account" id={person.address} /> · {source[person.kind]}
          </span>
          <button className="quiet" onClick={() => actions.clearPerson(role)} disabled={!!busy}>
            Change
          </button>
        </>
      ) : (
        <div className="choose">
          <button onClick={() => actions.newTestKey(role, name)} disabled={!!busy}>
            New test key
          </button>
          <button onClick={() => actions.useFreighter(role, name)} disabled={!!busy}>
            Connect Freighter
          </button>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              actions.useAddress(role, name, address);
            }}
          >
            <input
              aria-label={`${title}: their address`}
              placeholder="or their address, G…"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
            <button disabled={!!busy || !address}>Use</button>
          </form>
        </div>
      )}
    </div>
  );
}
