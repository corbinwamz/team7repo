const request = require('supertest');
const bcrypt = require('bcryptjs');

jest.mock('../models/user', () => ({
  findByUsername: jest.fn(),
  create: jest.fn(),
  findPublicById: jest.fn(),
}));

const User = require('../models/user');
const createApp = require('../app');

describe('authentication origin boundary', () => {
  let app;
  beforeEach(async () => {
    jest.clearAllMocks();
    app = createApp();
    User.findByUsername.mockResolvedValue({
      id: 1,
      username: 'student',
      password_hash: await bcrypt.hash('valid-password', 4),
    });
  });

  test.each(['/login', '/register', '/logout'])(
    'cross-origin form POST %s is rejected before account operations',
    async (route) => {
      const response = await request(app)
        .post(route)
        .set('Host', 'campus.example')
        .set('Origin', 'https://attacker.example')
        .type('form')
        .send({ username: 'student', password: 'valid-password' });
      expect(response.status).toBe(403);
      expect(response.body.error).toBe(
        'Cross-site authentication request is not allowed',
      );
      expect(User.findByUsername).not.toHaveBeenCalled();
      expect(User.create).not.toHaveBeenCalled();
    },
  );

  test.each([
    'null',
    'malformed-origin',
    'http://campus.example:3001',
    'http://campus.example/extra',
    'http://user@campus.example',
  ])('rejects mismatched or malformed Origin %s', async (origin) => {
    const response = await request(app)
      .post('/login')
      .set('Host', 'campus.example')
      .set('Origin', origin)
      .send({ username: 'student', password: 'valid-password' });
    expect(response.status).toBe(403);
    expect(User.findByUsername).not.toHaveBeenCalled();
  });

  test.each(['http://campus.example', 'http://campus.example:80'])(
    'same-origin authentication succeeds for %s',
    async (origin) => {
      const response = await request(app)
        .post('/login')
        .set('Host', 'campus.example')
        .set('Origin', origin)
        .send({ username: 'student', password: 'valid-password' });
      expect(response.status).toBe(200);
      expect(response.body.user.id).toBe(1);
    },
  );

  test('same-origin HTTPS behind the trusted proxy succeeds', async () => {
    app.set('trust proxy', 1);
    const response = await request(app)
      .post('/login')
      .set('Host', 'campus.example:443')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://campus.example')
      .send({ username: 'student', password: 'valid-password' });
    expect(response.status).toBe(200);
  });

  test('cross-site Fetch Metadata is rejected even without Origin', async () => {
    const response = await request(app)
      .post('/logout')
      .set('Sec-Fetch-Site', 'cross-site');
    expect(response.status).toBe(403);
  });

  test('clients without browser headers retain existing authentication support', async () => {
    const response = await request(app)
      .post('/login')
      .send({ username: 'student', password: 'valid-password' });
    expect(response.status).toBe(200);
  });
});
