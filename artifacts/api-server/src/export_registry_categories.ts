import fs from "fs";
import path from "path";
// @ts-ignore
import xlsx from "../../spsp-portal/node_modules/xlsx/xlsx.js";
import { supabase } from "./lib/supabase.js";

interface CertRow {
  id: string;
  full_name: string;
  membership_number: string;
  membership_category: string;
  admission_date?: string | null;
  issue_date: string;
  expiry_date?: string | null;
  verification_code: string;
  verification_url?: string | null;
  email?: string | null;
  status: string;
  created_at: string;
}

const CATEGORY_MAP: Record<string, { code: string; prefix: string; label: string }> = {
  "fellow": { code: "F", prefix: "SPSP/F/2026/", label: "Fellow" },
  "full member": { code: "FM", prefix: "SPSP/FM/2026/", label: "Full Member" },
  "associate member": { code: "AM", prefix: "SPSP/AM/2026/", label: "Associate Member" },
  "student member": { code: "SM", prefix: "SPSP/SM/2026/", label: "Student Member" },
};

// Benchmark VIP / Official 0001 mappings
const BENCHMARK_0001: Record<string, string> = {
  "FM": "Dr. John Tor Tsuwa",
  "F": "Dr. Tamen T. Tamen",
  "AM": "Aminat Omolola Sani",
  "SM": "Adewale Yusuf Benson",
};

