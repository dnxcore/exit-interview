/** What `scripts/deploy.ts` put on a network. Written to `deployments/<network>.json`. */
export interface Deployment {
  network: 'testnet' | 'local';
  /** The one handover contract everyone shares. It stores nothing and has no admin. */
  handover: string;
  /** Uploaded code, from which each demo team gets fresh contracts. */
  wasm: { handover: string; treasury: string; payroll: string; feeSwitch: string };
  deployedAt: string;
}
