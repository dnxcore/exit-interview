import { Keypair, TransactionBuilder, authorizeEntry, type xdr } from '@stellar/stellar-sdk';

/** Something that can approve on behalf of one key: a test key or a wallet. */
export interface Signer {
  readonly publicKey: string;
  /** Adds this key's signature to a transaction and returns it, keeping signatures already there. */
  signTransaction(transactionXdr: string): Promise<string>;
  /** Signs this key's part of a transaction that someone else sends. */
  signAuthEntry(
    entry: xdr.SorobanAuthorizationEntry,
    validUntilLedger: number,
  ): Promise<xdr.SorobanAuthorizationEntry>;
}

export function keypairSigner(secret: string | Keypair, passphrase: string): Signer {
  const keypair = typeof secret === 'string' ? Keypair.fromSecret(secret) : secret;
  return {
    publicKey: keypair.publicKey(),
    async signTransaction(transactionXdr) {
      const tx = TransactionBuilder.fromXDR(transactionXdr, passphrase);
      tx.sign(keypair);
      return tx.toXDR();
    },
    signAuthEntry: (entry, validUntilLedger) =>
      authorizeEntry(entry, keypair, validUntilLedger, passphrase),
  };
}
