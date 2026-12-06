import { after } from 'next/server';
import { chooseShuffleCandidate, orderShuffleIds, scheduleMixedShuffleSeed, takeMixedShuffleSeed } from
  '@/media/sort/shuffle-mixing';

jest.mock('next/server', () => ({ after: jest.fn() }));

const ids = Array.from({ length: 5160 }, (_, index) => String(index));
const older = 'a'.repeat(32);
const current = 'b'.repeat(32);

it('checks recurring neighbors throughout the catalog while keeping every item', async () => {
  const fresh = 'c'.repeat(32);
  const chosen = await chooseShuffleCandidate(ids, [older, current], [older, current, fresh]);
  expect(chosen).toBe(fresh);
  const order = await orderShuffleIds(ids, chosen);
  expect(new Set(order)).toEqual(new Set(ids));
  expect(order).not.toEqual(await orderShuffleIds(ids, current));
});

it('defers catalog work and only prepares one seed for an account and its recent orders', async () => {
  const load = jest.fn(async () => ids);
  const schedule = jest.mocked(after);
  scheduleMixedShuffleSeed([current, older], 'account-one', load);
  scheduleMixedShuffleSeed([current, older], 'account-one', load);
  expect(schedule).toHaveBeenCalledTimes(1);
  expect(load).not.toHaveBeenCalled();

  const fallback = takeMixedShuffleSeed([current, older], 'account-two');
  expect(fallback).toMatch(/^[a-f0-9]{32}$/);
  expect(load).not.toHaveBeenCalled();

  const work = schedule.mock.calls[0][0];
  if (typeof work !== 'function') { throw new Error('Expected deferred work'); }
  await work();
  expect(load).toHaveBeenCalledTimes(1);
  const chosen = takeMixedShuffleSeed([current, older], 'account-one');
  expect(chosen).toMatch(/^[a-f0-9]{32}$/);
  expect(chosen).not.toBe(fallback);
  expect(takeMixedShuffleSeed([current, older], 'account-one')).not.toBe(chosen);
});
