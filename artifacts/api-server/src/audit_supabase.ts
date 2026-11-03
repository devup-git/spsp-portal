import { createClient } from "@supabase/supabase-js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envCandidates = [
  path.resolve(process.cwd(), "../../.env"),
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../../../.env"),
];
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const rawVal = trimmed.slice(eqIdx + 1).trim();
      const val = rawVal.replace(/^(['"])(.*)\1$/, "$2");
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
    break;
  }
}

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);

async function runAudit() {
  console.log("=== SUPABASE AUDIT ===");

  // 1. Storage Buckets
  console.log("\n--- Storage Buckets ---");
  const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
  if (bErr) {
    console.error("Error listing buckets:", bErr);
  } else {
    for (const b of buckets || []) {
      console.log(`Bucket: ${b.name} (public: ${b.public})`);
      const { data: files, error: fErr } = await supabase.storage.from(b.name).list("", { limit: 1000 });
      if (fErr) {
        console.error(`  Error listing files in ${b.name}:`, fErr.message);
      } else {
        const totalBytes = (files || []).reduce((acc, f) => acc + (f.metadata?.size || 0), 0);
        console.log(`  File count: ${files?.length || 0}, Total size: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
        // List largest 10 files
        const sorted = (files || []).sort((a, b) => (b.metadata?.size || 0) - (a.metadata?.size || 0)).slice(0, 10);
        for (const f of sorted) {
          console.log(`    - ${f.name}: ${((f.metadata?.size || 0) / 1024).toFixed(1)} KB`);
        }
      }
    }
  }

  // 2. Table Counts
  console.log("\n--- Database Tables ---");
  const tables = ["certificates", "conference_participants", "inductee_submissions", "hardcopy_orders", "member_photos", "certificate_requests"];
  for (const t of tables) {
    const { count, error } = await supabase.from(t).select("*", { count: "exact", head: true });
    if (error) {
      console.log(`Table ${t}: Error ${error.message}`);
    } else {
      console.log(`Table ${t}: ${count} rows`);
    }
  }

  // 3. Duplicate checks in certificates
  console.log("\n--- Checking for Duplicates in certificates ---");
  const { data: certs, error: cErr } = await supabase.from("certificates").select("id, full_name, membership_number, verification_code, status, created_at");
  if (cErr) {
    console.error("Error fetching certs:", cErr);
  } else {
    type CertAuditRow = NonNullable<typeof certs>[number];
    const nameMap = new Map<string, CertAuditRow[]>();
    const memMap = new Map<string, CertAuditRow[]>();
    const codeMap = new Map<string, CertAuditRow[]>();

    for (const c of certs || []) {
      const cleanName = (c.full_name || "").toLowerCase().trim().replace(/\s+/g, " ");
      if (cleanName) {
        if (!nameMap.has(cleanName)) nameMap.set(cleanName, []);
        nameMap.get(cleanName)!.push(c);
      }
      if (c.membership_number) {
        const m = c.membership_number.trim();
        if (!memMap.has(m)) memMap.set(m, []);
        memMap.get(m)!.push(c);
      }
      if (c.verification_code) {
        const code = c.verification_code.trim();
        if (!codeMap.has(code)) codeMap.set(code, []);
        codeMap.get(code)!.push(c);
      }
    }

    const nameDups = Array.from(nameMap.entries()).filter(([k, v]) => v.length > 1);
    console.log(`Duplicate Member Names: ${nameDups.length} groups affected`);
    for (const [name, list] of nameDups.slice(0, 10)) {
      console.log(`  "${name}": ${list.length} certs [${list.map(x => x.membership_number + ' (' + x.status + ')').join(", ")}]`);
    }

    const memDups = Array.from(memMap.entries()).filter(([k, v]) => v.length > 1);
    console.log(`Duplicate Membership Numbers: ${memDups.length}`);
    for (const [num, list] of memDups.slice(0, 10)) {
      console.log(`  "${num}": ${list.length} certs`);
    }

    const codeDups = Array.from(codeMap.entries()).filter(([k, v]) => v.length > 1);
    console.log(`Duplicate Verification Codes: ${codeDups.length}`);
  }

  // 4. Duplicate checks in conference_participants
  console.log("\n--- Checking for Duplicates in conference_participants ---");
  const { data: confs, error: cfErr } = await supabase.from("conference_participants").select("id, full_name, email, paper_title, verification_code, status, created_at");
  if (cfErr) {
    console.error("Error fetching conference_participants:", cfErr);
  } else {
    type ConfAuditRow = NonNullable<typeof confs>[number];
    const confDupMap = new Map<string, ConfAuditRow[]>();
    for (const cp of confs || []) {
      if (cp.status !== "active") continue;
      const cleanName = (cp.full_name || "")
        .toLowerCase()
        .replace(/^(dr|prof|mr|mrs|ms|miss|chief|engr|barr|arc|hon|rev|pastor|alhaji|hajiya)\.?\s+/gi, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      const cleanPaper = (cp.paper_title || "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
      if (cleanName && cleanPaper) {
        const key = `${cleanName} || ${cleanPaper}`;
        if (!confDupMap.has(key)) confDupMap.set(key, []);
        confDupMap.get(key)!.push(cp);
      }
    }
    const confNameDups = Array.from(confDupMap.entries()).filter(([k, v]) => v.length > 1);
    console.log(`Duplicate Conference Registrations (Name + Paper): ${confNameDups.length} groups affected`);
    for (const [name, list] of confNameDups.slice(0, 10)) {
      console.log(`  "${name}": ${list.length} entries [${list.map(x => x.verification_code + ' - ' + (x.paper_title || '').slice(0, 25)).join(" | ")}]`);
    }
  }
}

runAudit().catch(console.error);
