jest.mock('../models/db', () => ({
  query: jest.fn(),
  pool: { connect: jest.fn() },
}));

const db = require('../models/db');
const Activity = require('../models/activity');
const User = require('../models/user');
const UserActivity = require('../models/userActivity');
const client = { query: jest.fn(), release: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  client.query.mockReset();
  db.pool.connect.mockResolvedValue(client);
});

test('category combines with search using a separate parameter', async () => {
  db.query.mockResolvedValue({ rows: [] });
  await Activity.list({ q: 'volunteer', category: 'Service' });
  const [sql, params] = db.query.mock.calls[0];
  expect(sql).toContain('a.title ILIKE $1');
  expect(sql).toContain('a.category = $2');
  expect(params).toEqual(['%volunteer%', 'Service']);
});

test('activity creation persists cover and category without SQL interpolation', async () => {
  db.query.mockResolvedValue({ rows: [{ id: 1 }] });
  await Activity.create({
    creatorId: 2,
    title: 'Game',
    startsAt: '2027-01-01T12:00:00Z',
    location: 'Field',
    description: 'Play',
    latitude: null,
    longitude: null,
    coverUrl: 'https://example.com/game.jpg',
    category: 'Sports',
  });
  const [sql, params] = db.query.mock.calls[0];
  expect(sql).toContain('cover_url');
  expect(sql).not.toContain('https://example.com');
  expect(params.slice(-2)).toEqual(['https://example.com/game.jpg', 'Sports']);
});

test.each([
  [{}, [false, null, false, null]],
  [{ coverUrl: null, category: 'Other' }, [true, null, true, 'Other']],
  [
    { coverUrl: 'https://example.com/photo.jpg', category: 'Arts' },
    [true, 'https://example.com/photo.jpg', true, 'Arts'],
  ],
])(
  'activity updates distinguish omitted cover/category from explicit values: %j',
  async (fields, flags) => {
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 1, capacity: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    await Activity.update(1, fields);
    const [sql, params] = client.query.mock.calls[2];
    expect(sql).toContain(
      'cover_url = CASE WHEN $9::boolean THEN $10::text ELSE cover_url END',
    );
    expect(sql).toContain(
      'category = CASE WHEN $11::boolean THEN $12::varchar ELSE category END',
    );
    expect(params.slice(8)).toEqual(flags);
    expect(client.query.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  },
);

test('discovery uses one snapshot, future records, attendance ranking and bounded deterministic lists', async () => {
  const rows = [{ upcoming: [{ id: 1 }], trending: [{ id: 2 }] }];
  db.query.mockResolvedValue({ rows });
  expect(await Activity.discovery()).toEqual(rows[0]);
  const [sql, params] = db.query.mock.calls[0];
  expect(db.query).toHaveBeenCalledTimes(1);
  expect(sql).toContain('WHERE a.starts_at >= now()');
  expect(sql).toContain("WHERE att.status = 'going'");
  expect(sql).toContain('ORDER BY "startsAt" ASC, id ASC LIMIT 5');
  expect(sql).toContain('ORDER BY "goingCount" DESC, "startsAt" ASC, id ASC LIMIT 5');
  expect(sql.match(/'\[\]'::json/g)).toHaveLength(2);
  expect(sql).not.toMatch(/contact|password_hash/);
  expect(params).toEqual([]);
});

test.each(['listHostedByUser', 'listGoingByUser'])(
  '%s includes persisted presentation fields',
  async (method) => {
    db.query.mockResolvedValue({ rows: [] });
    await UserActivity[method](2);
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toContain('a.cover_url AS "coverUrl"');
    expect(sql).toContain('a.category');
    expect(params).toEqual([2]);
  },
);

test('profile saves only the authenticated target fields and returns no private data', async () => {
  const profile = { id: 2, biography: 'Student', major: 'CS', interests: 'Music' };
  db.query.mockResolvedValue({ rows: [profile] });
  expect(await User.updateProfile(2, profile)).toEqual(profile);
  const [sql, params] = db.query.mock.calls[0];
  expect(sql).toContain('WHERE id = $1');
  expect(params).toEqual([2, 'Student', 'CS', 'Music']);
  expect(sql).not.toMatch(/contact|password_hash/);
});

test('missing profile update returns null', async () => {
  db.query.mockResolvedValue({ rows: [] });
  expect(
    await User.updateProfile(404, { biography: '', major: '', interests: '' }),
  ).toBeNull();
});
