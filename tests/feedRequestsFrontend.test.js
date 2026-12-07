const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/js/feed.js'), 'utf8');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function element(tagName) {
  return {
    tagName,
    attributes: {},
    children: [],
    handlers: {},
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
    querySelector(selector) {
      return (this.selectors[selector] ||= element());
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
  };
}

function activityTitle(feed) {
  return feed.children[0].children
    .find((child) => child.className === 'activity-body')
    .children.find((child) => child.tagName === 'h2').children[0].textContent;
}

async function setup() {
  const elements = {};
  const requests = [];
  const handlers = {};
  const location = new URL('http://localhost/');
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: {
      getJson: (url) =>
        new Promise((resolve, reject) => requests.push({ url, resolve, reject })),
      formatDate: () => 'Today',
    },
    location,
    history: { pushState: (_state, _title, url) => (location.href = String(url)) },
    URL,
    URLSearchParams,
    addEventListener(name, handler) {
      handlers[name] = handler;
    },
  });
  requests[0].resolve({ activities: [] });
  await tick();
  const form = elements['#search-form'];
  const input = form.querySelector('input[name="q"]');
  function search(query) {
    input.value = query;
    form.handlers.submit({ preventDefault() {} });
    return requests.at(-1);
  }
  return { elements, requests, input, search, location, handlers };
}

test.each(['success', 'failure'])(
  'ignores an older search %s after newer results',
  async (outcome) => {
    const { elements, search, location } = await setup();
    const older = search('library');
    const newer = search('soccer');
    newer.resolve({ activities: [{ id: 2, title: 'Soccer' }] });
    await tick();
    if (outcome === 'success')
      older.resolve({ activities: [{ id: 1, title: 'Library' }] });
    else older.reject(new Error('Earlier request failed'));
    await tick();
    expect(location.search).toBe('?q=soccer');
    expect(activityTitle(elements['#activity-feed'])).toBe('Soccer');
    expect(elements['#activity-feed'].hidden).toBe(false);
    expect(elements['#activity-feed'].attributes['aria-busy']).toBe('false');
    expect(elements['#feed-error'].textContent).toBe('');
  },
);

test('keeps the current failure visible when an older request succeeds', async () => {
  const { elements, search } = await setup();
  const older = search('library');
  const newer = search('soccer');
  expect(elements['#activity-feed'].attributes['aria-busy']).toBe('true');
  newer.reject(new Error('Current request failed'));
  await tick();
  older.resolve({ activities: [{ id: 1, title: 'Library' }] });
  await tick();
  expect(elements['#activity-feed'].hidden).toBe(true);
  expect(elements['#activity-feed'].attributes['aria-busy']).toBe('false');
  expect(elements['#activity-feed'].children).toEqual([]);
  expect(elements['#feed-empty'].hidden).toBe(true);
  expect(elements['#feed-error'].textContent).toContain('Unable to load activities');
});

test('clearing search supersedes a pending filtered request', async () => {
  const { elements, requests, search, location } = await setup();
  const older = search('library');
  elements['#clear-search'].handlers.click();
  expect(requests.at(-1).url).toBe('/activities');
  requests.at(-1).resolve({ activities: [{ id: 2, title: 'All activities' }] });
  await tick();
  older.resolve({ activities: [] });
  await tick();
  expect(location.search).toBe('');
  expect(activityTitle(elements['#activity-feed'])).toBe('All activities');
  expect(elements['#feed-empty'].hidden).toBe(true);
});

test('empty-state wording describes the submitted search, not an unsubmitted draft', async () => {
  const { elements, input, search } = await setup();
  const pending = search('library');
  expect(elements['#feed-empty'].hidden).toBe(true);
  input.value = '';
  pending.resolve({ activities: [] });
  await tick();
  expect(elements['#feed-empty'].querySelector('p').textContent).toBe(
    'No activities match your search. Try another search or clear it to see everything.',
  );
  expect(elements['#feed-status'].textContent).toBe('0 activities found for “library”');
});

test('history navigation to invalid dates cancels stale rendering and settles busy state', async () => {
  const { elements, search, location, handlers } = await setup();
  const pending = search('games');
  location.search = '?from=2030-02-01&to=2030-01-01';
  handlers.popstate();
  expect(elements['#activity-feed'].attributes['aria-busy']).toBe('false');
  expect(elements['#feed-status'].textContent).toBe('');
  pending.resolve({ activities: [{ id: 2, title: 'Stale games' }] });
  await tick();
  expect(elements['#activity-feed'].children).toEqual([]);
  expect(elements['#feed-error'].textContent).toContain('on or after');
});
