const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../public/js/activity-detail.js'),
  'utf8',
);
const mapSource = fs.readFileSync(
  path.join(__dirname, '../public/js/campus-map.js'),
  'utf8',
);

function element(tagName = 'div') {
  return {
    tagName,
    children: [],
    handlers: {},
    replaceChildren(...children) {
      this.children = children;
    },
    querySelector: () => element(),
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
  };
}

const rexburg = { latitude: 43.826, longitude: -111.789 };
const googleUrl = 'https://www.google.com/maps/dir/?api=1&destination=43.826%2C-111.789';

async function render(
  coordinates = {},
  { userAgent = 'Windows NT', mapFails = false } = {},
) {
  const elements = {
    '#activity-map': { ...element(), hidden: true },
    '#activity-directions': { ...element('a'), hidden: true },
  };
  const map = {};
  const marker = jest.fn();
  const create = mapFails
    ? jest.fn().mockRejectedValue(new Error('Google Maps unavailable'))
    : jest.fn().mockResolvedValue({ map, AdvancedMarkerElement: marker });
  const context = vm.createContext({
    navigator: { userAgent },
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: {
      getActivityId: () => 1,
      formatDate: () => 'Today',
      getJson: async (url) => {
        if (url === '/users/me') return { user: null };
        if (url.endsWith('/comments')) return { comments: [] };
        if (url.endsWith('/attendance')) return { attendance: { attendees: [] } };
        return {
          activity: {
            id: 1,
            creatorId: 7,
            location: 'Library, Room 204',
            ...coordinates,
          },
        };
      },
    },
  });
  vm.runInContext(mapSource, context);
  context.CampusMap = { ...context.CampusMap, create };
  vm.runInContext(source, context);
  await new Promise((resolve) => setImmediate(resolve));
  return { elements, create, marker, map };
}

test('centers the activity map on the saved coordinates and adds one pin', async () => {
  const { elements, create, marker, map } = await render(rexburg);
  const position = { lat: 43.826, lng: -111.789 };
  expect(create).toHaveBeenCalledWith(elements['#activity-map'], {
    center: position,
    zoom: 17,
    clickableIcons: false,
  });
  expect(marker).toHaveBeenCalledTimes(1);
  expect(marker).toHaveBeenCalledWith({ map, position, title: 'Library, Room 204' });
  expect(elements['#activity-map'].hidden).toBe(false);
  expect(elements['#activity-map-status'].textContent).toBe('');
  expect(elements['#activity-directions']).toMatchObject({
    hidden: false,
    href: googleUrl,
  });
});

test('keeps the venue and external link usable if the interactive map fails', async () => {
  const { elements } = await render(rexburg, { mapFails: true });
  expect(elements['#activity-map'].hidden).toBe(true);
  expect(elements['#activity-map-status'].textContent).toBe(
    'Map unavailable. Location: Library, Room 204',
  );
  expect(elements['#activity-directions']).toMatchObject({
    hidden: false,
    href: googleUrl,
  });
  expect(elements['#activity-location'].textContent).toBe('Library, Room 204');
  expect(elements['#activity-error'].textContent).toBeUndefined();
});

test('activities without coordinates show the existing manual-location fallback', async () => {
  const { elements, create } = await render();
  expect(create).not.toHaveBeenCalled();
  expect(elements['#activity-map'].hidden).toBe(true);
  expect(elements['#activity-map-status'].textContent).toBe('No map location provided.');
  expect(elements['#activity-directions'].hidden).toBe(true);
  expect(elements['#activity-location'].textContent).toBe('Library, Room 204');
  expect(elements['#owner-actions'].hidden).toBe(true);
});

test.each([
  ['iPhone', 'https://maps.apple.com/directions?destination=43.826%2C-111.789'],
  ['Macintosh', 'https://maps.apple.com/directions?destination=43.826%2C-111.789'],
  ['Android Firefox', 'geo:0,0?q=43.826%2C-111.789'],
  [
    'Android Chrome/140',
    `intent:0,0?q=43.826%2C-111.789#Intent;scheme=geo;S.browser_fallback_url=${encodeURIComponent(googleUrl)};end`,
  ],
])('opens the appropriate map link on %s', async (userAgent, href) => {
  const { elements } = await render(rexburg, { userAgent });
  expect(elements['#activity-directions'].href).toBe(href);
});
