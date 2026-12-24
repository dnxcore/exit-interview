import {
  Address,
  Keypair,
  Operation,
  TransactionBuilder,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import { address, messageOf, refusal, type Chain, type Refusal, type Submitted } from './chain.ts';
import { adapterFor, readHolder, shortened, type Entry } from './list.ts';
import type { Signer } from './signer.ts';

const LEDGERS_PER_DAY = 17_280;
const APPROVAL_LASTS_SECONDS = 24 * 60 * 60;
/** How long an OpenZeppelin ownership offer stays open. It is accepted in the same transaction. */
const OFFER_LASTS_LEDGERS = 30 * LEDGERS_PER_DAY;

/** The names of `Error` in the handover contract. */
export const HANDOVER_ERRORS: Record<number, string> = {
  1: 'the list is empty',
  2: 'the leaver and the new admin are the same key',
  3: 'a contract on the list is not held by the leaver',
  4: 'a contract accepted the call but did not change its admin',
};

export interface ApprovalItem {
  contract: string;
  holder: string;
  method: ['Set', string] | ['OfferAccept', string, string, number];
}

/**
 * The handover transaction as the new admin signed it. It moves nothing until the leaver adds the
 * second signature. It is safe to send to them over chat: it holds no secret.
 */
export interface Approval {
  xdr: string;
  leaver: string;
  successor: string;
  items: ApprovalItem[];
  expiresAt: Date;
  validUntilLedger: number;
  sequence: string;
}

export interface Plan {
  leaver: string;
  successor: string;
  entries: Entry[];
}

/** Step one: the new admin approves the list and signs. */
export async function approve(
  chain: Chain,
  handoverId: string,
  { leaver, successor, entries }: Plan,
  signer: Signer,
): Promise<Approval> {
  if (signer.publicKey !== successor) throw new Error('The new admin has to sign with their key.');
  if (leaver === successor) throw new Error('The leaver and the new admin need different keys.');
  if (entries.length === 0) throw new Error('The list is empty.');
  const elsewhere = await notHeldBy(chain, entries, leaver);
  if (elsewhere.length > 0) {
    throw new Error(
      `The leaver does not hold ${elsewhere.join(', ')}. Take those off the list first.`,
    );
  }

  const latest = await chain.latestLedger();
  const items = entries.map((entry) => itemValue(entry, latest + OFFER_LASTS_LEDGERS));
  const args = [address(leaver), address(successor), xdr.ScVal.scvVec(items)];
  const build = async (auth?: xdr.SorobanAuthorizationEntry[]) =>
    (await chain.builder(successor, APPROVAL_LASTS_SECONDS))
      .addOperation(
        Operation.invokeContractFunction({
          contract: handoverId,
          function: 'hand_over',
          args,
          source: leaver,
          auth,
        }),
      )
      .build();

  const requested = (await chain.simulate(await build())).result?.auth ?? [];
  const expected = readCall(await build(requested), handoverId);
  // Nobody signs before the request has been checked against the list.
  checkRequested(requested, expected);

  const validUntil = latest + LEDGERS_PER_DAY;
  const auth = await Promise.all(
    requested.map((entry) =>
      entry.credentials.type === 'sorobanCredentialsSourceAccount'
        ? entry
        : signer.signAuthEntry(entry, validUntil),
    ),
  );
  const ready = await chain.prepare(await build(auth));
  const signed = await signer.signTransaction(ready.toXDR());
  return readApproval(signed, handoverId, chain.network.passphrase);
}

/**
 * Decodes an approval and refuses anything but a handover: one call to the handover contract, sent
 * by the new admin, that asks each party only for the admin changes on the list.
 */
export function readApproval(
  transactionXdr: string,
  handoverId: string,
  passphrase: string,
): Approval {
  let tx;
  try {
    tx = TransactionBuilder.fromXDR(transactionXdr.trim(), passphrase);
  } catch {
    throw new Error('That is not an approval. Paste the whole code the new admin sent.');
  }
  if (!('source' in tx)) throw new Error('A fee-bump transaction is not an approval.');
  const call = readCall(tx, handoverId);
  checkRequested((tx.operations[0] as { auth?: xdr.SorobanAuthorizationEntry[] }).auth ?? [], call);

  const successorKey = Keypair.fromPublicKey(call.successor);
  const hash = tx.hash();
  if (!tx.signatures.some((s) => successorKey.verify(hash, s.signature))) {
    throw new Error('This approval does not carry the new admin’s signature for this network.');
  }
  const addressEntry = (tx.operations[0] as { auth: xdr.SorobanAuthorizationEntry[] }).auth.find(
    (entry) => entry.credentials.type !== 'sorobanCredentialsSourceAccount',
  )!;

  return {
    xdr: tx.toXDR(),
    leaver: call.leaver,
    successor: call.successor,
    items: call.items,
    expiresAt: new Date(Number(tx.timeBounds?.maxTime ?? 0) * 1000),
    validUntilLedger: credentialsOf(addressEntry).signatureExpirationLedger,
    sequence: tx.sequence,
  };
}

/** Why an approval would not go through if sent now, or `null` if it should. */
export async function approvalProblem(
  chain: Chain,
  approval: Approval,
  entries: Entry[],
): Promise<{ problem: string; canStillSend: boolean } | null> {
  if (Date.now() > approval.expiresAt.getTime()) {
    return { problem: 'The approval has expired. Ask for a new one.', canStillSend: false };
  }
  if ((await chain.latestLedger()) >= approval.validUntilLedger) {
    return { problem: 'The approval has expired. Ask for a new one.', canStillSend: false };
  }
  const account = await chain.server.getAccount(approval.successor);
  if (BigInt(account.sequenceNumber()) + 1n !== BigInt(approval.sequence)) {
    return {
      problem:
        'The new admin has sent another transaction since approving, so this approval is used up. Ask for a new one.',
      canStillSend: false,
    };
  }
  const listed = entries.filter((e) => approval.items.some((i) => i.contract === e.contract));
  const elsewhere = await notHeldBy(chain, listed, approval.leaver);
  if (elsewhere.length > 0) {
    return {
      problem: `The leaver no longer holds ${elsewhere.join(', ')}. Sent now, the handover fails and moves nothing.`,
      canStillSend: true,
    };
  }
  return null;
}

export interface Outcome {
  hash: string;
  ledger: number;
  moved: boolean;
  /** Set when nothing moved. */
  refusal?: Refusal;
}

/** Step two: the leaver adds the second signature and the transaction is sent. */
export async function handOver(chain: Chain, approval: Approval, leaver: Signer): Promise<Outcome> {
  if (leaver.publicKey !== approval.leaver) {
    throw new Error(`This approval is for the key ${shortened(approval.leaver)}.`);
  }
  const signed = await leaver.signTransaction(approval.xdr);
  const submitted: Submitted = await chain.submit(chain.parse(signed));
  const outcome: Outcome = {
    hash: submitted.hash,
    ledger: submitted.ledger,
    moved: submitted.succeeded,
  };
  if (!submitted.succeeded) {
    const why = refusal(submitted);
    const known = why.contractError ? HANDOVER_ERRORS[why.contractError] : undefined;
    outcome.refusal = { ...why, message: known ?? why.message };
  }
  return outcome;
}

async function notHeldBy(chain: Chain, entries: Entry[], holder: string): Promise<string[]> {
  const results = await Promise.all(
    entries.map(async (entry) => {
      try {
        return (await readHolder(chain, entry)) === holder ? null : entry.label;
      } catch (error) {
        throw new Error(`Could not read ${entry.label}: ${messageOf(error)}`);
      }
    }),
  );
  return results.filter((label): label is string => label !== null);
}

/** The list line as the contract's `Item` struct. Struct fields travel as a map sorted by name. */
export function itemValue(entry: Entry, offerLiveUntil: number): xdr.ScVal {
  const { holder, method } = adapterFor(entry);
  const symbol = (value: string) => xdr.ScVal.scvSymbol(value);
  const methodValue =
    method.type === 'set'
      ? [symbol('Set'), symbol(method.set)]
      : [
          symbol('OfferAccept'),
          symbol(method.offer),
          symbol(method.accept),
          xdr.ScVal.scvU32(offerLiveUntil),
        ];
  return xdr.ScVal.scvMap(
    [
      ['contract', address(entry.contract)],
      ['holder', symbol(holder)],
      ['method', xdr.ScVal.scvVec(methodValue)],
    ].map(
      ([key, val]) => new xdr.ScMapEntry({ key: symbol(key as string), val: val as xdr.ScVal }),
    ),
  );
}

interface Call {
  handoverId: string;
  leaver: string;
  successor: string;
  items: ApprovalItem[];
  args: xdr.ScVal[];
}

function readCall(tx: Transaction, handoverId: string): Call {
  const refuse = (why: string): never => {
    throw new Error(`Refusing to sign: ${why}.`);
  };
  const [operation, ...others] = tx.operations;
  if (others.length > 0 || operation?.type !== 'invokeHostFunction') {
    return refuse('this is not a single contract call');
  }
  if (operation.func.type !== 'hostFunctionTypeInvokeContract') {
    return refuse('this is not a contract call');
  }
  const { contractAddress, functionName, args } = operation.func.invokeContract;
  if (Address.fromScAddress(contractAddress).toString() !== handoverId) {
    return refuse('it calls a contract other than the handover contract');
  }
  if (functionName.toString() !== 'hand_over' || args.length !== 3) {
    return refuse('it calls something other than hand_over');
  }
  const [leaver, successor, items] = args.map((arg) => scValToNative(arg)) as [
    string,
    string,
    ApprovalItem[],
  ];
  if (operation.source !== leaver) return refuse('the leaver is not the one handing over');
  if (tx.source !== successor) return refuse('the new admin is not the one sending it');
  if (leaver === successor) return refuse('the leaver and the new admin are the same key');
  return { handoverId, leaver, successor, items, args };
}

/** A call, reduced to a string that is equal only for the same function with the same arguments. */
function callKey(contractId: string, fn: string, args: xdr.ScVal[]): string {
  return [contractId, fn, ...args.map((arg) => arg.toXDR('base64'))].join(' ');
}

function handoverCalls(call: Call): { leaver: string[]; successor: string[] } {
  const leaver: string[] = [];
  const accepts: string[] = [];
  const newAdmin = address(call.successor);
  for (const { contract, method } of call.items) {
    if (method[0] === 'Set') {
      leaver.push(callKey(contract, method[1], [newAdmin]));
    } else {
      leaver.push(callKey(contract, method[1], [newAdmin, xdr.ScVal.scvU32(method[3])]));
      accepts.push(callKey(contract, method[2], []));
    }
  }
  // Some contracts also want the incoming admin's consent for the change itself.
  return { leaver, successor: [...accepts, ...leaver] };
}

function checkRequested(entries: xdr.SorobanAuthorizationEntry[], call: Call): void {
  const allowed = handoverCalls(call);
  const root = callKey(call.handoverId, 'hand_over', call.args);
  const seen = new Set<string>();
  for (const entry of entries) {
    const party =
      entry.credentials.type === 'sorobanCredentialsSourceAccount' ? 'leaver' : 'successor';
    if (party === 'successor') {
      const signer = Address.fromScAddress(credentialsOf(entry).address).toString();
      if (signer !== call.successor) {
        throw new Error(
          `Refusing to sign: it also needs a signature from ${shortened(signer)}, who is neither the leaver nor the new admin.`,
        );
      }
    }
    if (seen.has(party)) throw new Error('Refusing to sign: it asks one party to approve twice.');
    seen.add(party);
    if (describe(entry.rootInvocation) !== root) {
      throw new Error('Refusing to sign: the signature would cover a different call.');
    }
    for (const sub of entry.rootInvocation.subInvocations) {
      const key = describe(sub);
      if (!key || !allowed[party].includes(key) || sub.subInvocations.length > 0) {
        throw new Error(
          'Refusing to sign: a contract on the list asks for more than changing its admin.',
        );
      }
    }
  }
  if (!seen.has('leaver') || !seen.has('successor')) {
    throw new Error('Refusing to sign: both the leaver and the new admin have to approve.');
  }
}

function describe(invocation: xdr.SorobanAuthorizedInvocation): string | null {
  if (invocation.function.type !== 'sorobanAuthorizedFunctionTypeContractFn') return null;
  const { contractAddress, functionName, args } = invocation.function.contractFn;
  return callKey(Address.fromScAddress(contractAddress).toString(), functionName.toString(), args);
}

function credentialsOf(entry: xdr.SorobanAuthorizationEntry): xdr.SorobanAddressCredentials {
  const { credentials } = entry;
  if (credentials.type === 'sorobanCredentialsAddress') return credentials.address;
  if (credentials.type === 'sorobanCredentialsAddressV2') return credentials.addressV2;
  throw new Error('Refusing to sign: it uses a kind of signature this tool does not handle.');
}

/**
 * Moves one contract from one key to another, outside any handover. The demo uses it to make one
 * line of the list go stale after the new admin has approved, and to put it back.
 */
export async function changeAdmin(
  chain: Chain,
  entry: Entry,
  current: Signer,
  next: Signer,
): Promise<string> {
  const { method } = adapterFor(entry);
  const invoke = (signer: Signer, fn: string, args: xdr.ScVal[]) =>
    chain.run(
      signer,
      Operation.invokeContractFunction({ contract: entry.contract, function: fn, args }),
    );
  if (method.type === 'set') {
    return (await invoke(current, method.set, [address(next.publicKey)])).hash;
  }
  const liveUntil = (await chain.latestLedger()) + LEDGERS_PER_DAY;
  await invoke(current, method.offer, [address(next.publicKey), xdr.ScVal.scvU32(liveUntil)]);
  return (await invoke(next, method.accept, [])).hash;
}
