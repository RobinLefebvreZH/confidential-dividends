import { test } from 'node:test';
import assert from 'node:assert/strict';
import { castError, priorityFee } from '../../app/cast.js';

test('cast errors show the real cause, not a trailing warning, and never the RPC URL', () => {
  const url = 'https://eth-sepolia.g.alchemy.com/v2/SECRET-KEY';
  const stderr = `Error: server returned an error response from ${url}: insufficient funds\nWarning: Failed to load .env: invalid syntax\n`;
  const msg = castError(stderr, url);
  assert.match(msg, /^Error: server returned an error response/);
  assert.ok(!msg.includes('SECRET-KEY'));
  assert.equal(castError('Warning: only a warning\n', url, { code: 1 }), 'cast exited with code 1 without an error message');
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
