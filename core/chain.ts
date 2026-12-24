import {
  Account,
  Address,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import type { Network } from './network.ts';
import type { Signer } from './signer.ts';

/** Bid per operation, in stroops. Generous, so a busy testnet ledger still takes the transaction. */
export const BID = '100000';

export interface Submitted {
  hash: string;
  ledger: number;
  succeeded: boolean;
  result: rpc.Api.GetSuccessfulTransactionResponse | rpc.Api.GetFailedTransactionResponse;
}

export class Chain {
  readonly network: Network;
  readonly server: rpc.Server;

  constructor(network: Network) {
    this.network = network;
    this.server = new rpc.Server(network.rpcUrl, { allowHttp: network.name === 'local' });
  }

  /** Creates a test account with friendbot. An account that already exists is left alone. */
  async fund(publicKey: string): Promise<void> {
    let problem = '';
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch(`${this.network.friendbotUrl}?addr=${publicKey}`);
        if (response.ok) return;
        problem = `friendbot answered ${response.status}`;
      } catch (error) {
        problem = messageOf(error);
      }
      if (await this.exists(publicKey)) return;
      await sleep(2000 * (attempt + 1));
    }
    throw new Error(`Could not get test XLM from friendbot (${problem}). Try again in a minute.`);
  }

  async exists(publicKey: string): Promise<boolean> {
    try {
      await this.server.getAccount(publicKey);
      return true;
    } catch {
      return false;
    }
  }

  /** The ledger key of uploaded contract code. */
  codeKey(wasmHash: string): xdr.LedgerKey {
    return xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(fromHex(wasmHash)) }),
    );
  }

  parse(transactionXdr: string) {
    return TransactionBuilder.fromXDR(transactionXdr, this.network.passphrase);
  }

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  async builder(source: string, timeoutSeconds = 180): Promise<TransactionBuilder> {
    const account = await this.server.getAccount(source);
    return new TransactionBuilder(account, {
      fee: BID,
      networkPassphrase: this.network.passphrase,
    }).setTimeout(timeoutSeconds);
  }

  async simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionSuccessResponse> {
    const simulation = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(simulation)) throw new SimulationError(simulation.error);
    if (rpc.Api.isSimulationRestore(simulation)) {
      throw new Error('A contract on this list has been archived. Restore it, then try again.');
    }
    return simulation;
  }

  /** Calls a read-only function without sending a transaction. */
  async view(contractId: string, fn: string, args: xdr.ScVal[] = []): Promise<unknown> {
    const nobody = new Account(Keypair.random().publicKey(), '0');
    const tx = new TransactionBuilder(nobody, {
      fee: BID,
      networkPassphrase: this.network.passphrase,
    })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(60)
      .build();
    const simulation = await this.simulate(tx);
    return simulation.result ? scValToNative(simulation.result.retval) : undefined;
  }

  /** Sends a signed transaction and waits for the ledger to close over it, pass or fail. */
  async submit(
    tx: Transaction | ReturnType<typeof TransactionBuilder.fromXDR>,
  ): Promise<Submitted> {
    let sent = await this.server.sendTransaction(tx);
    for (let attempt = 0; sent.status === 'TRY_AGAIN_LATER' && attempt < 5; attempt++) {
      await sleep(3000);
      sent = await this.server.sendTransaction(tx);
    }
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
      const reason = sent.errorResult?.result.type ?? sent.status;
      throw new RejectedError(reason);
    }
    const result = await this.server.pollTransaction(sent.hash, {
      attempts: 40,
      sleepStrategy: () => 1000,
    });
    if (result.status === 'NOT_FOUND') {
      throw new Error(`Transaction ${sent.hash} was sent but not seen in a ledger yet.`);
    }
    return {
      hash: sent.hash,
      ledger: result.ledger,
      succeeded: result.status === 'SUCCESS',
      result,
    };
  }

  /** Simulates, signs with one key, sends, and insists that it succeeded. */
  async run(signer: Signer, operation: xdr.Operation): Promise<Submitted> {
    const builder = await this.builder(signer.publicKey);
    const tx = builder.addOperation(operation).build();
    const ready = isSoroban(tx) ? await this.prepare(tx) : tx;
    const submitted = await this.submit(this.parse(await signer.signTransaction(ready.toXDR())));
    if (!submitted.succeeded) {
      throw new Error(`Transaction ${submitted.hash} failed: ${refusal(submitted).message}`);
    }
    return submitted;
  }

  /** Attaches footprint and fees from a simulation, with head-room for ledger changes. */
  async prepare(tx: Transaction): Promise<Transaction> {
    const simulation = await this.simulate(tx);
    const assembled = rpc.assembleTransaction(tx, simulation).build();
    // Only contract calls get head-room: the other operations have exact, fixed needs.
    if (tx.operations[0]?.type !== 'invokeHostFunction') return assembled;
    return TransactionBuilder.cloneFrom(assembled, {
      fee: BID,
      sorobanData: withHeadroom(simulation.transactionData),
      networkPassphrase: this.network.passphrase,
    }).build();
  }

  /** Uploads a compiled contract and returns its hash. */
  async upload(signer: Signer, wasm: Uint8Array): Promise<string> {
    const done = await this.run(signer, Operation.uploadContractWasm({ wasm }));
    return toHex(returnValue(done) as Uint8Array);
  }

  async deploy(
    signer: Signer,
    wasmHash: string,
    constructorArgs: xdr.ScVal[] = [],
  ): Promise<string> {
    const operation = Operation.createCustomContract({
      address: new Address(signer.publicKey),
      wasmHash: fromHex(wasmHash),
      constructorArgs,
    });
    return String(returnValue(await this.run(signer, operation)));
  }
}

