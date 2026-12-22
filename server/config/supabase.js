const { createClient } = require("@supabase/supabase-js");

const REQUIRED_BUCKET = "lumora-media";
let supabaseClient;

const getSupabaseStorage = () => {
  const supabaseUrl = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const bucket = process.env.SUPABASE_BUCKET;

  if (!supabaseUrl || !secretKey || !bucket) {
    throw new Error("Supabase Storage server configuration is incomplete");
  }
  if (bucket !== REQUIRED_BUCKET) {
    throw new Error(`Supabase Storage bucket must be ${REQUIRED_BUCKET}`);
  }

  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, secretKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return { client: supabaseClient, bucket };
};

module.exports = getSupabaseStorage;
