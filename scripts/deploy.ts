// Uploads the contracts and deploys the shared handover contract.
//
//   npm run deploy              testnet (needs Rust and the Stellar CLI)
//   NETWORK=local npm run deploy
//
// Writes deployments/<network>.json. The deployer is a throwaway friendbot key: the handover
// contract has no admin, so nobody needs to keep it.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { Chain } from '../core/chain.ts';
import { extendLife, instanceKey } from '../core/demo-team.ts';
import type { Deployment } from '../core/deployment.ts';
import { networkNamed } from '../core/network.ts';
import { keypairSigner } from '../core/signer.ts';

const network = networkNamed(process.env.NETWORK);
const chain = new Chain(network);

const build = spawnSync('stellar', ['contract', 'build'], { stdio: 'inherit' });
if (build.status !== 0) {
  console.error('Building the contracts failed. Is the Stellar CLI installed?');
  process.exit(1);
}

const deployer = keypairSigner(Keypair.random(), network.passphrase);
await chain.fund(deployer.publicKey);

const wasm = {} as Deployment['wasm'];
const files = {
  handover: 'handover',
  treasury: 'treasury',
  payroll: 'payroll',
  feeSwitch: 'fee_switch',
} as const;
for (const [key, file] of Object.entries(files)) {
  const bytes = readFileSync(`target/wasm32v1-none/release/${file}.wasm`);
  wasm[key as keyof Deployment['wasm']] = await chain.upload(deployer, bytes);
  console.log(`uploaded ${file}`);
}

const handover = await chain.deploy(deployer, wasm.handover);
console.log(`handover contract ${handover}`);
await extendLife(chain, deployer, [
  instanceKey(handover),
  ...Object.values(wasm).map((hash) => chain.codeKey(hash)),
]);

const deployment: Deployment = {
  network: network.name,
  handover,
  wasm,
  deployedAt: new Date().toISOString(),
};
mkdirSync('deployments', { recursive: true });
writeFileSync(`deployments/${network.name}.json`, JSON.stringify(deployment, null, 2) + '\n');
console.log(`wrote deployments/${network.name}.json`);