async function main() {
  console.log("Fetching all certificates from Supabase registry...");
  const { data, error } = await supabase
    .from("certificates")
    .select("*")
    .order("created_at", { ascending: true })
    .range(0, 5000);

  if (error) {
    throw new Error(`Failed to fetch certificates: ${error.message}`);
  }

  const rawCerts: CertRow[] = data || [];
  console.log(`Retrieved ${rawCerts.length} certificates from registry.`);

  // Group by category
  const categorized: Record<string, CertRow[]> = {
    "Fellow": [],
    "Full Member": [],
    "Associate Member": [],
    "Student Member": [],
  };

  for (const cert of rawCerts) {
    const rawCat = (cert.membership_category || "Full Member").trim();
    let normalized = "Full Member";
    if (/fellow/i.test(rawCat)) normalized = "Fellow";
    else if (/associate/i.test(rawCat)) normalized = "Associate Member";
    else if (/student/i.test(rawCat)) normalized = "Student Member";
    else normalized = "Full Member";

    categorized[normalized].push(cert);
  }

  const exportDir = path.resolve(process.cwd(), "../../exports");
  if (!fs.existsSync(exportDir)) {
    fs.mkdirSync(exportDir, { recursive: true });
  }

  const masterList: any[] = [];
  const categorySheets: Record<string, any[]> = {
    "Fellow": [],
    "Full Member": [],
    "Associate Member": [],
    "Student Member": [],
  };

  const categoriesOrder = ["Fellow", "Full Member", "Associate Member", "Student Member"];
  let overallSerial = 1;

  for (const catName of categoriesOrder) {
    const certs = categorized[catName];
    const catConfig = CATEGORY_MAP[catName.toLowerCase()];
    const catCode = catConfig.code;
    const benchName = BENCHMARK_0001[catCode]?.toLowerCase();

    // Sort to put the benchmark 0001 member first, then by existing number or creation date
    certs.sort((a, b) => {
      const aIsBench = a.full_name?.toLowerCase().includes(benchName);
      const bIsBench = b.full_name?.toLowerCase().includes(benchName);
      if (aIsBench && !bIsBench) return -1;
      if (!aIsBench && bIsBench) return 1;
      return (a.full_name || "").localeCompare(b.full_name || "");
    });

    let catSeq = 1;
    for (const cert of certs) {
      const seqStr = String(catSeq).padStart(4, "0");
      const newMembershipNumber = `SPSP/${catCode}/2026/${seqStr}`;
      const newVerificationCode = `SPSP-${catCode}-2026-${seqStr}`;
      const newVerificationUrl = `http://localhost:8081/verify/${newVerificationCode}`;
      const newPdfUrl = `/api/certificates/pdf/${newVerificationCode}.pdf`;

      const record = {
        "S/N": overallSerial++,
        "Category Serial": catSeq++,
        "Full Name": cert.full_name,
        "Membership Category": catName,
        "New Membership Number (2026)": newMembershipNumber,
        "New Verification Code": newVerificationCode,
        "Previous Membership Number": cert.membership_number || "N/A",
        "Previous Verification Code": cert.verification_code || "N/A",
        "Admission Date": cert.admission_date || "N/A",
        "Re-Certification Issue Date": cert.issue_date || "2026-08-28",
        "Status": cert.status || "active",
        "Email Address": cert.email || "N/A",
        "Verification URL": newVerificationUrl,
        "PDF Download Link": newPdfUrl,
        "Record ID": cert.id,
      };

      masterList.push(record);
      categorySheets[catName].push(record);
    }
  }

  // ── Create Excel Workbook ───────────────────────────────────────────────────
  const wb = xlsx.utils.book_new();

  // 1. Master Sheet
  const wsMaster = xlsx.utils.json_to_sheet(masterList);
  xlsx.utils.book_append_sheet(wb, wsMaster, "Master Registry (All)");

  // 2. Individual Category Sheets
  for (const catName of categoriesOrder) {
    const ws = xlsx.utils.json_to_sheet(categorySheets[catName]);
    const shortName = catName === "Associate Member" ? "Associate Members" : `${catName}s`;
    xlsx.utils.book_append_sheet(wb, ws, shortName);
  }

  // 3. Summary Sheet
  const summaryData = [
    { "Category": "Fellow (fspsp)", "Prefix": "SPSP/F/2026/XXXX", "Total Count": categorySheets["Fellow"].length, "Number Range": `SPSP/F/2026/0001 - SPSP/F/2026/${String(categorySheets["Fellow"].length).padStart(4, "0")}` },
    { "Category": "Full Member (mspsp)", "Prefix": "SPSP/FM/2026/XXXX", "Total Count": categorySheets["Full Member"].length, "Number Range": `SPSP/FM/2026/0001 - SPSP/FM/2026/${String(categorySheets["Full Member"].length).padStart(4, "0")}` },
    { "Category": "Associate Member (amspsp)", "Prefix": "SPSP/AM/2026/XXXX", "Total Count": categorySheets["Associate Member"].length, "Number Range": `SPSP/AM/2026/0001 - SPSP/AM/2026/${String(categorySheets["Associate Member"].length).padStart(4, "0")}` },
    { "Category": "Student Member", "Prefix": "SPSP/SM/2026/XXXX", "Total Count": categorySheets["Student Member"].length, "Number Range": `SPSP/SM/2026/0001 - SPSP/SM/2026/${String(categorySheets["Student Member"].length).padStart(4, "0")}` },
    { "Category": "TOTAL REGISTRY", "Prefix": "SPSP/*/2026/XXXX", "Total Count": masterList.length, "Number Range": "All Categories Sequenced" },
  ];
  const wsSummary = xlsx.utils.json_to_sheet(summaryData);
  xlsx.utils.book_append_sheet(wb, wsSummary, "Registry Summary");

  const xlsxPath = path.join(exportDir, "SPSP_Master_Registry_Recertification_2026.xlsx");
  xlsx.writeFile(wb, xlsxPath);
  console.log(`Saved Excel Master Registry: ${xlsxPath}`);

  // ── Create CSV Exports ─────────────────────────────────────────────────────
  const masterCsv = xlsx.utils.sheet_to_csv(wsMaster);
  fs.writeFileSync(path.join(exportDir, "SPSP_Master_Registry_Recertification_2026.csv"), masterCsv, "utf8");

  const csvMap: Record<string, string> = {
    "Fellow": "01_Fellows_Recertification_2026.csv",
    "Full Member": "02_Full_Members_Recertification_2026.csv",
    "Associate Member": "03_Associate_Members_Recertification_2026.csv",
    "Student Member": "04_Student_Members_Recertification_2026.csv",
  };

  for (const catName of categoriesOrder) {
    const wsCat = xlsx.utils.json_to_sheet(categorySheets[catName]);
    const csvContent = xlsx.utils.sheet_to_csv(wsCat);
    const filename = csvMap[catName];
    fs.writeFileSync(path.join(exportDir, filename), csvContent, "utf8");
    console.log(`Saved CSV for ${catName}: ${filename}`);
  }

  // ── Create JSON Roster ─────────────────────────────────────────────────────
  fs.writeFileSync(
    path.join(exportDir, "SPSP_Recertification_Roster.json"),
    JSON.stringify({
      generatedAt: new Date().toISOString(),
      cohort: "2026 National Re-Certification Exercise",
      totalMembers: masterList.length,
      byCategorySummary: summaryData,
      records: masterList,
    }, null, 2),
    "utf8"
  );
  console.log(`Saved JSON Roster: SPSP_Recertification_Roster.json`);

  console.log("\nExport completed successfully!");
}

main().catch(err => {
  console.error("Export failed:", err);
  process.exit(1);
});
