const db = require('./db');
const withActivityLock = require('./withActivityLock');

async function listByActivity(activityId) {
  const result = await db.query(
    `SELECT
       att.user_id AS "userId",
       u.username,
       u.name,
       att.updated_at AS "updatedAt"
     FROM attendance att
     JOIN users u ON u.id = att.user_id
     WHERE att.activity_id = $1
       AND att.status = 'going'
     ORDER BY lower(u.name) ASC, u.id ASC`,
    [activityId],
  );

  return result.rows;
}

async function setGoing(activityId, userId) {
  const attendance = await withActivityLock(activityId, async (client, activity) => {
    const existing = await client.query(
      `SELECT user_id AS "userId", activity_id AS "activityId", status,
              updated_at AS "updatedAt"
       FROM attendance WHERE user_id = $1 AND activity_id = $2 AND status = 'going'`,
      [userId, activityId],
    );
    if (existing.rows.length) return existing.rows[0];

    if (activity.capacity !== null) {
      const count = await client.query(
        `SELECT COUNT(*)::INTEGER AS count FROM attendance
         WHERE activity_id = $1 AND status = 'going'`,
        [activityId],
      );
      if (count.rows[0].count >= activity.capacity) {
        const error = new Error('This activity is full');
        error.code = 'ACTIVITY_FULL';
        throw error;
      }
    }
    const result = await client.query(
      `INSERT INTO attendance (user_id, activity_id, status)
     VALUES ($1, $2, 'going')
     ON CONFLICT (user_id, activity_id)
     DO UPDATE SET
       status = 'going',
       updated_at = now()
     RETURNING
       user_id AS "userId",
       activity_id AS "activityId",
       status,
       updated_at AS "updatedAt"`,
      [userId, activityId],
    );

    return result.rows[0];
  });
  if (!attendance) {
    const error = new Error('Activity not found');
    error.code = 'ACTIVITY_NOT_FOUND';
    throw error;
  }
  return attendance;
}

async function setWithdrawn(activityId, userId) {
  return withActivityLock(activityId, async (client) => {
    const result = await client.query(
      `UPDATE attendance
     SET
       status = 'withdrawn',
       updated_at = now()
     WHERE user_id = $1
       AND activity_id = $2
     RETURNING
       user_id AS "userId",
       activity_id AS "activityId",
       status,
       updated_at AS "updatedAt"`,
      [userId, activityId],
    );

    return result.rows[0] || null;
  });
}

module.exports = {
  listByActivity,
  setGoing,
  setWithdrawn,
};
