// Starts the local interface:  npm run ui
//
// 1. Reads .env (RPC URL, keystore names, company name) and the addresses of the deployment:
//    deployments/sepolia.json, or else Foundry's broadcast record, then writes deployments/sepolia.json.
// 2. Asks once for each keystore password, without echoing it (Enter reuses the previous one).
//    Passwords go to owner-only files in a private temporary folder, read by `cast`, deleted on exit.
// 3. Checks that the company keystore is the admin of the share register and the company of the
//    dividend contract, connects to the Zama relayer on Sepolia, then serves the interface on
//    http://127.0.0.1:<UI_PORT>.

import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Cast, firstInt } from './cast.js';
import { ZamaClient } from './fhe.js';
import { Store, defaultStateDir } from './store.js';
import { DividendService } from './service.js';
import { createApp } from './server.js';
import { loadDeployment, dividendBytecode, previousDividends, recordDistribution } from './deployment.js';


function need(name) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is missing in .env (see .env.example)`);
  return v;
}

function askHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) return reject(new Error('Run this in a terminal: passwords are typed, never passed as arguments.'));
    stdin.setRawMode(true);
    stdout.write(question);
    stdin.resume();
    let value = '';
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') { stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f') value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const d = loadDeployment();
const contracts = { shares: d.contracts.shareRegister, chf: d.contracts.testChf, dividend: d.contracts.dividend };
const rpcUrl = need('SEPOLIA_RPC_URL');
const companyAccount = need('COMPANY_ACCOUNT');
const holderAccounts = need('HOLDER_ACCOUNTS').split(',').map((s) => s.trim()).filter(Boolean);

const secretDir = mkdtempSync(join(tmpdir(), 'cdv-'));
process.on('exit', () => rmSync(secretDir, { recursive: true, force: true }));
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));

const passwordFiles = {};
let previous = '';
for (const account of [companyAccount, ...holderAccounts]) {
  const typed = await askHidden(`Keystore password for ${account}${previous ? ' (Enter = same as previous)' : ''}: `);
  previous = typed || previous;
  passwordFiles[account] = join(secretDir, account.replace(/[^A-Za-z0-9_-]/g, '_'));
  writeFileSync(passwordFiles[account], previous, { mode: 0o600 });
}

const cast = new Cast({ rpcUrl, passwordFiles });
// Deployment records may hold addresses in lower case; Zama's relayer SDK accepts only the
// checksummed form (EIP-55), so every contract address is normalised once here.
for (const k of Object.keys(contracts)) contracts[k] = await cast.checksum(contracts[k]).catch(() => { throw new Error(`Invalid ${k} address in deployments/sepolia.json: ${contracts[k]}`); });
const addressOf = async (account) => cast.address(account).catch(() => { throw new Error(`Wrong password for ${account}, or no such keystore (cast wallet list).`); });
const companyAddress = await addressOf(companyAccount);
const ADMIN_ROLE = `0x${'0'.repeat(64)}`;
for (const [name, token] of [['share register', contracts.shares], ['test CHF', contracts.chf]]) {
  const isAdmin = (await cast.call(token, 'hasRole(bytes32,address)(bool)', [ADMIN_ROLE, companyAddress])).trim() === 'true';
  if (!isAdmin) throw new Error(`${companyAccount} (${companyAddress}) is not the admin of the ${name} ${token}.`);
}
const company = (await cast.call(contracts.dividend, 'COMPANY()(address)')).trim();
if (company.toLowerCase() !== companyAddress.toLowerCase()) throw new Error(`${companyAccount} is not the company of the dividend contract ${contracts.dividend}.`);
const dividendPerShare = firstInt(await cast.call(contracts.dividend, 'DIVIDEND_PER_SHARE()(uint64)'));
const holders = [];
for (const [i, account] of holderAccounts.entries()) {
  holders.push({ name: `Holder ${String.fromCharCode(65 + i)}`, account, address: await addressOf(account) });
}

console.log('Connecting to the Zama relayer on Sepolia...');
const fhe = await ZamaClient.create({ rpcUrl, cast });

const stateDir = defaultStateDir();
const store = new Store(stateDir);
if (process.platform === 'darwin') { try { execFileSync('tmutil', ['addexclusion', stateDir], { stdio: 'ignore' }); } catch { /* not fatal */ } }

const service = new DividendService({
  cast, fhe, store, contracts, dividendPerShare,
  previous: previousDividends(d),
  dividendBytecode: () => dividendBytecode(),
  recordDistribution: (address, dps) => recordDistribution(address, dps),
  company: { name: 'Company', account: companyAccount, address: companyAddress },
  holders,
  companyInfo: { name: process.env.COMPANY_NAME || 'Pilot company (synthetic)', uid: process.env.COMPANY_UID || 'CHE-000.000.000' },
});
const app = createApp({ service });
const port = await app.listen(Number(process.env.UI_PORT || 8790));
console.log(`\nConfidential Dividends pilot running on http://127.0.0.1:${port}`);
console.log(`Dividend ${contracts.dividend}, CHF ${Number(dividendPerShare) / 100} gross per share, 35 % withheld`);
console.log('Synthetic data only. Press Ctrl+C to stop.\n');
