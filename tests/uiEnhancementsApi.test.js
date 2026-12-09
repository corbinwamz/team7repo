const express = require('express');
const request = require('supertest');
const { validationResult } = require('express-validator');

jest.mock('../models/activity', () => ({
  list: jest.fn(),
  discovery: jest.fn(),
  create: jest.fn(),
  findById: jest.fn(),
  update: jest.fn(),
}));
jest.mock('../models/user', () => ({ updateProfile: jest.fn() }));

const Activity = require('../models/activity');
const User = require('../models/user');
const activityController = require('../controllers/activityController');
const userController = require('../controllers/userController');
const {
  activityValidation,
  searchValidation,
} = require('../middleware/activityValidation');
const { profileValidation } = require('../middleware/profileValidation');

const input = {
  title: 'Robotics Club',
  startsAt: '2030-10-20T18:00:00Z',
  location: 'STC 101',
  description: 'Build robots.',
};

async function validate(chains, req) {
  await Promise.all(chains.map((chain) => chain.run(req)));
  return validationResult(req).array();
}

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => jest.resetAllMocks());

describe('UI enhancement validation and controllers without network sockets', () => {
  test.each(['Social', 'Sports', 'Arts', 'Academic', 'Service', 'Other'])(
    'accepts category %s and combines it with existing search filters',
    async (category) => {
      const req = { query: { category, q: ' study ', location: 'library' } };
      expect(await validate(searchValidation, req)).toEqual([]);
      Activity.list.mockResolvedValue([]);
      const res = response();
      await activityController.listActivities(req, res, jest.fn());
      expect(Activity.list).toHaveBeenCalledWith({
        category,
        q: 'study',
        location: 'library',
      });
    },
  );

  test.each(['Unknown', '', null, [], ['Sports'], {}, 3])(
    'rejects invalid category %p before model access',
    async (category) => {
      const req = { query: { category } };
      expect((await validate(searchValidation, req)).length).toBeGreaterThan(0);
      const res = response();
      await activityController.listActivities(req, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(400);
      expect(Activity.list).not.toHaveBeenCalled();
    },
  );

  test.each(['Unknown', '', null, [], ['Sports'], {}, 3])(
    'rejects invalid activity category %p before writes',
    async (category) => {
      const req = { body: { ...input, category } };
      expect((await validate(activityValidation, req)).length).toBeGreaterThan(0);
      const res = response();
      await activityController.createActivity(req, res, jest.fn());
      expect(res.status).toHaveBeenCalledWith(400);
      expect(Activity.create).not.toHaveBeenCalled();
    },
  );

  test.each([
    'http://example.com/a.jpg',
    'javascript:alert(1)',
    'data:image/png;base64,a',
    '//example.com/a.jpg',
    'https://user:secret@example.com/a.jpg',
    'https://example.com/a b.jpg',
    'https:\\example.com/a.jpg',
    `https://example.com/${'x'.repeat(2048)}`,
    [],
    ['https://example.com/a.jpg'],
    {},
    true,
  ])('rejects unsafe cover URL %p', async (coverUrl) => {
    const req = { body: { ...input, coverUrl } };
    const errors = await validate(activityValidation, req);
    expect(errors).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'coverUrl' })]),
    );
  });

  test.each([null, '', '  ', ' https://example.com/a.jpg '])(
    'normalizes cover URL %p and passes only approved activity fields',
    async (coverUrl) => {
      const req = {
        session: { userId: 42 },
        body: { ...input, coverUrl, category: ' Sports ', creatorId: 7 },
      };
      expect(await validate(activityValidation, req)).toEqual([]);
      Activity.create.mockResolvedValue({ id: 1, coverUrl: req.body.coverUrl });
      const res = response();
      await activityController.createActivity(req, res, jest.fn());
      expect(Activity.create).toHaveBeenCalledWith({
        ...input,
        creatorId: 42,
        latitude: null,
        longitude: null,
        category: 'Sports',
        coverUrl: typeof coverUrl === 'string' ? coverUrl.trim() || null : null,
      });
    },
  );

  test('omitted cover and category stay omitted when editing', async () => {
    const req = { params: { id: 1 }, session: { userId: 42 }, body: input };
    expect(await validate(activityValidation, req)).toEqual([]);
    Activity.findById.mockResolvedValue({ id: 1, creatorId: 42 });
    Activity.update.mockResolvedValue({ id: 1 });
    await activityController.updateActivity(req, response(), jest.fn());
    expect(Activity.update.mock.calls[0][1]).not.toHaveProperty('coverUrl');
    expect(Activity.update.mock.calls[0][1]).not.toHaveProperty('category');
  });

  test('discovery returns database-derived lists and forwards failures', async () => {
    const lists = { upcoming: [{ id: 1 }], trending: [{ id: 2 }] };
    Activity.discovery.mockResolvedValue(lists);
    const res = response();
    const next = jest.fn();
    await activityController.getDiscovery({}, res, next);
    expect(res.json).toHaveBeenCalledWith(lists);
    const failure = new Error('Database unavailable');
    Activity.discovery.mockRejectedValue(failure);
    await activityController.getDiscovery({}, res, next);
    expect(next).toHaveBeenCalledWith(failure);
  });

  test('profile writes only the session account and approved trimmed fields', async () => {
    const req = {
      session: { userId: 42 },
      body: {
        biography: ' About me ',
        major: ' Computer Science ',
        interests: ' Music, hiking ',
        id: 7,
        contact: 'private@example.com',
        password_hash: 'secret',
      },
    };
    expect(await validate(profileValidation, req)).toEqual([]);
    const user = {
      id: 42,
      biography: 'About me',
      major: 'Computer Science',
      interests: 'Music, hiking',
    };
    User.updateProfile.mockResolvedValue(user);
    const res = response();
    await userController.updateProfile(req, res, jest.fn());
    expect(User.updateProfile).toHaveBeenCalledWith(42, {
      biography: 'About me',
      major: 'Computer Science',
      interests: 'Music, hiking',
    });
    expect(res.json).toHaveBeenCalledWith({ user });
  });

  test.each([
    ['biography', undefined],
    ['biography', null],
    ['biography', []],
    ['major', {}],
    ['interests', ['music']],
    ['major', 123],
    ['biography', 'x'.repeat(1001)],
    ['major', 'x'.repeat(101)],
    ['interests', 'x'.repeat(301)],
  ])('rejects invalid profile field %s=%p before writes', async (field, value) => {
    const req = { body: { biography: '', major: '', interests: '', [field]: value } };
    expect((await validate(profileValidation, req)).length).toBeGreaterThan(0);
    const res = response();
    await userController.updateProfile(req, res, jest.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(User.updateProfile).not.toHaveBeenCalled();
  });

  test('profile can clear fields and maps missing accounts and unexpected failures', async () => {
    const req = {
      session: { userId: 42 },
      body: { biography: '', major: '', interests: '' },
    };
    expect(await validate(profileValidation, req)).toEqual([]);
    User.updateProfile.mockResolvedValue(null);
    const res = response();
    const next = jest.fn();
    await userController.updateProfile(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'User not found' });
    const failure = new Error('Database unavailable');
    User.updateProfile.mockRejectedValue(failure);
    await userController.updateProfile(req, res, next);
    expect(next).toHaveBeenCalledWith(failure);
  });
});

