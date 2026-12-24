import { nativeToScVal } from '@stellar/stellar-sdk';
import { address } from '../chain.ts';
import type { Adapter } from './types.ts';

/** `contracts/treasury`: a vault whose admin can pay out. */
export const treasury: Adapter = {
  kind: 'treasury',
  name: 'Treasury vault',
  holder: 'admin',
  method: { type: 'set', set: 'set_admin' },
  probes: ({ oldKey }) => [
    {
      says: 'pay itself 500 from the treasury',
      fn: 'withdraw',
      args: [address(oldKey), nativeToScVal(500_0000000n, { type: 'i128' })],
    },
    { says: 'take admin back', fn: 'set_admin', args: [address(oldKey)] },
  ],
  matches: (fns) => fns.has('admin') && fns.has('set_admin') && fns.has('withdraw'),
};
