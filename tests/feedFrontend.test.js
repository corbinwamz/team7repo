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
