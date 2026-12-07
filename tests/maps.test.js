const request = require('supertest');

const createApp = require('../app');

describe('place search route', () => {
  let fetchMock;
  let app;

  beforeAll(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  beforeEach(() => {
    process.env.GOOGLE_MAPS_API_KEY = 'server-only-test-key';
    fetchMock.mockReset();
    app = createApp();
  });

  afterAll(() => {
    delete process.env.GOOGLE_MAPS_API_KEY;
    fetchMock.mockRestore();
  });

  test('returns normalized place results with a Rexburg search bias', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        places: [
          {
            displayName: { text: 'BYU-Idaho Library' },
            formattedAddress: '525 S Center St, Rexburg, ID 83460, USA',
            location: { latitude: 43.826, longitude: -111.789 },
            placeId: 'not-returned',
          },
        ],
      }),
    });

    const response = await request(app).get('/api/maps/search?q=  library  ');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      places: [
        {
          name: 'BYU-Idaho Library',
          address: '525 S Center St, Rexburg, ID 83460, USA',
          latitude: 43.826,
          longitude: -111.789,
        },
      ],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(options.headers['X-Goog-Api-Key']).toBe('server-only-test-key');
    expect(options.headers['X-Goog-FieldMask']).toBe(
      'places.displayName,places.formattedAddress,places.location',
    );
    expect(JSON.parse(options.body)).toMatchObject({
      textQuery: 'library',
      pageSize: 5,
      locationBias: {
        circle: {
          center: { latitude: 43.826, longitude: -111.789 },
          radius: 25000,
        },
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('server-only-test-key');
  });

  test.each([
    ['missing query', undefined],
    ['blank query', '   '],
    ['short query', 'a'],
    ['oversized query', 'x'.repeat(101)],
  ])('rejects %s without calling Google', async (_label, query) => {
    const url = query === undefined ? '/api/maps/search' : `/api/maps/search?q=${query}`;
    const response = await request(app).get(url);

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: expect.any(String),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([{}, { places: [] }])(
    'returns an empty list for Google response %j',
    async (payload) => {
      fetchMock.mockResolvedValue({ ok: true, json: async () => payload });

      const response = await request(app).get('/api/maps/search?q=rare%20place');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ places: [] });
    },
  );

  test('returns an application error when Google fails', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 403 });

    const response = await request(app).get('/api/maps/search?q=library');

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      error: 'Location search is temporarily unavailable',
    });
  });

  test.each([
    null,
    [],
    'invalid',
    { places: null },
    { places: {} },
    { places: [{}] },
    { unexpected: true },
  ])('returns an application error for malformed Google data %j', async (payload) => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => payload });

    const response = await request(app).get('/api/maps/search?q=library');

    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      error: 'Location search returned an invalid response',
    });
  });
});

describe('map images and browser configuration', () => {
  let app;
  let fetchMock;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
    process.env.GOOGLE_MAPS_API_KEY = 'private-maps-key';
    process.env.GOOGLE_MAPS_BROWSER_API_KEY = 'browser-maps-key';
    process.env.GOOGLE_MAPS_MAP_ID = 'campus-map-id';
    app = createApp();
  });

  afterEach(() => {
    fetchMock.mockRestore();
    delete process.env.GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_BROWSER_API_KEY;
    delete process.env.GOOGLE_MAPS_MAP_ID;
  });

  test('serves only browser map configuration and allows the Google Maps script', async () => {
    const response = await request(app).get('/api/maps/config').expect(200);
    expect(response.body).toEqual({
      browserApiKey: 'browser-maps-key',
      mapId: 'campus-map-id',
    });
    const page = await request(app).get('/map.html').expect(200);
    expect(page.headers['content-security-policy']).toContain(
      "script-src 'self' https://maps.googleapis.com",
    );
  });

  test('refuses to serve the server key as browser config', async () => {
    process.env.GOOGLE_MAPS_BROWSER_API_KEY = process.env.GOOGLE_MAPS_API_KEY;
    await request(createApp()).get('/api/maps/config').expect(503);
  });

  test('proxies the provider image and positions its marker at the saved coordinates', async () => {
    fetchMock.mockResolvedValue(
      new Response('image bytes', {
        headers: { 'Content-Type': 'image/png' },
      }),
    );
    const response = await request(app)
      .get('/api/maps/static?lat=0&lng=-111.789')
      .expect(200);
    expect(response.headers['content-type']).toBe('image/png');
    expect(response.body.toString()).toBe('image bytes');
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.get('markers')).toBe('color:red|0,-111.789');
    expect(url.searchParams.get('key')).toBe('private-maps-key');
  });

  test.each(['lat=&lng=0', 'lat=0&lat=1&lng=0'])(
    'rejects invalid coordinates (%s) before requesting an image',
    async (query) => {
      await request(app).get(`/api/maps/static?${query}`).expect(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  test('returns a gateway timeout for an upstream timeout', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'));
    await request(app).get('/api/maps/static?lat=0&lng=0').expect(504);
  });
});