/** Raises the simulated resource limits a little. Unused resource fee is refunded. */
export function withHeadroom(data: SorobanDataBuilder): xdr.SorobanTransactionData {
  const built = data.build();
  const { instructions, diskReadBytes, writeBytes } = built.resources;
  return new SorobanDataBuilder(built)
    .setResources(Math.ceil(instructions * 1.15) + 100_000, diskReadBytes + 200, writeBytes + 200)
    .setResourceFee((BigInt(built.resourceFee) * 13n) / 10n + 50_000n)
    .build();
}

export class SimulationError extends Error {
  constructor(raw: string) {
    super(raw.split('\n')[0]);
    this.name = 'SimulationError';
  }
}

/** The network would not take the transaction at all, so nothing was recorded. */
export class RejectedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`The network refused the transaction: ${reason}`);
    this.name = 'RejectedError';
    this.reason = reason;
  }
}

export interface Refusal {
  /** Plain words from the network's diagnostics, or the result code. */
  message: string;
  /** The address whose signature the contract asked for, when that was the problem. */
  wanted?: string;
  /** The contract's own error number, when it returned one. */
  contractError?: number;
}

/** Why a transaction that made it into a ledger failed. */
export function refusal(submitted: Submitted): Refusal {
  const events = submitted.result.diagnosticEventsXdr ?? [];
  for (const { event } of events) {
    const { topics, data } = event.body.v0;
    const [kind, error] = topics.map((topic) => safeNative(topic));
    if (kind !== 'error') continue;
    const detail = safeNative(data);
    const parts = Array.isArray(detail) ? detail : [detail];
    const code = (error as { type?: string; code?: number } | undefined) ?? {};
    return {
      message: String(parts[0] ?? 'the contract refused the call'),
      wanted: parts.find((part) => typeof part === 'string' && /^[GC][A-Z2-7]{55}$/.test(part)) as
        string | undefined,
      contractError: code.type === 'contract' ? code.code : undefined,
    };
  }
  const operation = submitted.result.resultXdr.result;
  return { message: operation.type };
}

export function returnValue(submitted: Submitted): unknown {
  const value = (submitted.result as rpc.Api.GetSuccessfulTransactionResponse).returnValue;
  return value ? scValToNative(value) : undefined;
}

export const address = (value: string): xdr.ScVal => new Address(value).toScVal();

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

const isSoroban = (tx: Transaction) =>
  ['invokeHostFunction', 'extendFootprintTtl', 'restoreFootprint'].includes(
    tx.operations[0]?.type ?? '',
  );

function safeNative(value: xdr.ScVal): unknown {
  try {
    return scValToNative(value);
  } catch {
    return undefined;
  }
}
