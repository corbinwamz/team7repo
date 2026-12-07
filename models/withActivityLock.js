const db = require('./db');

// Admission, withdrawal, and capacity edits share one activity-row lock. Each
// count runs after that lock is acquired, so it sees earlier committed changes.
async function withActivityLock(activityId, operation) {
  const client = await db.pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const result = await client.query(
      'SELECT id, capacity FROM activities WHERE id = $1 FOR UPDATE',
      [activityId],
    );
    if (!result.rows.length) {
      await client.query('ROLLBACK');
      return null;
    }
    const value = await operation(client, result.rows[0]);
    await client.query('COMMIT');
    return value;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = rollbackError;
    }
    throw err;
  } finally {
    client.release(releaseError);
  }
}

module.exports = withActivityLock;
