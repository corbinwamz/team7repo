const db = require('./db');
const withActivityLock = require('./withActivityLock');

async function list({ q, location, from, to, category } = {}) {
  const conditions = [];
  const params = [];

  if (q) {
    params.push(`%${q}%`);
    conditions.push(
      `(a.title ILIKE $${params.length} OR a.description ILIKE $${params.length} OR a.location ILIKE $${params.length} OR u.username ILIKE $${params.length} OR u.name ILIKE $${params.length})`,
    );
  }

  if (location) {
    params.push(`%${location}%`);
    conditions.push(`a.location ILIKE $${params.length}`);
  }

  if (from) {
    params.push(from);
    conditions.push(`a.starts_at >= $${params.length}::date`);
  }

  if (to) {
    params.push(to);
    conditions.push(`a.starts_at < ($${params.length}::date + INTERVAL '1 day')`);
  }

  if (category) {
    params.push(category);
    conditions.push(`a.category = $${params.length}`);
  }

  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const result = await db.query(
    `SELECT
       a.id,
       a.creator_id AS "creatorId",
       u.username AS "creatorUsername",
       u.name AS "creatorName",
       a.title,
       a.starts_at AS "startsAt",
       a.location,
       a.description,
       a.capacity,
       a.cover_url AS "coverUrl",
       a.category,
       a.latitude,
       a.longitude,
       a.created_at AS "createdAt",
       a.updated_at AS "updatedAt",
       COUNT(att.user_id) FILTER (WHERE att.status = 'going')::INTEGER AS "goingCount"
     FROM activities a
     JOIN users u ON u.id = a.creator_id
     LEFT JOIN attendance att ON att.activity_id = a.id
     ${whereClause}
     GROUP BY a.id, u.username, u.name
     ORDER BY a.starts_at ASC, a.id ASC`,
    params,
  );

  return result.rows;
}

// Both lists use one database snapshot so they agree about attendance and time.
async function discovery() {
  const result = await db.query(
    `WITH candidates AS (
       SELECT a.id, a.creator_id AS "creatorId", u.username AS "creatorUsername",
              u.name AS "creatorName", a.title, a.starts_at AS "startsAt",
              a.location, a.description, a.capacity, a.cover_url AS "coverUrl",
              a.category, a.latitude, a.longitude,
              COUNT(att.user_id) FILTER (WHERE att.status = 'going')::INTEGER AS "goingCount"
       FROM activities a
       JOIN users u ON u.id = a.creator_id
       LEFT JOIN attendance att ON att.activity_id = a.id
       WHERE a.starts_at >= now()
       GROUP BY a.id, u.username, u.name
     )
     SELECT
       COALESCE((SELECT json_agg(upcoming) FROM (
         SELECT * FROM candidates ORDER BY "startsAt" ASC, id ASC LIMIT 5
       ) upcoming), '[]'::json) AS upcoming,
       COALESCE((SELECT json_agg(trending) FROM (
         SELECT * FROM candidates
         ORDER BY "goingCount" DESC, "startsAt" ASC, id ASC LIMIT 5
       ) trending), '[]'::json) AS trending`,
    [],
  );
  return result.rows[0];
}

async function findById(id) {
  const result = await db.query(
    `SELECT
       a.id,
       a.creator_id AS "creatorId",
       u.username AS "creatorUsername",
       u.name AS "creatorName",
       a.title,
       a.starts_at AS "startsAt",
       a.location,
       a.description,
       a.capacity,
       a.cover_url AS "coverUrl",
       a.category,
       a.latitude,
       a.longitude,
       a.created_at AS "createdAt",
       a.updated_at AS "updatedAt",
       COUNT(att.user_id) FILTER (WHERE att.status = 'going')::INTEGER AS "goingCount"
     FROM activities a
     JOIN users u ON u.id = a.creator_id
     LEFT JOIN attendance att ON att.activity_id = a.id
     WHERE a.id = $1
     GROUP BY a.id, u.username, u.name
     LIMIT 1`,
    [id],
  );

  return result.rows[0] || null;
}

async function create({
  creatorId,
  title,
  startsAt,
  location,
  description,
  latitude,
  longitude,
  capacity = null,
  coverUrl = null,
  category = 'Other',
}) {
  const result = await db.query(
    `INSERT INTO activities (
       creator_id,
       title,
       starts_at,
       location,
       description,
       latitude,
       longitude,
       capacity,
       cover_url,
       category
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING
       id,
       creator_id AS "creatorId",
       title,
       starts_at AS "startsAt",
       location,
       description,
       latitude,
       longitude,
       capacity,
       cover_url AS "coverUrl",
       category,
       created_at AS "createdAt",
       updated_at AS "updatedAt"`,
    [
      creatorId,
      title,
      startsAt,
      location,
      description,
      latitude,
      longitude,
      capacity,
      coverUrl,
      category,
    ],
  );

  return result.rows[0];
}

async function update(
  id,
  {
    title,
    startsAt,
    location,
    description,
    latitude,
    longitude,
    capacity,
    coverUrl,
    category,
  },
) {
  return withActivityLock(id, async (client, existing) => {
    const nextCapacity = capacity === undefined ? existing.capacity : capacity;
    if (nextCapacity !== null) {
      const count = await client.query(
        `SELECT COUNT(*)::INTEGER AS count FROM attendance
         WHERE activity_id = $1 AND status = 'going'`,
        [id],
      );
      if (count.rows[0].count > nextCapacity) {
        const error = new Error('Attendance limit cannot be below the number going');
        error.code = 'CAPACITY_BELOW_ATTENDANCE';
        throw error;
      }
    }
    const result = await client.query(
      `UPDATE activities
     SET
       title = $2,
       starts_at = $3,
       location = $4,
       description = $5,
       latitude = $6,
       longitude = $7,
       capacity = $8,
       cover_url = CASE WHEN $9::boolean THEN $10::text ELSE cover_url END,
       category = CASE WHEN $11::boolean THEN $12::varchar ELSE category END,
       updated_at = now()
     WHERE id = $1
     RETURNING
       id,
       creator_id AS "creatorId",
       title,
       starts_at AS "startsAt",
       location,
       description,
       latitude,
       longitude,
       capacity,
       cover_url AS "coverUrl",
       category,
       created_at AS "createdAt",
       updated_at AS "updatedAt"`,
      [
        id,
        title,
        startsAt,
        location,
        description,
        latitude,
        longitude,
        nextCapacity,
        coverUrl !== undefined,
        coverUrl ?? null,
        category !== undefined,
        category ?? null,
      ],
    );

    return result.rows[0] || null;
  });
}

async function deleteById(id) {
  const result = await db.query(
    `DELETE FROM activities
     WHERE id = $1
     RETURNING id`,
    [id],
  );

  return result.rows[0] || null;
}

module.exports = {
  list,
  discovery,
  findById,
  create,
  update,
  deleteById,
};
