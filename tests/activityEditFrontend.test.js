const path = require('node:path');
const { execFileSync } = require('node:child_process');

// A separate process gives Date a real browser timezone on every Jest platform.
async function editInTimezone() {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const { sourcePath, startsAt, editedTime, capacity, editedCapacity } = JSON.parse(
    process.argv[1],
  );
  const fields = Object.fromEntries(
    [
      'title',
      'startsAt',
      'location',
      'description',
      'latitude',
      'longitude',
      'capacity',
      'category',
      'coverUrl',
    ].map((name) => [name, { value: '' }]),
  );
  const button = {};
  const errorBox = {};
  const form = {
    elements: fields,
    querySelector: () => button,
    addEventListener(name, handler) {
      this[name] = handler;
    },
  };
  let submitted = null;
  const redirects = [];
  vm.runInNewContext(fs.readFileSync(sourcePath, 'utf8'), {
    Date,
    document: {
      querySelector: (selector) => (selector === '#activity-edit-form' ? form : errorBox),
      querySelectorAll: () => [],
    },
    LocationPicker: { init() {} },
    location: { assign: (url) => redirects.push(url) },
    api: {
      getActivityId: () => 9,
      getJson: async (url) =>
        url === '/users/me'
          ? { user: { id: 7 } }
          : {
              activity: {
                id: 9,
                creatorId: 7,
                title: 'Original title',
                startsAt,
                location: 'Library',
                description: 'Study together',
                capacity,
              },
            },
      putJson: async (url, body) => {
        submitted = { url, body };
      },
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const displayedTime = fields.startsAt.value;
  const displayedCapacity = fields.capacity.value;
  fields.title.value = 'Edited title';
  if (editedTime !== undefined) fields.startsAt.value = editedTime;
  if (editedCapacity !== undefined) fields.capacity.value = editedCapacity;
  await form.submit({ preventDefault() {} });
  process.stdout.write(
    JSON.stringify({
      displayedTime,
      displayedCapacity,
      submitted,
      button,
      error: errorBox.textContent,
      redirects,
    }),
  );
}

function edit(startsAt, editedTime, options = {}) {
  const result = execFileSync(
    process.execPath,
    [
      '-e',
      `(${editInTimezone.toString()})().catch((error) => { console.error(error); process.exit(1); });`,
      JSON.stringify({
        sourcePath: path.join(__dirname, '../public/js/activity-edit.js'),
        startsAt,
        editedTime,
        ...options,
      }),
    ],
    { encoding: 'utf8', env: { ...process.env, TZ: 'America/Denver' } },
  );
  return JSON.parse(result);
}

test.each([
  ['winter', '2030-01-15T19:00:00.000Z', '2030-01-15T12:00'],
  ['summer', '2030-07-15T18:00:00.000Z', '2030-07-15T12:00'],
  ['sub-minute precision', '2030-01-15T19:00:37.123Z', '2030-01-15T12:00'],
  ['later DST occurrence', '2026-11-01T08:30:00.000Z', '2026-11-01T01:30'],
])(
  'editing only the title preserves the exact instant in %s',
  (_case, original, local) => {
    const result = edit(original);
    expect(result.displayedTime).toBe(local);
    expect(result.submitted).toMatchObject({
      url: '/activities/9',
      body: { title: 'Edited title', startsAt: original },
    });
    expect(result.redirects).toEqual(['activity.html?id=9']);
    expect(result.button.disabled).toBe(false);
  },
);

test.each([
  ['2030-01-15T19:00:00.000Z', '2030-01-15T13:45', '2030-01-15T20:45:00.000Z'],
  ['2030-07-15T18:00:00.000Z', '2030-07-15T13:45', '2030-07-15T19:45:00.000Z'],
])('saves a changed local time with its UTC offset: %s', (original, local, expected) => {
  expect(edit(original, local).submitted.body.startsAt).toBe(expected);
});

test.each([
  [4, '4', 4],
  [4, '', null],
  [null, '6', 6],
])(
  'loads and saves attendance limit %p changed to %p',
  (capacity, editedCapacity, expected) => {
    const result = edit('2030-01-15T19:00:00.000Z', undefined, {
      capacity,
      editedCapacity,
    });
    expect(result.displayedCapacity).toBe(String(capacity ?? ''));
    expect(result.submitted.body.capacity).toBe(expected);
  },
);

test('an invalid date leaves the form usable without submitting or redirecting', () => {
  const result = edit('2030-01-15T19:00:00.000Z', '');
  expect(result.submitted).toBeNull();
  expect(result.redirects).toEqual([]);
  expect(result.error).toBeTruthy();
  expect(result.button).toMatchObject({ disabled: false, textContent: 'Save changes' });
});
