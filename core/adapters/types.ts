import type { xdr } from '@stellar/stellar-sdk';

/** How a contract changes its admin. Mirrors `Method` in the handover contract. */
export type Method =
  { type: 'set'; set: string } | { type: 'offerAccept'; offer: string; accept: string };

export interface ProbeContext {
  /** The key that just gave up its rights. */
  oldKey: string;
  /** A ledger number a while from now, for calls that need an expiry. */
  liveUntil: number;
}

/** An admin-only call the old key tries, to show that it is now refused. */
export interface Probe {
  /** Finishes the sentence "The old key tries to …". */
  says: string;
  fn: string;
  args: xdr.ScVal[];
}

/**
 * Everything the tool needs to know about one kind of contract. To support your own, copy one of
 * the files next to this one and add it to the list in `index.ts`.
 */
export interface Adapter {
  /** Stored in saved lists, so do not rename one. */
  kind: string;
  name: string;
  /** Read-only function that returns the current admin's address. */
  holder: string;
  method: Method;
  /** Tried in order; the first one that the network can build is sent. */
  probes(context: ProbeContext): Probe[];
  /** Whether a contract exposing these functions is of this kind. Used to guess the kind. */
  matches(functions: ReadonlySet<string>): boolean;
}
