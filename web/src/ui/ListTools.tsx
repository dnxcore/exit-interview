import { useState } from 'react';
import { ADAPTERS } from '../../../core/adapters/index.ts';
import { messageOf } from '../../../core/chain.ts';
import { parseList } from '../../../core/list.ts';
import type { Store } from '../store.ts';

export function ListTools({ store }: { store: Store }) {
  const { saved, busy, actions } = store;
  const [contract, setContract] = useState('');
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState('');
  const [holder, setHolder] = useState('');
  const [set, setSet] = useState('');
  const [file, setFile] = useState('');
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  return (
    <section className="tools">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          actions.addContract({ contract, label, kind, custom: { holder, set } });
        }}
      >
        <h2>Add a contract</h2>
        <input
          aria-label="Contract address"
          placeholder="Contract address, C…"
          value={contract}
          onChange={(event) => setContract(event.target.value)}
        />
        <input
          aria-label="What you call it"
          placeholder="What you call it"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <select aria-label="Kind" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">Work out the kind</option>
          {ADAPTERS.map((adapter) => (
            <option key={adapter.kind} value={adapter.kind}>
              {adapter.name}
            </option>
          ))}
          <option value="custom">Other function names…</option>
        </select>
        {kind === 'custom' && (
          <>
            <input
              aria-label="Function that returns the admin"
              placeholder="returns admin, e.g. manager"
              value={holder}
              onChange={(event) => setHolder(event.target.value)}
            />
            <input
              aria-label="Function that sets the admin"
              placeholder="sets admin, e.g. set_manager"
              value={set}
              onChange={(event) => setSet(event.target.value)}
            />
          </>
        )}
        <button disabled={!!busy || !contract}>Add to the list</button>
      </form>

      <details>
        <summary>Share or load the list</summary>
        <p className="small">The list holds contract addresses and names, no keys.</p>
        <button
          disabled={saved.entries.length === 0}
          onClick={() => {
            const text = JSON.stringify(saved.entries, null, 2);
            setFile(text);
            void navigator.clipboard.writeText(text).then(() => setCopied(true));
          }}
        >
          {copied ? 'Copied' : 'Copy this list'}
        </button>
        <textarea
          aria-label="List file"
          rows={5}
          value={file}
          placeholder="Paste a list here to load it"
          onChange={(event) => setFile(event.target.value)}
        />
        <button
          disabled={!!busy || !file}
          onClick={() => {
            try {
              actions.replaceList(parseList(file));
              setProblem('');
            } catch (error) {
              setProblem(messageOf(error));
            }
          }}
        >
          Load it
        </button>
        {problem && <p className="bad">{problem}</p>}
      </details>
    </section>
  );
}
