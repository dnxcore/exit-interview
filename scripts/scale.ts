// How long can the list be? Deploys N fee switches and hands all of them over in one transaction.
//
//   node scripts/scale.ts 40
//
// Records the result in deployments/<network>.scale.json.

import { readFileSync, writeFileSync } from 'node:fs';
import { Keypair, nativeToScVal } from '@stellar/stellar-sdk';
import { Chain, address } from '../core/chain.ts';
import type { Deployment } from '../core/deployment.ts';
import { approve, handOver } from '../core/handover.ts';
import type { Entry } from '../core/list.ts';
import { explorerUrl, networkNamed } from '../core/network.ts';
import { keypairSigner } from '../core/signer.ts';

const count = Number(process.argv[2] ?? 40);
const network = networkNamed(process.env.NETWORK);
const chain = new Chain(network);
const deployment = JSON.parse(
  readFileSync(`deployments/${network.name}.json`, 'utf8'),
) as Deployment;

const leaver = Keypair.random();
const successor = Keypair.random();
// Several deployers, because one account can only have one transaction in flight.
const deployers = Array.from({ length: 8 }, () => Keypair.random());
await Promise.all([leaver, successor, ...deployers].map((k) => chain.fund(k.publicKey())));

const entries: Entry[] = [];
await Promise.all(
  deployers.map(async (deployer, worker) => {
    for (let i = worker; i < count; i += deployers.length) {
      const contract = await chain.deploy(
        keypairSigner(deployer, network.passphrase),
        deployment.wasm.feeSwitch,
        [address(leaver.publicKey()), nativeToScVal(30, { type: 'u32' })],
      );
      entries[i] = { contract, label: `Contract ${i + 1}`, kind: 'fee-switch' };
    }
  }),
);
console.log(`deployed ${entries.length} contracts`);

const approval = await approve(
  chain,
  deployment.handover,
  { leaver: leaver.publicKey(), successor: successor.publicKey(), entries },
  keypairSigner(successor, network.passphrase),
);
const outcome = await handOver(chain, approval, keypairSigner(leaver, network.passphrase));
console.log(explorerUrl(network, 'tx', outcome.hash));
if (!outcome.moved) {
  console.error(`It failed: ${outcome.refusal?.message}`);
  process.exit(1);
}
console.log(`${count} contracts handed over in one transaction`);
writeFileSync(
  `deployments/${network.name}.scale.json`,
  JSON.stringify({ contracts: count, hash: outcome.hash }, null, 2) + '\n',
);
