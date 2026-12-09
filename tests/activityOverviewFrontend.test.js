const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../public/js/activity-map.js'),
  'utf8',
);
const campusSource = fs.readFileSync(
  path.join(__dirname, '../public/js/campus-map.js'),
  'utf8',
);

function element() {
  return {
    hidden: true,
    children: [],
    handlers: {},
    append(...children) {
      this.children.push(...children);
    },
    addEventListener(name, callback) {
      this.handlers[name] = callback;
    },
    set innerHTML(_value) {
      throw new Error('Activity content must be rendered as text');
    },
  };
}

function activity(id, latitude, longitude, title = `Activity ${id}`) {
  return { id, title, latitude, longitude, location: 'Library', startsAt: '2030-01-01' };
}

async function render(activities, { apiError, providerError } = {}) {
  const elements = {};
  const markers = [];
  const map = { fitBounds: jest.fn() };
  const bounds = { extend: jest.fn() };
  const info = { setContent: jest.fn(), open: jest.fn() };
  const provider = {
    map,
    AdvancedMarkerElement: function (options) {
      Object.assign(this, element(), options);
      markers.push(this);
    },
    InfoWindow: function () {
      return info;
    },
    LatLngBounds: function () {
      return bounds;
    },
  };
  const create = providerError
    ? jest.fn().mockRejectedValue(providerError)
    : jest.fn().mockResolvedValue(provider);
  const getJson = apiError
    ? jest.fn().mockRejectedValue(apiError)
    : jest.fn().mockResolvedValue({ activities });
  const assign = jest.fn();
  const context = vm.createContext({
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: { getJson, formatDate: () => 'January 1, 2030' },
    location: { assign },
  });
  vm.runInContext(campusSource, context);
  context.CampusMap = { ...context.CampusMap, create };
  vm.runInContext(source, context);
  await new Promise((resolve) => setImmediate(resolve));
  return { elements, markers, map, bounds, info, create, getJson, assign };
}

test('groups shared coordinates and exposes every activity with safe, encoded links', async () => {
  const title = '<img src=x onerror=alert(1)>';
  const result = await render([
    activity('1&next=evil#x', 0, 0, title),
    activity(2, '0', '0'),
    activity(3, 43.826, -111.789),
  ]);
  expect(result.getJson).toHaveBeenCalledWith('/activities');
  expect(result.markers).toHaveLength(2);
  expect(result.markers[0]).toMatchObject({
    position: { lat: 0, lng: 0 },
    title: '2 activities here',
    gmpClickable: true,
  });
  expect(result.markers[1].title).toBe('Activity 3');
  const list = result.elements['#activity-map-list'];
  expect(list.children).toHaveLength(3);
  const link = list.children[0].children[0];
  expect(link.href).toBe('activity.html?id=1%26next%3Devil%23x');
  expect(link.textContent).toBe(title);
  expect(link.children).toHaveLength(0);

  result.markers[0].handlers['gmp-click']();
  const popup = result.info.setContent.mock.calls[0][0];
  expect(popup.children).toHaveLength(2);
  expect(popup.children[0].children[0].href).toBe(link.href);
  expect(popup.children[1].children[0].href).toBe('activity.html?id=2');
  expect(result.info.open).toHaveBeenCalledWith({
    map: result.map,
    anchor: result.markers[0],
    shouldFocus: true,
  });
  expect(result.bounds.extend.mock.calls).toEqual([
    [{ lat: 0, lng: 0 }],
    [{ lat: 43.826, lng: -111.789 }],
  ]);
  expect(result.map.fitBounds).toHaveBeenCalledWith(result.bounds, 52);
  expect(result.elements['#activity-map-status'].textContent).toBe('');
});

test('omits missing and invalid coordinates while retaining a valid boundary point', async () => {
  const invalid = [
    [null, null],
    [undefined, 0],
    ['', 0],
    [' ', 0],
    ['invalid', 0],
    [Infinity, 0],
    [91, 0],
    [0, -181],
  ];
  const result = await render([
    ...invalid.map(([lat, lng], index) => activity(index, lat, lng)),
    activity(99, -90, 180),
  ]);
  expect(result.markers).toHaveLength(1);
  expect(result.markers[0].position).toEqual({ lat: -90, lng: 180 });
  expect(result.elements['#activity-map-list'].children).toHaveLength(1);
  expect(result.map.fitBounds).not.toHaveBeenCalled();
});

test.each([{ activities: [] }, { activities: [activity(1, null, null)] }])(
  'shows a no-pins state without loading Google for $activities',
  async ({ activities }) => {
    const result = await render(activities);
    expect(result.create).not.toHaveBeenCalled();
    expect(result.elements['#activity-map-status'].textContent).toBe(
      'No activities have a map pin yet.',
    );
    expect(result.elements['#activity-map-canvas'].hidden).toBe(true);
    expect(result.elements['#mapped-activities'].hidden).toBe(true);
  },
);

test('an expired session redirects to login without loading Google', async () => {
  const result = await render([], { apiError: { status: 401 } });
  expect(result.assign).toHaveBeenCalledWith('login.html');
  expect(result.create).not.toHaveBeenCalled();
});

test('an activity API failure shows a retry instruction rather than an empty state', async () => {
  const result = await render([], { apiError: new TypeError('Network unavailable') });
  expect(result.elements['#activity-map-status'].textContent).toBe(
    'Could not load activities. Refresh the page to try again.',
  );
  expect(result.assign).not.toHaveBeenCalled();
  expect(result.create).not.toHaveBeenCalled();
});

test('a provider failure keeps the linked activity list available', async () => {
  const result = await render([activity(1, 0, 0), activity(2, 0, 0)], {
    providerError: new Error('Google Maps is unavailable'),
  });
  expect(result.elements['#activity-map-canvas'].hidden).toBe(true);
  expect(result.elements['#mapped-activities'].hidden).toBe(false);
  expect(result.elements['#activity-map-status'].textContent).toBe(
    'Google Maps is unavailable. You can still open activities from the list.',
  );
  const list = result.elements['#activity-map-list'];
  expect(list.children.map((item) => item.children[0].href)).toEqual([
    'activity.html?id=1',
    'activity.html?id=2',
  ]);
});
