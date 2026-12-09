const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function element() {
  return {
    value: '',
    children: [],
    handlers: {},
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    reportValidity: () => true,
    focus() {},
  };
}

test('profile scripts preserve saved student details across avatar changes and classify registrations', async () => {
  const nodes = {};
  const user = {
    id: 42,
    name: 'Student',
    username: 'student',
    avatarUrl: '/users/42/avatar?v=old',
    major: 'Computer Science',
    biography: 'I enjoy building things.',
    interests: 'Piano, soccer',
  };
  const api = {
    getJson: jest.fn(async (url) =>
      url === '/users/me'
        ? { user: { ...user } }
        : {
            hosting: [{ id: 1, title: 'Hosting', startsAt: '2999-01-01' }],
            going: [
              { id: 2, title: 'Future plan', startsAt: '2999-01-01' },
              { id: 3, title: 'Past registration', startsAt: '2000-01-01' },
            ],
          },
    ),
    putJson: jest.fn(async (_url, body) => ({ user: { ...user, ...body } })),
    putForm: jest.fn(async () => ({ avatarUrl: '/users/42/avatar?v=new' })),
    deleteRequest: jest.fn(async () => ({ avatarUrl: null })),
    formatDate: (value) => value,
  };
  const context = vm.createContext({
    api,
    FormData,
    URL: { createObjectURL: () => 'blob:preview', revokeObjectURL() {} },
    location: { assign: jest.fn() },
    addEventListener() {},
    document: {
      getElementById: (id) => (nodes[id] ||= element()),
      createElement: element,
    },
  });
  for (const script of ['profile', 'profile-details']) {
    vm.runInContext(
      fs.readFileSync(path.join(__dirname, `../public/js/${script}.js`), 'utf8'),
      context,
    );
  }
  await tick();
  expect(nodes['going-count'].textContent).toBe(1);
  expect(nodes['attended-count'].textContent).toBe(1);
  expect(nodes['going-list'].children[0].children[0].textContent).toBe('Future plan');
  expect(nodes['attended-list'].children[0].children[0].textContent).toBe(
    'Past registration',
  );

  nodes.biography.value = 'My saved biography';
  await nodes['student-form'].handlers.submit({ preventDefault() {} });
  nodes.avatar.files = [new File(['photo'], 'photo.png', { type: 'image/png' })];
  nodes.avatar.handlers.change();
  await nodes['avatar-form'].handlers.submit({ preventDefault() {} });
  expect(nodes['profile-avatar'].src).toBe('/users/42/avatar?v=new');
  expect(nodes['student-biography'].textContent).toBe('My saved biography');
  expect(nodes.biography.value).toBe('My saved biography');
  expect(api.putForm.mock.calls[0][1].get('avatar').name).toBe('photo.png');
  expect(api.putJson).toHaveBeenCalledTimes(1);
  await nodes['avatar-remove'].handlers.click();
  expect(nodes['student-biography'].textContent).toBe('My saved biography');
  expect(nodes.major.value).toBe('Computer Science');
});
