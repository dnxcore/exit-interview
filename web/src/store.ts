import { Keypair } from '@stellar/stellar-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';
import { messageOf } from '../../core/chain.ts';
import { createDemoTeam } from '../../core/demo-team.ts';
import {
  approve,
  changeAdmin,
  handOver,
  readApproval,
  type Approval,
  type Outcome,
} from '../../core/handover.ts';
import {
  adapterFor,
  checkEntry,
  detectKind,
  readHolder,
  readIssuer,
  type AssetIssuer,
  type Entry,
} from '../../core/list.ts';
import { tryAdminCall, type Attempt } from '../../core/proof.ts';
import { keypairSigner, type Signer } from '../../core/signer.ts';
import { chain, deployment, network } from './env.ts';
import { connectFreighter, freighterSigner } from './wallet.ts';

export type Role = 'leaver' | 'successor';

export interface Person {
  name: string;
  address: string;
  /** `test`: a key made here. `freighter`: the wallet. `address`: they sign somewhere else. */
  kind: 'test' | 'freighter' | 'address';
  secret?: string;
}

export interface LogLine {
  at: number;
  text: string;
  hash?: string;
  ok: boolean;
}

/** Everything that survives a reload. Test keys only: nothing here has any value. */
export interface Saved {
  leaver: Person | null;
  successor: Person | null;
  entries: Entry[];
  approval: string | null;
  handover: Outcome | null;
  failed: Outcome | null;
  before: Record<string, Attempt>;
  after: Record<string, Attempt>;
  /** Set while one contract has been moved away to rehearse a failure. */
  spare: { secret: string; contract: string } | null;
  log: LogLine[];
}

const EMPTY: Saved = {
  leaver: null,
  successor: null,
  entries: [],
  approval: null,
  handover: null,
  failed: null,
  before: {},
  after: {},
  spare: null,
  log: [],
};

const STORAGE_KEY = `exit-interview:${network.name}:${deployment?.handover ?? 'none'}`;

function load(): Saved {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Saved) };
  } catch {
    return EMPTY;
  }
}

export function signerOf(person: Person | null): Signer | null {
  if (person?.kind === 'test' && person.secret) {
    return keypairSigner(person.secret, network.passphrase);
  }
  return person?.kind === 'freighter' ? freighterSigner(person.address) : null;
}

function parse(approval: string | null): Approval | null {
  if (!approval || !deployment) return null;
  try {
    return readApproval(approval, deployment.handover, network.passphrase);
  } catch {
    return null;
  }
}

export type Holder = { address: string } | { error: string };

