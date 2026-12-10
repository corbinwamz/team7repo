const db = require('./db');

// Keep this list aligned with the additive upgrades in db/schema.sql.
const requiredSchema = [
  { table_name: 'activities', column_names: ['capacity', 'category', 'cover_url'] },
  { table_name: 'attendance', column_names: [] },
  { table_name: 'comments', column_names: ['parent_id'] },
  { table_name: 'user_avatars', column_names: ['user_id', 'image_data', 'revision'] },
  {
    table_name: 'users',
    column_names: ['avatar_url', 'biography', 'interests', 'major'],
  },
];

async function checkDatabaseReadiness() {
  let result;
  try {
    result = await db.query(
      `WITH resolved AS (
         SELECT required.table_name, required.column_names, relation.oid
         FROM pg_catalog.json_to_recordset($1::json)
           AS required(table_name text, column_names text[])
         LEFT JOIN pg_catalog.pg_class AS relation
           ON relation.oid = pg_catalog.to_regclass(required.table_name)
           AND relation.relkind IN ('r', 'p')
       ), missing AS (
         SELECT table_name AS item FROM resolved WHERE oid IS NULL
         UNION ALL
         SELECT resolved.table_name || '.' || expected.column_name AS item
         FROM resolved
         CROSS JOIN LATERAL pg_catalog.unnest(resolved.column_names) AS expected(column_name)
         WHERE resolved.oid IS NOT NULL AND NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_attribute AS attribute
           WHERE attribute.attrelid = resolved.oid
             AND attribute.attname = expected.column_name
             AND attribute.attnum > 0
             AND NOT attribute.attisdropped
         )
       )
       SELECT pg_catalog.current_database() AS db, pg_catalog.version() AS version,
              ARRAY(SELECT item FROM missing ORDER BY item) AS missing`,
      [JSON.stringify(requiredSchema)],
    );
  } catch (err) {
    const code = /^(?:[0-9A-Z]{5}|E[A-Z_]{2,24})$/.test(err?.code)
      ? ` (${err.code})`
      : '';
    throw new Error(
      `Could not verify the PostgreSQL connection or schema${code}. Check DATABASE_URL and PostgreSQL availability.`,
      { cause: err },
    );
  }

  const { db: database, version, missing } = result.rows[0];
  if (missing.length) {
    throw new Error(
      `Database schema is out of date or uninitialized. Missing: ${missing.join(', ')}. Run npm run db:init against the configured database, then retry.`,
    );
  }
  return { database, version };
}

module.exports = checkDatabaseReadiness;
