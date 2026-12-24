import { shortened } from '../../../core/list.ts';
import { explorerUrl } from '../../../core/network.ts';
import { network } from '../env.ts';

/** A link to the public explorer. */
export function Link({
  kind,
  id,
  children,
}: {
  kind: 'tx' | 'contract' | 'account';
  id: string;
  children?: string;
}) {
  return (
    <a href={explorerUrl(network, kind, id)} target="_blank" rel="noreferrer" title={id}>
      {children ?? shortened(id)}
    </a>
  );
}
