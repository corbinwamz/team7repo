jest.mock('../models/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn() },
}));

const db = require('../models/db');
const Attendance = require('../models/attendance');
const client = { query: jest.fn(), release: jest.fn() };

describe('attendance model database contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client.query.mockReset();
    db.pool.connect.mockResolvedValue(client);
  });

  test('listByActivity returns account names for users currently going', async () => {
    db.query.mockResolvedValue({
      rows: [{ userId: 2, username: 'student', name: 'Jordan Kim' }],
    });

    const attendees = await Attendance.listByActivity(9);

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('FROM attendance att');
    expect(sql).toContain('JOIN users u');
    expect(sql).toContain('u.name,');
    expect(sql).toContain('ORDER BY lower(u.name) ASC, u.id ASC');
    expect(sql).toContain("att.status = 'going'");
    expect(sql).toContain('att.activity_id = $1');
    expect(params).toEqual([9]);
    expect(attendees).toEqual([{ userId: 2, username: 'student', name: 'Jordan Kim' }]);
  });

  test('setGoing upserts attendance without creating duplicate rows', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 9, capacity: 2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [{ userId: 4, activityId: 9, status: 'going' }] })
      .mockResolvedValueOnce({ rows: [] });

    const attendance = await Attendance.setGoing(9, 4);

    const [sql, params] = client.query.mock.calls[4];
    expect(sql).toContain('INSERT INTO attendance');
    expect(sql).toContain('ON CONFLICT (user_id, activity_id)');
    expect(sql).toContain("status = 'going'");
    expect(params).toEqual([4, 9]);
    expect(attendance.status).toBe('going');
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('setWithdrawn changes an existing attendance row to withdrawn', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 9, capacity: 2 }] })
      .mockResolvedValueOnce({
        rows: [{ userId: 4, activityId: 9, status: 'withdrawn' }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const attendance = await Attendance.setWithdrawn(9, 4);

    const [sql, params] = client.query.mock.calls[2];
    expect(sql).toContain('UPDATE attendance');
    expect(sql).toContain("status = 'withdrawn'");
    expect(sql).toContain('user_id = $1');
    expect(sql).toContain('activity_id = $2');
    expect(params).toEqual([4, 9]);
    expect(attendance.status).toBe('withdrawn');
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  });

  test('already-going join succeeds at capacity without another write', async () => {
    const existing = { userId: 4, activityId: 9, status: 'going' };
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 9, capacity: 1 }] })
      .mockResolvedValueOnce({ rows: [existing] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await Attendance.setGoing(9, 4)).toEqual(existing);
    expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  });

  test('full activity rejects admission and rolls back without a write', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 9, capacity: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(Attendance.setGoing(9, 4)).rejects.toMatchObject({
      code: 'ACTIVITY_FULL',
    });
    expect(client.query.mock.calls.some(([sql]) => sql.includes('INSERT'))).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('missing activity returns an explicit not-found error', async () => {
    client.query.mockResolvedValue({ rows: [] });
    await expect(Attendance.setGoing(404, 4)).rejects.toMatchObject({
      code: 'ACTIVITY_NOT_FOUND',
    });
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('preserves query error and discards connection when rollback also fails', async () => {
    const failure = new Error('query failed');
    const rollbackFailure = new Error('connection lost');
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(failure)
      .mockRejectedValueOnce(rollbackFailure);
    await expect(Attendance.setGoing(9, 4)).rejects.toBe(failure);
    expect(client.release).toHaveBeenCalledWith(rollbackFailure);
  });
});
