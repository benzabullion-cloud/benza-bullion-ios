const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const fs = require('node:fs');

async function verifyRestore() {
  const database = new PGlite();
  const account = '0b582746-1a40-4b59-8fe4-dce0e0917fb3';
  let backup;
  try {
    await database.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$select current_setting('request.jwt.claim.sub', true)::uuid$$;
      grant usage on schema auth to authenticated;
    `);
    await database.exec(fs.readFileSync('supabase/staging/portfolio-foundation.sql', 'utf8'));
    await database.query('insert into auth.users values ($1)', [account]);
    await database.query(`
      insert into holdings(user_id, metal, product, quantity, weight_oz, total_oz, cost_basis)
      values ($1, 'silver', 'Synthetic round', 1, 1, 1, 35)
    `, [account]);
    backup = await database.dumpDataDir();
  } finally {
    await database.close();
  }

  const restored = new PGlite({ loadDataDir: backup });
  try {
    await restored.exec(`set "request.jwt.claim.sub" = '${account}'; set role authenticated;`);
    assert.equal((await restored.query('select product from holdings')).rows[0].product, 'Synthetic round');
    assert.equal((await restored.query(
      "select has_table_privilege(current_user, 'holdings', 'INSERT') as allowed"
    )).rows[0].allowed, false);
    console.log('Synthetic portfolio data and access rules survived the isolated restore.');
  } finally {
    await restored.close();
  }
}

verifyRestore().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
