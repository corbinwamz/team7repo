const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(
  path.join(__dirname, '../public/js/activity-detail.js'),
  'utf8',
);
function element(tagName = 'div') {
  return {
    tagName,
    children: [],
    handlers: {},
    hidden: false,
    textContent: '',
    append(...children) {
      for (const child of children) {
        child.parent = this;
        this.children.push(child);
      }
    },
    replaceChildren(...children) {
      this.children = [];
      this.append(...children);
    },
    remove() {
      this.parent.children = this.parent.children.filter((child) => child !== this);
    },
    querySelector(selector) {
      return (
        this.children.find((child) =>
          selector.startsWith('.')
            ? child.className?.split(' ').includes(selector.slice(1))
            : child.tagName === selector ||
              (selector === 'button[type="submit"]' && child.tagName === 'button'),
        ) || null
      );
    },
    setAttribute(name, value) {
      this[name] = value;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    },
    focus: jest.fn(),
  };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const submit = (form) => form.handlers.submit({ preventDefault() {} });
async function setup({
  activity = {},
  comments,
  id = 9,
  failures = {},
  attendance = { attendees: [] },
  initialComments,
} = {}) {
  const elements = {};
  const rows = comments || [
    { id: 1, authorId: 7, authorUsername: 'friend', message: 'Original' },
    { id: 2, parentId: 1, authorId: 42, authorUsername: 'me', message: 'My reply' },
  ];
  let commentsRead = 0;
  const api = {
    getActivityId: () => id,
    formatDate: () => 'Today',
    getJson: jest.fn(async (url) => {
      if (failures[url]) throw failures[url];
      if (url === '/users/me') return { user: { id: 42 } };
      if (url.endsWith('/comments')) {
        if (++commentsRead === 1 && initialComments) return initialComments;
        return { comments: rows };
      }
      if (url.endsWith('/attendance')) return { attendance };
      return { activity: { id: 9, creatorId: 7, ...activity } };
    }),
    postJson: jest.fn().mockResolvedValue({ comment: { id: 3 } }),
    putJson: jest.fn().mockResolvedValue({ comment: { id: 2, message: 'Edited' } }),
    deleteRequest: jest.fn().mockResolvedValue(null),
  };
  const ownerActions = element();
  ownerActions.append(element('a'));
  elements['#owner-actions'] = ownerActions;
  const form = element('form');
  form.elements = { message: element('textarea') };
  form.append(element('button'));
  // Initialization only registers listeners; selector for submit is used when posting a top-level comment.
  elements['#comment-form'] = form;
  vm.runInNewContext(source, {
    document: {
      querySelector: (selector) => (elements[selector] ||= element()),
      createElement: element,
    },
    api,
    confirm: () => true,
  });
  await tick();
  return { elements, api, rows, root: elements['#comment-list'].children[0] };
}
test('groups replies beneath their parent and only exposes own edit/delete controls', async () => {
  const { root, elements } = await setup();
  expect(elements['#comment-list'].children).toHaveLength(1);
  expect(root.querySelector('.comment-actions')).toBeNull();
  const replies = root.querySelector('.comment-replies');
  expect(replies.children).toHaveLength(1);
  expect(
    replies.children[0]
      .querySelector('.comment-actions')
      .children.map((b) => b.textContent),
  ).toEqual(['Edit', 'Delete']);
});

test.each(['attendance', 'comments'])(
  'failed %s leaves the core activity readable and exposes a retry',
  async (section) => {
    const failures = { [`/activities/9/${section}`]: new Error('Temporary failure') };
    const { elements } = await setup({ activity: { title: 'Game Night' }, failures });
    expect(elements['#activity-title'].textContent).toBe('Game Night');
    const selector = section === 'comments' ? '#comments-retry' : '#attendance-retry';
    expect(elements[selector].hidden).toBe(false);
    if (section === 'attendance') expect(elements['#attend-toggle'].disabled).toBe(true);
    delete failures[`/activities/9/${section}`];
    elements[selector].handlers.click();
    await tick();
    expect(elements[selector].hidden).toBe(true);
  },
);

test.each([null, 9])(
  'invalid or missing core activity %p cannot mutate content',
  async (id) => {
    const { elements, api } = await setup({
      id,
      failures: {
        '/activities/9': Object.assign(new Error('Activity not found'), { status: 404 }),
      },
    });
    expect(elements['#attend-toggle'].disabled).toBe(true);
    expect(
      elements['#comment-form'].querySelector('button[type="submit"]').disabled,
    ).toBe(true);
    elements['#comment-form'].elements.message.value = 'Cannot post';
    await submit(elements['#comment-form']);
    await elements['#attend-toggle'].handlers.click();
    expect(api.postJson).not.toHaveBeenCalled();
  },
);

test('full activity disables joining but allows an existing attendee to withdraw', async () => {
  const full = {
    goingCount: 1,
    capacity: 1,
    isFull: true,
    remainingSpots: 0,
    attendees: [{ userId: 42 }],
  };
  const outsider = await setup({ attendance: { ...full, currentUserGoing: false } });
  expect(outsider.elements['#attend-toggle'].disabled).toBe(true);
  expect(outsider.elements['#attendance-capacity'].textContent).toContain('full');
  const attendee = await setup({ attendance: { ...full, currentUserGoing: true } });
  expect(attendee.elements['#attend-toggle'].disabled).toBe(false);
  attendee.api.deleteRequest.mockResolvedValue({
    attendance: {
      ...full,
      goingCount: 0,
      attendees: [],
      isFull: false,
      remainingSpots: 1,
      currentUserGoing: false,
    },
  });
  await attendee.elements['#attend-toggle'].handlers.click();
  expect(attendee.api.deleteRequest).toHaveBeenCalledWith('/activities/9/attendance');
  expect(attendee.elements['#attendance-capacity'].textContent).toContain('1 spot left');
});

test('failed comment keeps its draft; successful post and failed refresh clearly avoids a duplicate', async () => {
  const { elements, api } = await setup();
  const form = elements['#comment-form'];
  form.elements.message.value = 'Keep my draft';
  api.postJson.mockRejectedValueOnce({ status: 401, message: 'Authentication required' });
  await submit(form);
  expect(form.elements.message.value).toBe('Keep my draft');
  expect(elements['#activity-login-hint'].hidden).toBe(false);
  api.getJson.mockRejectedValueOnce(new Error('Refresh failed'));
  await submit(form);
  expect(form.elements.message.value).toBe('');
  expect(elements['#comment-error'].textContent).toContain(
    'Comment posted. Unable to refresh',
  );
  expect(elements['#comments-retry'].hidden).toBe(false);
  expect(form.querySelector('button[type="submit"]').disabled).toBe(false);
});

test('pending comment cannot be submitted twice and retains its draft on error', async () => {
  const { elements, api } = await setup();
  let reject;
  api.postJson.mockImplementation(
    () =>
      new Promise((_resolve, fail) => {
        reject = fail;
      }),
  );
  const form = elements['#comment-form'];
  form.elements.message.value = 'Only once';
  const pending = submit(form);
  await submit(form);
  expect(api.postJson).toHaveBeenCalledTimes(1);
  reject(new Error('Offline'));
  await pending;
  expect(form.elements.message.value).toBe('Only once');
});

test.each(['success', 'failure'])(
  'stale initial comments %s cannot overwrite a successful post refresh',
  async (outcome) => {
    let resolveInitial;
    let rejectInitial;
    const initialComments = new Promise((resolve, reject) => {
      resolveInitial = resolve;
      rejectInitial = reject;
    });
    const { elements, api } = await setup({ initialComments });
    api.getJson.mockResolvedValueOnce({
      comments: [{ id: 3, authorId: 42, message: 'New comment' }],
    });
    const form = elements['#comment-form'];
    form.elements.message.value = 'New comment';
    await submit(form);
    if (outcome === 'success') resolveInitial({ comments: [] });
    else rejectInitial(new Error('Old request failed'));
    await tick();
    expect(elements['#comment-list'].children).toHaveLength(1);
    expect(elements['#comment-list'].children[0].querySelector('p').textContent).toBe(
      'New comment',
    );
    expect(elements['#comment-status'].textContent).toBe('Comment posted.');
    expect(elements['#comment-error'].textContent).toBe('');
    expect(elements['#comments-retry'].hidden).toBe(true);
  },
);
test('reply composer posts to the root comment and supports cancellation', async () => {
  const { root, api } = await setup();
  const reply = root.querySelector('.comment-reply');
  reply.handlers.click();
  let composer = root.querySelector('form');
  composer.querySelector('textarea').value = ' Hello friend ';
  await submit(composer);
  expect(api.postJson).toHaveBeenCalledWith('/activities/9/comments/1/replies', {
    message: 'Hello friend',
  });
  expect(composer.parent.children).not.toContain(composer);
  const child = root.querySelector('.comment-replies').children[0];
  child.querySelector('.comment-reply').handlers.click();
  composer = child.querySelector('form');
  composer.querySelector('textarea').value = 'Nested reply';
  await submit(composer);
  expect(api.postJson).toHaveBeenLastCalledWith('/activities/9/comments/1/replies', {
    message: 'Nested reply',
  });
});
test('edits own replies through the owned-comment endpoint', async () => {
  const { root, api } = await setup();
  const child = root.querySelector('.comment-replies').children[0];
  child.querySelector('.comment-actions').children[0].handlers.click();
  const form = child.querySelector('form');
  form.querySelector('textarea').value = 'Edited';
  await submit(form);
  expect(api.putJson).toHaveBeenCalledWith('/activities/9/comments/2', {
    message: 'Edited',
  });
  expect(child.querySelector('p').textContent).toBe('Edited');
});
test('deletes own replies and refreshes the thread', async () => {
  const { root, api } = await setup();
  const child = root.querySelector('.comment-replies').children[0];
  await child.querySelector('.comment-actions').children[1].handlers.click();
  expect(api.deleteRequest).toHaveBeenCalledWith('/activities/9/comments/2');
  expect(api.getJson).toHaveBeenCalledWith('/activities/9/comments');
});

test.each([
  [{ creatorName: ' Jane Doe ', creatorUsername: 'jdoe' }, 'Jane Doe'],
  [{ creatorName: '  ', creatorUsername: ' jdoe ' }, 'jdoe'],
  [{ creatorUsername: 'jdoe' }, 'jdoe'],
  [{ creatorName: '', creatorUsername: '  ' }, 'Unknown host'],
  [
    { creatorName: '<img src=x onerror=alert(1)>', creatorUsername: 'jdoe' },
    '<img src=x onerror=alert(1)>',
  ],
])(
  'uses the public host display name in activity detail: %j',
  async (activity, expected) => {
    const { elements } = await setup({ activity });
    expect(elements['#activity-host'].textContent).toBe(expected);
    expect(elements['#activity-host'].children).toHaveLength(0);
  },
);

test('uses real names throughout top-level comments, replies and post refreshes', async () => {
  const { root, elements, api, rows } = await setup({
    comments: [
      {
        id: 1,
        authorId: 7,
        authorName: ' Jane Doe ',
        authorUsername: 'jdoe',
        message: 'Hi',
      },
      {
        id: 2,
        parentId: 1,
        authorId: 42,
        authorName: ' Mary Jones ',
        authorUsername: 'mj',
        message: 'Reply',
      },
    ],
  });
  const head = root.querySelector('.comment-head');
  expect(head.querySelector('strong').textContent).toBe('Jane Doe');
  expect(head.children[0].textContent).toBe('J');
  const reply = root.querySelector('.comment-reply');
  expect(reply['aria-label']).toBe('Reply to Jane Doe');
  reply.handlers.click();
  expect(root.querySelector('form').querySelector('label').textContent).toBe(
    'Reply to Jane Doe',
  );
  const child = root.querySelector('.comment-replies').children[0];
  expect(child.querySelector('.comment-head').querySelector('strong').textContent).toBe(
    'Mary Jones',
  );
  child.querySelector('.comment-reply').handlers.click();
  expect(child.querySelector('form').querySelector('label').textContent).toBe(
    'Reply to Mary Jones',
  );
  api.postJson.mockImplementation(async () => {
    rows.push({
      id: 3,
      authorId: 42,
      authorName: ' New Name ',
      authorUsername: 'oldhandle',
      message: 'New post',
    });
    return { comment: rows[2] };
  });
  const form = elements['#comment-form'];
  form.elements.message.value = 'New post';
  await submit(form);
  const newPost = elements['#comment-list'].children[1];
  expect(newPost.querySelector('.comment-head').querySelector('strong').textContent).toBe(
    'New Name',
  );
});

test.each([
  [{ authorName: ' ', authorUsername: ' handle ' }, 'handle', 'H'],
  [{ authorUsername: 'handle' }, 'handle', 'H'],
  [{ authorName: '', authorUsername: ' ' }, 'Unknown author', '?'],
  [{}, 'Unknown author', '?'],
  [{ authorName: '<b>Jane</b>', authorUsername: 'handle' }, '<b>Jane</b>', '<'],
])(
  'safely falls back for comment author names: %j',
  async (identity, expected, initial) => {
    const { root } = await setup({ comments: [{ id: 1, message: 'Hi', ...identity }] });
    const head = root.querySelector('.comment-head');
    expect(head.querySelector('strong').textContent).toBe(expected);
    expect(head.querySelector('strong').children).toHaveLength(0);
    expect(head.children[0].textContent).toBe(initial);
    root.querySelector('.comment-reply').handlers.click();
    expect(root.querySelector('form').querySelector('label').textContent).toBe(
      `Reply to ${expected}`,
    );
  },
);
