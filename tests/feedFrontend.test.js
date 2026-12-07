const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/js/feed.js'), 'utf8');

function element() {
  return {
    children: [],
    handlers: {},
    attributes: {},
    selectors: {},
    value: '',
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    querySelector(selector) {
      return (this.selectors[selector] ||= element());
    },
  };
}

test.each([
  [{ creatorName: ' Jane Doe ', creatorUsername: 'jdoe' }, 'Jane Doe', 'J'],
  [{ creatorName: ' ', creatorUsername: ' jdoe ' }, 'jdoe', 'J'],
  [{ creatorUsername: 'jdoe' }, 'jdoe', 'J'],
  [{}, 'Unknown host', 'U'],
  [{ creatorName: ' ', creatorUsername: ' ' }, 'Unknown host', 'U'],
  [{ creatorName: '<img src=x>', creatorUsername: 'jdoe' }, '<img src=x>', '<'],
])(
  'renders the public host name safely in the feed: %j',
  async (identity, name, initial) => {
    const elements = {};
    vm.runInNewContext(source, {
      document: {
        querySelector: (selector) => (elements[selector] ||= element()),
        createElement: element,
      },
      api: {
        getJson: async () => ({ activities: [{ id: 1, title: 'Games', ...identity }] }),
      },
      location: { href: 'http://localhost/index.html', search: '' },
      URL,
      URLSearchParams,
      addEventListener() {},
    });
    await new Promise((resolve) => setImmediate(resolve));
    const host = elements['#activity-feed'].children[0].children[0];
    expect(host.children[0].textContent).toBe(initial);
    expect(host.children[1].children[0].textContent).toBe(name);
    expect(host.children[1].children[0].children).toHaveLength(0);
  },
);

async function setupSearch(query = '') {
  const elements = {};
  const handlers = {};
  const location = new URL(`http://localhost/index.html${query}`);
  const getJson = jest.fn(async () => ({ activities: [] }));
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: { getJson },
    location,
    history: {
      pushState: (_state, _title, url) => {
        location.href = String(url);
      },
    },
    URL,
    URLSearchParams,
    addEventListener: (name, handler) => {
      handlers[name] = handler;
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const form = elements['#search-form'];
  const input = form.querySelector('input[name="q"]');
  return { elements, form, input, location, handlers, getJson };
}

test('keeps search actions for a nonblank draft, hiding only after it is erased', async () => {
  const { form, input, getJson } = await setupSearch();
  expect(form.attributes['data-has-query']).toBe('false');
  input.value = '  games  ';
  input.handlers.input();
  expect(form.attributes['data-has-query']).toBe('true');
  input.value = '   ';
  input.handlers.input();
  expect(form.attributes['data-has-query']).toBe('false');
  expect(getJson).toHaveBeenCalledTimes(1);
});

test('retains Clear after an applied query is erased until an empty search is submitted', async () => {
  const { form, input, location, getJson } = await setupSearch('?q=board+games');
  expect(input.value).toBe('board games');
  expect(form.attributes['data-has-query']).toBe('true');
  input.value = '';
  input.handlers.input();
  expect(form.attributes['data-has-query']).toBe('true');
  const preventDefault = jest.fn();
  form.handlers.submit({ preventDefault });
  expect(preventDefault).toHaveBeenCalled();
  expect(location.search).toBe('');
  expect(form.attributes['data-has-query']).toBe('false');
  expect(getJson).toHaveBeenLastCalledWith('/activities');
});

test('synchronizes action persistence through submit, Clear and browser history', async () => {
  const { elements, form, input, location, handlers, getJson } = await setupSearch();
  input.value = 'study & games';
  input.handlers.input();
  form.handlers.submit({ preventDefault() {} });
  expect(location.search).toBe('?q=study+%26+games');
  expect(form.attributes['data-has-query']).toBe('true');
  elements['#clear-search'].handlers.click();
  expect(input.value).toBe('');
  expect(location.search).toBe('');
  expect(form.attributes['data-has-query']).toBe('false');
  location.search = '?q=history';
  handlers.popstate();
  expect(input.value).toBe('history');
  expect(form.attributes['data-has-query']).toBe('true');
  expect(getJson).toHaveBeenLastCalledWith('/activities?q=history');
  location.search = '?q=++';
  handlers.popstate();
  expect(form.attributes['data-has-query']).toBe('false');
});

test('hydrates, submits, and clears all filters while restoring browser history', async () => {
  const { elements, form, input, location, handlers, getJson } = await setupSearch(
    '?q=games&location=Library&from=2030-01-01&to=2030-01-31',
  );
  expect(elements['#filter-location'].value).toBe('Library');
  expect(elements['#filter-from'].value).toBe('2030-01-01');
  expect(elements['#filter-to'].value).toBe('2030-01-31');
  expect(getJson).toHaveBeenLastCalledWith(
    '/activities?q=games&location=Library&from=2030-01-01&to=2030-01-31',
  );
  expect(elements['#feed-status'].textContent).toContain(
    'location “Library” · from 2030-01-01 · through 2030-01-31',
  );
  input.value = '';
  elements['#filter-location'].value = 'Gym';
  form.handlers.submit({ preventDefault() {} });
  expect(location.search).toContain('location=Gym');
  elements['#clear-search'].handlers.click();
  for (const selector of ['#filter-location', '#filter-from', '#filter-to'])
    expect(elements[selector].value).toBe('');
  expect(location.search).toBe('');
  location.search = '?location=Park&from=2030-02-01';
  handlers.popstate();
  expect(elements['#filter-location'].value).toBe('Park');
  expect(elements['#filter-from'].value).toBe('2030-02-01');
  expect(elements['#filter-to'].value).toBe('');
  expect(getJson).toHaveBeenLastCalledWith('/activities?location=Park&from=2030-02-01');
});

test('reversed date range shows validation without making a request or changing history', async () => {
  const { elements, form, location, getJson } = await setupSearch();
  elements['#filter-from'].value = '2030-02-01';
  elements['#filter-to'].value = '2030-01-01';
  form.handlers.submit({ preventDefault() {} });
  expect(getJson).toHaveBeenCalledTimes(1);
  expect(location.search).toBe('');
  expect(elements['#feed-error'].textContent).toContain('on or after');
});

test('expired feed session shows a sign-in path', async () => {
  const { elements, form, getJson } = await setupSearch();
  getJson.mockRejectedValueOnce({ status: 401, message: 'Authentication required' });
  form.handlers.submit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  expect(elements['#feed-login-hint'].hidden).toBe(false);
  expect(elements['#feed-error'].textContent).toContain('Sign in');
  expect(elements['#feed-empty'].hidden).toBe(true);
});

test('initial invalid date URL settles the loading state without a request', async () => {
  const { elements, getJson } = await setupSearch('?from=2030-02-01&to=2030-01-01');
  expect(getJson).not.toHaveBeenCalled();
  expect(elements['#feed-error'].textContent).toContain('on or after');
  expect(elements['#feed-status'].textContent).toBe('');
  expect(elements['#activity-feed'].attributes['aria-busy']).toBe('false');
  expect(elements['#activity-feed'].hidden).toBe(true);
});