export function useStore() {
  const [saved, setSaved] = useState(load);
  const [holders, setHolders] = useState<Record<string, Holder>>({});
  const [issuers, setIssuers] = useState<Record<string, AssetIssuer>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const working = useRef(false);

  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)), [saved]);

  const patch = useCallback((change: Partial<Saved> | ((s: Saved) => Partial<Saved>)) => {
    setSaved((s) => ({ ...s, ...(typeof change === 'function' ? change(s) : change) }));
  }, []);

  const note = useCallback(
    (text: string, ok: boolean, hash?: string) =>
      patch((s) => ({ log: [{ at: Date.now(), text, ok, hash }, ...s.log].slice(0, 100) })),
    [patch],
  );

  const refresh = useCallback(async (entries: Entry[]) => {
    await Promise.all(
      entries.map(async (entry) => {
        let holder: Holder;
        try {
          holder = { address: await readHolder(chain, entry) };
        } catch (problem) {
          holder = { error: messageOf(problem) };
        }
        setHolders((all) => ({ ...all, [entry.contract]: holder }));
        if (entry.kind !== 'asset') return;
        const issuer = await readIssuer(chain, entry.contract).catch(() => null);
        if (issuer) setIssuers((all) => ({ ...all, [entry.contract]: issuer }));
      }),
    );
  }, []);

  useEffect(() => void refresh(saved.entries), [saved.entries, refresh]);

  /** Runs one action at a time and shows what went wrong in words. */
  const act = useCallback(async (label: string, action: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      working.current = false;
      setBusy(null);
    }
  }, []);

  const needSigner = (role: Role): Signer => {
    const person = saved[role];
    const signer = signerOf(person);
    if (!signer) {
      throw new Error(
        `${person?.name ?? 'That person'}’s key is not here. They have to do this step on their own computer.`,
      );
    }
    return signer;
  };

  const plan = () => {
    if (!saved.leaver || !saved.successor)
      throw new Error('Say who is leaving and who takes over.');
    return {
      leaver: saved.leaver.address,
      successor: saved.successor.address,
      entries: saved.entries,
    };
  };

  const handoverId = () => {
    if (!deployment) throw new Error(`No handover contract on ${network.name}. See the README.`);
    return deployment.handover;
  };

  /** A change to the list or the people makes an earlier approval and its results meaningless. */
  const outdated = { approval: null, handover: null, failed: null, before: {}, after: {} } as const;

  /** Setting the key an approval was already made for keeps the approval. */
  const setPerson = (role: Role, person: Person) => {
    patch((s) => ({
      ...(s[role]?.address === person.address || parse(s.approval)?.[role] === person.address
        ? {}
        : outdated),
      [role]: person,
    }));
  };

  const actions = {
    startDemo: () =>
      act('Setting up', async () => {
        if (!deployment)
          throw new Error(`No handover contract on ${network.name}. See the README.`);
        const team = await createDemoTeam(chain, deployment, (step) => setBusy(step));
        setHolders({});
        patch({
          ...EMPTY,
          leaver: { name: 'Dev', address: team.leaver, kind: 'test', secret: team.leaverSecret },
          successor: {
            name: 'Sam',
            address: team.successor,
            kind: 'test',
            secret: team.successorSecret,
          },
          entries: team.entries,
        });
        note('Demo team ready: two test keys and five new contracts.', true);
      }),

    reset: () => {
      setError(null);
      setHolders({});
      setSaved(EMPTY);
    },

    newTestKey: (role: Role, name: string) =>
      act('Making a test key', async () => {
        const keypair = Keypair.random();
        await chain.fund(keypair.publicKey());
        setPerson(role, {
          name,
          address: keypair.publicKey(),
          kind: 'test',
          secret: keypair.secret(),
        });
      }),

    useFreighter: (role: Role, name: string) =>
      act('Waiting for Freighter', async () => {
        const address = await connectFreighter();
        await chain.fund(address);
        setPerson(role, { name, address, kind: 'freighter' });
      }),

    useAddress: (role: Role, name: string, address: string) =>
      act('Checking the address', async () => {
        const trimmed = address.trim();
        if (!(await chain.exists(trimmed))) {
          throw new Error(`There is no ${network.name} account at that address.`);
        }
        setPerson(role, { name, address: trimmed, kind: 'address' });
      }),

    rename: (role: Role, name: string) => {
      patch((s) => (s[role] ? { [role]: { ...s[role], name } } : {}));
    },

    /** An approval survives this: it names its own two keys, and is checked against them. */
    clearPerson: (role: Role) => patch({ [role]: null }),

    addContract: (draft: Entry) =>
      act('Reading the contract', async () => {
        const kind = draft.kind || (await detectKind(chain, draft.contract.trim()));
        if (!kind) {
          throw new Error(
            'Could not tell what kind of contract that is. Pick the kind and try again.',
          );
        }
        const entry = checkEntry({ ...draft, kind });
        if (saved.entries.some((e) => e.contract === entry.contract)) {
          throw new Error('That contract is already on the list.');
        }
        await readHolder(chain, entry);
        patch((s) => ({ ...outdated, entries: [...s.entries, entry] }));
      }),

    removeContract: (contract: string) =>
      patch((s) => ({ ...outdated, entries: s.entries.filter((e) => e.contract !== contract) })),

    replaceList: (entries: Entry[]) => {
      setHolders({});
      patch({ ...outdated, entries });
    },

    refresh: () => act('Reading the ledger', () => refresh(saved.entries)),

    approve: () =>
      act('Collecting the approval', async () => {
        const approval = await approve(chain, handoverId(), plan(), needSigner('successor'));
        patch({ approval: approval.xdr, handover: null, failed: null });
        note(`${saved.successor?.name} approved the handover. Nothing has moved yet.`, true);
      }),

    openApproval: (text: string) =>
      act('Reading the approval', async () => {
        const approval = readApproval(text, handoverId(), network.passphrase);
        if (saved.leaver && saved.leaver.address !== approval.leaver) {
          throw new Error('That approval hands over from a different key than the one set here.');
        }
        const known = new Map(saved.entries.map((e) => [e.contract, e]));
        const entries = await Promise.all(
          approval.items.map(async (item) => {
            const listed = known.get(item.contract);
            if (listed) return listed;
            const kind = await detectKind(chain, item.contract);
            const [tag, set] = item.method;
            return checkEntry(
              kind || tag !== 'Set'
                ? { contract: item.contract, kind: kind ?? 'ownable' }
                : {
                    contract: item.contract,
                    kind: 'custom',
                    custom: { holder: item.holder, set },
                  },
            );
          }),
        );
        patch({
          approval: approval.xdr,
          handover: null,
          failed: null,
          entries,
          successor: saved.successor ?? {
            name: 'New admin',
            address: approval.successor,
            kind: 'address',
          },
        });
      }),

    handOver: (approval: Approval) =>
      act('Handing over', async () => {
        const outcome = await handOver(chain, approval, needSigner('leaver'));
        // The approval is spent either way: its sequence number has been used.
        if (outcome.moved) {
          patch({ approval: null, handover: outcome, failed: null });
          note(`Handover: ${approval.items.length} contracts moved.`, true, outcome.hash);
        } else {
          patch({ approval: null, failed: outcome });
          note(
            `Handover failed and moved nothing: ${outcome.refusal?.message}.`,
            false,
            outcome.hash,
          );
        }
        await refresh(saved.entries);
      }),

    moveAway: () =>
      act('Moving one contract to a spare key', async () => {
        const entry = [...saved.entries].reverse().find((e) => adapterFor(e).method.type === 'set');
        if (!entry) throw new Error('The rehearsal needs a contract with a one-step admin change.');
        const spare = Keypair.random();
        await chain.fund(spare.publicKey());
        const hash = await changeAdmin(
          chain,
          entry,
          needSigner('leaver'),
          keypairSigner(spare, network.passphrase),
        );
        patch({ spare: { secret: spare.secret(), contract: entry.contract } });
        note(`${entry.label} was moved to a spare key, behind the approval’s back.`, true, hash);
        await refresh(saved.entries);
      }),

    moveBack: () =>
      act('Putting it back', async () => {
        const entry = saved.entries.find((e) => e.contract === saved.spare?.contract);
        if (!entry || !saved.spare) return;
        const hash = await changeAdmin(
          chain,
          entry,
          keypairSigner(saved.spare.secret, network.passphrase),
          needSigner('leaver'),
        );
        patch({ spare: null });
        note(`${entry.label} is back with ${saved.leaver?.name}.`, true, hash);
        await refresh(saved.entries);
      }),

    tryOldKey: (when: 'before' | 'after') =>
      act('Sending the admin calls', async () => {
        const key = needSigner('leaver');
        patch({ [when]: {} });
        for (const [i, entry] of saved.entries.entries()) {
          setBusy(
            `Trying ${saved.leaver?.name}’s key on ${entry.label} (${i + 1} of ${saved.entries.length})`,
          );
          const attempt = await tryAdminCall(chain, entry, key);
          patch((s) => ({ [when]: { ...s[when], [entry.contract]: attempt } }));
          note(
            `${saved.leaver?.name}’s key tried to ${attempt.says} (${entry.label}): ${
              attempt.succeeded ? 'accepted' : 'refused'
            }.`,
            attempt.succeeded === (when === 'before'),
            attempt.hash,
          );
        }
        await refresh(saved.entries);
      }),
  };

  const approval = parse(saved.approval);

  return { saved, approval, holders, issuers, busy, error, actions };
}

export type Store = ReturnType<typeof useStore>;
