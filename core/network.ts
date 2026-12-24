import { Networks } from '@stellar/stellar-sdk';

export interface Network {
  name: 'testnet' | 'local';
  rpcUrl: string;
  horizonUrl: string;
  friendbotUrl: string;
  passphrase: string;
}

/** There is deliberately no mainnet entry: keys made by this tool are throwaway test keys. */
export const NETWORKS: Record<Network['name'], Network> = {
  testnet: {
    name: 'testnet',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    horizonUrl: 'https://horizon-testnet.stellar.org',
    friendbotUrl: 'https://friendbot.stellar.org',
    passphrase: Networks.TESTNET,
  },
  // A private network in Docker (`stellar container start local`), used by the CI tests.
  local: {
    name: 'local',
    rpcUrl: 'http://localhost:8000/rpc',
    horizonUrl: 'http://localhost:8000',
    friendbotUrl: 'http://localhost:8000/friendbot',
    passphrase: Networks.STANDALONE,
  },
};

export function networkNamed(name: string | undefined): Network {
  const network = NETWORKS[(name || 'testnet') as Network['name']];
  if (!network) throw new Error(`Unknown network "${name}". Use testnet or local.`);
  return network;
}

export function explorerUrl(network: Network, kind: 'tx' | 'contract' | 'account', id: string) {
  if (network.name === 'testnet') return `https://stellar.expert/explorer/testnet/${kind}/${id}`;
  const path = { tx: 'transactions', contract: 'contracts', account: 'accounts' }[kind];
  return `${network.horizonUrl}/${path}/${id}`;
}
