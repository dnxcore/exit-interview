import { asset } from './asset.ts';
import { feeSwitch } from './fee-switch.ts';
import { adminContract, custom, ownableContract } from './generic.ts';
import { payroll } from './payroll.ts';
import { treasury } from './treasury.ts';
import type { Adapter } from './types.ts';

export * from './types.ts';
export { custom };

/** Specific kinds come before the generic ones, so that guessing picks them first. */
export const ADAPTERS: readonly Adapter[] = [
  asset,
  treasury,
  payroll,
  feeSwitch,
  adminContract,
  ownableContract,
];
