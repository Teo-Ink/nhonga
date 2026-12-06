// Runs inside one API task during a restore drill (restore-drill.sh): reads a
// few counts and the newest timestamps from the restored copy and prints them
// as one log line. Reads only.
const url = new URL(process.env.DATABASE_URL);
url.hostname = process.env.RESTORE_HOST;
const sql = require('postgres')(url.toString(), { max: 1 });
(async () => {
  const rows = await sql`
    select (select count(*) from product)::int as products,
           (select count(*) from app_user)::int as users,
           (select count(*) from wallet_transaction)::int as wallet_transactions,
           (select count(*) from checkout_intent)::int as checkout_intents,
           (select max(created_at) from otp_challenge) as newest_otp,
           (select max(updated_at) from product) as newest_product,
           now() as checked_at`;
  console.log('restore_drill ' + JSON.stringify(rows[0]));
  await sql.end();
})().catch((e) => {
  console.error('restore_drill FAILED ' + e.message);
  process.exit(1);
});
