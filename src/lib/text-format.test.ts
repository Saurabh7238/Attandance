import assert from 'node:assert/strict';
import test from 'node:test';
import { capitalizeWords } from './text-format';

test('preserves known bank acronyms and title-cases the remaining words', () => {
  assert.equal(capitalizeWords('  hdfc BANK ltd  '), 'HDFC Bank Ltd');
  assert.equal(capitalizeWords('icici bank'), 'ICICI Bank');
  assert.equal(capitalizeWords('bank of india'), 'Bank Of India');
});
