const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../public/js/feed.js'), 'utf8');

function element() {
  return {
    children: [],
    value: '',
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    setAttribute() {},
    addEventListener() {},
    querySelector() {
      return element();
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
