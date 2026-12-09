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
    const host = elements['#activity-feed'].children[0].children.find(
      (child) => child.className === 'activity-host',
    );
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

test('category changes combine with search and restore through history and Clear', async () => {
  const { elements, location, handlers, getJson } = await setupSearch(
    '?q=games&category=Social&location=Library',
  );
  expect(elements['#filter-category'].value).toBe('Social');
  elements['#category-sports'].handlers.click();
  expect(getJson).toHaveBeenLastCalledWith(
    '/activities?q=games&category=Sports&location=Library',
  );
  location.search = '?category=Arts';
  handlers.popstate();
  expect(elements['#filter-category'].value).toBe('Arts');
  elements['#clear-search'].handlers.click();
  expect(elements['#filter-category'].value).toBe('');
});

test.each([
  'https://example.com/cover.jpg',
  'javascript:alert(1)',
  'https://user:pass@example.com/photo',
])('cover URL handling with graceful fallback: %s', async (coverUrl) => {
  const elements = {};
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: {
      getJson: async () => ({
        activities: [{ id: 1, title: 'Games', category: 'Social', coverUrl }],
      }),
    },
    location: { href: 'http://localhost/', search: '' },
    URL,
    URLSearchParams,
    addEventListener() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  const cover = elements['#activity-feed'].children[0].children[0];
  expect(cover.children[0].textContent).toBe('Social');
  if (coverUrl === 'https://example.com/cover.jpg') {
    const image = cover.children[2];
    expect(image.src).toBe(coverUrl);
    expect(image.loading).toBe('lazy');
    expect(image.referrerPolicy).toBe('no-referrer');
    image.handlers.load();
    expect(cover.children[1].hidden).toBe(true);
    image.handlers.error();
    expect(image.hidden).toBe(true);
    expect(cover.children[1].hidden).toBe(false);
  } else expect(cover.children).toHaveLength(2);
});

test('category change rejects a reversed date draft before changing URL', async () => {
  const { elements, location, getJson } = await setupSearch('?category=Social');
  elements['#filter-from'].value = '2030-02-01';
  elements['#filter-to'].value = '2030-01-01';
  elements['#category-sports'].handlers.click();
  expect(location.search).toBe('?category=Social');
  expect(getJson).toHaveBeenCalledTimes(1);
  expect(elements['#feed-error'].textContent).toContain('on or after');
});

test('category native button state follows combined search, history, All and Clear', async () => {
  const { elements, location, handlers, getJson } = await setupSearch(
    '?q=games&category=Social&from=2030-01-01',
  );
  expect(elements['#category-social'].attributes['aria-pressed']).toBe('true');
  expect(elements['#category-all'].attributes['aria-pressed']).toBe('false');
  elements['#category-sports'].handlers.click();
  expect(elements['#category-social'].attributes['aria-pressed']).toBe('false');
  expect(elements['#category-sports'].attributes['aria-pressed']).toBe('true');
  expect(getJson).toHaveBeenLastCalledWith(
    '/activities?q=games&category=Sports&from=2030-01-01',
  );
  location.search = '?category=Arts';
  handlers.popstate();
  expect(elements['#category-arts'].attributes['aria-pressed']).toBe('true');
  elements['#category-all'].handlers.click();
  expect(location.search).toBe('');
  expect(elements['#category-all'].attributes['aria-pressed']).toBe('true');
  elements['#category-academic'].handlers.click();
  elements['#clear-search'].handlers.click();
  expect(elements['#category-all'].attributes['aria-pressed']).toBe('true');
});

test('advanced filters default closed, open for active URL, preserve values and indicator while collapsed', async () => {
  const initial = await setupSearch();
  expect(initial.elements['#advanced-filters'].open).toBe(false);
  expect(initial.elements['#advanced-filter-status'].hidden).toBe(true);
  const { elements, form, location, getJson, handlers } = await setupSearch(
    '?location=Library&from=2030-01-01',
  );
  expect(elements['#advanced-filters'].open).toBe(true);
  expect(elements['#advanced-filter-status'].textContent).toBe('2 active');
  elements['#advanced-filters'].open = false;
  form.handlers.submit({ preventDefault() {} });
  expect(elements['#filter-location'].value).toBe('Library');
  expect(elements['#advanced-filter-status'].textContent).toBe('2 active');
  expect(elements['#advanced-filters'].open).toBe(false);
  expect(getJson).toHaveBeenLastCalledWith(
    '/activities?location=Library&from=2030-01-01',
  );
  location.search = '?to=2030-02-01';
  handlers.popstate();
  expect(elements['#advanced-filters'].open).toBe(true);
  expect(elements['#advanced-filter-status'].textContent).toBe('1 active');
  elements['#clear-search'].handlers.click();
  expect(elements['#advanced-filter-status'].hidden).toBe(true);
  expect(elements['#advanced-filters'].open).toBe(false);
});

