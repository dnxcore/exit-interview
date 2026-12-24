import { StrKey, contract as contracts } from '@stellar/stellar-sdk';
import { ADAPTERS, custom, type Adapter } from './adapters/index.ts';
import type { Chain } from './chain.ts';

/** One line of the team's list. This is also the format of an exported list file. */
export interface Entry {
  contract: string;
  label: string;
  /** An adapter's `kind`, or `custom`. */
  kind: string;
  /** Function names, for `custom` only. */
  custom?: { holder: string; set: string };
}

export function adapterFor(entry: Entry): Adapter {
  if (entry.kind === 'custom' && entry.custom) {
    return custom(entry.custom.holder, entry.custom.set);
  }
  const adapter = ADAPTERS.find((candidate) => candidate.kind === entry.kind);
  if (!adapter) throw new Error(`No adapter for the kind "${entry.kind}".`);
  return adapter;
}

const FUNCTION_NAME = /^[a-zA-Z0-9_]{1,32}$/;

/** Checks a single entry from a form or a file. Throws with a sentence a person can act on. */
export function checkEntry(value: unknown): Entry {
  const entry = value as Partial<Entry> | null;
  const contract = typeof entry?.contract === 'string' ? entry.contract.trim() : '';
  if (!StrKey.isValidContract(contract)) {
    throw new Error(
      `"${contract || '(empty)'}" is not a contract address. It should start with C.`,
    );
  }
  const kind = String(entry?.kind ?? '');
  const label =
    String(entry?.label ?? '')
      .trim()
      .slice(0, 40) || shortened(contract);
  const checked: Entry = { contract, label, kind };
  if (kind === 'custom') {
    const holder = String(entry?.custom?.holder ?? '').trim();
    const set = String(entry?.custom?.set ?? '').trim();
    if (!FUNCTION_NAME.test(holder) || !FUNCTION_NAME.test(set)) {
      throw new Error('Give both function names: one that returns the admin, one that sets it.');
    }
    checked.custom = { holder, set };
  }
  adapterFor(checked);
  return checked;
}

export function parseList(text: string): Entry[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('That is not a list file: it is not valid JSON.');
  }
  if (!Array.isArray(value)) throw new Error('A list file holds an array of contracts.');
  const entries = value.map(checkEntry);
  if (new Set(entries.map((entry) => entry.contract)).size !== entries.length) {
    throw new Error('The list names the same contract twice.');
  }
  return entries;
}

export async function readHolder(chain: Chain, entry: Entry): Promise<string> {
  const holder = await chain.view(entry.contract, adapterFor(entry).holder);
  if (typeof holder !== 'string') throw new Error(`${entry.label} has no admin set.`);
  return holder;
}

/** Guesses the kind from what is on chain. `null` means the team has to say. */
export async function detectKind(chain: Chain, contractId: string): Promise<string | null> {
  const instance = await chain.server.getContractInstance(contractId);
  if (instance.executable.type === 'contractExecutableStellarAsset') return 'asset';
  const wasm = await chain.server.getContractWasmByContractId(contractId);
  const names = new Set(
    contracts.Spec.fromWasm(wasm)
      .funcs()
      .map((fn) => fn.name.toString()),
  );
  return ADAPTERS.find((adapter) => adapter.matches(names))?.kind ?? null;
}

export interface AssetIssuer {
  code: string;
  issuer: string;
  /** True when no signature can issue more of the asset the classic way. */
  locked: boolean;
}

/**
 * An asset contract's admin is not the only key that can create the asset: the issuing account
 * still can, unless it is locked. A handover cannot change that, so the page has to say it.
 */
export async function readIssuer(chain: Chain, contractId: string): Promise<AssetIssuer | null> {
  const name = String(await chain.view(contractId, 'name'));
  const [code, issuer] = name.split(':');
  if (!code || !issuer || !StrKey.isValidEd25519PublicKey(issuer)) return null;
  const response = await fetch(`${chain.network.horizonUrl}/accounts/${issuer}`);
  if (!response.ok) return null;
  const account = (await response.json()) as {
    signers: { weight: number }[];
    thresholds: { med_threshold: number };
  };
  const total = account.signers.reduce((sum, signer) => sum + signer.weight, 0);
  return { code, issuer, locked: total === 0 || total < account.thresholds.med_threshold };
}

export const shortened = (id: string) => `${id.slice(0, 4)}…${id.slice(-4)}`;
