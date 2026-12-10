// Verifies connectivity and the application schema: `npm run db:check`
require('dotenv').config();
const { pool } = require('../models/db');
const checkDatabaseReadiness = require('../models/databaseReadiness');

checkDatabaseReadiness()
  .then(({ database, version }) => {
    console.log(`Connected to "${database}"\n${version}\nApplication schema is ready.`);
  })
  .catch((err) => {
    console.error('DB check failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
