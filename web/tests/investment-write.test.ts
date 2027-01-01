import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { awaitInvestmentWrites, investmentWrite } from '../src/lib/investment-write';

test('portfolio writes remain pending across views and lock after an uncertain failure', async () => {
  let resolve!: (value: string) => void;
  const saved = investmentWrite(() => new Promise<string>((done) => { resolve = done; }));
  assert.throws(() => investmentWrite(async () => 'duplicate'));
  let settled = false;
  const ready = awaitInvestmentWrites().then((uncertain) => { settled = true; return uncertain; });
  await Promise.resolve();
  assert.equal(settled, false);
  resolve('saved');
  assert.equal(await saved, 'saved');
  assert.equal(await ready, false);
  await assert.rejects(investmentWrite(async () => { throw new Error('connection lost'); }));
  assert.equal(await awaitInvestmentWrites(), true);
  assert.throws(() => investmentWrite(async () => 'duplicate'));
});
