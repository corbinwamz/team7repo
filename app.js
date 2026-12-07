const path = require('path');
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const helmet = require('helmet');
const morgan = require('morgan');

const routes = require('./routes');
const mapsRouter = require('./routes/maps');

function createApp() {
  const app = express();

  if (process.env.NODE_ENV === 'production') {
    // Required when HTTPS terminates at a reverse proxy so secure session
    // cookies are still issued for the original HTTPS request.
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
          ...(process.env.GOOGLE_MAPS_BROWSER_API_KEY && {
            scriptSrc: [
              "'self'",
              'https://maps.googleapis.com',
              'https://maps.gstatic.com',
            ],
            connectSrc: [
              "'self'",
              'https://*.googleapis.com',
              'https://*.gstatic.com',
              'https://*.google.com',
              'data:',
              'blob:',
            ],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
            fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
            frameSrc: ['https://*.google.com'],
            workerSrc: ['blob:'],
          }),
        },
      },
    }),
  );
  if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  // Postgres-backed sessions when configured. Tests and local development
  // without DATABASE_URL fall back to the in-memory session store.
  const store =
    process.env.DATABASE_URL && process.env.NODE_ENV !== 'test'
      ? new PgSession({ pool: require('./models/db').pool, createTableIfMissing: true })
      : undefined;

  app.use(
    session({
      store,
      secret: process.env.SESSION_SECRET || 'dev-only-secret',
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      },
    }),
  );
  // Keep the feed outside the static root so filesystem aliases cannot expose it.
  app.get(/^\/(?:index\.html)?$/i, (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.session?.userId) return res.redirect('/login.html');
    return res.sendFile('feed.html', { root: path.join(__dirname, 'views') }, (err) => {
      if (err) next(err);
    });
  });
  app.use(express.static(path.join(__dirname, 'public'), { index: false }));

  app.use('/api/maps', mapsRouter());
  app.use(routes);

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  app.use((err, req, res, _next) => {
    const status =
      Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
        ? err.status
        : 500;
    // Parser errors can contain the raw request body, including passwords.
    // Log only stable metadata for unexpected errors; never serialize the error.
    if (status >= 500) console.error('Unexpected request failure', { status });
    const error =
      err.type === 'entity.parse.failed'
        ? 'Invalid JSON body'
        : process.env.NODE_ENV === 'production' && status >= 500
          ? 'Server error'
          : err.message || 'Server error';

    res.status(status).json({ error });
  });

  return app;
}

module.exports = createApp;
