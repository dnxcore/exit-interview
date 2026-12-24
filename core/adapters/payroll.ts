import { nativeToScVal } from '@stellar/stellar-sdk';
import { address } from '../chain.ts';
import type { Adapter } from './types.ts';

/** `contracts/payroll`: OpenZeppelin `Ownable`, so ownership is offered and then accepted. */
export const payroll: Adapter = {
  kind: 'payroll',
  name: 'Payroll (OpenZeppelin Ownable)',
  holder: 'get_owner',
  method: { type: 'offerAccept', offer: 'transfer_ownership', accept: 'accept_ownership' },
  probes: ({ oldKey }) => [
    {
      says: 'give itself a 1,000,000 salary',
      fn: 'set_salary',
      args: [address(oldKey), nativeToScVal(1_000_000n, { type: 'i128' })],
    },
  ],
  matches: (fns) => fns.has('get_owner') && fns.has('set_salary'),
};
