import { adapterFor, shortened, type Entry } from '../../../core/list.ts';
import type { Attempt } from '../../../core/proof.ts';
import type { Person, Store } from '../store.ts';
import { Link } from './Link.tsx';

/** The list, drawn as one door per contract: whose key opens it, and what the old key got. */
export function Doors({ store }: { store: Store }) {
  const { saved, busy, actions } = store;
  if (saved.entries.length === 0) return null;
  return (
    <section aria-label="The list">
      <div className="heading">
        <h2>The list: who holds admin</h2>
        <button className="quiet" onClick={actions.refresh} disabled={!!busy}>
          Read again
        </button>
      </div>
      <ul className="doors">
        {saved.entries.map((entry) => (
          <Door key={entry.contract} entry={entry} store={store} />
        ))}
      </ul>
    </section>
  );
}

function Door({ entry, store }: { entry: Entry; store: Store }) {
  const { saved, holders, issuers, busy, actions } = store;
  const holder = holders[entry.contract];
  const issuer = entry.kind === 'asset' ? issuers[entry.contract] : undefined;
  const before = saved.before[entry.contract];
  const after = saved.after[entry.contract];

  let tone = 'other';
  let who = 'Reading…';
  if (holder && 'error' in holder) who = 'Could not read';
  else if (holder && holder.address === saved.leaver?.address) {
    tone = 'leaver';
    who = saved.leaver.name;
  } else if (holder && holder.address === saved.successor?.address) {
    tone = 'successor';
    who = saved.successor.name;
  } else if (holder)
    who = saved.spare?.contract === entry.contract ? 'A spare key' : shortened(holder.address);

  return (
    <li className="door" data-testid="door">
      <button
        className="remove"
        aria-label={`Take ${entry.label} off the list`}
        onClick={() => actions.removeContract(entry.contract)}
        disabled={!!busy}
      >
        ×
      </button>
      <span className="kind">{adapterFor(entry).name}</span>
      <h3>{entry.label}</h3>
      <Link kind="contract" id={entry.contract} />
      <div className={`plate ${tone}`} data-testid="holder">
        <strong>{who}</strong>
        <span>{holder && 'error' in holder ? holder.error : 'holds the key'}</span>
      </div>
      {issuer && !issuer.locked && (
        <p className="warning">
          {issuer.issuer === saved.leaver?.address
            ? `${saved.leaver.name} is also the issuer and can still create this asset. A handover does not change that.`
            : 'The issuer account is not locked: whoever holds it can still create this asset.'}
        </p>
      )}
      {before && <Result attempt={before} label="Before" />}
      {after && <Result attempt={after} label="Old key" successor={saved.successor} />}
    </li>
  );
}

function Result({
  attempt,
  label,
  successor,
}: {
  attempt: Attempt;
  label: string;
  successor?: Person | null;
}) {
  const refused = !attempt.succeeded;
  return (
    <p className={`result ${refused ? 'refused' : 'accepted'}`} title={attempt.refusal?.message}>
      <span>
        {label}: <b>{refused ? 'refused' : 'accepted'}</b>
      </span>
      <Link kind="tx" id={attempt.hash}>
        transaction ↗
      </Link>
      <small>tried to {attempt.says}</small>
      {refused && successor && attempt.refusal?.wanted === successor.address && (
        <small>The contract asked for {successor.name}’s signature.</small>
      )}
    </p>
  );
}
