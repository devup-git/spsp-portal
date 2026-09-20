import { supabase } from "./lib/supabase";

async function purgeRegistry() {
  console.log("Starting full purge of certificates registry...");
  
  // 1. Fetch count and IDs before purge
  const { data: existing, error: fetchErr } = await supabase
    .from("certificates")
    .select("id");

  if (fetchErr) {
    console.error("Failed to fetch existing certificates:", fetchErr);
    process.exit(1);
  }

  const count = existing ? existing.length : 0;
  console.log(`Found ${count} certificates to delete.`);

  if (count > 0) {
    const ids = existing.map((c) => c.id);
    
    // Chunk deletions in batches of 50 to avoid URL length limits
    const chunkSize = 50;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const { error: delErr } = await supabase
        .from("certificates")
        .delete()
        .in("id", chunk);

      if (delErr) {
        console.error(`Error deleting batch ${i / chunkSize + 1}:`, delErr);
        process.exit(1);
      }
    }
  }

  // 2. Verify table count after purge
  const { data: remaining, error: verifyErr } = await supabase
    .from("certificates")
    .select("id");

  if (verifyErr) {
    console.error("Verification query error:", verifyErr);
  } else {
    console.log(`Purge complete. Remaining certificates count: ${remaining ? remaining.length : 0}`);
  }
}

purgeRegistry()
  .then(() => {
    console.log("Successfully purged certificates registry.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Purge error:", err);
    process.exit(1);
  });
