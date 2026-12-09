# Sources

Only primary or highly reputable sources are used: official legal portals, regulators, standard bodies, the maintainers of audited open-source code, and recognised law or audit firms. Legal texts are listed separately, in full, in [LEGAL_BASIS.md](LEGAL_BASIS.md).

| Source | Role in this project | Link |
|---|---|---|
| ESTV working paper on crypto-assets (14 December 2021) | Tax treatment of investment tokens with participation rights | [https://www.estv.admin.ch/de/kryptowaehrungen-besteuerung](https://www.estv.admin.ch/de/kryptowaehrungen-besteuerung) |
| FINMA Guidance 06/2024 on stablecoins | Risks for issuers of stablecoins and guarantee banks | [https://www.finma.ch/en/news/2024/07/20240726-m-am-06-24-stablecoins/](https://www.finma.ch/en/news/2024/07/20240726-m-am-06-24-stablecoins/) |
| CMTAT-Confidential v0.3.0 (commit 463087c) | Share token (07 pilot) and test CHF (light variant). MPL-2.0. Audited version, used unmodified | [https://github.com/CMTA/CMTAT-Confidential](https://github.com/CMTA/CMTAT-Confidential) |
| OpenZeppelin, CMTAT-Confidential audit | Audit report | [https://www.openzeppelin.com/news/cmtat-confidential-audit](https://www.openzeppelin.com/news/cmtat-confidential-audit) |
| ERC-7984 | Confidential token standard; `confidentialTransferFrom` and operators pay the dividend | [https://eips.ethereum.org/EIPS/eip-7984](https://eips.ethereum.org/EIPS/eip-7984) |
| Zama Protocol documentation | Encrypted types, access lists, key management service | [https://docs.zama.org/protocol](https://docs.zama.org/protocol) |
| Zama Protocol, Sepolia addresses | Official list of Zama contracts on Sepolia | [https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia](https://docs.zama.org/protocol/protocol-apps/addresses/testnet/sepolia) |
| @fhevm/solidity 0.11.1 (Zama) | FHE library of the dividend contract; same version as CMTAT-Confidential v0.3.0. BSD-3-Clause-Clear | [https://github.com/zama-ai/fhevm](https://github.com/zama-ai/fhevm) |
| @zama-fhe/sdk 3.9.2 (Zama) | Encryption of amounts and user decryption in the local interface. Supported successor of `@zama-fhe/relayer-sdk`. BSD-3-Clause-Clear, no patent grant; free for research and prototyping, commercial use needs Zama's patent licence | [https://github.com/zama-ai/sdk](https://github.com/zama-ai/sdk) |
| @fhevm/sdk 0.13.9 (Zama) | FHE engine used inside `@zama-fhe/sdk`. BSD-3-Clause-Clear | [https://github.com/zama-ai/fhevm](https://github.com/zama-ai/fhevm) |
| ethers 6.16.0 | Read-only connection to Sepolia for the Zama SDK; it holds no key. MIT | [https://github.com/ethers-io/ethers.js](https://github.com/ethers-io/ethers.js) |
| @zama-fhe/relayer-sdk 0.4.1 (Zama) | Deprecated. Kept as a development-only dependency because Zama's Hardhat plugin requires it for the contract tests; the interface does not use it. BSD-3-Clause-Clear | [https://github.com/zama-ai/relayer-sdk](https://github.com/zama-ai/relayer-sdk) |
| @fhevm/hardhat-plugin 0.4.2 and @fhevm/mock-utils 0.4.2 (Zama) | FHE simulator for the contract tests, development only. BSD-3-Clause-Clear | [https://docs.zama.org/protocol/solidity-guides/development-guide/hardhat](https://docs.zama.org/protocol/solidity-guides/development-guide/hardhat) |
| Zama, licensing of its open-source software | No patent grant in BSD-3-Clause-Clear; free for development, research, prototyping and experimentation; commercial use needs Zama's patent licence | [https://www.zama.ai/post/open-source](https://www.zama.ai/post/open-source) |
| Hardhat 2.28.6 (Nomic Foundation) | Test runner for the contract tests, development only. MIT | [https://github.com/NomicFoundation/hardhat](https://github.com/NomicFoundation/hardhat) |
| forge-std v1.17.0 and Foundry | Deployment script and `cast`, which signs with encrypted keystores. MIT or Apache-2.0 | [https://github.com/foundry-rs/forge-std](https://github.com/foundry-rs/forge-std) |
| RFC 8032 | Ed25519 signatures for statements | [https://www.rfc-editor.org/rfc/rfc8032](https://www.rfc-editor.org/rfc/rfc8032) |
| Node.js crypto module | AES-256-GCM, SHA-256, Ed25519 and secure randomness, backed by OpenSSL; no third-party crypto code | [https://nodejs.org/api/crypto.html](https://nodejs.org/api/crypto.html) |
| Fedlex | Official publication platform of Swiss federal law; source of every Swiss legal text | [https://www.fedlex.admin.ch/](https://www.fedlex.admin.ch/) |
| EUR-Lex | Official portal of EU law; source of every EU legal text | [https://eur-lex.europa.eu/](https://eur-lex.europa.eu/) |
| Apache License 2.0 | Licence of this repository | [https://www.apache.org/licenses/LICENSE-2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| Developer Certificate of Origin | Sign-off rule for contributions | [https://developercertificate.org/](https://developercertificate.org/) |
| Gitleaks | Secret scanning in CI (MIT licence) | [https://github.com/gitleaks/gitleaks](https://github.com/gitleaks/gitleaks) |
| EDPB Guidelines 02/2025 on blockchain, v2.0 (7 July 2026) | Benchmark for keeping personal data off-chain | [https://www.edpb.europa.eu/system/files/2026-07/edpb_guidelines_202502_blockchain_v2_en.pdf](https://www.edpb.europa.eu/system/files/2026-07/edpb_guidelines_202502_blockchain_v2_en.pdf) |

## Licence compatibility

Own code is Apache-2.0. Zama's libraries are BSD-3-Clause-Clear: compatible for research use, but they grant no patent rights (see above). CMTA libraries are MPL-2.0 (file-level copyleft): they are used unmodified as dependencies. If one of their files is ever modified, that file stays under MPL-2.0 and its source must be published. MIT and Apache-2.0 dependencies are compatible as they are.

All links were checked on 3 December 2026.