test('invalid date category click opens advanced panel before focus without changing selection or URL', async () => {
  const { elements, location, getJson } = await setupSearch('?category=Social');
  elements['#filter-from'].value = '2030-02-01';
  elements['#filter-to'].value = '2030-01-01';
  elements['#filter-to'].focus = jest.fn(() =>
    expect(elements['#advanced-filters'].open).toBe(true),
  );
  elements['#category-sports'].handlers.click();
  expect(elements['#filter-to'].focus).toHaveBeenCalled();
  expect(elements['#category-social'].attributes['aria-pressed']).toBe('true');
  expect(elements['#filter-category'].value).toBe('Social');
  expect(location.search).toBe('?category=Social');
  expect(getJson).toHaveBeenCalledTimes(1);
});

test.each([
  'Social',
  'Sports',
  'Arts',
  'Academic',
  'Service',
  'Other',
  '__proto__',
  'constructor',
  '<svg>',
])('category artwork uses only fixed safe values: %s', async (category) => {
  const elements = {};
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api: {
      getJson: async () => ({
        activities: [{ id: 1, title: 'Plan', category, coverUrl: null }],
      }),
    },
    location: { href: 'http://localhost/', search: '' },
    URL,
    URLSearchParams,
    addEventListener() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  const allowed = ['Social', 'Sports', 'Arts', 'Academic', 'Service', 'Other'];
  const expected = allowed.includes(category) ? category : 'Other';
  const cover = elements['#activity-feed'].children[0].children[0];
  expect(cover.className).toBe(`activity-cover cover-${expected.toLowerCase()}`);
  expect(cover.children[0].textContent).toBe(expected);
  expect(cover.children[1].attributes['aria-hidden']).toBe('true');
  expect(typeof cover.children[1].textContent).toBe('string');
  expect(cover.children).toHaveLength(2);
});

test('feed markup keeps native category buttons and collapsed native advanced controls', () => {
  const html = fs.readFileSync(path.join(__dirname, '../views/feed.html'), 'utf8');
  expect(html).toMatch(/<details class="advanced-filters" id="advanced-filters">/);
  expect(html).toMatch(/<summary>/);
  for (const name of ['all', 'social', 'sports', 'arts', 'academic', 'service', 'other'])
    expect(html).toMatch(
      new RegExp(
        `id="category-${name}"\\s+type="button"\\s+aria-pressed="(?:true|false)"`,
      ),
    );
  expect(html).toMatch(/id="filter-category"[\s\S]*?type="hidden"/);
  expect(html).not.toMatch(/<select id="filter-category"/);
});

async function timedFeed(activities, instant = '2030-01-02T00:00:00Z') {
  const nodes = {};
  class Clock extends Date {}
  Clock.now = jest.fn(() => Date.parse(instant));
  const getJson = jest.fn(async () => ({ activities }));
  vm.runInNewContext(source, {
    Date: Clock,
    document: {
      querySelector: (selector) => (nodes[selector] ||= element()),
      createElement: element,
    },
    api: { getJson, formatDate: (value) => value },
    location: { href: 'http://localhost/', search: '' },
    URL,
    URLSearchParams,
    addEventListener() {},
  });
  await new Promise((resolve) => setImmediate(resolve));
  const cards = nodes['#activity-feed'].children;
  const body = (card) =>
    card.children.find((child) => child.className === 'activity-body');
  return {
    now: Clock.now,
    titles: cards.map(
      (card) =>
        body(card).children.find((child) => child.children?.[0]?.href)?.children[0]
          .textContent,
    ),
    badges: cards.map(
      (card) =>
        body(card).children.find((child) => child.className === 'activity-past-badge')
          ?.textContent,
    ),
    cards,
  };
}

