// Encryption and decryption through the Zama Protocol on Sepolia.
//
// Uses @zama-fhe/sdk 3.9.2 (BSD-3-Clause-Clear, Zama), the supported successor of the deprecated
// @zama-fhe/relayer-sdk. Amounts are encrypted locally, with a proof that binds them to one
// contract and one sender. Decryption is a "user decryption": the Zama key management service
// re-encrypts the values for a temporary key pair held in memory, and only this process can read
// them. The account authorises it with an EIP-712 permit signed by its own Foundry keystore through
// `cast`; no private key ever enters this process. Transactions are still sent with `cast`.
//
// Privacy settings: usage labels are not sent to the relayer (telemetry off), permits and key pairs
// live in memory only and expire after one day.

import { BaseSigner, MemoryStorage, ZamaSDK, createConfig } from '@zama-fhe/sdk';
import { sepolia } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { EthersProvider } from '@zama-fhe/sdk/ethers';
import { JsonRpcProvider, getAddress } from 'ethers';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ZERO_HANDLE = `0x${'0'.repeat(64)}`;
const DAY = 86_400;

// EIP-712 domain fields in the order the standard fixes.
const DOMAIN_FIELDS = [['name', 'string'], ['version', 'string'], ['chainId', 'uint256'], ['verifyingContract', 'address'], ['salt', 'bytes32']];

// Signs the SDK's decryption permits with a Foundry keystore. It sends no transactions.
export class CastSigner extends BaseSigner {
  #cast; #account;

  constructor(cast, account, address) {
    super({ address: getAddress(address), chainId: sepolia.id });
    this.#cast = cast;
    this.#account = account;
  }

  async signTypedData(typed) {
    const types = typed.types.EIP712Domain ? typed.types : {
      EIP712Domain: DOMAIN_FIELDS.filter(([k]) => typed.domain[k] !== undefined).map(([name, type]) => ({ name, type })),
      ...typed.types,
    };
    const dir = mkdtempSync(join(tmpdir(), 'zama-'));
    try {
      const file = join(dir, 'typed.json');
      writeFileSync(file, JSON.stringify({ ...typed, types }, (_, v) => (typeof v === 'bigint' ? v.toString() : v)), { mode: 0o600 });
      return await this.#cast.signTypedData(this.#account, file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  async writeContract() {
    throw new Error('This pilot sends transactions with cast; the Zama SDK only encrypts and decrypts.');
  }
}

function sdkFor(rpcUrl, signer) {
  const chain = { ...sepolia, network: rpcUrl };
  return new ZamaSDK(createConfig({
    chains: [chain],
    provider: new EthersProvider({ provider: new JsonRpcProvider(rpcUrl, sepolia.id, { staticNetwork: true }) }),
    signer,
    relayers: { [chain.id]: node() },
    storage: new MemoryStorage(),
    transportKeyPairTTL: DAY,
    permitTTL: 1,
    telemetry: 'off',
  }));
}

export class ZamaClient {
  #make; #cast; #reader; #accounts = new Map();

  // `makeSdk(signer)` is only passed by tests; normally the SDK talks to Zama's relayer on Sepolia.
  static async create({ rpcUrl, cast, makeSdk }) {
    const client = new ZamaClient();
    client.#make = makeSdk ?? ((signer) => sdkFor(rpcUrl, signer));
    client.#cast = cast;
    client.#reader = client.#make(undefined);
    return client;
  }

  // Returns { handle, proof } as hex strings for a uint64 amount, bound to `contract` and `sender`.
  async encrypt64(contract, sender, amount) {
    const { encryptedValues, inputProof } = await this.#reader.encrypt({
      values: [{ type: 'euint64', value: BigInt(amount) }],
      contractAddress: getAddress(contract),
      userAddress: getAddress(sender),
    });
    return { handle: encryptedValues[0], proof: inputProof };
  }

  // One SDK per keystore account, so each account signs its own permit.
  #sdk(account, address) {
    let sdk = this.#accounts.get(account);
    if (!sdk) {
      sdk = this.#make(new CastSigner(this.#cast, account, address));
      this.#accounts.set(account, sdk);
    }
    return sdk;
  }

  // Decrypts several encrypted uint64 handles of one contract for `account`, in one request.
  // The contract's access list must allow `address` on each handle. Empty handles read as 0.
  async decryptMany(account, address, contract, handles) {
    const live = [...new Set(handles.filter((h) => h !== ZERO_HANDLE))];
    const out = {};
    if (live.length) {
      const c = getAddress(contract);
      const values = await this.#sdk(account, address).decryption.decryptValues(live.map((h) => ({ encryptedValue: h, contractAddress: c })));
      for (const [h, v] of Object.entries(values)) out[h.toLowerCase()] = v;
    }
    return handles.map((h) => (h === ZERO_HANDLE ? 0n : BigInt(out[h.toLowerCase()])));
  }

  async decrypt64(account, address, contract, handle) {
    return (await this.decryptMany(account, address, contract, [handle]))[0];
  }

  dispose() {
    for (const sdk of [this.#reader, ...this.#accounts.values()]) sdk.dispose?.();
  }
}
