import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

// In backend, we prefer the service role key to bypass RLS,
// but we fallback to anon key or database URL context if needed.
const supabaseKey =
  supabaseServiceRoleKey ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl) {
  console.warn("WARNING: SUPABASE_URL / VITE_SUPABASE_URL is missing in environment variables. Database operations will fail.");
}

if (!supabaseKey) {
  console.warn("WARNING: SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY is missing. Database operations will fail.");
}

// Fallback to dummy values if not provided, to prevent createClient from crashing the entire server on boot
export const supabase = createClient(
  supabaseUrl || "https://unconfigured-project.supabase.co",
  supabaseKey || "dummy-key-for-unconfigured-environment",
  {
    auth: {
      persistSession: false,
    },
  }
);

export async function ensureBucketExists() {
  if (!supabaseKey) {
    console.warn("Skipping bucket check because SUPABASE_SERVICE_ROLE_KEY is not set.");
    return;
  }

  try {
    const { data: buckets, error } = await supabase.storage.listBuckets();
    if (error) {
      console.error("Failed to list Supabase buckets:", error.message);
      return;
    }

    const exists = buckets?.some((b) => b.name === "certificates");
    if (!exists) {
      console.log("Creating 'certificates' bucket in Supabase storage...");
      const { error: createError } = await supabase.storage.createBucket("certificates", {
        public: false, // Private so we check authorization when downloading/viewing PDFs
      });
      if (createError) {
        console.error("Failed to create 'certificates' bucket:", createError.message);
      } else {
        console.log("'certificates' bucket created successfully.");
      }
    }

    const photosExists = buckets?.some((b) => b.name === "member-photos");
    if (!photosExists) {
      console.log("Creating 'member-photos' bucket in Supabase storage...");
      const { error: createPhotoError } = await supabase.storage.createBucket("member-photos", {
        public: true, // Public for certificate display & verification badges
      });
      if (createPhotoError) {
        console.error("Failed to create 'member-photos' bucket:", createPhotoError.message);
      } else {
        console.log("'member-photos' bucket created successfully.");
      }
    }
  } catch (err: any) {
    console.error("Error ensuring bucket exists:", err?.message || err);
  }
}
