# Exit Interview

When someone who holds your contracts' keys leaves, move every contract to the new admin in **one
transaction**, then show on the ledger that the **old key no longer works**.

https://github.com/user-attachments/assets/4cd9ce5c-bbd2-4fe9-86e2-572bb642ea52

## The problem

Dev leaves a small team on good terms. Dev's key is still the admin of the team's token, its treasury
and its payroll contract. Nobody has a list of what that key opens, and if it leaks a year later,
everything it still opens is open.

This happens with real money. In February 2025 the stablecoin firm 0xInfini lost about $49M: according
to [CertiK's analysis](https://www.certik.com/blog/0xinfini-incident-analysis), a wallet that had been
used to develop the contracts had kept admin rights. **That was not a cooperative leaver, and this tool
would not have stopped someone who meant to keep the key.** It is for the ordinary case that comes
first: someone is leaving, is willing to sign, and the team wants the rights moved completely and wants
proof that they moved.

We have not interviewed teams, so we do not know how many would use it.

## What it does

![After the handover: all five contracts are held by Sam, and Dev's key was refused on each](media/refused.jpg)

1. **The list.** Enter your contracts. The page reads from the ledger who holds admin on each one.
2. **The handover.** The new admin approves, the leaver signs, and one transaction with both
   signatures moves every contract on the list. If any one of them cannot move, **none** of them do.
3. **The proof.** The leaver's old key then sends a real admin call to each contract: mint more
   tokens, empty the treasury, raise its own salary. Each one is recorded on the ledger as a **failed
   transaction**, with a link to the public explorer.

**Who it is for:** a team of a few people that runs several Soroban contracts and asset contracts, when
a cofounder, employee or contractor who holds admin keys moves on.

**What is new here:** moving ownership of many contracts in one transaction exists on Ethereum
([transfer-ownership-batch](https://github.com/apoorvlathey/transfer-ownership-batch)). We searched
GitHub on 24 December 2026 and found no such tool for Stellar; the admin handover code we saw moves
one contract at a time. This one also asks the incoming admin to sign, handles two-step
[OpenZeppelin `Ownable`](https://github.com/OpenZeppelin/stellar-contracts/tree/main/packages/access)
contracts in the same transaction, and then tests the old key on every contract.

## Run it

You need [Node](https://nodejs.org) 22.18 or later. No wallet, no account, no Rust.

```bash
npm ci
npm run demo
```

`npm run demo` runs the whole story on testnet in about two minutes and prints an explorer link for
every transaction. It makes two test keys and five new contracts each time, so run it as often as you
like.

For the page:

```bash
npm run dev
```

Press **Set up a demo team**, then **Approve as Sam**, **Hand over as Dev** and **Try Dev's key on all
5**. To see the all-or-nothing rule, press **Rehearse a failure** after approving: one contract is moved
away behind the approval's back, and the handover you then send fails and moves nothing.

To check the recorded testnet run below against the public network:

```bash
npm run verify
```

## Testnet evidence

Recorded by `npm run demo -- --record`; every entry is in
[`deployments/testnet.evidence.json`](deployments/testnet.evidence.json), and `npm run verify` checks
them all.

**Handover contract:** [`CBNW…UNP7`](https://stellar.expert/explorer/testnet/contract/CBNWCRORJZW3UFZJ7S5VDQJHEVTPK3DCJFWZPPH4IBZWSDIKOMWMUNP7) (`CBNWCRORJZW3UFZJ7S5VDQJHEVTPK3DCJFWZPPH4IBZWSDIKOMWMUNP7`)

| What | Transaction |
| --- | --- |
| **The handover**: five contracts, one transaction, two signatures | [`ef83c1d8…`](https://stellar.expert/explorer/testnet/tx/ef83c1d8fede744ac5d0844d6c2a2ab3089625c27a69686b3ed5ce4981990bcd) |
| **All or nothing**: sent after one contract had moved away; failed, nothing moved | [`316bc44c…`](https://stellar.expert/explorer/testnet/tx/316bc44ccce92bcce1c5706a7518ede3cfb5a1c0d9de6b3c7913b4f63591f18e) |
| Forty contracts in one transaction | [`3e1f831b…`](https://stellar.expert/explorer/testnet/tx/3e1f831bf72fd53c3541ad76ea84d163403a514583d04595d4e7f1edf875e280) |

| Contract | Old key before the handover | Old key after it |
| --- | --- | --- |
| Test dollar [`CBMW…6GQI`](https://stellar.expert/explorer/testnet/contract/CBMWUEYOSTE44OMFXRBSCYGKNQPTTKLTM7VMSGJBU6ZJEQRLYBPU6GQI) | `mint` succeeded [`f47a8386…`](https://stellar.expert/explorer/testnet/tx/f47a8386de175135dbe39cd0ab33e67367d8f270a9b846a77e694bdd2f5ce3cc) | `mint` **failed** [`d545ae0c…`](https://stellar.expert/explorer/testnet/tx/d545ae0c48f768a6f845a4ef751ee560a9bb8bd505048b3869365383419e4c5a) |
| Team token [`CAEY…BTOT`](https://stellar.expert/explorer/testnet/contract/CAEYMYQX5XHHDI4NCLAQWBYVRMNGZEN36EWXZ6Z74OAJVQNTOTMZBTOT) | `mint` succeeded [`434bf419…`](https://stellar.expert/explorer/testnet/tx/434bf419d2211ddeb007a52ee7041a07d70e8721566122ba3c454ec485f8b094) | `mint` **failed** [`bbfce58e…`](https://stellar.expert/explorer/testnet/tx/bbfce58e17f33d59f3b214a9c419b3a7cc65b5ad5a44c98dcc6a8c024ef7d41c) |
| Treasury [`CDIO…7BSD`](https://stellar.expert/explorer/testnet/contract/CDIO2HJZ5M4X52PETGGDE5SVHL6YTG5SCCDYJCYHJ5D3ZYGYIPML7BSD) | `withdraw` succeeded [`f324d695…`](https://stellar.expert/explorer/testnet/tx/f324d695a33efe6889f5bc54c1e1053df45b6f18bfc5b3788f4bd106ce296f97) | `withdraw` **failed** [`e99255a0…`](https://stellar.expert/explorer/testnet/tx/e99255a0f609d76fa1c027e4e2ecd7bc8f0038b2a19ca78de76a271721cf22c7) |
| Payroll [`CAVO…KTTY`](https://stellar.expert/explorer/testnet/contract/CAVOKYVX5KQX5QJMTTXDEBMBSZEQPKU5ZYJI5DYQHA2TLL5U5NLPKTTY) | `set_salary` succeeded [`c196c15c…`](https://stellar.expert/explorer/testnet/tx/c196c15caa045eeec458bcaf98b8aa15b87113108121643947a4cd3270393a53) | `set_salary` **failed** [`77fd2b52…`](https://stellar.expert/explorer/testnet/tx/77fd2b527fce52f7e9231c9417624701b27f2d4081bd6e2d9e73472439257a3f) |
| Fee switch [`CDYB…7HJT`](https://stellar.expert/explorer/testnet/contract/CDYB3VSHAIG2OJRBCRAQCTWJCYXWX4IYVLWBCE46QHGRLSZ5B4ER7HJT) | `set_fee` succeeded [`34f73704…`](https://stellar.expert/explorer/testnet/tx/34f73704f69f54a450bef44afc03059446881e8292edc340fb46940dfa23e5a1) | `set_fee` **failed** [`ba9e42b5…`](https://stellar.expert/explorer/testnet/tx/ba9e42b51f2feb7265e41ee627eacea495b278a57ce84ae968f5e63b01fb9615) |

## Use it on your own contracts

This runs on **testnet only**.

- **Keys.** Each side uses a test key made in the page, or Freighter. The two keys must be different.
- **Add contracts** by address. The page works out the kind (asset contract, `admin`/`set_admin`,
  OpenZeppelin `Ownable`, or one of the demo kinds); for other function names, choose **Other function
  names** and type them. **Share or load the list** copies it as JSON; it holds no keys.
- **Two people, two computers.** The new admin presses Approve and **Copy it for Dev**. The copied text
  is the handover transaction with one signature on it: it moves nothing by itself and holds no secret.
  The leaver opens it under **I am leaving, and was sent an approval**. The page refuses it unless it is
  a single call to the handover contract that asks each person for nothing but the listed admin changes.
- **A leaver whose key is in the Stellar CLI** can co-sign and send the same text without the page:

```bash
stellar tx sign --sign-with-key <their-identity> --network testnet <approval> | stellar tx send --network testnet
```

  Signing this way skips the page's check, so read the transaction first
  (`stellar tx decode <approval>`). The old-key test needs the key in the page or in Freighter.

## Add your contract

No code is needed if your contract has `admin()` and `set_admin(new_admin)`, or is an OpenZeppelin
`Ownable`, or has any pair of functions shaped like those under other names.

To give your kind its own name and a more telling old-key test, write an adapter: copy
[`core/adapters/fee-switch.ts`](core/adapters/fee-switch.ts) and add it to
[`core/adapters/index.ts`](core/adapters/index.ts).

```ts
export const escrow: Adapter = {
  kind: 'escrow',
  name: 'Escrow',
  holder: 'manager',                                 // returns the current admin
  method: { type: 'set', set: 'set_manager' },       // or { type: 'offerAccept', offer, accept }
  probes: ({ oldKey }) => [
    { says: 'release the escrow to itself', fn: 'release', args: [address(oldKey)] },
  ],
  matches: (fns) => fns.has('manager') && fns.has('release'),
};
```

The handover contract does not need to be redeployed: each line of the list tells it which functions to
call. A setter that needs more than the new admin's address (other than the OpenZeppelin offer) is not
supported without a small wrapper function on your contract.

## How it works

**[`contracts/handover`](contracts/handover/src/lib.rs)** is one function,
`hand_over(leaver, successor, items)`. It stores nothing and has no admin. It requires both
signatures; then for each item it checks that the leaver holds it, changes the admin, and reads it back.
Any failure, including a contract that says yes but only records a request, returns an error, and the
ledger rolls the whole transaction back.

**One transaction, two signatures.** The new admin's account sends it and pays the fee, and the leaver
is the source of the contract call, so both sign the transaction itself. The leaver's own sequence
number is not used.

**Getting the refusals onto the ledger.** A normal client never sends a call that will fail: its
simulation shows that the call now needs the new admin's signature. The page takes the footprint and fee
from that simulation and sends the call anyway, carrying only the old key's own approval, which is
exactly what made the same call succeed before the handover. The network includes it, runs it, and
records it as failed: `Unauthorized function call for address <new admin>`. The control step and
`npm run demo` send the same calls before the handover to show they go through then.

### The five demo contracts, in Solidity terms

| Contract | Like | Admin functions |
| --- | --- | --- |
| Two asset contracts | An ERC-20 whose owner can mint | `admin`, `set_admin` (built into Stellar) |
| [`treasury`](contracts/treasury/src/lib.rs) | A vault with `onlyOwner` withdraw | `admin`, `set_admin`, `withdraw` |
| [`payroll`](contracts/payroll/src/lib.rs) | `Ownable2Step` | OpenZeppelin's `get_owner`, `transfer_ownership`, `accept_ownership` |
| [`fee-switch`](contracts/fee-switch/src/lib.rs) | A setter behind `onlyOwner` | `admin`, `set_admin`, `set_fee` |

## What is mocked

- The team (Dev and Sam), the five contracts and the two assets are our own test fixtures. "Test dollar"
  is a token we issue ourselves, not USDC.
- Nothing about the chain is mocked: every transaction shown is sent to testnet.

## Limits

- **The leaver has to cooperate.** A lost key, or a leaver who will not sign, needs something else.
- **Only the contracts you list.** It does not discover what a key controls.
- **Only admin rights the adapters describe.** Separate roles (minter, pauser, operator, upgrader),
  classic account signers and balances are not moved, and the old-key test calls one admin function per
  contract, not every one.
- **An asset's issuer account** can still create the asset after its contract's admin changes. The page
  warns when the issuer is not locked; the demo locks its issuers.
- **List length** is capped by the network's per-transaction limits. Five and forty contracts both
  fitted on testnet; we did not look for the maximum.
- **Freighter** is wired in but has not been tried with the extension. Everything else was run with test
  keys.
- **Test keys sit unencrypted in the browser's storage.** That is acceptable for testnet only, and there
  is no mainnet option.
- **A testnet reset** removes the recorded evidence. `npm run deploy` (needs Rust and the Stellar CLI)
  and `npm run demo -- --record` recreate it.
- **Not audited.**

## Tests

```bash
npm run check          # types and formatting
npm test               # the library, including attempts to slip extra calls into an approval
npm run contracts:test # contract tests, including against the built wasm (Rust and Stellar CLI)
npm run test:browser   # the page, on testnet (first: npx playwright install chromium)
```

CI runs all of these, with the browser tests on a private Stellar network in Docker.

## Built at Stellar Hacks: Full Orbit

Built from scratch by [dnxcore](https://github.com/dnxcore) during the event, in December 2026, with an
AI agent (Claude Code). There are no tracks. The closest area is developer tooling and core contracts.

## License

[MIT](LICENSE)
