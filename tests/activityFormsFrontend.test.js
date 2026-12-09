const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function setup(page = 'new', overrides = {}) {
  const values = {
    title: 'Games',
    startsAt: '2030-01-15T18:00',
    location: 'Library',
    description: 'Bring a game',
    latitude: '',
    longitude: '',
    capacity: '',
    category: 'Other',
    coverUrl: '',
    ...overrides,
  };
  const fields = Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      { value, setCustomValidity() {} },
    ]),
  );
  fields[Symbol.iterator] = function* () {
    yield* Object.values(fields);
  };
  const button = {};
  const form = {
    elements: fields,
    handlers: {},
    reportValidity: () => true,
    querySelector: () => button,
    setAttribute() {},
    removeAttribute() {},
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
  };
  const nodes = { '#activity-form': form, '#activity-edit-form': form };
  const api = {
    getActivityId: () => 9,
    getJson: jest.fn(async (url) =>
      url === '/users/me'
        ? { user: { id: 7 } }
        : {
            activity: {
              id: 9,
              creatorId: 7,
              ...values,
              startsAt: '2030-01-15T18:00:00Z',
            },
          },
    ),
    postJson: jest.fn().mockResolvedValue({ activity: { id: 9 } }),
    putJson: jest.fn().mockResolvedValue({ activity: { id: 9 } }),
  };
  const location = { assign: jest.fn() };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, `../public/js/activity-${page}.js`), 'utf8'),
    {
      document: {
        querySelector: (selector) => (nodes[selector] ||= { focus() {} }),
        querySelectorAll: () => [],
      },
      LocationPicker: { init() {} },
      api,
      location,
    },
  );
  return { form, fields, button, api, location, nodes };
}

test.each([
  ['', null],
  ['3', 3],
])('new activity sends optional attendance capacity %p', async (value, expected) => {
  const { form, api } = setup('new', { capacity: value });
  await form.handlers.submit({ preventDefault() {} });
  expect(api.postJson).toHaveBeenCalledWith(
    '/activities',
    expect.objectContaining({ capacity: expected }),
  );
});

test('new activity busy guard prevents duplicates and preserves input after failure', async () => {
  const { form, fields, api, nodes } = setup();
  let reject;
  api.postJson.mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  const first = form.handlers.submit({ preventDefault() {} });
  await form.handlers.submit({ preventDefault() {} });
  expect(api.postJson).toHaveBeenCalledTimes(1);
  reject({ status: 401 });
  await first;
  expect(fields.title.value).toBe('Games');
  expect(nodes['#activity-login-hint'].hidden).toBe(false);
});

test('edit stays disabled until authorized data loads, then preserves draft on failure and avoids duplicate saves', async () => {
  const { form, fields, button, api, nodes } = setup('edit');
  expect(button.disabled).toBe(true);
  await form.handlers.submit({ preventDefault() {} });
  expect(api.putJson).not.toHaveBeenCalled();
  await tick();
  expect(button.disabled).toBe(false);
  fields.title.value = 'My edited draft';
  let reject;
  api.putJson.mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  const first = form.handlers.submit({ preventDefault() {} });
  await form.handlers.submit({ preventDefault() {} });
  expect(api.putJson).toHaveBeenCalledTimes(1);
  reject({ status: 401 });
  await first;
  expect(fields.title.value).toBe('My edited draft');
  expect(nodes['#activity-login-hint'].hidden).toBe(false);
  expect(button.disabled).toBe(false);
});

test('new activity submits selected category and optional cover', async () => {
  const { form, api } = setup('new', {
    category: 'Sports',
    coverUrl: ' https://example.com/photo.jpg ',
  });
  await form.handlers.submit({ preventDefault() {} });
  expect(api.postJson).toHaveBeenCalledWith(
    '/activities',
    expect.objectContaining({
      category: 'Sports',
      coverUrl: 'https://example.com/photo.jpg',
    }),
  );
});

test('edit restores category and cover and can clear the cover', async () => {
  const { form, fields, api } = setup('edit', {
    category: 'Arts',
    coverUrl: 'https://example.com/photo.jpg',
  });
  await tick();
  expect(fields.category.value).toBe('Arts');
  expect(fields.coverUrl.value).toBe('https://example.com/photo.jpg');
  fields.coverUrl.value = '';
  await form.handlers.submit({ preventDefault() {} });
  expect(api.putJson).toHaveBeenCalledWith(
    '/activities/9',
    expect.objectContaining({ category: 'Arts', coverUrl: null }),
  );
});
