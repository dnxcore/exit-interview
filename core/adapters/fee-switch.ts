import { nativeToScVal } from '@stellar/stellar-sdk';
import { address } from '../chain.ts';
import type { Adapter } from './types.ts';

/** `contracts/fee-switch`: the product's fee setting. */
export const feeSwitch: Adapter = {
  kind: 'fee-switch',
  name: 'Fee switch',
  holder: 'admin',
  method: { type: 'set', set: 'set_admin' },
  probes: ({ oldKey }) => [
    {
      says: 'raise the fee to 100%',
      fn: 'set_fee',
      args: [nativeToScVal(10_000, { type: 'u32' })],
    },
    { says: 'take admin back', fn: 'set_admin', args: [address(oldKey)] },
  ],
  matches: (fns) => fns.has('admin') && fns.has('set_admin') && fns.has('set_fee'),
};
