import { Chain } from '../../core/chain.ts';
import type { Deployment } from '../../core/deployment.ts';
import { networkNamed } from '../../core/network.ts';

export const network = networkNamed(import.meta.env.VITE_NETWORK as string | undefined);
export const chain = new Chain(network);

const deployments = import.meta.glob<Deployment>('../../deployments/*.json', {
  eager: true,
  import: 'default',
});
export const deployment: Deployment | undefined =
  deployments[`../../deployments/${network.name}.json`];