test('feed orders upcoming first and past most-recent first with invalid dates last and one shared clock', async () => {
  const activities = [
    { id: 1, title: 'Old', startsAt: '2029-12-31T20:00:00Z' },
    { id: 2, title: 'Later', startsAt: '2030-01-03T00:00:00Z' },
    { id: 3, title: 'Invalid', startsAt: 'not a date' },
    { id: 4, title: 'Recent', startsAt: '2030-01-01T23:59:00Z' },
    { id: 5, title: 'Next', startsAt: '2030-01-02T00:01:00Z' },
    { id: 6, title: 'Boundary', startsAt: '2030-01-02T00:00:00Z' },
  ];
  const original = activities.slice();
  const { titles, badges, now, cards } = await timedFeed(activities);
  expect(titles).toEqual(['Next', 'Later', 'Boundary', 'Recent', 'Old', 'Invalid']);
  expect(badges).toEqual([
    undefined,
    undefined,
    'Past event',
    'Past event',
    'Past event',
    undefined,
  ]);
  expect(now).toHaveBeenCalledTimes(1);
  expect(activities).toEqual(original);
  expect(
    cards[2].children.find((child) => child.className === 'activity-footer').children[0]
      .href,
  ).toBe('activity.html?id=6');
});

test('feed compares actual instants across offsets and midnight and retains stable ties', async () => {
  const { titles, badges } = await timedFeed([
    { id: '9', title: 'Future first tie', startsAt: '2030-01-01T17:30:00-07:00' },
    { id: 1, title: 'Future second tie', startsAt: '2030-01-02T02:30:00+02:00' },
    { id: 2, title: 'Past first tie', startsAt: '2030-01-02T01:00:00+02:00' },
    { id: '2', title: 'Past second tie', startsAt: '2030-01-01T16:00:00-07:00' },
  ]);
  expect(titles).toEqual([
    'Future first tie',
    'Future second tie',
    'Past first tie',
    'Past second tie',
  ]);
  expect(badges).toEqual([undefined, undefined, 'Past event', 'Past event']);
});

test('valid optional end times distinguish ongoing and ended activities without changing start-time ordering', async () => {
  const { titles, badges } = await timedFeed([
    {
      id: 1,
      title: 'Ended',
      startsAt: '2030-01-01T18:00:00Z',
      endsAt: '2030-01-01T23:00:00Z',
    },
    {
      id: 2,
      title: 'Ongoing',
      startsAt: '2030-01-01T20:00:00Z',
      endsAt: '2030-01-02T01:00:00Z',
    },
    {
      id: 3,
      title: 'Future',
      startsAt: '2030-01-02T01:00:00Z',
      endsAt: '2030-01-02T02:00:00Z',
    },
    {
      id: 4,
      title: 'End boundary',
      startsAt: '2030-01-01T21:00:00Z',
      endsAt: '2030-01-02T00:00:00Z',
    },
  ]);
  expect(titles).toEqual(['Ongoing', 'Future', 'End boundary', 'Ended']);
  expect(badges).toEqual([undefined, undefined, 'Event ended', 'Event ended']);
});

test.each([undefined, null, '', '   ', 'invalid', '2030-01-01T01:00:00Z'])(
  'missing, invalid, or backwards end uses elapsed start: %p',
  async (endsAt) => {
    const { badges } = await timedFeed([
      { id: 1, title: 'Past', startsAt: '2030-01-01T23:00:00Z', endsAt },
    ]);
    expect(badges).toEqual(['Past event']);
  },
);

test.each([undefined, null, '', '   ', 'invalid'])(
  'invalid start stays last without false badge even with end: %p',
  async (startsAt) => {
    const { titles, badges } = await timedFeed([
      { id: 1, title: 'Invalid start', startsAt, endsAt: '2000-01-01T00:00:00Z' },
      { id: 2, title: 'Valid past', startsAt: '2029-01-01T00:00:00Z' },
    ]);
    expect(titles).toEqual(['Valid past', 'Invalid start']);
    expect(badges).toEqual(['Past event', undefined]);
  },
);
