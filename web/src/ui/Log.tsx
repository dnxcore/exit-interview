import type { LogLine } from '../store.ts';
import { Link } from './Link.tsx';

export function Log({ lines }: { lines: LogLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section className="log" aria-label="What happened">
      <h2>What happened</h2>
      <ol>
        {lines.map((line) => (
          <li key={`${line.at}-${line.hash ?? line.text}`} className={line.ok ? '' : 'bad'}>
            <time>{new Date(line.at).toLocaleTimeString()}</time>
            <span>{line.text}</span>
            {line.hash && <Link kind="tx" id={line.hash} />}
          </li>
        ))}
      </ol>
    </section>
  );
}
