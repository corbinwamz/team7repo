const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(
  path.join(__dirname, '../public/js/location-picker.js'),
  'utf8',
);

function element(tagName = 'div') {
  return {
    tagName,
    children: [],
    handlers: {},
    value: '',
    textContent: '',
    disabled: false,
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    querySelector(selector) {
      return selector === 'button[type="button"]' ? this.button : null;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    focus() {},
  };
}

function setup(api, campusMap) {
  const form = element('form');
  form.elements = {
    location: element('input'),
    latitude: element('input'),
    longitude: element('input'),
  };
  const searchForm = element('div');
  searchForm.button = element('button');
  const queryInput = element('input');
  const results = element('ul');
  const status = element('p');
  const mapElements = Object.fromEntries(
    [
      '.map-canvas',
      '[role="status"]',
      '[data-open-map]',
      '[data-use-center]',
      '[data-clear-pin]',
    ].map((selector) => [selector, element()]),
  );
  const context = vm.createContext({
    api,
    CampusMap: campusMap,
    document: { createElement: element, activeElement: mapElements['[data-open-map]'] },
  });
  vm.runInContext(source, context);
  context.LocationPicker.init({
    form,
    searchForm,
    queryInput,
    results,
    status,
    picker: campusMap && { querySelector: (selector) => mapElements[selector] },
  });
  return { form, searchForm, queryInput, results, status, mapElements };
}

test('searches through the server proxy and saves a selected place', async () => {
  const api = {
    getJson: jest.fn().mockResolvedValue({
      places: [
        {
          name: 'BYU-Idaho Library',
          address: '525 S Center St, Rexburg, ID',
          latitude: 43.826,
          longitude: -111.789,
        },
      ],
    }),
  };
  const { form, searchForm, queryInput, results, status } = setup(api);
  queryInput.value = 'library';

  searchForm.handlers.click({ target: searchForm.button });
  await new Promise((resolve) => setImmediate(resolve));

  expect(api.getJson).toHaveBeenCalledWith('/api/maps/search?q=library');
  expect(results.children).toHaveLength(1);
  expect(results.children[0].children[0].textContent).toBe('BYU-Idaho Library');

  results.children[0].children[0].handlers.click();

  expect(form.elements.location.value).toBe('525 S Center St, Rexburg, ID');
  expect(form.elements.latitude.value).toBe(43.826);
  expect(form.elements.longitude.value).toBe(-111.789);
  expect(status.textContent).toBe('Selected BYU-Idaho Library.');
});

test('does not call the server for a too-short query', async () => {
  const api = { getJson: jest.fn() };
  const { searchForm, queryInput, status } = setup(api);
  queryInput.value = 'a';

  await searchForm.handlers.click({ target: searchForm.button });

  expect(api.getJson).not.toHaveBeenCalled();
  expect(status.textContent).toBe('Enter at least 2 characters to search.');
});

test('a pin can be dropped, moved to the map center, and cleared without changing the venue', async () => {
  const map = element();
  map.addListener = map.addEventListener;
  map.getCenter = () => ({ toJSON: () => ({ lat: 43.83, lng: -111.8 }) });
  const marker = {};
  const { form, mapElements } = setup(
    {},
    {
      position: (lat, lng) => (lat === '' ? null : { lat, lng }),
      create: async () => ({
        map,
        AdvancedMarkerElement: function () {
          return marker;
        },
      }),
    },
  );
  form.elements.location.value = 'Library, Room 204';
  await mapElements['[data-open-map]'].handlers.click();

  map.handlers.click({ latLng: { toJSON: () => ({ lat: 43.826, lng: -111.789 }) } });
  expect(marker.position).toEqual({ lat: 43.826, lng: -111.789 });
  expect(form.elements.latitude.value).toBe(43.826);
  expect(form.elements.longitude.value).toBe(-111.789);

  mapElements['[data-use-center]'].handlers.click();
  expect(marker.position).toEqual({ lat: 43.83, lng: -111.8 });

  mapElements['[data-clear-pin]'].handlers.click();
  expect(marker.map).toBeNull();
  expect(form.elements.latitude.value).toBe('');
  expect(form.elements.longitude.value).toBe('');
  expect(form.elements.location.value).toBe('Library, Room 204');
});
