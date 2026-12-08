// Calls to Sepolia through Foundry's `cast`. No signing code lives here: `cast` signs with the
// encrypted Foundry keystores. Each keystore password is passed as a file path (owner-only file in
// a private temporary folder, deleted when the interface stops), never as an argument, because
// process arguments are visible to other users of the machine. Commands run without a shell.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

// The most useful line of cast's error output: Foundry may print warnings (for example about
// .env) after the actual error, so lines starting with "Warning" are skipped. If stderr holds no
// error, stdout is searched too, and failing that the exit code, signal or timeout is reported,
// so that the interface never shows a bare "cast failed". Colour codes are removed first, since a
// coloured "Error:" would otherwise be missed. If only warnings were printed, the last one is shown
// with the exit code. The RPC URL, which contains an API key, is removed from everything returned.
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
export function castError(stderr, rpcUrl, { stdout = '', code, signal, killed, timeoutMs } = {}) {
  const lines = (text) => String(text || '').replace(ANSI, '').split('\n').map((l) => l.trim()).filter(Boolean);
  const err = lines(stderr);
  const out = lines(stdout);
  let pick = err.find((l) => /^error/i.test(l)) ?? out.find((l) => /^error/i.test(l))
    ?? err.filter((l) => !/^warning/i.test(l)).pop();
  if (!pick) {
    if (killed || signal) pick = timeoutMs ? `cast did not finish within ${timeoutMs / 1000} s and was stopped` : `cast was stopped (${signal ?? 'killed'})`;
    else if (code !== undefined && code !== null) pick = err.length ? `cast exited with code ${code}; last output: ${err.at(-1)}` : `cast exited with code ${code} without an error message`;
    else pick = 'cast failed without an error message';
  }
  return rpcUrl ? pick.split(rpcUrl).join('[rpc]') : pick;
}

// Minimum priority fee (tip) in wei on every transaction, so that none sits unmined when the base
// fee rises. The node still estimates the rest of the fee. Override with TX_PRIORITY_FEE_WEI.
export function priorityFee(env = process.env) {
  const v = env.TX_PRIORITY_FEE_WEI;
  return /^[0-9]+$/.test(v ?? '') ? v : '10000';
}

export class Cast {
  #rpcUrl; #passwordFiles; #cast; #addresses = new Map(); #nextNonce = new Map(); #queue = Promise.resolve();

  constructor({ rpcUrl, passwordFiles = {}, cast = 'cast' }) {
    if (!rpcUrl) throw new Error('SEPOLIA_RPC_URL is required');
    this.#rpcUrl = rpcUrl;
    this.#passwordFiles = passwordFiles;
    this.#cast = cast;
  }

  // Errors from execFile repeat the whole command line, which contains the RPC URL and its key.
  async #run(args, timeout) {
    try {
      const env = { ...process.env, NO_COLOR: '1' };
      return (await exec(this.#cast, args, { timeout, maxBuffer: 4 * 1024 * 1024, env })).stdout;
    } catch (err) {
      throw new Error(castError(err.stderr, this.#rpcUrl, { stdout: err.stdout, code: err.code, signal: err.signal, killed: err.killed, timeoutMs: timeout }));
    }
  }

  #keystore(account) {
    const file = this.#passwordFiles[account];
    if (!file) throw new Error(`No keystore password for ${account}`);
    return ['--account', account, '--password-file', file];
  }

  async address(account) {
    if (!this.#addresses.has(account)) this.#addresses.set(account, (await this.#run(['wallet', 'address', ...this.#keystore(account)], 60_000)).trim());
    return this.#addresses.get(account);
  }

  // Nonce for the next transaction of an account: the higher of the node's pending count and the
  // count kept here. A node behind a load balancer can lag a block behind the one that confirmed the
  // previous transaction; without this, two transactions sent in quick succession could be given
  // the same nonce and the second one rejected.
  async #nonce(account) {
    const from = await this.address(account);
    const pending = firstInt(await this.#run(['nonce', from, '--block', 'pending', '--rpc-url', this.#rpcUrl], 60_000));
    const local = this.#nextNonce.get(account) ?? 0n;
    return pending > local ? pending : local;
  }

  // Transactions are sent one at a time, so that nonces are assigned in order.
  #serial(fn) {
    const run = this.#queue.then(fn, fn);
    this.#queue = run.catch(() => {});
    return run;
  }

  // EIP-712 signature with the keystore, used to authorise a user decryption with the Zama KMS.
  async signTypedData(account, typedDataFile) {
    return (await this.#run(['wallet', 'sign', '--data', '--from-file', typedDataFile, ...this.#keystore(account)], 60_000)).trim();
  }

  async call(to, signature, args = []) {
    if (!ADDRESS.test(to)) throw new Error('Invalid contract address');
    return (await this.#run(['call', to, signature, ...args.map(String), '--rpc-url', this.#rpcUrl], 60_000)).trim();
  }

  // EIP-55 checksummed form of an address. Zama's relayer SDK refuses addresses in lower case,
  // and cast's JSON receipts and some deployment records give them in lower case.
  async checksum(address) {
    if (!ADDRESS.test(address)) throw new Error('Invalid address');
    return (await this.#run(['to-check-sum-address', address], 60_000)).trim();
  }

  async blockNumber() {
    return (await this.#run(['block-number', '--rpc-url', this.#rpcUrl], 60_000)).trim();
  }

  // Sends one transaction and waits for its receipt. Returns the transaction hash.
  send(account, to, signature, args = []) {
    if (!ADDRESS.test(to)) return Promise.reject(new Error('Invalid contract address'));
    return this.#serial(async () => {
      const nonce = await this.#nonce(account);
      const out = await this.#run(['send', to, signature, ...args.map(String), '--rpc-url', this.#rpcUrl, ...this.#keystore(account), '--nonce', nonce.toString(), '--priority-gas-price', priorityFee(), '--json'], 180_000);
      this.#nextNonce.set(account, nonce + 1n);
      const receipt = JSON.parse(out);
      if (receipt.status !== '0x1') throw new Error(`Transaction failed: ${receipt.transactionHash}`);
      return receipt.transactionHash;
    });
  }

  // Deploys a contract from its compiled bytecode and waits for the receipt. Returns
  // { tx, address }. Options come before --create, as cast requires.
  deploy(account, bytecode, constructorSig, args = []) {
    if (!/^0x[0-9a-fA-F]+$/.test(bytecode)) return Promise.reject(new Error('Invalid bytecode'));
    return this.#serial(() => this.#deploy(account, bytecode, constructorSig, args));
  }

  async #deploy(account, bytecode, constructorSig, args) {
    const nonce = await this.#nonce(account);
    const out = await this.#run(['send', '--rpc-url', this.#rpcUrl, ...this.#keystore(account), '--nonce', nonce.toString(), '--priority-gas-price', priorityFee(), '--json', '--create', bytecode, constructorSig, ...args.map(String)], 300_000);
    this.#nextNonce.set(account, nonce + 1n);
    const receipt = JSON.parse(out);
    if (receipt.status !== '0x1' || !ADDRESS.test(receipt.contractAddress ?? '')) throw new Error(`Deployment failed: ${receipt.transactionHash}`);
    return { tx: receipt.transactionHash, address: await this.checksum(receipt.contractAddress) };
  }
}

// `cast call` prints numbers as "123 [1.23e2]"; keep the exact integer.
export function firstInt(output) {
  const m = String(output).match(/^\s*(\d+)/);
  if (!m) throw new Error('Unexpected output from cast');
  return BigInt(m[1]);
}
