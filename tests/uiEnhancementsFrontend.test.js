const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const tick = () => new Promise((resolve) => setImmediate(resolve));

function element() {
  return {
    children: [],
    value: '',
    handlers: {},
    attributes: {},
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(key, value) {
      this.attributes[key] = value;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    reportValidity: () => true,
  };
}
function run(script, api) {
  const nodes = {};
  const location = { assign: jest.fn() };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, `../public/js/${script}.js`), 'utf8'),
    {
      api,
      location,
      document: {
        getElementById: (id) => (nodes[id] ||= element()),
        createElement: element,
      },
    },
  );
  return { nodes, location };
}

test('sidebar renders real discovery records and safely escapes titles', async () => {
  const api = {
    getJson: jest.fn().mockResolvedValue({
      trending: [
        { id: 5, title: '<b>Soccer</b>', startsAt: '2030-01-01', goingCount: 8 },
      ],
      upcoming: [],
    }),
    formatDate: () => 'Jan 1',
  };
  const { nodes } = run('discovery', api);
  await tick();
  expect(api.getJson).toHaveBeenCalledWith('/activities/discovery');
  const item = nodes['trending-list'].children[0];
  expect(item.children[0].textContent).toBe('<b>Soccer</b>');
  expect(item.children[0].children).toEqual([]);
  expect(item.children[0].href).toBe('activity.html?id=5');
  expect(item.children[1].textContent).toContain('8 going');
  expect(nodes['upcoming-empty'].hidden).toBe(false);
  expect(nodes['activity-discovery'].attributes['aria-busy']).toBe('false');
});

test('sidebar failure offers retry and clears error after recovery', async () => {
  const api = {
    getJson: jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ upcoming: [], trending: [] }),
  };
  const { nodes } = run('discovery', api);
  await tick();
  expect(nodes['discovery-retry'].hidden).toBe(false);
  expect(nodes['discovery-error'].textContent).toContain('Unable');
  await nodes['discovery-retry'].handlers.click();
  expect(nodes['discovery-error'].textContent).toBe('');
  expect(nodes['discovery-retry'].hidden).toBe(true);
});

test('student detail save preserves draft on failure then renders saved server response', async () => {
  const user = { major: 'CS', biography: 'Hello campus', interests: 'Piano, soccer' };
  const api = {
    getJson: jest.fn().mockResolvedValue({ user }),
    putJson: jest
      .fn()
      .mockRejectedValueOnce(new Error('Try again'))
      .mockResolvedValueOnce({
        user: { ...user, biography: '<script>plain text</script>' },
      }),
  };
  const { nodes } = run('profile-details', api);
  await tick();
  expect(nodes['student-major'].textContent).toBe('CS');
  nodes.biography.value = ' My draft ';
  await nodes['student-form'].handlers.submit({ preventDefault() {} });
  expect(api.putJson).toHaveBeenCalledWith('/users/me', {
    ...user,
    biography: 'My draft',
  });
  expect(nodes.biography.value).toBe(' My draft ');
  expect(nodes['student-biography'].textContent).toBe('Hello campus');
  expect(nodes['student-save'].disabled).toBe(false);
  await nodes['student-form'].handlers.submit({ preventDefault() {} });
  expect(nodes['student-biography'].textContent).toBe('<script>plain text</script>');
  expect(nodes['student-biography'].children).toEqual([]);
});

test('student detail busy guard prevents duplicate saves and expired sessions redirect', async () => {
  let reject;
  const api = {
    getJson: jest.fn().mockResolvedValue({ user: {} }),
    putJson: jest.fn(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        }),
    ),
  };
  const { nodes, location } = run('profile-details', api);
  await tick();
  const first = nodes['student-form'].handlers.submit({ preventDefault() {} });
  await nodes['student-form'].handlers.submit({ preventDefault() {} });
  expect(api.putJson).toHaveBeenCalledTimes(1);
  expect(nodes.major.disabled).toBe(true);
  reject({ status: 401 });
  await first;
  expect(location.assign).toHaveBeenCalledWith('login.html');
});

async function profileJourney({ profileFailure = false, activityFailure = false } = {}) {
  const nodes = {};
  const api = {
    getJson: jest.fn(async (url) => {
      if (url === '/users/me') {
        if (profileFailure) throw new Error('Profile failed');
        return { user: { id: 7, name: 'Jay', username: 'jay' } };
      }
      if (activityFailure) throw new Error('Activities failed');
      return {
        hosting: [{ id: 1, title: 'Hosted plan', startsAt: '2035-01-01' }],
        going: [
          { id: 2, title: 'Future plan', startsAt: '2099-01-01' },
          { id: 3, title: 'Past plan', startsAt: '2000-01-01' },
        ],
      };
    }),
    formatDate: (value) => value,
  };
  const make = () => ({ ...element(), removeAttribute() {}, focus() {} });
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '../public/js/profile.js'), 'utf8'),
    {
      api,
      URL,
      location: { assign: jest.fn() },
      addEventListener() {},
      document: { getElementById: (id) => (nodes[id] ||= make()), createElement: make },
    },
  );
  await tick();
  return nodes;
}

test('profile shows real hosted activities and separates future and past registrations', async () => {
  const nodes = await profileJourney();
  expect(nodes['hosting-list'].children[0].children[0].textContent).toBe('Hosted plan');
  expect(nodes['going-list'].children[0].children[0].textContent).toBe('Future plan');
  expect(nodes['attended-list'].children[0].children[0].textContent).toBe('Past plan');
  expect(nodes['going-count'].textContent).toBe(1);
  expect(nodes['attended-count'].textContent).toBe(1);
});

test('activity request failure preserves loaded profile and avatar controls', async () => {
  const nodes = await profileJourney({ activityFailure: true });
  expect(nodes['profile-name'].textContent).toBe('Jay');
  expect(nodes.avatar.disabled).toBe(false);
  expect(nodes['profile-activities-error'].textContent).toContain('Unable');
});

test('profile request failure does not hide successful activity lists', async () => {
  const nodes = await profileJourney({ profileFailure: true });
  expect(nodes['profile-name'].textContent).toBe('Profile unavailable');
  expect(nodes['profile-error'].textContent).toBe('Profile failed');
  expect(nodes['going-list'].children[0].children[0].textContent).toBe('Future plan');
});
