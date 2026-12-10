require('dotenv').config();
const createApp = require('./app');
const { validateProductionEnv } = require('./config/validateEnv');
const checkDatabaseReadiness = require('./models/databaseReadiness');
const { pool } = require('./models/db');

validateProductionEnv();

async function start() {
  try {
    await checkDatabaseReadiness();
  } catch (err) {
    console.error('Server startup failed:', err.message);
    process.exitCode = 1;
    await pool.end();
    return;
  }

  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`Listening on http://localhost:${port}`));
}

start();
