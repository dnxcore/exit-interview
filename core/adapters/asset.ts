import { nativeToScVal } from '@stellar/stellar-sdk';
import { address } from '../chain.ts';
import type { Adapter } from './types.ts';

/** A Stellar asset contract: the token every classic asset has on the contract side. */
export const asset: Adapter = {
  kind: 'asset',
  name: 'Asset contract',
  holder: 'admin',
  method: { type: 'set', set: 'set_admin' },
  probes: ({ oldKey }) => [
    {
      says: 'mint 1,000 new tokens to itself',
      fn: 'mint',
      // Asset amounts have seven decimal places.
      args: [address(oldKey), nativeToScVal(1000_0000000n, { type: 'i128' })],
    },
    // Used when the old key has no trustline for the asset, so it could not receive a mint.
    { says: 'take admin back', fn: 'set_admin', args: [address(oldKey)] },
  ],
  // Asset contracts are built into the network: they are recognised by type, not by functions.
  matches: () => false,
};
