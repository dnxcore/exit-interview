import {
  Account,
  Address,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  authorizeEntry,
  nativeToScVal,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import { beforeAll, describe, expect, it } from 'vitest';
import { address } from '../../core/chain.ts';
import { itemValue, readApproval } from '../../core/handover.ts';
import type { Entry } from '../../core/list.ts';

// Approvals are built here by hand, without a network, so that each test can tamper with one part.
const passphrase = Networks.TESTNET;
const contractId = (byte: number) => StrKey.encodeContract(Buffer.alloc(32, byte));
const HANDOVER = contractId(1);
const ASSET = contractId(2);
const PAYROLL = contractId(3);
const leaver = Keypair.random();
const successor = Keypair.random();
const stranger = Keypair.random();

const entries: Entry[] = [
  { contract: ASSET, label: 'Test dollar', kind: 'asset' },
  { contract: PAYROLL, label: 'Payroll', kind: 'payroll' },
];
const LIVE_UNTIL = 5000;

const invocation = (
  contract: string,
  fn: string,
  args: xdr.ScVal[],
  subInvocations: xdr.SorobanAuthorizedInvocation[] = [],
) =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: fn,
        args,
      }),
    ),
    subInvocations,
  });

const newAdmin = () => address(successor.publicKey());
const leaverCalls = () => [
  invocation(ASSET, 'set_admin', [newAdmin()]),
  invocation(PAYROLL, 'transfer_ownership', [newAdmin(), xdr.ScVal.scvU32(LIVE_UNTIL)]),
];
const successorCalls = () => [invocation(PAYROLL, 'accept_ownership', [])];

interface Tamper {
  target?: string;
  fn?: string;
  leaverSubs?: xdr.SorobanAuthorizedInvocation[];
  successorSubs?: xdr.SorobanAuthorizedInvocation[];
  signer?: Keypair;
  opSource?: string;
  signEnvelope?: boolean;
  extraOperation?: boolean;
}

async function approvalXdr(tamper: Tamper = {}): Promise<string> {
  const target = tamper.target ?? HANDOVER;
  const fn = tamper.fn ?? 'hand_over';
  const args = [
    address(leaver.publicKey()),
    newAdmin(),
    xdr.ScVal.scvVec(entries.map((entry) => itemValue(entry, LIVE_UNTIL))),
  ];
  const signer = tamper.signer ?? successor;
  const own = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: invocation(target, fn, args, tamper.leaverSubs ?? leaverCalls()),
  });
  const theirs = await authorizeEntry(
    new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(signer.publicKey()).toScAddress(),
          nonce: 7n,
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: invocation(target, fn, args, tamper.successorSubs ?? successorCalls()),
    }),
    signer,
    1234,
    passphrase,
  );
  const builder = new TransactionBuilder(new Account(successor.publicKey(), '41'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: target,
        function: fn,
        args,
        source: tamper.opSource ?? leaver.publicKey(),
        auth: [own, theirs],
      }),
    )
    .setTimeout(3600);
  if (tamper.extraOperation) builder.addOperation(Operation.bumpSequence({ bumpTo: '99' }));
  const tx = builder.build();
  if (tamper.signEnvelope !== false) tx.sign(successor);
  return tx.toXDR();
}

const read = async (tamper?: Tamper) =>
  readApproval(await approvalXdr(tamper), HANDOVER, passphrase);

const theft = () =>
  invocation(ASSET, 'transfer', [
    address(leaver.publicKey()),
    address(stranger.publicKey()),
    nativeToScVal(1n, { type: 'i128' }),
  ]);

describe('readApproval', () => {
  let good: Awaited<ReturnType<typeof read>>;
  beforeAll(async () => {
    good = await read();
  });

  it('reads who hands over what to whom', () => {
    expect(good.leaver).toBe(leaver.publicKey());
    expect(good.successor).toBe(successor.publicKey());
    expect(good.items.map((item) => item.contract)).toEqual([ASSET, PAYROLL]);
    expect(good.items[1]!.method).toEqual([
      'OfferAccept',
      'transfer_ownership',
      'accept_ownership',
      LIVE_UNTIL,
    ]);
    expect(good.validUntilLedger).toBe(1234);
    expect(good.sequence).toBe('42');
  });

  it('refuses a transfer hidden among the leaver’s calls', async () => {
    await expect(read({ leaverSubs: [...leaverCalls(), theft()] })).rejects.toThrow(
      'more than changing its admin',
    );
  });

  it('refuses a call nested under an admin change', async () => {
    const nested = invocation(ASSET, 'set_admin', [newAdmin()], [theft()]);
    await expect(read({ leaverSubs: [nested] })).rejects.toThrow('more than changing its admin');
  });

  it('refuses a change to a different new admin', async () => {
    const other = invocation(ASSET, 'set_admin', [address(stranger.publicKey())]);
    await expect(read({ leaverSubs: [other] })).rejects.toThrow('more than changing its admin');
  });

  it('refuses extra calls asked of the new admin', async () => {
    await expect(read({ successorSubs: [theft()] })).rejects.toThrow(
      'more than changing its admin',
    );
  });

  it('refuses a third signer', async () => {
    await expect(read({ signer: stranger })).rejects.toThrow('neither the leaver nor');
  });

  it('refuses a different contract or function', async () => {
    await expect(read({ target: contractId(9) })).rejects.toThrow('other than the handover');
    await expect(read({ fn: 'take_over' })).rejects.toThrow('other than hand_over');
  });

  it('refuses when someone other than the leaver is the one handing over', async () => {
    await expect(read({ opSource: stranger.publicKey() })).rejects.toThrow('the leaver is not');
  });

  it('refuses a second operation riding along', async () => {
    await expect(read({ extraOperation: true })).rejects.toThrow('not a single contract call');
  });

  it('refuses without the new admin’s signature, or on another network', async () => {
    await expect(read({ signEnvelope: false })).rejects.toThrow('signature');
    const signed = await approvalXdr();
    expect(() => readApproval(signed, HANDOVER, Networks.PUBLIC)).toThrow();
  });

  it('refuses text that is not a transaction', () => {
    expect(() => readApproval('hello', HANDOVER, passphrase)).toThrow('not an approval');
  });
});

describe('itemValue', () => {
  it('encodes a one-step change the way the contract’s Item struct expects', () => {
    expect(scValToNative(itemValue(entries[0]!, LIVE_UNTIL))).toEqual({
      contract: ASSET,
      holder: 'admin',
      method: ['Set', 'set_admin'],
    });
  });
});
