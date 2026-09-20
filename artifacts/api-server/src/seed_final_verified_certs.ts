import { supabase } from "./lib/supabase";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const finalCertsDir = path.resolve(__dirname, "../../final_verified_certs");

const VERIFIED_RECORDS = [
  {
    fullName: "Adewale Yusuf Benson",
    membershipNumber: "SPSP/SM/2026/0001",
    membershipCategory: "Student Member",
    verificationCode: "SPSP-SM-2026-0001",
    verificationUrl: "http://localhost:8081/verify/SPSP-SM-2026-0001",
    issueDate: "2026-06-04",
    expiryDate: "2027-06-04",
    admissionDate: "2026-06-04",
    pdfFile: "001_SPSP_SM_2026_0001_Adewale_Yusuf_Benson.pdf",
    email: "adewale.benson@example.com",
    status: "active",
  },
  {
    fullName: "Aminat Omolola Sani",
    membershipNumber: "SPSP/AM/2026/0001",
    membershipCategory: "Associate Member",
    verificationCode: "SPSP-AM-2026-0001",
    verificationUrl: "http://localhost:8081/verify/SPSP-AM-2026-0001",
    issueDate: "2026-06-04",
    expiryDate: null,
    admissionDate: "2026-06-04",
    pdfFile: "002_SPSP_AM_2026_0001_Aminat_Omolola_Sani.pdf",
    email: "aminat.sani@example.com",
    status: "active",
  },
  {
    fullName: "Dr. John Tor Tsuwa",
    membershipNumber: "SPSP/FM/2026/0001",
    membershipCategory: "Full Member",
    verificationCode: "SPSP-FM-2026-0001",
    verificationUrl: "http://localhost:8081/verify/SPSP-FM-2026-0001",
    issueDate: "2026-06-04",
    expiryDate: null,
    admissionDate: "2026-06-04",
    pdfFile: "003_SPSP_FM_2026_0001_Dr__John_Tor_Tsuwa.pdf",
    email: "john.tsuwa@spsp.org.ng",
    status: "active",
  },
  {
    fullName: "Dr. Tamen T. Tamen",
    membershipNumber: "SPSP/F/2026/0001",
    membershipCategory: "Fellow",
    verificationCode: "SPSP-F-2026-0001",
    verificationUrl: "http://localhost:8081/verify/SPSP-F-2026-0001",
    issueDate: "2026-06-04",
    expiryDate: null,
    admissionDate: "2026-06-04",
    pdfFile: "004_SPSP_F_2026_0001_Dr__Tamen_T__Tamen.pdf",
    email: "tamen.tamen@spsp.org.ng",
    status: "active",
  },
];

async function seed() {
  console.log("Seeding final verified certificate records into Supabase...");

  for (const cert of VERIFIED_RECORDS) {
    const pdfFilename = `${cert.verificationCode}.pdf`;
    const pdfPath = path.join(finalCertsDir, cert.pdfFile);

    try {
      const pdfBytes = await fs.readFile(pdfPath);
      await supabase.storage
        .from("certificates")
        .upload(pdfFilename, pdfBytes, { contentType: "application/pdf", upsert: true });
      console.log(`Uploaded ${pdfFilename} to Supabase storage`);
    } catch (err: any) {
      console.warn(`Could not upload PDF from ${pdfPath}:`, err.message);
    }

    const pdfUrl = `/api/certificates/pdf/${pdfFilename}`;

    const dbRow = {
      full_name: cert.fullName,
      membership_number: cert.membershipNumber,
      membership_category: cert.membershipCategory,
      admission_date: cert.admissionDate,
      issue_date: cert.issueDate,
      expiry_date: cert.expiryDate,
      verification_code: cert.verificationCode,
      verification_url: cert.verificationUrl,
      pdf_url: pdfUrl,
      email: cert.email,
      status: cert.status,
    };

    // Check if exists
    const { data: existing } = await supabase
      .from("certificates")
      .select("id")
      .eq("verification_code", cert.verificationCode);

    if (existing && existing.length > 0) {
      const { error: updateErr } = await supabase
        .from("certificates")
        .update(dbRow)
        .eq("verification_code", cert.verificationCode);
      if (updateErr) {
        console.error(`Error updating ${cert.verificationCode}:`, updateErr.message);
      } else {
        console.log(`Updated ${cert.verificationCode} (${cert.fullName}) successfully.`);
      }
    } else {
      const { error: insertErr } = await supabase
        .from("certificates")
        .insert(dbRow);
      if (insertErr) {
        console.error(`Error inserting ${cert.verificationCode}:`, insertErr.message);
      } else {
        console.log(`Inserted ${cert.verificationCode} (${cert.fullName}) successfully.`);
      }
    }
  }

  console.log("Final verified certificate seeding completed!");
}

seed().catch(console.error);
