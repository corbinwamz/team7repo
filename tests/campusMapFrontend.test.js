const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../public/js/campus-map.js'),
  'utf8',
);
const flush = () => new Promise((resolve) => setImmediate(resolve));

function setup({ preloaded = true, configError } = {}) {
  const scripts = [];
  const timers = new Map();
  const listeners = [];
  const canvas = { replaceChildren: jest.fn() };
  const constructors = {
    Map: jest.fn(function () {}),
    InfoWindow: jest.fn(),
    AdvancedMarkerElement: jest.fn(),
    LatLngBounds: jest.fn(),
  };
  const libraries = {
    maps: { Map: constructors.Map, InfoWindow: constructors.InfoWindow },
    marker: { AdvancedMarkerElement: constructors.AdvancedMarkerElement },
    core: { LatLngBounds: constructors.LatLngBounds },
  };
  const maps = {
    importLibrary: jest.fn(async (name) => libraries[name]),
    event: {
      addListenerOnce: jest.fn((_map, event, callback) => {
        const listener = { event, callback, remove: jest.fn() };
        listeners.push(listener);
        return listener;
      }),
    },
  };
  const request = configError
    ? jest.fn().mockRejectedValue(configError)
    : jest.fn().mockResolvedValue({
        browserApiKey: 'public-browser-test-key',
        mapId: 'test-map-id',
      });
  const context = vm.createContext({
    api: { request },
    AbortSignal: { timeout: jest.fn(() => ({ aborted: false })) },
    URL,
    URLSearchParams,
    setTimeout: (callback) => {
      const token = {};
      timers.set(token, callback);
      return token;
    },
    clearTimeout: (token) => timers.delete(token),
    document: {
      createElement: () => {
        const script = {
          handlers: {},
          addEventListener(name, callback) {
            this.handlers[name] = callback;
          },
          remove: jest.fn(),
        };
        scripts.push(script);
        return script;
      },
      head: { append: jest.fn() },
    },
    ...(preloaded && { google: { maps } }),
  });
  vm.runInContext(source, context);
  return {
    context,
    canvas,
    maps,
    libraries,
    constructors,
    scripts,
    timers,
    listeners,
    request,
    create: (options) => context.CampusMap.create(canvas, options),
  };
}

function expectCleanedUp(harness) {
  expect(harness.timers.size).toBe(0);
  expect(harness.context.initCampusMap).toBeUndefined();
  expect(harness.context.gm_authFailure).toBeUndefined();
  for (const script of harness.scripts) expect(script.remove).toHaveBeenCalledTimes(1);
  for (const listener of harness.listeners)
    expect(listener.remove).toHaveBeenCalledTimes(1);
}

test('loads configured Maps and resolves only after tiles are ready, then cleans up', async () => {
  const harness = setup({ preloaded: false });
  const settled = jest.fn();
  const pending = harness.create({ center: { lat: 0, lng: 0 }, zoom: 17 });
  pending.then(settled);
  await flush();

  expect(harness.request).toHaveBeenCalledWith('/api/maps/config', {
    signal: expect.any(Object),
  });
  const script = harness.scripts[0];
  const url = new URL(script.src);
  expect(url.origin).toBe('https://maps.googleapis.com');
  expect(url.searchParams.get('key')).toBe('public-browser-test-key');
  expect(url.searchParams.get('callback')).toBe('initCampusMap');
  expect(harness.context.document.head.append).toHaveBeenCalledWith(script);
  harness.context.google = { maps: harness.maps };
  harness.context.initCampusMap();
  await flush();

  expect(harness.constructors.Map).toHaveBeenCalledWith(
    harness.canvas,
    expect.objectContaining({
      center: { lat: 0, lng: 0 },
      zoom: 17,
      mapId: 'test-map-id',
    }),
  );
  expect(settled).not.toHaveBeenCalled();
  expect(harness.listeners[0].event).toBe('tilesloaded');
  harness.listeners[0].callback();
  const ready = await pending;
  expect(ready.map).toBe(harness.constructors.Map.mock.instances[0]);
  expect(ready.AdvancedMarkerElement).toBe(harness.constructors.AdvancedMarkerElement);
  expect(ready.InfoWindow).toBe(harness.constructors.InfoWindow);
  expect(ready.LatLngBounds).toBe(harness.constructors.LatLngBounds);
  expect(harness.canvas.replaceChildren).not.toHaveBeenCalled();
  expectCleanedUp(harness);
});

test('a configuration error rejects without injecting a provider script', async () => {
  const error = new Error('Interactive maps are unavailable');
  const harness = setup({ configError: error });
  await expect(harness.create()).rejects.toBe(error);
  expect(harness.scripts).toHaveLength(0);
  expect(harness.constructors.Map).not.toHaveBeenCalled();
  expect(harness.timers.size).toBe(0);
});

test.each(['script', 'authentication'])(
  'cleans up the canvas and pending loader after a %s failure',
  async (failure) => {
    const harness = setup({ preloaded: false });
    const rejected = expect(harness.create()).rejects.toThrow(
      'Google Maps is unavailable',
    );
    await flush();
    if (failure === 'script') harness.scripts[0].handlers.error();
    else harness.context.gm_authFailure();
    await rejected;
    expect(harness.canvas.replaceChildren).toHaveBeenCalledTimes(1);
    expect(harness.constructors.Map).not.toHaveBeenCalled();
    expectCleanedUp(harness);
  },
);

test('an import failure rejects and cleans up without creating a partial map', async () => {
  const harness = setup();
  harness.maps.importLibrary.mockRejectedValue(new Error('Library unavailable'));
  await expect(harness.create()).rejects.toThrow('Library unavailable');
  expect(harness.canvas.replaceChildren).toHaveBeenCalledTimes(1);
  expect(harness.constructors.Map).not.toHaveBeenCalled();
  expectCleanedUp(harness);
});

test('a tile timeout cleans up and a later retry can succeed with the loaded provider', async () => {
  const harness = setup();
  const rejected = expect(harness.create()).rejects.toThrow('Google Maps is unavailable');
  await flush();
  [...harness.timers.values()][0]();
  await rejected;
  expect(harness.canvas.replaceChildren).toHaveBeenCalledTimes(1);
  expectCleanedUp(harness);

  const retry = harness.create();
  await flush();
  harness.listeners[1].callback();
  await expect(retry).resolves.toHaveProperty('map');
  expect(harness.constructors.Map).toHaveBeenCalledTimes(2);
  expect(harness.context.document.head.append).not.toHaveBeenCalled();
  expectCleanedUp(harness);
});

test('imports resolving after timeout cannot create a late map or tile listener', async () => {
  const harness = setup();
  const resolveImports = [];
  harness.maps.importLibrary.mockImplementation(
    (name) =>
      new Promise((resolve) => {
        resolveImports.push(() => resolve(harness.libraries[name]));
      }),
  );
  const rejected = expect(harness.create()).rejects.toThrow('Google Maps is unavailable');
  await flush();
  [...harness.timers.values()][0]();
  await rejected;
  resolveImports.forEach((resolve) => resolve());
  await flush();
  expect(harness.constructors.Map).not.toHaveBeenCalled();
  expect(harness.maps.event.addListenerOnce).not.toHaveBeenCalled();
  expectCleanedUp(harness);
});
