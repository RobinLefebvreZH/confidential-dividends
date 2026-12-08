import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { castError, priorityFee, Cast } from '../../app/cast.js';

test('cast errors show the real cause, not a trailing warning, and never the RPC URL', () => {
  const url = 'https://eth-sepolia.g.alchemy.com/v2/SECRET-KEY';
  const stderr = `Error: server returned an error response from ${url}: insufficient funds\nWarning: Failed to load .env: invalid syntax\n`;
  const msg = castError(stderr, url);
  assert.match(msg, /^Error: server returned an error response/);
  assert.ok(!msg.includes('SECRET-KEY'));
  assert.equal(castError('Warning: only a warning\n', url, { code: 1 }), 'cast exited with code 1; last output: Warning: only a warning');
  assert.equal(castError('', url, { code: 1 }), 'cast exited with code 1 without an error message');
  assert.equal(castError('', url), 'cast failed without an error message');
});

test('cast errors found only on stdout, timeouts and exit codes are reported, never a bare "cast failed"', () => {
  const url = 'https://eth-sepolia.g.alchemy.com/v2/SECRET-KEY';
  const fromStdout = castError('', url, { stdout: `Error: nonce too low (${url})\n`, code: 1 });
  assert.match(fromStdout, /^Error: nonce too low/);
  assert.ok(!fromStdout.includes('SECRET-KEY'));
  assert.equal(castError('', url, { killed: true, signal: 'SIGTERM', timeoutMs: 180000 }), 'cast did not finish within 180 s and was stopped');
  assert.equal(castError('', url, { code: 2 }), 'cast exited with code 2 without an error message');
});

test('every transaction carries a minimum priority fee, overridable', () => {
  assert.equal(priorityFee({}), '10000');
  assert.equal(priorityFee({ TX_PRIORITY_FEE_WEI: '50000' }), '50000');
  assert.equal(priorityFee({ TX_PRIORITY_FEE_WEI: '1e9' }), '10000');
});

test('a coloured error line is still found', () => {
  const stderr = '\u001b[33mWarning:\u001b[0m Found unknown config\n\u001b[31mError:\u001b[0m nonce too low\n';
  assert.equal(castError(stderr, 'https://rpc.example/KEY', { code: 1 }), 'Error: nonce too low');
});

// A stand-in for cast whose node always reports a stale pending nonce of 5, as a lagging node
// behind a load balancer can. Two transactions in a row must still get nonces 5 and 6.
test('consecutive transactions get consecutive nonces even when the node lags', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-cast-'));
  try {
    const log = join(dir, 'log');
    const bin = join(dir, 'cast');
    writeFileSync(bin, `#!/usr/bin/env node
const a = process.argv.slice(2);
require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + '\\n');
if (a[0] === 'wallet') console.log('0x${'1'.repeat(40)}');
else if (a[0] === 'nonce') console.log('5');
else if (a[0] === 'send') console.log(JSON.stringify({ status: '0x1', transactionHash: '0x' + 'ab'.repeat(32) }));
`);
    chmodSync(bin, 0o755);
    const pw = join(dir, 'pw');
    writeFileSync(pw, 'x', { mode: 0o600 });
    const cast = new Cast({ rpcUrl: 'https://rpc.example/KEY', passwordFiles: { company: pw }, cast: bin });
    const to = `0x${'2'.repeat(40)}`;
    await Promise.all([cast.send('company', to, 'a()'), cast.send('company', to, 'b()')]);
    const sends = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((a) => a[0] === 'send');
    assert.deepEqual(sends.map((a) => a[a.indexOf('--nonce') + 1]), ['5', '6']);
    assert.deepEqual(sends.map((a) => a[2]), ['a()', 'b()']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
