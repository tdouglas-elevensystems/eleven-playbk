// Public Supabase settings for the browser. The anon key is designed to be public:
// access is enforced by row-level security in the database (see supabase/schema.sql).
// The service key is never sent to the browser.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    url: (process.env.SUPABASE_URL || '').trim().replace(/\/rest\/v1\/?$/, '').replace(/\/+$/, '') || null,
    anonKey: (process.env.SUPABASE_ANON_KEY || '').trim() || null
  });
}
