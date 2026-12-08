// The pilot's workflow, independent of the web layer.
//
// Company: fund the payment (encrypted test CHF, then the dividend contract as operator), close
// the share register and open claims (record date), end the distribution and reopen the register,
// read the totals for the withholding tax return, sign dividend statements.
// Holder: opt in (the dividend contract becomes the observer of its share balance) and claim,
// then read its own figures. Amounts never appear on-chain in clear.

import { firstInt } from './cast.js';
import { computeEntitlement, reconcile } from '../src/withholding.js';
import { buildDividendStatement, signStatement } from '../src/statement.js';

const MAX_FUNDING_RAPPEN = 100_000_000n; // CHF 1,000,000 for the pilot
const MAX_DIVIDEND_RAPPEN = 10_000n; // CHF 100 per share for the pilot
const UINT64_MAX = 2n ** 64n - 1n;
const DIVIDEND_CONSTRUCTOR = 'constructor(address,address,address,uint64,uint64)';
const OPERATOR_DAYS = 30;
const ZERO_ADDRESS = `0x${'0'.repeat(40)}`;

const yes = (out) => String(out).trim() === 'true';
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const lines = (out) => String(out).trim().split('\n').map((l) => l.trim());

// "1250.5" CHF to 125050 Rappen, without floats.
export function rappenOf(value, max = MAX_FUNDING_RAPPEN) {
  const m = /^([0-9]{1,7})(?:\.([0-9]{1,2}))?$/.exec(String(value).trim());
  if (!m) throw new Error('Amount: CHF with at most two decimals, for example 1250.50');
  const n = BigInt(m[1]) * 100n + BigInt((m[2] ?? '').padEnd(2, '0'));
  if (n === 0n) throw new Error('Amount: more than zero');
  if (n > max) throw new Error('Amount too large for the pilot');
  return n;
}

export class DividendService {
  #cast; #fhe; #store; #c; #company; #holders; #companyInfo; #chainId; #dps; #previous; #bytecode; #record; #retryDelayMs;

  // contracts: { shares, chf, dividend }; company and holders: { name, account, address }
  // previous: addresses of earlier dividend contracts of this pilot (deployments/sepolia.json)
  // dividendBytecode(): compiled ConfidentialDividend; recordDistribution(address, dps): keeps the record
  constructor({ cast, fhe, store, contracts, company, holders, companyInfo, dividendPerShare, chainId = 11155111, previous = [], dividendBytecode, recordDistribution, retryDelayMs = 8000 }) {
    this.#cast = cast;
    this.#fhe = fhe;
    this.#store = store;
    this.#c = contracts;
    this.#company = company;
    this.#holders = holders;
    this.#companyInfo = companyInfo;
    this.#dps = BigInt(dividendPerShare);
    this.#chainId = chainId;
    this.#previous = new Set(previous.map((a) => a.toLowerCase()));
    this.#bytecode = dividendBytecode;
    this.#record = recordDistribution;
    this.#retryDelayMs = retryDelayMs;
  }

