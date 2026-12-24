import freighter from '@stellar/freighter-api';
import { authorizeEntry } from '@stellar/stellar-sdk';
import type { Signer } from '../../core/signer.ts';
import { network } from './env.ts';

interface FreighterError {
  message?: string;
}

function unwrap<T extends { error?: FreighterError }>(response: T): T {
  if (response.error) {
    throw new Error(`Freighter: ${response.error.message ?? 'the request was refused'}`);
  }
  return response;
}

/** Asks the Freighter extension for its current account. */
export async function connectFreighter(): Promise<string> {
  const { isConnected } = await freighter.isConnected();
  if (!isConnected) {
    throw new Error('Freighter is not installed in this browser. Use a test key instead.');
  }
  const { networkPassphrase } = unwrap(await freighter.getNetwork());
  if (networkPassphrase !== network.passphrase) {
    throw new Error(`Switch Freighter to ${network.name} first.`);
  }
  return unwrap(await freighter.requestAccess()).address;
}

export function freighterSigner(address: string): Signer {
  const options = { networkPassphrase: network.passphrase, address };
  return {
    publicKey: address,
    async signTransaction(transactionXdr) {
      const response = unwrap(await freighter.signTransaction(transactionXdr, options));
      if (response.signerAddress !== address) {
        throw new Error('Freighter signed with a different account. Switch accounts and retry.');
      }
      return response.signedTxXdr;
    },
    signAuthEntry: (entry, validUntilLedger) =>
      authorizeEntry(
        entry,
        async (preimage) => {
          const response = unwrap(await freighter.signAuthEntry(preimage.toXDR('base64'), options));
          const signed = response.signedAuthEntry as unknown;
          if (!signed || response.signerAddress !== address) {
            throw new Error('Freighter did not sign with this account.');
          }
          const signature =
            typeof signed === 'string'
              ? Uint8Array.from(atob(signed), (char) => char.charCodeAt(0))
              : Uint8Array.from((signed as { data: number[] }).data);
          return { signature, publicKey: address };
        },
        validUntilLedger,
        network.passphrase,
      ),
  };
}
