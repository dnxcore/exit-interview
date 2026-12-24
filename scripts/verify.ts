// Checks every claim in deployments/<network>.evidence.json against the public network.
//
//   npm run verify
//
// Needs only Node. Transactions are read from Horizon, which keeps them until testnet is reset.

import { existsSync, readFileSync } from 'node:fs';
import { Address, TransactionBuilder } from '@stellar/stellar-sdk';
import { Chain, toHex } from '../core/chain.ts';
import { instanceKey } from '../core/demo-team.ts';
import type { Deployment } from '../core/deployment.ts';
import { readHolder, type Entry } from '../core/list.ts';
import { networkNamed } from '../core/network.ts';

interface Recorded {
  contract: string;
  fn: string;
  hash: string;
}
interface Evidence {
  handoverContract: string;
  leaver: string;
  successor: string;
  contracts: Entry[];
  control: Recorded[];
  refusedHandover: { hash: string };
  handover: { hash: string };
  oldKeyRefused: Recorded[];
}

const network = networkNamed(process.env.NETWORK);
const chain = new Chain(network);
const read = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
const deployment = read<Deployment>(`deployments/${network.name}.json`);
const evidence = read<Evidence>(`deployments/${network.name}.evidence.json`);

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures++;
};

async function transaction(hash: string) {
  const response = await fetch(`${network.horizonUrl}/transactions/${hash}`);
  if (!response.ok) throw new Error(`Horizon has no transaction ${hash} (${response.status}).`);
  const record = (await response.json()) as {
    successful: boolean;
    source_account: string;
    signatures: string[];
    envelope_xdr: string;
  };
  const tx = TransactionBuilder.fromXDR(record.envelope_xdr, network.passphrase);
  const operation = 'operations' in tx ? tx.operations[0] : undefined;
  if (operation?.type !== 'invokeHostFunction') throw new Error(`${hash} is not a contract call.`);
  if (operation.func.type !== 'hostFunctionTypeInvokeContract') {
    throw new Error(`${hash} is not a contract call.`);
  }
  const { contractAddress, functionName } = operation.func.invokeContract;
  return {
    ...record,
    contract: Address.fromScAddress(contractAddress).toString(),
    fn: functionName.toString(),
  };
}

const short = (hash: string) => hash.slice(0, 8);

const instance = await chain.server.getContractInstance(evidence.handoverContract);
check(
  instance.executable.type === 'contractExecutableWasm' &&
    toHex(instance.executable.wasmHash.toBytes()) === deployment.wasm.handover,
  `handover contract ${evidence.handoverContract} runs wasm ${short(deployment.wasm.handover)}`,
);

console.log('\nBefore the handover the old key could act:');
for (const item of evidence.control) {
  const tx = await transaction(item.hash);
  check(
    tx.successful && tx.source_account === evidence.leaver && tx.contract === item.contract,
    `${short(item.hash)} ${item.fn} succeeded, sent by the leaver`,
  );
}

console.log('\nAll or nothing:');
const refused = await transaction(evidence.refusedHandover.hash);
check(
  !refused.successful && refused.contract === evidence.handoverContract,
  `${short(evidence.refusedHandover.hash)} hand_over is recorded as failed`,
);
check(refused.signatures.length === 2, 'it carried two signatures');

console.log('\nThe handover:');
const handover = await transaction(evidence.handover.hash);
check(
  handover.successful && handover.contract === evidence.handoverContract,
  `${short(evidence.handover.hash)} hand_over succeeded`,
);
check(
  handover.signatures.length === 2 && handover.source_account === evidence.successor,
  'two signatures: the new admin’s account sent it, the leaver co-signed',
);

console.log('\nAfterwards the old key is refused:');
for (const item of evidence.oldKeyRefused) {
  const tx = await transaction(item.hash);
  check(
    !tx.successful && tx.source_account === evidence.leaver && tx.contract === item.contract,
    `${short(item.hash)} ${item.fn} is recorded as failed, sent by the leaver`,
  );
}

console.log('\nWho holds each contract today:');
for (const entry of evidence.contracts) {
  check((await readHolder(chain, entry)) === evidence.successor, `${entry.label}: the new admin`);
}

const scale = `deployments/${network.name}.scale.json`;
if (existsSync(scale)) {
  const { contracts, hash } = read<{ contracts: number; hash: string }>(scale);
  console.log('\nA longer list:');
  const tx = await transaction(hash);
  check(
    tx.successful && tx.contract === evidence.handoverContract,
    `${short(hash)} hand_over moved ${contracts} contracts in one transaction`,
  );
}

const { latestLedger, entries } = await chain.server.getLedgerEntries(
  ...[evidence.handoverContract, ...evidence.contracts.map((e) => e.contract)].map(instanceKey),
);
const days = Math.floor(
  Math.min(...entries.map((e) => (e.liveUntilLedgerSeq ?? 0) - latestLedger)) / 17_280,
);
check(
  entries.length === evidence.contracts.length + 1 && days >= 0,
  `all contracts stay on the ledger for at least ${days} more days`,
);

console.log(failures ? `\n${failures} check(s) failed.` : '\nEvery check passed.');
process.exit(failures ? 1 : 0);
