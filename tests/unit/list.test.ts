import { SorobanDataBuilder, StrKey } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { ADAPTERS } from '../../core/adapters/index.ts';
import { withHeadroom } from '../../core/chain.ts';
import { adapterFor, checkEntry, parseList } from '../../core/list.ts';

const contract = StrKey.encodeContract(Buffer.alloc(32, 5));

describe('list files', () => {
  it('reads an entry and fills in a label', () => {
    const [entry] = parseList(JSON.stringify([{ contract: ` ${contract} `, kind: 'admin' }]));
    expect(entry).toEqual({
      contract,
      kind: 'admin',
      label: `${contract.slice(0, 4)}…${contract.slice(-4)}`,
    });
  });

  it('says what is wrong in words', () => {
    expect(() => parseList('{')).toThrow('not valid JSON');
    expect(() => parseList('{}')).toThrow('array');
    expect(() => checkEntry({ contract: 'GABC', kind: 'admin' })).toThrow('should start with C');
    expect(() => checkEntry({ contract, kind: 'toaster' })).toThrow('No adapter');
    const twice = [
      { contract, kind: 'admin' },
      { contract, kind: 'ownable' },
    ];
    expect(() => parseList(JSON.stringify(twice))).toThrow('twice');
  });

  it('takes typed-in function names for a contract no adapter covers', () => {
    const entry = checkEntry({
      contract,
      kind: 'custom',
      custom: { holder: 'manager', set: 'set_manager' },
    });
    expect(adapterFor(entry).method).toEqual({ type: 'set', set: 'set_manager' });
    expect(() => checkEntry({ contract, kind: 'custom' })).toThrow('both function names');
  });
});

describe('adapters', () => {
  const guess = (...functions: string[]) =>
    ADAPTERS.find((adapter) => adapter.matches(new Set(functions)))?.kind;

  it('are told apart by the functions a contract exposes', () => {
    expect(guess('admin', 'set_admin', 'withdraw')).toBe('treasury');
    expect(guess('admin', 'set_admin', 'set_fee')).toBe('fee-switch');
    expect(guess('get_owner', 'transfer_ownership', 'accept_ownership', 'set_salary')).toBe(
      'payroll',
    );
    expect(guess('admin', 'set_admin', 'mint_points')).toBe('admin');
    expect(guess('get_owner', 'transfer_ownership', 'accept_ownership')).toBe('ownable');
    expect(guess('transfer', 'balance')).toBeUndefined();
  });

  it('each give the old key something to try', () => {
    for (const adapter of ADAPTERS) {
      const probes = adapter.probes({
        oldKey: StrKey.encodeContract(Buffer.alloc(32)),
        liveUntil: 9,
      });
      expect(probes.length).toBeGreaterThan(0);
    }
  });
});

describe('withHeadroom', () => {
  it('asks for more than the simulation measured', () => {
    const data = new SorobanDataBuilder().setResources(1_000_000, 500, 400).setResourceFee(1000n);
    const padded = withHeadroom(data);
    expect(padded.resources.instructions).toBeGreaterThan(1_000_000);
    expect(padded.resources.writeBytes).toBeGreaterThan(400);
    expect(BigInt(padded.resourceFee)).toBeGreaterThan(1000n);
  });
});
