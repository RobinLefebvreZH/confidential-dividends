# Architecture

## Components

| Component | Origin | Role |
|---|---|---|
| Share token | CMTAT-Confidential v0.3.0, allowlist variant, deployed by the [07 pilot](https://github.com/RobinLefebvreZH/confidential-share-register) | Encrypted holdings, pause (record date), observer per holder |
| Test CHF | CMTAT-Confidential v0.3.0, light variant, 2 decimals | Confidential payment token (ERC-7984), synthetic, no value |
| `ConfidentialDividend` | Own code, about 160 lines, not audited | Computes and pays one dividend, keeps the figures encrypted |
| Zama Protocol on Sepolia | Zama | Encrypted computation, access lists, key management service |
| Local interface (`app/`) | Own code | Encrypts inputs, sends transactions through Foundry's `cast`, decrypts for the right account only, signs statements |

## Flow

1. The general meeting resolves the dividend. The company deploys one `ConfidentialDividend` with the dividend per share, in Rappen.
2. The company funds the payment: it mints encrypted test CHF to itself and makes the dividend contract an operator of that balance.
3. Record date: the company pauses the share token, then calls `openClaims()`. Holdings are frozen from then on.
4. Each holder names the dividend contract as observer of its share balance, which lets the contract compute on it, then calls `claim()`. The contract computes, under encryption:
   - gross = shares × dividend per share (zero if the holding is above the configured bound);
   - tax = gross × 35 / 100, rounded down (Art. 13 para. 1 lit. a VStG);
   - net = gross − tax, paid from the company's test CHF (Art. 14 para. 1 VStG).
5. The company decrypts the totals for its withholding tax return, pays the tax to the ESTV (off-chain) and signs a dividend statement for each holder (Art. 14 para. 2 VStG).
6. The company closes claims for good and unpauses the share token.
7. For the next dividend, the interface deploys a new `ConfidentialDividend` on the same share register and test CHF. One contract, one payout.

## Who decrypts what

| Party | Per-holder figures | Totals |
|---|---|---|
| Holder | Its own (gross, tax, net, paid) | No |
| Company | All | Yes |
| ESTV | On request, from the company | Yes, through the return |
| Public | No | No |

The access lists are set by the contract: each figure is readable by the contract itself, the holder and the company; totals by the contract and the company. The tests check that one holder cannot decrypt another's figures.

## Rounding

Tax is rounded down per holder, so that no holder is ever over-taxed. The company's liability is computed on the total, rounded half up, and the difference is paid by the company (`reconcile` in `src/withholding.js`, shown by the interface as "rounding borne by the company"). This rule is a proposal and must be confirmed with the ESTV.

Full legal texts: [LEGAL_BASIS.md](LEGAL_BASIS.md). Open points: [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).
