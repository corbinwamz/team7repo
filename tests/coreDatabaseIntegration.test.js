// Opt-in real PostgreSQL tests. Never use the application's DATABASE_URL.
const { execFile } = require('child_process');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const bcrypt = require('bcryptjs');
const { Client, Pool } = require('pg');
const request = require('supertest');

let mockClient;
let mockPool;
jest.mock('../models/db', () => ({
  query: (sql, params) => mockClient.query(sql, params),
  pool: { connect: () => mockPool.connect() },
}));

const User = require('../models/user');
const Activity = require('../models/activity');
const Attendance = require('../models/attendance');
const Comment = require('../models/comment');
const createApp = require('../app');
const execFileAsync = promisify(execFile);
const projectRoot = path.join(__dirname, '..');
const schemaSql = fs.readFileSync(path.join(projectRoot, 'db/schema.sql'), 'utf8');
const testDatabaseUrl = process.env.CORE_TEST_DATABASE_URL;
const describeDatabase = testDatabaseUrl ? describe : describe.skip;

function parseExplicitUrl(value, variable) {
  let url;
  try {
    url = new URL(value);
    decodeURIComponent(url.pathname);
  } catch {
    throw new Error(`${variable} must be a valid PostgreSQL URL.`);
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    [
      'host',
      'hostaddr',
      'port',
      'database',
      'dbname',
      'connectionString',
      'service',
    ].some((key) => url.searchParams.has(key))
  ) {
    throw new Error(`${variable} must have an explicit host without target overrides.`);
  }
  return url;
}

function safeTestUrl() {
  const url = parseExplicitUrl(testDatabaseUrl, 'CORE_TEST_DATABASE_URL');
  if (!decodeURIComponent(url.pathname).endsWith('_test')) {
    throw new Error(
      'CORE_TEST_DATABASE_URL must name a dedicated database ending _test.',
    );
  }
  if (process.env.DATABASE_URL) {
    const applicationUrl = parseExplicitUrl(process.env.DATABASE_URL, 'DATABASE_URL');
    if (
      url.hostname === applicationUrl.hostname &&
      (url.port || '5432') === (applicationUrl.port || '5432') &&
      decodeURIComponent(url.pathname) === decodeURIComponent(applicationUrl.pathname)
    ) {
      throw new Error('CORE_TEST_DATABASE_URL must differ from DATABASE_URL.');
    }
  }
  return url;
}

