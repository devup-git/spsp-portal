import { supabase } from "./lib/supabase.js";

async function main() {
  const { data, error } = await supabase
    .from("certificates")
    .select("membership_category, status");
  
  if (error) console.error("Error:", error);
  const counts: Record<string, number> = {};
  data?.forEach((r) => {
    counts[r.membership_category] = (counts[r.membership_category] || 0) + 1;
  });
  console.log("Certificate counts by category in DB:", counts);

  if (error) console.error("Error:", error);
  if (data && data.length > 0) {
    console.log("First 3 records:", JSON.stringify(data.slice(0, 3), null, 2));
  }
}

main().then(() => process.exit(0)).catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
