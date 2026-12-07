const request = require('supertest');
const createApp = require('../app');

describe('foundation', () => {
  const app = createApp();

  test('GET /health', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  test('unknown route 404s', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
  });

  test('malformed authentication JSON never echoes or logs password contents', async () => {
    const sentinel = 'PRIVATE_PASSWORD_SENTINEL';
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await request(app)
        .post('/register')
        .set('Content-Type', 'application/json')
        .send(`{"password":"${sentinel}",`);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'Invalid JSON body' });
      expect(res.text).not.toContain(sentinel);
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
