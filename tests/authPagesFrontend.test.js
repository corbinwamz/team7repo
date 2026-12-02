const fs = require('node:fs');
const path = require('node:path');

test.each(['login', 'register'])(
  '%s keeps navigation within authentication pages',
  (page) => {
    const html = fs.readFileSync(path.join(__dirname, `../public/${page}.html`), 'utf8');
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/g)].map((match) => match[1]);
    expect(links.length).toBeGreaterThan(0);
    expect(
      links.every((href) =>
        ['login.html', 'register.html', '#main-content'].includes(href),
      ),
    ).toBe(true);
    expect(html).toMatch(/<span class="brand"\s*>/);
    const scripts = [...html.matchAll(/<script\b[^>]*src="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(scripts).toEqual([`js/${page}.js`]);
  },
);
