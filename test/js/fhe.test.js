// The Zama client with a simulated SDK: what is encrypted, the permit handed to `cast` for signing,
// one SDK per account, and how decrypted values are returned. No network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { ZamaClient } from '../../app/fhe.js';

const TOKEN = `0x${'7'.repeat(40)}`;
const USER = `0x${'a'.repeat(40)}`;
const HANDLE = `0x${'1'.repeat(64)}`;
const H2 = `0x${'2'.repeat(64)}`;
const ZERO = `0x${'0'.repeat(64)}`;

// A permit in the shape the SDK signs: no EIP712Domain entry, bigint fields.
const PERMIT = {
  domain: { name: 'Decryption', version: '1', chainId: 10901n, verifyingContract: `0x${'5'.repeat(40)}` },
  types: { UserDecryptRequestVerification: [{ name: 'publicKey', type: 'bytes' }] },
  primaryType: 'UserDecryptRequestVerification',
  message: { publicKey: '0x01', startTimestamp: 1n },
};

function fakeSdk(log) {
  return (signer) => ({
    signer,
    async encrypt(p) {
      log.push(['encrypt', p]);
      return { encryptedValues: [`0x${'ab'.repeat(32)}`], inputProof: '0x010203' };
    },
    decryption: {
      async decryptValues(inputs) {
        log.push(['decrypt', inputs, await signer.signTypedData(PERMIT)]);
        // The SDK may return handles in another case than they were given.
        return Object.fromEntries(inputs.map((x, i) => [x.encryptedValue.toUpperCase().replace('0X', '0x'), 42n + BigInt(i)]));
      },
    },
  });
}

test('encrypts a uint64 amount bound to contract and sender, as hex', async () => {
  const log = [];
  const z = await ZamaClient.create({ cast: {}, makeSdk: fakeSdk(log) });
  const r = await z.encrypt64(TOKEN, USER, 100);
  assert.deepEqual(log[0][1].values, [{ type: 'euint64', value: 100n }]);
  assert.equal(log[0][1].contractAddress.toLowerCase(), TOKEN);
  assert.equal(log[0][1].userAddress.toLowerCase(), USER);
  assert.deepEqual(r, { handle: `0x${'ab'.repeat(32)}`, proof: '0x010203' });
});

test('the permit is signed by the keystore through cast, never with a key in this process', async () => {
  const log = [];
  const signed = [];
  const cast = {
    async signTypedData(account, file) {
      signed.push({ account, typed: JSON.parse(readFileSync(file, 'utf8')), mode: statSync(file).mode & 0o777 });
      return `0x${'5'.repeat(130)}`;
    },
  };
  const z = await ZamaClient.create({ cast, makeSdk: fakeSdk(log) });
  assert.equal(await z.decrypt64('pilot-holder-a', USER, TOKEN, HANDLE), 42n);
  assert.equal(signed[0].account, 'pilot-holder-a');
  assert.equal(signed[0].mode, 0o600);
  assert.deepEqual(signed[0].typed.types.EIP712Domain.map((f) => f.name), ['name', 'version', 'chainId', 'verifyingContract']);
  assert.equal(signed[0].typed.domain.chainId, '10901');
  assert.equal(log.find((l) => l[0] === 'decrypt')[2], `0x${'5'.repeat(130)}`);
});

test('each account gets its own signer; the encrypting SDK has none', async () => {
  const made = [];
  const log = [];
  const inner = fakeSdk(log);
  const z = await ZamaClient.create({ cast: { async signTypedData() { return '0x'; } }, makeSdk: (s) => { made.push(s); return inner(s); } });
  await z.decrypt64('company', USER, TOKEN, HANDLE);
  await z.decrypt64('company', USER, TOKEN, H2);
  await z.decrypt64('holder-b', `0x${'b'.repeat(40)}`, TOKEN, HANDLE);
  assert.equal(made.length, 3);
  assert.equal(made[0], undefined);
  assert.equal(made[2].requireWalletAccount('test').address.toLowerCase(), `0x${'b'.repeat(40)}`);
  await assert.rejects(made[1].writeContract({}), /sends transactions with cast/);
});

test('several handles of one contract are decrypted in one request, empty handles read as zero', async () => {
  const log = [];
  const z = await ZamaClient.create({ cast: { async signTypedData() { return '0x'; } }, makeSdk: fakeSdk(log) });
  assert.deepEqual(await z.decryptMany('company', USER, TOKEN, [HANDLE, ZERO, H2]), [42n, 0n, 43n]);
  const calls = log.filter((l) => l[0] === 'decrypt');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][1].map((x) => x.encryptedValue), [HANDLE, H2]);
  assert.deepEqual(await z.decryptMany('company', USER, TOKEN, [ZERO]), [0n]);
  assert.equal(log.filter((l) => l[0] === 'decrypt').length, 1);
});
