import {
  Address,
  Asset,
  Keypair,
  Operation,
  SorobanDataBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk';
import { address, type Chain } from './chain.ts';
import type { Deployment } from './deployment.ts';
import type { Entry } from './list.ts';
import { keypairSigner, type Signer } from './signer.ts';

const LEDGERS_PER_DAY = 17_280;
/** Demo contracts stay on the ledger at least this long. */
const KEEP_DAYS = 150;

export interface DemoTeam {
  leaver: string;
  successor: string;
  /** Test keys. Kept in the browser or printed nowhere; worth nothing outside this network. */
  leaverSecret: string;
  successorSecret: string;
  entries: Entry[];
}

/**
 * Two fresh keys and five fresh contracts held by the first of them: two asset contracts and three
 * small contracts of our own. Takes about half a minute on testnet.
 */
export async function createDemoTeam(
  chain: Chain,
  deployment: Deployment,
  step: (message: string) => void = () => {},
): Promise<DemoTeam> {
  const { passphrase } = chain.network;
  const leaver = Keypair.random();
  const successor = Keypair.random();
  const issuers = [Keypair.random(), Keypair.random()] as const;
  const leaverSigner = keypairSigner(leaver, passphrase);
  const codes = ['TESTUSD', 'TEAM'] as const;
  const assets = [
    new Asset(codes[0], issuers[0].publicKey()),
    new Asset(codes[1], issuers[1].publicKey()),
  ] as const;
  const sacs = [assets[0].contractId(passphrase), assets[1].contractId(passphrase)] as const;

  step('Funding two test keys and two asset issuers');
  await Promise.all([leaver, successor, ...issuers].map((kp) => chain.fund(kp.publicKey())));

  step('Creating two asset contracts with the leaver as admin');
  const issuerSigners = issuers.map((kp) => keypairSigner(kp, passphrase)) as [Signer, Signer];
  await Promise.all(
    issuerSigners.map(async (issuer, i) => {
      await chain.run(issuer, Operation.createStellarAssetContract({ asset: assets[i]! }));
      await chain.run(
        issuer,
        Operation.invokeContractFunction({
          contract: sacs[i]!,
          function: 'set_admin',
          args: [address(leaver.publicKey())],
        }),
      );
    }),
  );

  step('Deploying the treasury, payroll and fee switch');
  let treasury = '';
  let payroll = '';
  let fees = '';
  await Promise.all([
    (async () => {
      treasury = await chain.deploy(issuerSigners[0], deployment.wasm.treasury, [
        address(leaver.publicKey()),
        address(sacs[0]),
      ]);
    })(),
    (async () => {
      payroll = await chain.deploy(issuerSigners[1], deployment.wasm.payroll, [
        address(leaver.publicKey()),
      ]);
      fees = await chain.deploy(issuerSigners[1], deployment.wasm.feeSwitch, [
        address(leaver.publicKey()),
        nativeToScVal(30, { type: 'u32' }),
      ]);
    })(),
    (async () => {
      // Trustlines, so that the leaver can receive both assets.
      for (const asset of assets) {
        await chain.run(leaverSigner, Operation.changeTrust({ asset }));
      }
    })(),
  ]);

  step('Locking the issuer accounts, so only the asset admin can mint');
  await Promise.all(
    issuerSigners.map((issuer) => chain.run(issuer, Operation.setOptions({ masterWeight: 0 }))),
  );

  step('Putting 10,000 test dollars in the treasury');
  await chain.run(
    leaverSigner,
    Operation.invokeContractFunction({
      contract: sacs[0],
      function: 'mint',
      args: [address(treasury), nativeToScVal(10_000_0000000n, { type: 'i128' })],
    }),
  );

  step(`Keeping everything on the ledger for ${KEEP_DAYS} days`);
  await extendLife(chain, leaverSigner, [
    instanceKey(sacs[0]),
    instanceKey(sacs[1]),
    balanceKey(sacs[0], treasury),
  ]);

  return {
    leaver: leaver.publicKey(),
    successor: successor.publicKey(),
    leaverSecret: leaver.secret(),
    successorSecret: successor.secret(),
    entries: [
      { contract: sacs[0], label: 'Test dollar', kind: 'asset' },
      { contract: sacs[1], label: 'Team token', kind: 'asset' },
      { contract: treasury, label: 'Treasury', kind: 'treasury' },
      { contract: payroll, label: 'Payroll', kind: 'payroll' },
      { contract: fees, label: 'Fee switch', kind: 'fee-switch' },
    ],
  };
}

/** Contracts written by this repo extend themselves; asset contracts need it done for them. */
export async function extendLife(chain: Chain, payer: Signer, keys: xdr.LedgerKey[]) {
  const builder = await chain.builder(payer.publicKey);
  const tx = builder
    .addOperation(Operation.extendFootprintTtl({ extendTo: KEEP_DAYS * LEDGERS_PER_DAY }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .build();
  const signed = await payer.signTransaction((await chain.prepare(tx)).toXDR());
  const { succeeded, hash } = await chain.submit(chain.parse(signed));
  if (!succeeded) throw new Error(`Could not extend the contracts' lifetime (${hash}).`);
}

export const instanceKey = (contractId: string) =>
  dataKey(contractId, xdr.ScVal.scvLedgerKeyContractInstance());

const balanceKey = (assetContract: string, holder: string) =>
  dataKey(assetContract, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Balance'), address(holder)]));

const dataKey = (contractId: string, key: xdr.ScVal) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
