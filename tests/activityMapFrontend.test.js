const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../public/js/activity-detail.js'),
  'utf8',
);

function element(tagName = 'div') {
  const classes = new Set(['map-placeholder']);
  return {
    tagName,
    children: [],
    handlers: {},
    style: {},
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      contains: (name) => classes.has(name),
    },
    replaceChildren(...children) {
      this.children = children;
    },
    querySelector: () => element(),
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
  };
}

async function render(coordinates = {}) {
  const elements = {};
  vm.runInNewContext(source, {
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
  await new Promise((resolve) => setImmediate(resolve));
  return elements;
}

test('replaces a failed static map with text while preserving the activity location', async () => {
  const elements = await render({ latitude: 43.826, longitude: -111.789 });
  const map = elements['#activity-map'];
  const image = map.children[0];
  expect(image.src).toBe('/api/maps/static?lat=43.826&lng=-111.789');
  expect(map.classList.contains('map-placeholder')).toBe(false);
  image.handlers.error();
  expect(map.children).toEqual(['Map unavailable. Location: Library, Room 204']);
  expect(map.classList.contains('map-placeholder')).toBe(true);
  expect(elements['#activity-location'].textContent).toBe('Library, Room 204');
  expect(elements['#activity-error'].textContent).toBeUndefined();
});

test('activities without coordinates show the existing manual-location fallback', async () => {
  const elements = await render();
  expect(elements['#activity-map'].children).toEqual([]);
  expect(elements['#activity-map'].textContent).toBe('No map location provided.');
  expect(elements['#activity-location'].textContent).toBe('Library, Room 204');
  expect(elements['#owner-actions'].hidden).toBe(true);
});
