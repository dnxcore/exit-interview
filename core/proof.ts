import { Address, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { BID, SimulationError, refusal, withHeadroom, type Chain, type Refusal } from './chain.ts';
import { adapterFor, type Entry } from './list.ts';
import type { Probe } from './adapters/index.ts';
import type { Signer } from './signer.ts';

/** One admin call made with the old key, as recorded in a ledger. */
export interface Attempt {
  contract: string;
  says: string;
  fn: string;
  hash: string;
  ledger: number;
  succeeded: boolean;
  /** Set when the contract refused. */
  refusal?: Refusal;
}

/**
 * Sends a real admin-only call signed by `key`, and reports what the ledger said.
 *
 * The same code runs before and after a handover. Before, the call succeeds. After, the contract
 * asks for the new admin's signature, which the old key cannot give, and the transaction is
 * recorded as failed.
 *
 * A normal client would never send the second one: its simulation shows the call needs someone
 * else. Here the footprint and fees still come from that simulation, but the only approval attached
 * is the old key's own, so the refusal happens in a ledger where anyone can see it.
 */
export async function tryAdminCall(chain: Chain, entry: Entry, key: Signer): Promise<Attempt> {
  const liveUntil = (await chain.latestLedger()) + 17_280;
  let problem = '';
  for (const probe of adapterFor(entry).probes({ oldKey: key.publicKey, liveUntil })) {
    let simulation;
    try {
      const draft = (await chain.builder(key.publicKey)).addOperation(call(entry, probe)).build();
      simulation = await chain.simulate(draft);
    } catch (error) {
      if (!(error instanceof SimulationError)) throw error;
      problem = error.message;
      continue;
    }

    const invocation = simulation.result?.auth[0]?.rootInvocation ?? rootOf(entry, probe);
    const ownApproval = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: invocation,
    });
    const account = await chain.server.getAccount(key.publicKey);
    const tx = new TransactionBuilder(account, {
      fee: BID,
      networkPassphrase: chain.network.passphrase,
      sorobanData: withHeadroom(simulation.transactionData),
    })
      .addOperation(call(entry, probe, [ownApproval]))
      .setTimeout(180)
      .build();
    const submitted = await chain.submit(chain.parse(await key.signTransaction(tx.toXDR())));
    return {
      contract: entry.contract,
      says: probe.says,
      fn: probe.fn,
      hash: submitted.hash,
      ledger: submitted.ledger,
      succeeded: submitted.succeeded,
      refusal: submitted.succeeded ? undefined : refusal(submitted),
    };
  }
  throw new Error(`Could not build an admin call for ${entry.label}: ${problem}`);
}

const call = (entry: Entry, probe: Probe, auth?: xdr.SorobanAuthorizationEntry[]) =>
  Operation.invokeContractFunction({
    contract: entry.contract,
    function: probe.fn,
    args: probe.args,
    auth,
  });

const rootOf = (entry: Entry, probe: Probe) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(entry.contract).toScAddress(),
        functionName: probe.fn,
        args: probe.args,
      }),
    ),
    subInvocations: [],
  });
