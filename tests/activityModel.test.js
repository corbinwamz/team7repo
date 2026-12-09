jest.mock('../models/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn() },
}));

const db = require('../models/db');
const Activity = require('../models/activity');
const client = { query: jest.fn(), release: jest.fn() };

describe('activity model database contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    client.query.mockReset();
    db.pool.connect.mockResolvedValue(client);
  });

  test('list returns activities ordered by start time', async () => {
    const rows = [
      { id: 1, creatorUsername: 'student', creatorName: 'Test Student' },
      { id: 2, creatorUsername: 'wolf', creatorName: 'Alex Wolf' },
    ];
    db.query.mockResolvedValue({ rows });

    const activities = await Activity.list();

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('FROM activities a');
    expect(sql).toContain('JOIN users u');
    expect(sql).toContain('LEFT JOIN attendance att');
    expect(sql).toContain('u.username AS "creatorUsername"');
    expect(sql).toContain('u.name AS "creatorName"');
    expect(sql).toContain('GROUP BY a.id, u.username, u.name');
    expect(sql).not.toMatch(/contact|password_hash/);
    expect(sql).toContain('ORDER BY a.starts_at ASC');
    expect(params).toEqual([]);
    expect(activities).toEqual(rows);
  });

  test('list applies parameterized search filters', async () => {
    db.query.mockResolvedValue({ rows: [] });

    await Activity.list({
      q: 'study',
      location: 'library',
      from: '2026-10-23',
      to: '2026-10-31',
    });

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('a.title ILIKE $1');
    expect(sql).toContain('u.username ILIKE $1');
    expect(sql).toContain('u.name ILIKE $1');
    expect(sql).toContain('a.location ILIKE $2');
    expect(sql).toContain('a.starts_at >= $3::date');
    expect(sql).toContain("a.starts_at < ($4::date + INTERVAL '1 day')");
    expect(params).toEqual(['%study%', '%library%', '2026-10-23', '2026-10-31']);
  });

  test('findById uses a parameterized activity ID', async () => {
    db.query.mockResolvedValue({
      rows: [
        { id: 7, creatorId: 3, creatorUsername: 'student', creatorName: 'Test Student' },
      ],
    });

    const activity = await Activity.findById(7);

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('WHERE a.id = $1');
    expect(sql).toContain('u.username AS "creatorUsername"');
    expect(sql).toContain('u.name AS "creatorName"');
    expect(sql).toContain('GROUP BY a.id, u.username, u.name');
    expect(sql).not.toMatch(/contact|password_hash/);
    expect(params).toEqual([7]);
    expect(activity.id).toBe(7);
    expect(activity.creatorName).toBe('Test Student');
    expect(activity.creatorUsername).toBe('student');
  });

  test('create inserts into the activities schema with parameterized values', async () => {
    db.query.mockResolvedValue({
      rows: [{ id: 11, creatorId: 3, title: 'Robotics Club' }],
    });

    await Activity.create({
      creatorId: 3,
      title: 'Robotics Club',
      startsAt: '2026-10-20T18:00:00-06:00',
      location: 'STC 101',
      description: 'Build robots.',
      latitude: 43.826,
      longitude: -111.789,
    });

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO activities');
    expect(sql).toContain('creator_id');
    expect(sql).toContain('starts_at');
    expect(params).toEqual([
      3,
      'Robotics Club',
      '2026-10-20T18:00:00-06:00',
      'STC 101',
      'Build robots.',
      43.826,
      -111.789,
      null,
      null,
      'Other',
    ]);
  });

  test('update changes editable fields and refreshes updated_at', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 11, capacity: 5 }] })
      .mockResolvedValueOnce({ rows: [{ count: 2 }] })
      .mockResolvedValueOnce({ rows: [{ id: 11, title: 'Updated', capacity: 5 }] })
      .mockResolvedValueOnce({ rows: [] });

    await Activity.update(11, {
      title: 'Updated',
      startsAt: '2026-10-21T18:00:00-06:00',
      location: 'STC 102',
      description: 'Updated description.',
      latitude: null,
      longitude: null,
    });

    const [sql, params] = client.query.mock.calls[3];
    expect(sql).toContain('UPDATE activities');
    expect(sql).toContain('updated_at = now()');
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual([
      11,
      'Updated',
      '2026-10-21T18:00:00-06:00',
      'STC 102',
      'Updated description.',
      null,
      null,
      5,
      false,
      null,
      false,
      null,
    ]);
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects a limit below attendance without updating the activity', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 11, capacity: 5 }] })
      .mockResolvedValueOnce({ rows: [{ count: 3 }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(Activity.update(11, { capacity: 2 })).rejects.toMatchObject({
      code: 'CAPACITY_BELOW_ATTENDANCE',
    });
    expect(
      client.query.mock.calls.some(([sql]) => sql.includes('UPDATE activities')),
    ).toBe(false);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('explicit null clears the limit without changing other update values', async () => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 11, capacity: 5 }] })
      .mockResolvedValueOnce({ rows: [{ id: 11, capacity: null }] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await Activity.update(11, { title: 'Unlimited', capacity: null })).toEqual({
      id: 11,
      capacity: null,
    });
    expect(client.query.mock.calls[2][1][7]).toBeNull();
  });

  test('missing activity returns null and closes the transaction', async () => {
    client.query.mockResolvedValue({ rows: [] });
    expect(await Activity.update(404, { capacity: 2 })).toBeNull();
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('deleteById deletes only the requested activity', async () => {
    db.query.mockResolvedValue({ rows: [{ id: 11 }] });

    const deleted = await Activity.deleteById(11);

    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('DELETE FROM activities');
    expect(sql).toContain('WHERE id = $1');
    expect(params).toEqual([11]);
    expect(deleted).toEqual({ id: 11 });
  });
});
