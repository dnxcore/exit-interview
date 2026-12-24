import { useEffect, useState } from 'react';
import { approvalProblem } from '../../../core/handover.ts';
import { chain, network } from '../env.ts';
import { signerOf, type Store } from '../store.ts';
import { Link } from './Link.tsx';
import { OpenApproval } from './OpenApproval.tsx';

/** Approve, hand over, prove: the three things that happen, left to right. */
export function Steps({ store }: { store: Store }) {
  return (
    <section className="steps" aria-label="The handover">
      <Approve store={store} />
      <HandOver store={store} />
      <Prove store={store} />
    </section>
  );
}

/** `<their-identity>` is the name the leaver gave their key in the CLI. */
const cliCommand = (xdr: string) =>
  `stellar tx sign --sign-with-key <their-identity> --network ${network.name} ${xdr} | stellar tx send --network ${network.name}`;

const count = (n: number) => (n === 1 ? '1 contract' : `${n} contracts`);

function Approve({ store }: { store: Store }) {
  const { saved, approval, holders, busy, actions } = store;
  const { leaver, successor, entries, handover } = saved;
  const [copied, setCopied] = useState(false);
  const elsewhere = entries.filter((entry) => {
    const holder = holders[entry.contract];
    return holder && 'address' in holder && holder.address !== leaver?.address;
  });
  const here = signerOf(successor) !== null;

  return (
    <div className="step">
      <h2>
        <i>1</i> Approve
      </h2>
      {handover ? (
        <p>{successor?.name} approved, and the handover has happened.</p>
      ) : approval ? (
        <>
          <p className="good">
            {successor?.name} signed a handover of {count(approval.items.length)}. Nothing has
            moved.
          </p>
          <button
            onClick={() => {
              void navigator.clipboard.writeText(approval.xdr).then(() => setCopied(true));
            }}
          >
            {copied ? 'Copied' : `Copy it for ${leaver?.name ?? 'the leaver'}`}
          </button>
          <p className="small">Good until {approval.expiresAt.toLocaleString()}.</p>
        </>
      ) : (
        <>
          <p>
            The new admin agrees first, so nobody hands control to a mistyped address. Their
            signature moves nothing on its own.
          </p>
          <button
            className="primary"
            onClick={actions.approve}
            disabled={!!busy || !here || !leaver || elsewhere.length > 0}
          >
            Approve as {successor?.name ?? 'the new admin'}
          </button>
          {elsewhere.length > 0 && (
            <p className="small">
              {leaver?.name} does not hold {elsewhere.map((e) => e.label).join(', ')}.
            </p>
          )}
          <OpenApproval store={store} />
        </>
      )}
    </div>
  );
}

function HandOver({ store }: { store: Store }) {
  const { saved, approval, holders, busy, actions } = store;
  const { leaver, successor, handover, failed, spare, entries } = saved;
  const [problem, setProblem] = useState<Awaited<ReturnType<typeof approvalProblem>>>(null);
  const here = signerOf(leaver) !== null;
  const spareEntry = entries.find((entry) => entry.contract === spare?.contract);
  const movable = [...entries]
    .reverse()
    .find((entry) => entry.kind !== 'payroll' && entry.kind !== 'ownable');

  const approvalXdr = approval?.xdr;
  useEffect(() => {
    let current = true;
    setProblem(null);
    if (approval) {
      void approvalProblem(chain, approval, entries).then((found) => current && setProblem(found));
    }
    return () => void (current = false);
    // Holders are a dependency so that the warning follows what the ledger says.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approvalXdr, holders]);

  return (
    <div className="step">
      <h2>
        <i>2</i> Hand over
      </h2>
      {handover ? (
        <p className="good" data-testid="handover-result">
          All moved in one transaction, two signatures.{' '}
          <Link kind="tx" id={handover.hash}>
            See it ↗
          </Link>
        </p>
      ) : (
        <>
          {failed && !approval && (
            <p className="bad" data-testid="handover-failed">
              Failed on the ledger and moved nothing: {failed.refusal?.message}.{' '}
              <Link kind="tx" id={failed.hash}>
                See it ↗
              </Link>
            </p>
          )}
          {approval ? (
            <>
              {problem ? (
                <p className="bad">
                  {problem.problem.replace('The leaver', leaver?.name ?? 'The leaver')}
                </p>
              ) : (
                <p>
                  Adds {leaver?.name ?? 'the leaver'}’s signature to {successor?.name}’s and sends
                  one transaction. All {approval.items.length} move, or none.
                </p>
              )}
              <button
                className="primary"
                onClick={() => actions.handOver(approval)}
                disabled={!!busy || !here || problem?.canStillSend === false}
              >
                {problem ? 'Send it anyway' : `Hand over as ${leaver?.name ?? 'the leaver'}`}
              </button>
              {!here && (
                <>
                  <p className="small">
                    {leaver?.name ?? 'The leaver'} signs on their own computer: they open the copied
                    approval there, or sign and send it with the Stellar CLI.
                  </p>
                  <button
                    onClick={() => void navigator.clipboard.writeText(cliCommand(approval.xdr))}
                  >
                    Copy the CLI command
                  </button>
                </>
              )}
            </>
          ) : (
            !failed && <p>Waits for the new admin’s approval.</p>
          )}
          {spare ? (
            <button onClick={actions.moveBack} disabled={!!busy}>
              Put {spareEntry?.label} back
            </button>
          ) : (
            approval &&
            movable &&
            here && (
              <button className="quiet" onClick={actions.moveAway} disabled={!!busy}>
                Rehearse a failure: move {movable.label} away first
              </button>
            )
          )}
        </>
      )}
    </div>
  );
}

function Prove({ store }: { store: Store }) {
  const { saved, busy, actions } = store;
  const { leaver, handover, entries } = saved;
  const here = signerOf(leaver) !== null;
  const after = entries.map((e) => saved.after[e.contract]).filter((a) => a !== undefined);
  const refused = after.filter((a) => !a.succeeded).length;
  const before = entries.map((e) => saved.before[e.contract]).filter((a) => a !== undefined);
  const name = leaver?.name ?? 'the leaver';

  return (
    <div className="step">
      <h2>
        <i>3</i> Prove it
      </h2>
      {handover ? (
        <>
          <p>
            {name}’s key now sends a real admin call to each contract. Every one should be recorded
            as failed.
          </p>
          <button
            className="primary"
            onClick={() => actions.tryOldKey('after')}
            disabled={!!busy || !here}
          >
            Try {name}’s key on all {entries.length}
          </button>
          {after.length > 0 && (
            <p
              className={after.some((a) => a.succeeded) ? 'bad' : 'good'}
              data-testid="proof-summary"
            >
              {refused} of {entries.length} refused on the ledger.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            Optional control: the same calls, sent now, go through. That shows the later refusals
            come from the handover.
          </p>
          <button onClick={() => actions.tryOldKey('before')} disabled={!!busy || !here}>
            Check what {name}’s key can do now
          </button>
          {before.length > 0 && (
            <p className="small" data-testid="control-summary">
              {before.filter((a) => a.succeeded).length} of {entries.length} accepted.
            </p>
          )}
        </>
      )}
    </div>
  );
}
