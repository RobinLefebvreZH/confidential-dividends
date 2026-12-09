# Confidential Dividends

Confidential dividend distribution on tokenised shares with correct Swiss withholding tax (VStG).

> **Status:** research prototype. Not audited. Synthetic data and test networks only. Nothing in this repository is legal, tax or investment advice.

## Why this exists

When a Swiss company pays a dividend on tokenised shares in a stablecoin, every holder's gross and net amount becomes public on-chain. The withholding tax does not require that. It is levied on the company, which deducts 35 % and files an aggregate return with the ESTV. This project computes each holder's entitlement on encrypted balances, keeps every amount confidential, and gives each holder a signed statement for the refund.

The design follows the working paper *Confidential Dividends on Tokenised Shares* by Robin Lefebvre, included in [docs/paper/](docs/paper/) as PDF and Word files, with the provisions it cites in full in French. It is an ongoing working paper, updated as regulation and technology evolve.

## Goal

A working proof of concept on Ethereum Sepolia, then a limited mainnet proof of concept once the audit and legal gates are passed. See [docs/PILOT.md](docs/PILOT.md).

## What is in this repository

- `contracts/src/ConfidentialDividend.sol`: one dividend on a confidential share register. For each holder who claims, it computes gross, 35 % withholding tax and net on the encrypted holding, pays the net in a confidential test CHF and keeps every figure encrypted. About 160 lines of own code, not audited.
- `script/Deploy.s.sol`: Sepolia deployment of the test CHF (the audited CMTAT-Confidential v0.3.0, light variant) and of the dividend contract, on the share register of the [07 pilot](https://github.com/RobinLefebvreZH/confidential-share-register).
- `app/`: a local interface (Node.js, no framework) for the company and the holders.
- `src/withholding.js`: the exact arithmetic (BigInt, smallest currency unit) that the contract reproduces, with company-level reconciliation of rounding.
- `src/statement.js`: signed holder dividend statement, the private equivalent of a bank's dividend voucher (Art. 14 para. 2 VStG).
- `test/`: JavaScript tests, and contract tests in Zama's FHE simulator compared to the centime with `src/withholding.js`, including the worked example of the paper (1,250 shares at CHF 2.40).
- `contracts/vendor/`: the two CMTAT-Confidential variants as git submodules (`v0.3.0` audited and used; `v1.0.0` kept for comparison).

## What is deliberately not here (yet)

- Treaty refund procedures for holders abroad.
- Payment in a real CHF stablecoin. The pilot uses a synthetic "Test CHF" without value; a real one needs an advance ruling (see open questions).
- Batching for thousands of holders: every holder claims in its own transaction.

## Layout

```
contracts/src/          ConfidentialDividend.sol (own code, Apache-2.0)
contracts/vendor/       CMTAT-Confidential v0.3.0 and v1.0.0 (MPL-2.0, unmodified)
script/Deploy.s.sol     Sepolia deployment (Foundry)
app/                    local interface: server, Zama client, workflow, page
src/                    reference computation and signed statements
test/                   JavaScript tests; test/contracts: contract tests (Hardhat, FHE mock)
deployments/            addresses of the Sepolia deployment, written on first start
docs/                   architecture, legal basis, sources, open questions, pilot plan
```

## Quick start

Requires Node.js 22 or later, git and, for the Sepolia steps, [Foundry](https://getfoundry.sh/).

```bash
git clone https://github.com/RobinLefebvreZH/confidential-dividends.git
cd confidential-dividends
npm ci
npm run setup:contracts
npm test
npm run test:contracts
```

`npm test` runs the JavaScript tests, without network. `npm run test:contracts` compiles the contracts and runs them in Zama's FHE simulator (Hardhat with `@fhevm/hardhat-plugin`); the first run downloads the Solidity compiler 0.8.34.

### Sepolia deployment

Prerequisite: the share register of the [07 pilot](https://github.com/RobinLefebvreZH/confidential-share-register) is deployed, its holders hold shares, and you deploy from its admin account (the company). Fill in `.env` from `.env.example`, then, with the account's key in Foundry's encrypted keystore, never in `.env`:

```bash
forge build
forge script script/Deploy.s.sol --rpc-url sepolia --account pilot-admin --broadcast --slow --skip-simulation --with-gas-price 100000 --priority-gas-price 10000
```

About 6 million gas for both contracts. `--slow` sends one transaction at a time, which some smart accounts require. The fee flags keep the transactions affordable on Sepolia; if one stays pending because the base fee rose above them, run the same command with `--resume` and a higher `--with-gas-price`.

The pilot's own deployment:

| Contract | Address |
|---|---|
| ConfidentialDividend, first distribution | [0x025d437707f5aCa11614a0ce51F7d1d2B756eeed](https://sepolia.etherscan.io/address/0x025d437707f5aCa11614a0ce51F7d1d2B756eeed#code) |
| Test CHF, CMTAT-Confidential v0.3.0 | [0x962Cd6BF845633E63A425280158e7f71Aff20171](https://sepolia.etherscan.io/address/0x962Cd6BF845633E63A425280158e7f71Aff20171#code) |
| Share register, from the 07 pilot | [0x8576b8659F0C7867DF012Bca40a78C0eE3242736](https://sepolia.etherscan.io/address/0x8576b8659F0C7867DF012Bca40a78C0eE3242736#code) |

The source code of every contract above is verified on Etherscan: each link opens the **Contract** tab, where the published source can be read and compared with this repository. Test network only; no personal data is written to these contracts.

### Local interface

```bash
npm run ui
```

The terminal asks once for each keystore password (company, then holders; Enter reuses the previous one). It reads the addresses from Foundry's broadcast record and keeps them in `deployments/sepolia.json`, checks that the company keystore administers both tokens and is the company of the dividend contract, connects to the Zama relayer on Sepolia, then prints `http://127.0.0.1:8790`. From that page:

1. **fund**: the dividend contract becomes operator of the company's test CHF for 30 days, then test CHF is minted to the company, amount encrypted on this computer. If a step fails, press **fund** again: the appointment is only sent if it is missing;
2. **close the register and open claims**: the share token is paused, which fixes the holdings (record date), then claims open;
3. **opt in and claim**, for each holder: the holder names the dividend contract as observer of its share balance, then claims. The contract computes gross, tax and net under encryption and pays the net;
4. **my figures**: the holder alone decrypts its shares, gross, tax, net, amount received and test CHF balance;
5. **read the totals**: the company decrypts the totals and sees the reconciliation for its withholding tax return;
6. **sign statement**: the company decrypts a holder's figures, checks them against `src/withholding.js` and signs a dividend statement (Ed25519);
7. **close claims for good and reopen the register**: ends the distribution and unpauses the share token;
8. **start a new distribution**: deploys a new dividend contract (about 1.1 million gas) with the dividend per share you enter, on the same share register and test CHF, and lets it pay from the company's remaining test CHF. Holders opt in and claim again. Every distribution is kept in `deployments/sepolia.json`.

To check a transaction yourself on [sepolia.etherscan.io](https://sepolia.etherscan.io), no key is needed. To verify the source code of a new deployment there, you need a free Etherscan API key, which you can create at [etherscan.io/apis](https://etherscan.io/apis), then run `forge verify-contract` as described in the [Foundry documentation](https://getfoundry.sh/forge/reference/forge-verify-contract/).

## Design decisions

- **Record date by closing the register.** The company pauses the share token, then opens claims; holdings cannot move while claims are open. The audited CMTAT-Confidential has no encrypted snapshot, and writing one would add unaudited code to the most sensitive part. Pausing uses a function that is already audited. The price: share transfers stop during the distribution.
- **Claims end for good.** Once the register is reopened, the first claim closes the distribution even if the company forgot to, so that a second closing can never start a second payout on moved holdings.
- **One contract per distribution.** "Start a new distribution" deploys a fresh dividend contract instead of reopening the old one. Each contract can still pay only once, so the guarantee against double payment stays in the contract and no new on-chain code is needed. The test CHF is reused, so a new distribution costs about 1.1 million gas instead of about 6 million.
- **Holders opt in and claim.** The contract can compute on a holder's encrypted balance only if the holder grants it, by naming it as observer on the share token. No one else can grant that access, which matches the holder's control over its own data.
- **Audited payment token.** The test CHF is CMTAT-Confidential v0.3.0 (light variant), with 2 decimals so that amounts are in Rappen, like `src/withholding.js`.
- **No overflow under encryption.** Encrypted arithmetic wraps silently. The constructor refuses any dividend per share for which the largest allowed holding times the dividend times 35 does not fit in 64 bits, and a holding above that bound is paid nothing rather than a wrong amount.
- **Hardhat for tests only, Foundry for deployment.** Zama's simulator exists only as a Hardhat plugin; deployment and keystores stay with Foundry, as in the other pilots.

## Configuration

Copy `.env.example` to `.env`. `.env` is ignored by git and must never contain a private key or any other secret value; keys stay in Foundry's encrypted keystore and passwords are typed at startup. See [SECURITY.md](SECURITY.md).

## Known limitations

- **Share transfers stop during the distribution.** Pausing the 07 share token also pauses the 07 interface's transfers until step 7.
- **Opting in uses the holder's single personal observer slot.** A holder who already gave that slot to someone else must choose; the interface refuses to replace it on its own, except when the slot holds an earlier dividend contract of this pilot. The grant cannot be withdrawn for values the contract could already read (finding of the OpenZeppelin audit of CMTAT-Confidential).
- **A claim with too little funding pays zero, once.** The payment token moves zero instead of failing, so as not to reveal balances; the contract records what was actually paid, and the totals show what is still owed, which the company must settle off-chain. Fund before opening claims.
- **Totals are encrypted 64-bit sums.** With the pilot's bound of 1,000,000 shares per holder at CHF 2.40, they stay exact for any realistic register (over 70 billion holders at the maximum holding). A much larger dividend per share lowers that margin; the constructor only checks one holder.
- **Dependence on the Zama key management service.** Every decryption goes through it. If it is down, the signed statements are the fallback.
- **The transaction graph stays public.** Amounts are hidden, but who opted in and who claimed, and when, is visible.
- **Zama's patent licence.** Zama's libraries are BSD-3-Clause-Clear, which grants no patent rights. Zama allows free use for development, research, prototyping and experimentation; commercial use needs Zama's commercial patent licence.
- **Zama's client library.** The interface uses `@zama-fhe/sdk` 3.9.2, the supported SDK, which replaced the deprecated `@zama-fhe/relayer-sdk` in December 2026 ([Zama SDK documentation](https://docs.zama.org/protocol/sdk)). The contracts did not change. Decryption permits are signed by the keystore through `cast`, kept in memory only and valid for one day; no usage data is sent to Zama's relayer (telemetry off). The deprecated library stays only as a development dependency of the contract tests, because Zama's Hardhat plugin 0.4.2 requires it.
- **Development tools carry known advisories.** `npm audit` reports advisories in Hardhat 2 and its dependencies (no fix within Hardhat 2 at the time of writing). They are development-only: the local interface depends only on `@zama-fhe/relayer-sdk`, and CI blocks any advisory in runtime dependencies (`npm audit --omit=dev`). Never run the test tools with real keys.
- **The local interface keeps keystore passwords in owner-only temporary files while it runs**, deleted when it stops, and the company's Ed25519 key in `~/.local/share/confidential-dividends` (owner-only, excluded from Time Machine on macOS).

## Legal basis

Every provision below is reproduced **in full, in French and German**, with links to the official source, in [docs/LEGAL_BASIS.md](docs/LEGAL_BASIS.md).

| Provision | Why it matters here |
|---|---|
| Art. 4 para. 1 lit. b VStG | Dividends on shares issued by a Swiss company are subject to withholding tax. A ledger-based share is a share. |
| Art. 13 para. 1 lit. a VStG | Rate of 35 %. |
| Art. 14 VStG | Deduction from the payment whoever the creditor is, and the duty to give the recipient what is needed for the refund (the signed statement). |
| Art. 958f CO | Ten-year retention of the company's records, including the decrypted distribution data. |
| Art. 47 BankG | Where a bank acts as paying agent, per-holder data is covered by professional secrecy. |
| Art. 6 and 8 FADP | Per-holder dividend data is personal data; publishing it is hard to justify. |

## Documentation

- [Paper](docs/paper/): the working paper behind this project
- [Pilot plan](docs/PILOT.md): Sepolia, then mainnet, with gates
- [Architecture](docs/ARCHITECTURE.md): components, flows, trade-offs
- [Legal basis](docs/LEGAL_BASIS.md): full legal texts (FR/DE) with sources
- [Sources](docs/SOURCES.md): every reused component and reference, with links, versions and licences
- [Open questions](docs/OPEN_QUESTIONS.md): legal uncertainties and technical bottlenecks

## Licence and attribution

Code and documentation are licensed under the [Apache License 2.0](LICENSE). The working paper in `docs/paper/` is licensed under [CC BY-ND 4.0](docs/paper/LICENSE.md): it may be shared with attribution, but not altered. Keep the [NOTICE](NOTICE) file and credit the author in any copy or derivative work. [TERMS.md](TERMS.md) sets out the attribution rules, Swiss law and the jurisdiction of the courts of Zurich. Contact: robin.lefebvre.zh@gmail.com. Third-party components keep their own licences ([docs/SOURCES.md](docs/SOURCES.md)).

## Author

Robin Lefebvre, Zurich. [github.com/RobinLefebvreZH](https://github.com/RobinLefebvreZH)