describeDatabase('core PostgreSQL integration', () => {
  let schemaName;
  let schemaCreated;
  let connectionString;
  let passwordHash;

  beforeAll(async () => {
    connectionString = safeTestUrl().toString();
    passwordHash = await bcrypt.hash('integration-test-password', 4);
  });

  beforeEach(async () => {
    // Only internally generated identifiers are interpolated; fixture values use $n.
    schemaName = `core_test_${randomUUID().replaceAll('-', '')}`;
    schemaCreated = false;
    const url = new URL(connectionString);
    // Override any URL options so public/application schemas cannot be searched.
    url.searchParams.set('options', `-c search_path=${schemaName}`);
    mockClient = new Client({
      connectionString: url.toString(),
      connectionTimeoutMillis: 5000,
    });
    await mockClient.connect();
    await mockClient.query(`CREATE SCHEMA ${schemaName}`);
    schemaCreated = true;
    mockPool = new Pool({
      connectionString: url.toString(),
      connectionTimeoutMillis: 5000,
      max: 5,
    });
  });

  afterEach(async () => {
    if (!mockClient) return;
    try {
      if (mockPool) await mockPool.end();
      mockPool = undefined;
      if (schemaCreated) await mockClient.query(`DROP SCHEMA ${schemaName} CASCADE`);
    } finally {
      await mockClient.end();
      mockClient = undefined;
    }
  });

  async function initialize() {
    await mockClient.query(schemaSql);
  }

  function createUser(username = 'student') {
    return User.create({ name: 'Test Student', username, passwordHash });
  }

  function createActivity(creatorId, coordinates = {}) {
    return Activity.create({
      creatorId,
      title: 'Campus games',
      startsAt: '2030-01-15T18:00:00Z',
      location: 'Student center',
      description: 'Bring a board game.',
      ...coordinates,
    });
  }

  async function runDatabaseProcess(args) {
    const url = new URL(connectionString);
    url.searchParams.set('options', `-c search_path=${schemaName}`);
    return execFileAsync(process.execPath, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        DATABASE_URL: url.toString(),
        NODE_ENV: 'test',
        PGOPTIONS: `-c search_path=${schemaName}`,
        PORT: '0',
      },
      timeout: 15000,
    });
  }

  async function runInitializer() {
    // Invoke the same npm lifecycle command on Windows and POSIX without a shell.
    // npm_execpath is provided by the outer `npm test` invocation.
    const npmCli = process.env.npm_execpath;
    if (!npmCli) throw new Error('Run these tests through npm test.');
    try {
      await runDatabaseProcess([npmCli, 'run', 'db:init']);
    } catch {
      // Child-process errors contain its environment/arguments; keep credentials private.
      throw new Error('npm run db:init failed in the isolated test schema.');
    }
  }

  test('npm run db:init initializes a fresh schema and safely preserves data on rerun', async () => {
    expect((await mockClient.query('SELECT current_schema() AS name')).rows[0].name).toBe(
      schemaName,
    );
    expect(
      (
        await mockClient.query('SELECT tablename FROM pg_tables WHERE schemaname = $1', [
          schemaName,
        ])
      ).rows,
    ).toEqual([]);
    await expect(runDatabaseProcess(['scripts/db-check.js'])).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining(
        'Missing: activities, attendance, comments, user_avatars, users.',
      ),
    });
    await runInitializer();
    const tables = await mockClient.query(
      'SELECT tablename FROM pg_tables WHERE schemaname = $1 ORDER BY tablename',
      [schemaName],
    );
    expect(tables.rows.map((row) => row.tablename)).toEqual([
      'activities',
      'attendance',
      'comments',
      'user_avatars',
      'users',
    ]);
    const user = await createUser();
    const activity = await createActivity(user.id);
    await Attendance.setGoing(activity.id, user.id);
    const comment = await Comment.create({
      activityId: activity.id,
      authorId: user.id,
      message: 'Keep this comment.',
    });
    const before = await Activity.findById(activity.id);
    await runInitializer();
    expect(await User.findByUsername('STUDENT')).toMatchObject({ id: user.id });
    expect(await Activity.findById(activity.id)).toEqual(before);
    expect(await Attendance.listByActivity(activity.id)).toHaveLength(1);
    expect(await Comment.listByActivity(activity.id)).toEqual([
      expect.objectContaining({ id: comment.id, message: 'Keep this comment.' }),
    ]);
  }, 40000);

  test('rejects a pre-upgrade schema until db:init restores the feed and profile', async () => {
    await initialize();
    const user = await createUser();
    const activity = await createActivity(user.id);
    await Attendance.setGoing(activity.id, user.id);
    const comment = await Comment.create({
      activityId: activity.id,
      authorId: user.id,
      message: 'Keep this discussion.',
    });
    // Reproduce the older development database without touching the application database.
    await mockClient.query(`
      ALTER TABLE activities DROP COLUMN capacity, DROP COLUMN category, DROP COLUMN cover_url;
      ALTER TABLE users DROP COLUMN biography, DROP COLUMN interests, DROP COLUMN major;
    `);
    await expect(Activity.list()).rejects.toMatchObject({ code: '42703' });
    await expect(User.findPublicById(user.id)).rejects.toMatchObject({ code: '42703' });

    const expectedRemedy = expect.stringContaining('Run npm run db:init');
    await expect(runDatabaseProcess(['scripts/db-check.js'])).rejects.toMatchObject({
      code: 1,
      stderr: expectedRemedy,
    });
    await expect(runDatabaseProcess(['server.js'])).rejects.toMatchObject({
      code: 1,
      stderr: expectedRemedy,
      stdout: expect.not.stringContaining('Listening on'),
    });
    await expect(Activity.list()).rejects.toMatchObject({ code: '42703' });

    await runInitializer();
    await expect(runDatabaseProcess(['scripts/db-check.js'])).resolves.toMatchObject({
      stdout: expect.stringContaining('Application schema is ready.'),
    });
    await expect(Activity.list()).resolves.toEqual([
      expect.objectContaining({
        id: activity.id,
        category: 'Other',
        coverUrl: null,
        capacity: null,
        goingCount: 1,
      }),
    ]);
    await expect(User.findPublicById(user.id)).resolves.toMatchObject({
      id: user.id,
      biography: '',
      interests: '',
      major: '',
    });
    await expect(Comment.listByActivity(activity.id)).resolves.toEqual([
      expect.objectContaining({ id: comment.id, message: comment.message }),
    ]);
  }, 60000);

  describe('core relationships and model persistence', () => {
    beforeEach(initialize);

    test('persists enhanced profiles and activity metadata through schema reruns and legacy edits', async () => {
      const user = await createUser();
      const profile = {
        biography: 'I enjoy building things.',
        major: 'Computer Science',
        interests: 'Piano, soccer',
      };
      expect(await User.updateProfile(user.id, profile)).toMatchObject(profile);
      const activity = await createActivity(user.id, {
        category: 'Sports',
        coverUrl: 'https://example.com/soccer.jpg',
      });
      await initialize();
      expect(await User.findPublicById(user.id)).toMatchObject(profile);
      const saved = await Activity.findById(activity.id);
      expect(saved).toMatchObject({
        category: 'Sports',
        coverUrl: 'https://example.com/soccer.jpg',
      });
      const legacy = { ...saved };
      delete legacy.category;
      delete legacy.coverUrl;
      await Activity.update(activity.id, { ...legacy, title: 'Updated game' });
      expect(await Activity.list({ q: 'Updated', category: 'Sports' })).toEqual([
        expect.objectContaining({
          id: activity.id,
          coverUrl: 'https://example.com/soccer.jpg',
        }),
      ]);
      expect(await Activity.list({ category: 'Arts' })).toEqual([]);
      await Activity.update(activity.id, { ...saved, coverUrl: null, category: 'Arts' });
      expect(await Activity.findById(activity.id)).toMatchObject({
        coverUrl: null,
        category: 'Arts',
      });
    });

    test('discovery uses real attendance, excludes past activities, and bounds both lists', async () => {
      const owner = await createUser('owner');
      const guest = await createUser('guest');
      const activities = [];
      for (let index = 0; index < 7; index += 1) {
        activities.push(
          await createActivity(owner.id, {
            startsAt: `2999-01-${String(index + 1).padStart(2, '0')}T18:00:00Z`,
          }),
        );
      }
      const past = await createActivity(owner.id, { startsAt: '2000-01-01T18:00:00Z' });
      await Attendance.setGoing(past.id, owner.id);
      await Attendance.setGoing(past.id, guest.id);
      await Attendance.setGoing(activities[6].id, guest.id);
      const discovery = await Activity.discovery();
      expect(discovery.upcoming.map((activity) => activity.id)).toEqual(
        activities.slice(0, 5).map((activity) => activity.id),
      );
      expect(discovery.trending.map((activity) => activity.id)).toEqual([
        activities[6].id,
        ...activities.slice(0, 4).map((activity) => activity.id),
      ]);
      expect(discovery.trending[0].goingCount).toBe(1);
      for (const activity of [...discovery.upcoming, ...discovery.trending]) {
        expect(activity.id).not.toBe(past.id);
        expect(activity).not.toHaveProperty('contact');
        expect(activity).not.toHaveProperty('password_hash');
      }
    });

    test('two users complete the authenticated launch journey with ownership, capacity, privacy and cascades', async () => {
      const app = createApp();
      const owner = request.agent(app);
      const guest = request.agent(app);
      const password = 'launch-test-password';
      const ownerAccount = {
        name: 'Launch Host',
        username: 'launch_owner',
        contactInfo: 'private-owner@example.test',
        password,
      };
      const guestAccount = {
        name: 'Launch Guest',
        username: 'launch_guest',
        contactInfo: 'private-guest@example.test',
        password,
      };
      const ownerRegistration = await owner
        .post('/register')
        .send(ownerAccount)
        .expect(201);
      const guestRegistration = await guest
        .post('/register')
        .send(guestAccount)
        .expect(201);
      const ownerId = ownerRegistration.body.user.id;
      const guestId = guestRegistration.body.user.id;
      expect(ownerId).not.toBe(guestId);
      expect(ownerRegistration.body.user).not.toHaveProperty('password_hash');
      await owner.post('/logout').expect(204);
      await owner.get('/users/me').expect(401);
      await owner
        .post('/login')
        .send({ username: ownerAccount.username, password })
        .expect(200);
      await owner
        .get('/index.html')
        .expect(200)
        .expect('Cache-Control', 'private, no-store');
      await request(app).get('/activities').expect(401);

      const fields = {
        title: 'Launch board games',
        startsAt: '2030-01-15T18:00:00.000Z',
        location: 'Launch Library',
        description: 'A real-database launch rehearsal.',
        capacity: 1,
      };
      const created = await owner.post('/activities').send(fields).expect(201);
      const activityId = created.body.activity.id;
      expect(created.body.activity).toMatchObject({
        creatorId: ownerId,
        capacity: 1,
        goingCount: 0,
      });
      const unrelated = await owner
        .post('/activities')
        .send({ ...fields, title: 'Unrelated event', location: 'Elsewhere' })
        .expect(201);
      const unrelatedId = unrelated.body.activity.id;

      for (const q of ['launch_owner', 'Launch Host']) {
        const feed = await owner
          .get('/activities')
          .query({ q, location: 'Launch Library', from: '2030-01-15', to: '2030-01-15' })
          .expect(200);
        expect(feed.body.activities).toHaveLength(1);
        expect(feed.body.activities[0].id).toBe(activityId);
      }
      expect(
        (await owner.get('/activities?location=nowhere').expect(200)).body.activities,
      ).toEqual([]);
      await guest
        .put(`/activities/${activityId}`)
        .send({ ...fields, capacity: 5 })
        .expect(403);
      await guest.delete(`/activities/${activityId}`).expect(403);
      await request(app).post(`/activities/${activityId}/attendance`).expect(401);

      const joined = await guest.post(`/activities/${activityId}/attendance`).expect(200);
      expect(joined.body.attendance).toMatchObject({
        capacity: 1,
        goingCount: 1,
        remainingSpots: 0,
        isFull: true,
        currentUserGoing: true,
      });
      expect(
        (await guest.post(`/activities/${activityId}/attendance`).expect(200)).body
          .attendance.goingCount,
      ).toBe(1);
      expect(
        (await owner.post(`/activities/${activityId}/attendance`).expect(409)).body,
      ).toEqual({ error: 'This activity is full' });
      expect(
        (await guest.delete(`/activities/${activityId}/attendance`).expect(200)).body
          .attendance,
      ).toMatchObject({ remainingSpots: 1, isFull: false, currentUserGoing: false });
      await guest.post(`/activities/${activityId}/attendance`).expect(200);

      await owner
        .put(`/activities/${activityId}`)
        .send({ ...fields, capacity: 2 })
        .expect(200);
      await owner.post(`/activities/${activityId}/attendance`).expect(200);
      expect(
        (await owner.put(`/activities/${activityId}`).send(fields).expect(409)).body
          .error,
      ).toContain('below the number going');
      await owner.delete(`/activities/${activityId}/attendance`).expect(200);
      const unlimited = await owner
        .put(`/activities/${activityId}`)
        .send({ ...fields, capacity: null })
        .expect(200);
      expect(unlimited.body.activity).toMatchObject({ capacity: null, goingCount: 1 });
      const withoutLimit = { ...fields, title: 'Updated launch games' };
      delete withoutLimit.capacity;
      expect(
        (await owner.put(`/activities/${activityId}`).send(withoutLimit).expect(200)).body
          .activity.capacity,
      ).toBeNull();

      const comment = (
        await owner
          .post(`/activities/${activityId}/comments`)
          .send({ message: 'Welcome to game night' })
          .expect(201)
      ).body.comment;
      const reply = (
        await guest
          .post(`/activities/${activityId}/comments/${comment.id}/replies`)
          .send({ message: 'I will bring cards' })
          .expect(201)
      ).body.comment;
      await guest
        .put(`/activities/${activityId}/comments/${comment.id}`)
        .send({ message: 'Not mine' })
        .expect(404);
      await guest.delete(`/activities/${activityId}/comments/${comment.id}`).expect(404);
      await owner
        .put(`/activities/${unrelatedId}/comments/${comment.id}`)
        .send({ message: 'Wrong activity' })
        .expect(404);
      await owner
        .post(`/activities/${unrelatedId}/comments/${comment.id}/replies`)
        .send({ message: 'Wrong activity reply' })
        .expect(404);
      await owner
        .put(`/activities/${activityId}/comments/${comment.id}`)
        .send({ message: 'Bring your favorite game' })
        .expect(200);
      await guest
        .put(`/activities/${activityId}/comments/${reply.id}`)
        .send({ message: 'I will bring two games' })
        .expect(200);

      const discussion = await request(app)
        .get(`/activities/${activityId}/comments`)
        .expect(200);
      expect(discussion.body.comments).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: comment.id,
            authorId: ownerId,
            message: 'Bring your favorite game',
          }),
          expect.objectContaining({
            id: reply.id,
            authorId: guestId,
            parentId: comment.id,
          }),
        ]),
      );
      const publicActivity = await request(app)
        .get(`/activities/${activityId}`)
        .expect(200);
      const publicAttendance = await request(app)
        .get(`/activities/${activityId}/attendance`)
        .expect(200);
      for (const response of [discussion, publicActivity, publicAttendance]) {
        expect(response.text).not.toContain('private-owner@example.test');
        expect(response.text).not.toContain('private-guest@example.test');
        expect(response.text).not.toContain('password_hash');
      }
      expect(
        (await owner.get('/users/me/activities').expect(200)).body.hosting,
      ).toHaveLength(2);
      expect((await guest.get('/users/me/activities').expect(200)).body.going).toEqual([
        expect.objectContaining({ id: activityId, capacity: null }),
      ]);

      await owner.delete(`/activities/${activityId}/comments/${comment.id}`).expect(204);
      expect(
        (await guest.get(`/activities/${activityId}/comments`).expect(200)).body.comments,
      ).toEqual([expect.objectContaining({ id: reply.id, parentId: null })]);
      await guest.delete(`/activities/${activityId}/comments/${reply.id}`).expect(204);
      await guest
        .post(`/activities/${activityId}/comments`)
        .send({ message: 'Deleted with activity' })
        .expect(201);
      await owner.delete(`/activities/${activityId}`).expect(204);
      await request(app).get(`/activities/${activityId}`).expect(404);
      await request(app).get(`/activities/${unrelatedId}`).expect(200);
      expect(
        (
          await mockClient.query('SELECT id FROM comments WHERE activity_id = $1', [
            activityId,
          ])
        ).rows,
      ).toEqual([]);
      expect(
        (
          await mockClient.query(
            'SELECT user_id FROM attendance WHERE activity_id = $1',
            [activityId],
          )
        ).rows,
      ).toEqual([]);
      await owner.post('/logout').expect(204);
      await guest.post('/logout').expect(204);
      await owner.get('/users/me').expect(401);
      await guest.post('/activities').send(fields).expect(401);
    }, 15000);

    test('search finds host names and usernames without exposing private account data', async () => {
      const user = await createUser('distincthost');
      const activity = await createActivity(user.id);
      for (const q of ['distincthost', 'Test Student']) {
        const results = await Activity.list({ q });
        expect(results).toHaveLength(1);
        expect(results[0]).toMatchObject({ id: activity.id });
        expect(results[0]).not.toHaveProperty('contact');
        expect(results[0]).not.toHaveProperty('contact_info');
        expect(results[0]).not.toHaveProperty('password_hash');
      }
    });

    test('upgrades existing unlimited activities and preserves limits on repeat initialization', async () => {
      const user = await createUser();
      const activity = await createActivity(user.id);
      await mockClient.query('ALTER TABLE activities DROP COLUMN capacity');
      await initialize();
      expect(await Activity.findById(activity.id)).toMatchObject({ capacity: null });
      await Activity.update(activity.id, { ...activity, capacity: 3 });
      await initialize();
      expect(await Activity.findById(activity.id)).toMatchObject({ capacity: 3 });
    });

    test.each([0, -1, 100001])(
      'rejects invalid capacity %i in the database',
      async (capacity) => {
        const user = await createUser();
        await expect(createActivity(user.id, { capacity })).rejects.toMatchObject({
          code: '23514',
        });
      },
    );

    test('serializes two last-slot joins, duplicate joins, and withdrawal/rejoin', async () => {
      const owner = await createUser('owner');
      const other = await createUser('other');
      const activity = await createActivity(owner.id, { capacity: 1 });
      const results = await Promise.allSettled([
        Attendance.setGoing(activity.id, owner.id),
        Attendance.setGoing(activity.id, other.id),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((result) => result.status === 'rejected').reason).toMatchObject(
        { code: 'ACTIVITY_FULL' },
      );
      const winner = results.find((result) => result.status === 'fulfilled').value.userId;
      const loser = winner === owner.id ? other.id : owner.id;
      await Attendance.setGoing(activity.id, winner);
      expect(await Attendance.listByActivity(activity.id)).toHaveLength(1);
      await Attendance.setWithdrawn(activity.id, winner);
      await Attendance.setGoing(activity.id, loser);
      await expect(Attendance.setGoing(activity.id, winner)).rejects.toMatchObject({
        code: 'ACTIVITY_FULL',
      });
      expect(await Activity.findById(activity.id)).toMatchObject({
        capacity: 1,
        goingCount: 1,
      });
    });

    test('rejects capacity below attendance and preserves omitted limits', async () => {
      const owner = await createUser('owner');
      const other = await createUser('other');
      const activity = await createActivity(owner.id, { capacity: 2 });
      await Attendance.setGoing(activity.id, owner.id);
      await Attendance.setGoing(activity.id, other.id);
      await expect(
        Activity.update(activity.id, { ...activity, capacity: 1 }),
      ).rejects.toMatchObject({ code: 'CAPACITY_BELOW_ATTENDANCE' });
      expect(await Activity.findById(activity.id)).toMatchObject({
        capacity: 2,
        goingCount: 2,
      });
      const fields = { ...activity };
      delete fields.capacity;
      expect(await Activity.update(activity.id, fields)).toMatchObject({ capacity: 2 });
      expect(
        await Activity.update(activity.id, { ...fields, capacity: null }),
      ).toMatchObject({ capacity: null });
    });

    test('concurrent capacity reduction and join cannot overbook', async () => {
      const owner = await createUser('owner');
      const other = await createUser('other');
      const activity = await createActivity(owner.id, { capacity: 2 });
      await Attendance.setGoing(activity.id, owner.id);
      const results = await Promise.allSettled([
        Activity.update(activity.id, { ...activity, capacity: 1 }),
        Attendance.setGoing(activity.id, other.id),
      ]);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(['ACTIVITY_FULL', 'CAPACITY_BELOW_ATTENDANCE']).toContain(
        results.find((result) => result.status === 'rejected').reason.code,
      );
      const saved = await Activity.findById(activity.id);
      expect(saved.goingCount).toBeLessThanOrEqual(saved.capacity);
    });

    test('usernames are unique regardless of case', async () => {
      const user = await createUser('Corbin');
      await expect(createUser('corbin')).rejects.toMatchObject({ code: '23505' });
      expect(await User.findByUsername('CORBIN')).toMatchObject({ id: user.id });
      expect((await mockClient.query('SELECT id FROM users')).rows).toEqual([
        { id: user.id },
      ]);
    });

    test.each([
      ['neither', null, null],
      ['both', 43.82, -111.79],
      ['zero coordinates', 0, 0],
    ])('accepts %s coordinates', async (_label, latitude, longitude) => {
      const user = await createUser();
      const activity = await createActivity(user.id, { latitude, longitude });
      expect(await Activity.findById(activity.id)).toMatchObject({ latitude, longitude });
    });

    test.each([
      ['latitude only', 43.82, null],
      ['longitude only', null, -111.79],
    ])('rejects %s', async (_label, latitude, longitude) => {
      const user = await createUser();
      await expect(
        createActivity(user.id, { latitude, longitude }),
      ).rejects.toMatchObject({
        code: '23514',
      });
      expect(await Activity.list()).toEqual([]);
    });

    test('deleting an activity cascades attendance and comments while preserving another activity', async () => {
      const user = await createUser();
      const activity = await createActivity(user.id);
      const other = await createActivity(user.id);
      for (const event of [activity, other]) {
        await Attendance.setGoing(event.id, user.id);
        await Comment.create({
          activityId: event.id,
          authorId: user.id,
          message: 'Hello',
        });
      }
      await Activity.deleteById(activity.id);
      expect(await Activity.findById(activity.id)).toBeNull();
      // Query raw tables too: model JOINs must not hide orphaned rows.
      expect((await mockClient.query('SELECT activity_id FROM attendance')).rows).toEqual(
        [{ activity_id: other.id }],
      );
      expect((await mockClient.query('SELECT activity_id FROM comments')).rows).toEqual([
        { activity_id: other.id },
      ]);
      expect(await Activity.findById(other.id)).toMatchObject({ id: other.id });
    });

    test('deleting a user cascades owned content and interactions without orphaning or deleting unrelated data', async () => {
      const owner = await createUser('owner');
      const other = await createUser('other');
      const ownedActivity = await createActivity(owner.id);
      const otherActivity = await createActivity(other.id);
      for (const event of [ownedActivity, otherActivity]) {
        for (const user of [owner, other]) {
          await Attendance.setGoing(event.id, user.id);
          await Comment.create({
            activityId: event.id,
            authorId: user.id,
            message: 'Hello',
          });
        }
      }
      await mockClient.query('DELETE FROM users WHERE id = $1', [owner.id]);
      expect((await mockClient.query('SELECT id FROM users')).rows).toEqual([
        { id: other.id },
      ]);
      expect(
        (await mockClient.query('SELECT id, creator_id FROM activities')).rows,
      ).toEqual([{ id: otherActivity.id, creator_id: other.id }]);
      expect(
        (await mockClient.query('SELECT user_id, activity_id FROM attendance')).rows,
      ).toEqual([{ user_id: other.id, activity_id: otherActivity.id }]);
      expect(
        (await mockClient.query('SELECT author_id, activity_id FROM comments')).rows,
      ).toEqual([{ author_id: other.id, activity_id: otherActivity.id }]);
    });

    test('persists a create-user -> create-activity -> attend -> comment -> read flow', async () => {
      const user = await createUser();
      const activity = await createActivity(user.id);
      await Attendance.setGoing(activity.id, user.id);
      await Attendance.setGoing(activity.id, user.id);
      const comment = await Comment.create({
        activityId: activity.id,
        authorId: user.id,
        message: 'See you there!',
      });
      expect(comment).toMatchObject({
        authorUsername: 'student',
        authorName: 'Test Student',
      });
      expect(await User.findByUsername('student')).toMatchObject({ id: user.id });
      expect(await Activity.findById(activity.id)).toMatchObject({
        creatorId: user.id,
        creatorUsername: 'student',
        creatorName: 'Test Student',
        title: 'Campus games',
        goingCount: 1,
      });
      expect(await Activity.list()).toEqual([
        expect.objectContaining({
          id: activity.id,
          creatorUsername: 'student',
          creatorName: 'Test Student',
          goingCount: 1,
        }),
      ]);
      expect(await Attendance.listByActivity(activity.id)).toEqual([
        expect.objectContaining({ userId: user.id, username: 'student' }),
      ]);
      expect((await mockClient.query('SELECT user_id FROM attendance')).rows).toEqual([
        { user_id: user.id },
      ]);
      expect(await Comment.listByActivity(activity.id)).toEqual([
        expect.objectContaining({
          id: comment.id,
          activityId: activity.id,
          authorId: user.id,
          authorUsername: 'student',
          authorName: 'Test Student',
          message: 'See you there!',
        }),
      ]);
    });
  });
});
