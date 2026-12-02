const request = require('supertest');
const bcrypt = require('bcryptjs');
const fs = require('node:fs');
const path = require('node:path');

jest.mock('../models/db', () => ({ query: jest.fn() }));
jest.mock('../models/user', () => ({
  findByUsername: jest.fn(),
  create: jest.fn(),
  findPublicById: jest.fn(),
}));

const db = require('../models/db');
const User = require('../models/user');
const createApp = require('../app');

describe('feed session boundary', () => {
  let app;
  let passwordHash;
  beforeAll(async () => {
    passwordHash = await bcrypt.hash('valid-password', 4);
  });
  beforeEach(() => {
    jest.resetAllMocks();
    app = createApp();
    User.findByUsername.mockResolvedValue({
      id: 42,
      name: 'Test Student',
      username: 'student',
      password_hash: passwordHash,
    });
  });

  test.each([
    '/',
    '/?q=study',
    '/index.html',
    '/index.html?q=study',
    '/INDEX.HTML',
    '/index.html/',
    '/INDEX.HTML/',
    '/%69ndex.html',
    '/%2e/index.html',
    '/folder/%2e%2e/index.html',
    '/%5cindex.html',
    '/folder%5c..%5cINDEX.HTML',
    '/index.html%2e',
    '/index.html%20',
    '/INDEX~1.HTM',
    '/%49NDEX%7e1.HTM?q=study',
    '/index.html::$DATA',
    '/index.html%3A%3A%24DATA',
    '/INDEX~1.HTM%3A%3A%24DATA',
  ])('anonymous GET and HEAD %s never expose feed content', async (url) => {
    for (const method of ['get', 'head']) {
      const response = await request(app)[method](url);
      if (['/', '/?q=study', '/index.html', '/index.html?q=study'].includes(url)) {
        expect(response.status).toBe(302);
      } else {
        expect([302, 404]).toContain(response.status);
      }
      if (response.status === 302) {
        expect(response.headers.location).toBe('/login.html');
        expect(response.headers['cache-control']).toBe('private, no-store');
      }
      const body = response.text || response.body?.toString() || '';
      expect(body).not.toContain('id="activity-feed"');
    }
    expect(db.query).not.toHaveBeenCalled();
  });

  test('list API rejects anonymous requests before validation', async () => {
    for (const url of ['/activities', '/activities?q=study', '/activities?from=bad']) {
      const response = await request(app).get(url);
      expect(response.status).toBe(401);
      expect(response.body).toEqual({ error: 'Authentication required' });
    }
    expect(db.query).not.toHaveBeenCalled();
  });

  test('login enables document and list access; logout blocks both again', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/login').send({
      username: 'student',
      password: 'valid-password',
    });
    expect(login.status).toBe(200);
    for (const url of ['/', '/index.html?q=study']) {
      const response = await agent.get(url);
      expect(response.status).toBe(200);
      expect(response.text).toBe(
        fs.readFileSync(path.join(__dirname, '../views/feed.html'), 'utf8'),
      );
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    const head = await agent.head('/index.html');
    expect(head.status).toBe(200);
    expect(head.headers['cache-control']).toBe('private, no-store');
    for (const url of ['/index.html/', '/INDEX.HTML/?q=study']) {
      const response = await agent.get(url);
      expect(response.status).toBe(404);
      expect(response.text).not.toContain('id="activity-feed"');
    }
    db.query.mockResolvedValue({ rows: [] });
    expect((await agent.get('/activities')).status).toBe(200);
    expect((await agent.post('/logout')).status).toBe(204);
    expect((await agent.get('/index.html')).status).toBe(302);
    expect((await agent.get('/activities')).status).toBe(401);
  });

  test('register session can open the feed immediately', async () => {
    User.findByUsername.mockResolvedValue(null);
    User.create.mockResolvedValue({
      id: 43,
      name: 'New Student',
      username: 'newstudent',
    });
    const agent = request.agent(app);
    const response = await agent.post('/register').send({
      name: 'New Student',
      username: 'newstudent',
      contactInfo: 'new@example.com',
      password: 'valid-password',
    });
    expect(response.status).toBe(201);
    expect((await agent.get('/')).status).toBe(200);
  });

  test.each([
    '/login.html',
    '/register.html',
    '/activity.html',
    '/css/feed.css',
    '/js/feed.js',
    '/fonts/manrope-latin-variable.woff2',
    '/health',
  ])('public resource %s remains available', async (url) => {
    expect((await request(app).get(url)).status).toBe(200);
  });

  test.each(['/views/feed.html', '/feed.html'])(
    'private feed source %s has no public route',
    async (url) => {
      expect((await request(app).get(url)).status).toBe(404);
    },
  );
});