  #holder(address) {
    const h = this.#holders.find((x) => same(x.address, address));
    if (!h) throw new Error('Unknown holder');
    return h;
  }

  async #state() {
    const { shares, dividend, chf } = this.#c;
    return {
      registerClosed: yes(await this.#cast.call(shares, 'paused()(bool)')),
      claimsOpen: yes(await this.#cast.call(dividend, 'claimsOpen()(bool)')),
      recordTime: firstInt(await this.#cast.call(dividend, 'recordTime()(uint64)')),
      claimCount: firstInt(await this.#cast.call(dividend, 'claimCount()(uint256)')),
      funded: yes(await this.#cast.call(chf, 'isOperator(address,address)(bool)', [this.#company.address, dividend])),
    };
  }

  async #entitlementHandles(address) {
    return lines(await this.#cast.call(this.#c.dividend, 'entitlementOf(address)(bytes32,bytes32,bytes32,bytes32)', [address]));
  }

  // What anyone can read on-chain: the phase of the distribution, who opted in and who claimed.
  // Never an amount.
  async status() {
    const s = await this.#state();
    const phase = s.recordTime === 0n ? 'not started' : s.claimsOpen ? 'claims open' : 'ended';
    const holders = [];
    for (const h of this.#holders) {
      const observer = await this.#cast.call(this.#c.shares, 'observer(address)(address)', [h.address]);
      holders.push({
        name: h.name,
        address: h.address,
        optedIn: same(observer, this.#c.dividend),
        otherObserver: !same(observer, this.#c.dividend) && !same(observer, ZERO_ADDRESS) && !this.#previous.has(String(observer).trim().toLowerCase()),
        claimed: yes(await this.#cast.call(this.#c.dividend, 'claimed(address)(bool)', [h.address])),
        netHandle: (await this.#entitlementHandles(h.address))[2],
      });
    }
    return {
      phase,
      registerClosed: s.registerClosed,
      recordTime: s.recordTime === 0n ? null : new Date(Number(s.recordTime) * 1000).toISOString(),
      claimCount: s.claimCount.toString(),
      funded: s.funded,
      dividendPerShare: this.#dps.toString(),
      dividend: this.#c.dividend,
      distribution: this.#previous.size + 1,
      holders,
    };
  }

  // Mints encrypted test CHF to the company, then lets the dividend contract pay from it.
  async fund(amount) {
    const n = rappenOf(amount);
    const { chf, dividend } = this.#c;
    const txs = [];
    // The contract is appointed operator first, so that a failure leaves nothing half done: pressing
    // "fund" again repeats only what is missing. The appointment is sent once more after a short
    // pause if the first attempt fails and the state read again shows it still missing.
    const isOperator = async () => yes(await this.#cast.call(chf, 'isOperator(address,address)(bool)', [this.#company.address, dividend]));
    for (let attempt = 1; !(await isOperator()); attempt++) {
      const until = Math.floor(Date.now() / 1000) + OPERATOR_DAYS * 86400;
      try {
        txs.push(await this.#cast.send(this.#company.account, chf, 'setOperator(address,uint48)', [dividend, until]));
        break;
      } catch (err) {
        if (attempt >= 2) throw err;
        await new Promise((r) => setTimeout(r, this.#retryDelayMs));
      }
    }
    const { handle, proof } = await this.#fhe.encrypt64(chf, this.#company.address, n);
    txs.push(await this.#cast.send(this.#company.account, chf, 'mint(address,bytes32,bytes)', [this.#company.address, handle, proof]));
    return { txs };
  }

  // Record date: the share register is closed (token paused), then claims are opened.
  async openDistribution() {
    const s = await this.#state();
    if (s.recordTime !== 0n) return { blocked: 'This distribution has already been opened once. Deploy a new dividend contract for another one.' };
    const txs = [];
    if (!s.registerClosed) txs.push(await this.#cast.send(this.#company.account, this.#c.shares, 'pause()'));
    txs.push(await this.#cast.send(this.#company.account, this.#c.dividend, 'openClaims()'));
    return { txs };
  }

  // Ends claims for good, then reopens the share register.
  async endDistribution() {
    const s = await this.#state();
    const txs = [];
    if (s.claimsOpen) txs.push(await this.#cast.send(this.#company.account, this.#c.dividend, 'closeClaims()'));
    if (s.registerClosed) txs.push(await this.#cast.send(this.#company.account, this.#c.shares, 'unpause()'));
    if (!txs.length) return { blocked: 'Nothing to do: claims are closed and the register is open.' };
    return { txs };
  }

  // A new distribution is a new dividend contract on the same share register and test CHF.
  // Each contract still pays only once, so no holder can be paid twice for the same dividend.
  async newDistribution(chfPerShare) {
    const dps = rappenOf(chfPerShare, MAX_DIVIDEND_RAPPEN);
    const s = await this.#state();
    if (s.recordTime === 0n) return { blocked: 'The current distribution has not started yet: use it first.' };
    if (s.claimsOpen || s.registerClosed) return { blocked: 'End the current distribution first (step 4), so that the register is open again.' };
    const maxShares = firstInt(await this.#cast.call(this.#c.dividend, 'MAX_SHARES_PER_HOLDER()(uint64)'));
    if (maxShares * dps * 35n > UINT64_MAX) return { blocked: 'Dividend per share too large for the holding bound.' };
    const { tx, address } = await this.#cast.deploy(this.#company.account, this.#bytecode(), DIVIDEND_CONSTRUCTOR, [this.#c.shares, this.#c.chf, this.#company.address, dps, maxShares]);
    this.#previous.add(this.#c.dividend.toLowerCase());
    this.#c.dividend = address;
    this.#dps = dps;
    this.#record(address, dps);
    // The company's remaining test CHF can pay the new dividend; fund more if it is not enough.
    const until = Math.floor(Date.now() / 1000) + OPERATOR_DAYS * 86400;
    const op = await this.#cast.send(this.#company.account, this.#c.chf, 'setOperator(address,uint48)', [address, until]);
    return { txs: [tx, op], address };
  }

  // The holder names the dividend contract as observer of its share balance, then claims.
  async claim(address) {
    const h = this.#holder(address);
    const s = await this.#state();
    if (!s.claimsOpen || !s.registerClosed) return { blocked: 'Claims are not open.' };
    if (yes(await this.#cast.call(this.#c.dividend, 'claimed(address)(bool)', [h.address]))) return { blocked: `${h.name} has already claimed.` };
    const txs = [];
    const observer = await this.#cast.call(this.#c.shares, 'observer(address)(address)', [h.address]);
    // An earlier dividend contract of this pilot may be replaced; anyone else's slot may not.
    if (!same(observer, this.#c.dividend) && !same(observer, ZERO_ADDRESS) && !this.#previous.has(String(observer).trim().toLowerCase())) {
      return { blocked: `${h.name} already has another observer (${observer.trim()}). Opting in would replace it: ${h.name} must decide that itself.` };
    }
    if (!same(observer, this.#c.dividend)) {
      txs.push(await this.#cast.send(h.account, this.#c.shares, 'setObserver(address,address)', [h.address, this.#c.dividend]));
    }
    txs.push(await this.#cast.send(h.account, this.#c.dividend, 'claim()'));
    return { txs };
  }

  async #figures(account, address, holder) {
    const [gross, tax, net, paid] = await this.#fhe.decryptMany(account, address, this.#c.dividend, await this.#entitlementHandles(holder));
    return { gross, tax, net, paid };
  }

  // The holder reads its own figures and its test CHF balance.
  async figuresAsHolder(address) {
    const h = this.#holder(address);
    if (!yes(await this.#cast.call(this.#c.dividend, 'claimed(address)(bool)', [h.address]))) return { blocked: `${h.name} has not claimed yet.` };
    const f = await this.#figures(h.account, h.address, h.address);
    const balanceHandle = await this.#cast.call(this.#c.chf, 'confidentialBalanceOf(address)(bytes32)', [h.address]);
    const [balance] = await this.#fhe.decryptMany(h.account, h.address, this.#c.chf, [balanceHandle]);
    return { shares: (f.gross / this.#dps).toString(), gross: f.gross.toString(), tax: f.tax.toString(), net: f.net.toString(), paid: f.paid.toString(), balance: balance.toString() };
  }

  // The company reads the totals for its withholding tax return, and its remaining test CHF.
  async totals() {
    const handles = lines(await this.#cast.call(this.#c.dividend, 'totals()(bytes32,bytes32,bytes32)'));
    const [gross, tax, paid] = await this.#fhe.decryptMany(this.#company.account, this.#company.address, this.#c.dividend, handles);
    const r = reconcile([{ gross, tax, net: gross - tax }]);
    const balanceHandle = await this.#cast.call(this.#c.chf, 'confidentialBalanceOf(address)(bytes32)', [this.#company.address]);
    const [balance] = await this.#fhe.decryptMany(this.#company.account, this.#company.address, this.#c.chf, [balanceHandle]);
    const claims = firstInt(await this.#cast.call(this.#c.dividend, 'claimCount()(uint256)'));
    return {
      claims: claims.toString(),
      gross: gross.toString(),
      withheld: tax.toString(),
      net: r.totalNet.toString(),
      paid: paid.toString(),
      unpaid: (r.totalNet - paid).toString(),
      taxOnTotal: r.taxOnTotal.toString(),
      companyTopUp: r.companyTopUp.toString(),
      companyBalance: balance.toString(),
    };
  }

  // Signed dividend statement for one holder (Art. 14 para. 2 VStG). The company decrypts the
  // holder's figures, checks them against the reference model, then signs.
  async statement(address) {
    const h = this.#holder(address);
    if (!yes(await this.#cast.call(this.#c.dividend, 'claimed(address)(bool)', [h.address]))) return { blocked: `${h.name} has not claimed yet.` };
    const f = await this.#figures(this.#company.account, this.#company.address, h.address);
    if (f.gross % this.#dps !== 0n) throw new Error('On-chain gross amount is not a whole number of shares');
    const shares = f.gross / this.#dps;
    const expected = computeEntitlement(shares, this.#dps);
    if (expected.tax !== f.tax || expected.net !== f.net) throw new Error('On-chain figures differ from the reference model: do not sign');
    const recordTime = firstInt(await this.#cast.call(this.#c.dividend, 'recordTime()(uint64)'));
    const now = new Date();
    const document = {
      ...buildDividendStatement({
        company: this.#companyInfo,
        security: { name: 'Confidential Share Pilot', isin: null },
        holderAddress: h.address,
        recordDate: new Date(Number(recordTime) * 1000).toISOString().slice(0, 10),
        paymentDate: now.toISOString().slice(0, 10),
        shares,
        dividendPerShareMinor: this.#dps,
        currency: 'CHF',
        entitlement: expected,
      }),
      paidMinor: f.paid.toString(),
      chainId: this.#chainId,
      distributionContract: this.#c.dividend.toLowerCase(),
      issuedAt: now.toISOString(),
    };
    const { privateKey, publicKeyPem } = this.#store.signingKey();
    const signed = signStatement(document, privateKey);
    this.#store.saveStatement(signed);
    return { signed, publicKeyPem };
  }

  statements() {
    return this.#store.statements();
  }
}
