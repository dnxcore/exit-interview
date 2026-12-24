import { deployment, network } from './env.ts';
import { useStore } from './store.ts';
import { Doors } from './ui/Doors.tsx';
import { ListTools } from './ui/ListTools.tsx';
import { Log } from './ui/Log.tsx';
import { OpenApproval } from './ui/OpenApproval.tsx';
import { People } from './ui/People.tsx';
import { Steps } from './ui/Steps.tsx';

export function App() {
  const store = useStore();
  const { saved, busy, error, actions } = store;
  const started = saved.leaver || saved.successor || saved.entries.length > 0;

  return (
    <>
      <header className="top">
        <h1>Exit Interview</h1>
        <p>Hand over every contract a leaver controls, in one transaction.</p>
        <span className="badge">Stellar {network.name} · test keys only</span>
        {started && (
          <button className="quiet" onClick={actions.reset} disabled={Boolean(busy)}>
            Start over
          </button>
        )}
      </header>

      <div className="status" role="status">
        {busy && (
          <span className="working">
            <i aria-hidden="true" /> {busy}…
          </span>
        )}
        {error && !busy && <span className="problem">{error}</span>}
      </div>

      <main>
        {!deployment && (
          <p className="problem">
            There is no handover contract recorded for {network.name}. Run{' '}
            <code>npm run deploy</code>.
          </p>
        )}

        {!started && (
          <section className="welcome">
            <h2>Someone who holds your contracts’ keys is leaving.</h2>
            <p>
              List the contracts. The new admin approves, the leaver signs, and every one of them
              moves in a single transaction, or none does. Then the old key tries an admin action on
              each, and the refusals are recorded on the ledger.
            </p>
            <button className="primary big" onClick={actions.startDemo} disabled={Boolean(busy)}>
              Set up a demo team
            </button>
            <p className="small">
              Makes two test keys and five new contracts on {network.name}. Takes under a minute. Or
              set up your own team and contracts below.
            </p>
          </section>
        )}

        <People store={store} />
        <Doors store={store} />
        {saved.entries.length > 0 ? <Steps store={store} /> : <OpenApproval store={store} />}
        <ListTools store={store} />
        <Log lines={saved.log} />
      </main>
    </>
  );
}
