import { nativeToScVal } from '@stellar/stellar-sdk';
import { address } from '../chain.ts';
import type { Adapter } from './types.ts';

/** Any contract with `admin()` and `set_admin(new_admin)`. No code needed. */
export const adminContract: Adapter = {
  kind: 'admin',
  name: 'Contract with admin / set_admin',
  holder: 'admin',
  method: { type: 'set', set: 'set_admin' },
  probes: ({ oldKey }) => [{ says: 'take admin back', fn: 'set_admin', args: [address(oldKey)] }],
  matches: (fns) => fns.has('admin') && fns.has('set_admin'),
};

/** Any OpenZeppelin `Ownable` contract. No code needed. */
export const ownableContract: Adapter = {
  kind: 'ownable',
  name: 'OpenZeppelin Ownable',
  holder: 'get_owner',
  method: { type: 'offerAccept', offer: 'transfer_ownership', accept: 'accept_ownership' },
  probes: ({ oldKey, liveUntil }) => [
    {
      says: 'take ownership back',
      fn: 'transfer_ownership',
      args: [address(oldKey), nativeToScVal(liveUntil, { type: 'u32' })],
    },
  ],
  matches: (fns) =>
    fns.has('get_owner') && fns.has('transfer_ownership') && fns.has('accept_ownership'),
};

/** A contract with one-argument functions under other names, typed in on the page. */
export function custom(holder: string, set: string): Adapter {
  return {
    kind: 'custom',
    name: `Custom (${holder} / ${set})`,
    holder,
    method: { type: 'set', set },
    probes: ({ oldKey }) => [{ says: 'take admin back', fn: set, args: [address(oldKey)] }],
    matches: () => false,
  };
}
