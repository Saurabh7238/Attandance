import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getAttendanceStatusCode } from './attendance-status';

describe('attendance status codes', () => {
  it('uses compact codes for Excel attendance exports', () => {
    assert.equal(getAttendanceStatusCode('Present'), 'P');
    assert.equal(getAttendanceStatusCode('Absent'), 'A');
    assert.equal(getAttendanceStatusCode('Holiday'), 'H');
    assert.equal(getAttendanceStatusCode('Leave'), 'L');
  });

  it('preserves codes for other attendance statuses', () => {
    assert.equal(getAttendanceStatusCode('Half Day'), 'HD');
    assert.equal(getAttendanceStatusCode('Weekly Off'), 'WO');
    assert.equal(getAttendanceStatusCode('Not Marked'), '-');
  });
});
