// The whole story on the Stellar testnet, from two fresh keys to five refused calls.
//
//   npm run demo
//   npm run demo -- --record      also writes deployments/testnet.evidence.json
//
// Needs only Node. It uses the handover contract in deployments/testnet.json and makes five new
// demo contracts each time, so it can be run again and again.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { Chain } from '../core/chain.ts';
import { createDemoTeam } from '../core/demo-team.ts';
import type { Deployment } from '../core/deployment.ts';
import { approve, changeAdmin, handOver } from '../core/handover.ts';
import { readHolder, readIssuer, shortened, type Entry } from '../core/list.ts';
import { explorerUrl, networkNamed } from '../core/network.ts';
import { tryAdminCall, type Attempt } from '../core/proof.ts';
import { keypairSigner } from '../core/signer.ts';

const network = networkNamed(process.env.NETWORK);
const chain = new Chain(network);
const file = `deployments/${network.name}.json`;
if (!existsSync(file)) fail(`${file} is missing. Run "npm run deploy" first.`);
const deployment = JSON.parse(readFileSync(file, 'utf8')) as Deployment;
await chain.server.getContractInstance(deployment.handover).catch(() => {
  fail(
    `The handover contract is not on ${network.name} any more (the network was probably reset). Run "npm run deploy".`,
  );
});

const tx = (hash: string) => explorerUrl(network, 'tx', hash);
const title = (text: string) => console.log(`\n${text}`);
const line = (label: string, text: string) => console.log(`  ${label.padEnd(12)} ${text}`);

title('1. Setting up a demo team');
const team = await createDemoTeam(chain, deployment, (step) => console.log(`  ${step}…`));
const leaver = keypairSigner(team.leaverSecret, network.passphrase);
const successor = keypairSigner(team.successorSecret, network.passphrase);
line('Leaver', team.leaver);
line('New admin', team.successor);

const names = new Map([
  [team.leaver, 'the leaver'],
  [team.successor, 'the new admin'],
]);
const holders = async () => {
  const read = await Promise.all(team.entries.map((entry) => readHolder(chain, entry)));
  team.entries.forEach((entry, i) =>
    line(entry.label, `held by ${names.get(read[i]!) ?? shortened(read[i]!)}`),
  );
  return read;
};

title('2. The list: who holds admin on each contract');
await holders();
for (const entry of team.entries.filter((e) => e.kind === 'asset')) {
  const issuer = await readIssuer(chain, entry.contract);
  line(entry.label, issuer?.locked ? 'issuer account is locked' : 'WARNING: issuer can still mint');
}

const attemptEach = async (): Promise<Attempt[]> => {
  const attempts: Attempt[] = [];
  for (const entry of team.entries) {
    const attempt = await tryAdminCall(chain, entry, leaver);
    attempts.push(attempt);
    line(entry.label, `tries to ${attempt.says}: ${attempt.succeeded ? 'ACCEPTED' : 'REFUSED'}`);
    line('', tx(attempt.hash));
  }
  return attempts;
};

title('3. Control: before the handover, the leaver’s key really can do these things');
const before = await attemptEach();
if (before.some((a) => !a.succeeded)) fail('A control call failed before the handover.');

const plan = { leaver: team.leaver, successor: team.successor, entries: team.entries };

title('4. All or nothing: one contract changes hands after the new admin approved');
const stale = await approve(chain, deployment.handover, plan, successor);
line('Approved', 'the new admin signed a handover of all five');
const spare = Keypair.random();
await chain.fund(spare.publicKey());
const spareSigner = keypairSigner(spare, network.passphrase);
const last = team.entries.at(-1) as Entry;
await changeAdmin(chain, last, leaver, spareSigner);
names.set(spare.publicKey(), 'a spare key');
line(last.label, 'was moved to a spare key. The leaver now signs and sends anyway.');
const refused = await handOver(chain, stale, leaver);
if (refused.moved) fail('The stale handover went through. It must not.');
line('Handover', `FAILED: ${refused.refusal?.message}`);
line('', tx(refused.hash));
const untouched = await holders();
if (untouched.slice(0, -1).some((h) => h !== team.leaver)) fail('Something moved.');
await changeAdmin(chain, last, spareSigner, leaver);
line(last.label, 'put back');

title('5. The handover: one transaction, two signatures');
const approval = await approve(chain, deployment.handover, plan, successor);
const outcome = await handOver(chain, approval, leaver);
if (!outcome.moved) fail(`The handover failed: ${outcome.refusal?.message}`);
line('Handover', tx(outcome.hash));
const after = await holders();
if (after.some((h) => h !== team.successor)) fail('Not every contract moved.');

title('6. The proof: the old key tries an admin action on every contract');
const attempts = await attemptEach();
if (attempts.some((a) => a.succeeded)) fail('The old key still works somewhere.');
const why = attempts[0]!.refusal;
line('Reason', `${why?.message} ${why?.wanted ?? ''} (that is the new admin)`);

if (process.argv.includes('--record')) {
  const evidence = {
    network: network.name,
    recordedAt: new Date().toISOString(),
    handoverContract: deployment.handover,
    leaver: team.leaver,
    successor: team.successor,
    contracts: team.entries,
    control: before.map(({ contract, fn, hash }) => ({ contract, fn, hash })),
    refusedHandover: { hash: refused.hash, staleContract: last.contract },
    handover: { hash: outcome.hash },
    oldKeyRefused: attempts.map(({ contract, fn, hash }) => ({ contract, fn, hash })),
  };
  const path = `deployments/${network.name}.evidence.json`;
  writeFileSync(path, JSON.stringify(evidence, null, 2) + '\n');
  console.log(`\nwrote ${path}`);
}
console.log('\nDone: five contracts handed over, and the old key is refused on all five.');

function fail(message: string): never {
  console.error(`\n${message}`);
  process.exit(1);
}