describe('UI enhancement route wiring', () => {
  function appFor(userId) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      if (userId) req.session = { userId };
      next();
    });
    app.use('/activities', require('../routes/activities'));
    app.use('/users', require('../routes/users'));
    return app;
  }

  test('discovery and profile writes require authentication', async () => {
    const app = appFor();
    expect((await request(app).get('/activities/discovery')).status).toBe(401);
    expect((await request(app).put('/users/me').send({})).status).toBe(401);
    expect(Activity.discovery).not.toHaveBeenCalled();
    expect(User.updateProfile).not.toHaveBeenCalled();
  });

  test('discovery route precedes activity ID matching and profile uses session identity', async () => {
    const app = appFor(42);
    Activity.discovery.mockResolvedValue({ upcoming: [], trending: [] });
    const discovery = await request(app).get('/activities/discovery');
    expect(discovery.status).toBe(200);
    expect(discovery.body).toEqual({ upcoming: [], trending: [] });
    expect(Activity.findById).not.toHaveBeenCalled();
    User.updateProfile.mockResolvedValue({
      id: 42,
      biography: '',
      major: '',
      interests: '',
    });
    const profile = await request(app)
      .put('/users/me')
      .send({ biography: '', major: '', interests: '', id: 7 });
    expect(profile.status).toBe(200);
    expect(User.updateProfile).toHaveBeenCalledWith(42, {
      biography: '',
      major: '',
      interests: '',
    });
  });
});
