import * as XLSX from "xlsx";
import { normalizeImageUrl } from "./imageUtils";

export const ALLOWED_CATEGORIES = [
  "Student Member",
  "Associate Member",
  "Full Member",
  "Fellow",
  "Honorary Fellow",
  "Institutional Member",
];

export const CATEGORY_CODES: Record<string, string> = {
  Fellow: "F",
  "Full Member": "FM",
  "Associate Member": "AM",
  "Student Member": "SM",
  "Honorary Fellow": "HF",
  "Institutional Member": "IM",
};

export interface ParsedRecord {
  _id: string;
  fullName: string;
  email?: string;
  membershipCategory: string;
  membershipNumber?: string;
  admissionDate?: string;
  issueDate?: string;
  expiryDate?: string;
  photoUrl?: string;
  errors: string[];
  isValid: boolean;
  isDuplicateInFile?: boolean;
}

export interface GeneratedCertResult {
  id?: string;
  fullName: string;
  membershipCategory: string;
  membershipNumber: string;
  email?: string;
  issueDate?: string;
  admissionDate?: string;
  verificationCode?: string;
  verificationUrl?: string;
  pdfUrl?: string;
  photoUrl?: string;
  emailSent?: boolean;
}

/** Remove bullet points and leading list numbering (e.g. "1. Dr. John", "02) Prof.") */
export function cleanNameString(name: string): string {
  return String(name || "")
    .replace(/^[\s\d]+[\.\)\-]\s*/, "")
    .replace(/^[\*\-•]\s*/, "")
    .trim();
}

/** Locate the true table header row index in a 2D spreadsheet/table grid. */
export function findHeaderRowIndex(grid: any[][]): number {
  const headerKeywords = [
    "name",
    "fullname",
    "names",
    "surname",
    "firstname",
    "inductee",
    "candidate",
    "participant",
    "member",
    "category",
    "cadre",
    "s/n",
    "sn",
    "serial",
    "email",
    "date",
    "induction",
    "admission",
    "year",
  ];

  for (let r = 0; r < Math.min(grid.length, 20); r++) {
    const row = grid[r];
    if (!row || !Array.isArray(row)) continue;

    const nonEmptyCells = row.filter(
      (c: any) => c !== undefined && c !== null && String(c).trim().length > 0,
    );
    if (nonEmptyCells.length < 2) continue;

    let matchCount = 0;
    let hasNameOrSn = false;

    for (const cell of nonEmptyCells) {
      if (typeof cell === "string") {
        const clean = cell.toLowerCase().trim().replace(/[\s_\-\/\.]/g, "");
        if (
          headerKeywords.some((kw) => clean.includes(kw.replace(/[\s_\-\/\.]/g, "")))
        ) {
          matchCount++;
        }
        if (
          clean.includes("name") ||
          clean.includes("surname") ||
          clean.includes("inductee") ||
          clean.includes("member") ||
          clean.includes("candidate") ||
          clean.includes("participant") ||
          clean === "sn" ||
          clean === "s/n"
        ) {
          hasNameOrSn = true;
        }
      }
    }

    if (matchCount >= 1 && hasNameOrSn) {
      return r;
    }
  }
  return 0;
}

/** Convert a 2D grid (Excel/CSV/DOCX table) into row objects using smart header detection. */
export function extractGridRows(rawGrid: any[][]): Record<string, any>[] {
  if (!rawGrid || rawGrid.length === 0) return [];

  const headerIndex = findHeaderRowIndex(rawGrid);
  const headerRow = rawGrid[headerIndex] || [];
  const headers = headerRow.map((h: any, idx: number) => {
    const str = String(h ?? "").trim();
    return str.length > 0 ? str : `col_${idx}`;
  });

  const dataRows = rawGrid.slice(headerIndex + 1);
  const recordsList: Record<string, any>[] = [];

  for (const rowCells of dataRows) {
    if (
      !Array.isArray(rowCells) ||
      !rowCells.some((c) => c !== undefined && c !== null && String(c).trim().length > 0)
    ) {
      continue;
    }
    const rowObj: Record<string, any> = {};
    headers.forEach((hdr, idx) => {
      rowObj[hdr] = rowCells[idx];
    });
    recordsList.push(rowObj);
  }

  return recordsList;
}

export function parseDateValue(val: any): string | undefined {
  if (val === undefined || val === null) return undefined;

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return undefined;
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  const str = String(val).trim();
  if (
    !str ||
    str.toLowerCase() === "n/a" ||
    str.toLowerCase() === "nil" ||
    str === "-" ||
    str.toLowerCase() === "none" ||
    str.toLowerCase() === "null"
  ) {
    return undefined;
  }

  const num = typeof val === "number" ? val : Number(str);
  const ssf = XLSX.SSF ?? (XLSX as any).default?.SSF;
  if (!isNaN(num) && num > 10000 && num < 85000) {
    try {
      const dateObj = ssf?.parse_date_code?.(num);
      if (dateObj && dateObj.y && dateObj.m && dateObj.d) {
        const y = dateObj.y;
        const m = String(dateObj.m).padStart(2, "0");
        const d = String(dateObj.d).padStart(2, "0");
        return `${y}-${m}-${d}`;
      }
      // Fallback UTC calculation from Excel serial epoch (1899-12-30)
      const utcMs = Math.round((num - 25569) * 86400 * 1000);
      const fallbackDate = new Date(utcMs);
      if (!isNaN(fallbackDate.getTime())) {
        return fallbackDate.toISOString().split("T")[0];
      }
    } catch {
      // Fallthrough to text date patterns
    }
  }

  if (/^\d{4}$/.test(str)) {
    const year = parseInt(str, 10);
    if (year >= 1970 && year <= 2099) {
      return `${year}-01-01`;
    }
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
    return str.split("T")[0];
  }

  const ymdMatch = str.match(/^(\d{4})[\/\.](\d{1,2})[\/\.](\d{1,2})$/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2].padStart(2, "0")}-${ymdMatch[3].padStart(2, "0")}`;
  }

  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}`;
  }

  const cleanedStr = str.replace(/(\d+)(st|nd|rd|th)/i, "$1").replace(/,/g, " ");
  if (/^\d+$/.test(cleanedStr)) {
    return undefined;
  }
  const parsed = new Date(cleanedStr);
  if (!isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  return undefined;
}

export function normalizeCategory(cat: string): string {
  const trimmed = cat.trim();
  const matched = ALLOWED_CATEGORIES.find(
    (allowed) => allowed.toLowerCase() === trimmed.toLowerCase(),
  );
  if (matched) return matched;

  const lower = trimmed.toLowerCase();
  if (lower.includes("fellow") && !lower.includes("honorary")) return "Fellow";
  if (lower.includes("honorary")) return "Honorary Fellow";
  if (lower.includes("full")) return "Full Member";
  if (lower.includes("associate")) return "Associate Member";
  if (lower.includes("student")) return "Student Member";
  if (lower.includes("institution")) return "Institutional Member";

  return trimmed;
}

export function normalizeRow(row: Record<string, any>): Record<string, any> {
  const normalized: Record<string, any> = {};

  let title = "";
  let surname = "";
  let firstName = "";
  let middleName = "";
  let explicitFullName = "";

  for (const [key, val] of Object.entries(row)) {
    if (val === undefined || val === null || val === "") continue;
    const strVal = String(val).trim();
    if (!strVal) continue;

    const rawKey = key.toLowerCase().trim();
    const normKey = rawKey.replace(/[\s_\-\/\.]/g, "");

    const isSnColumn = /^(s\/?n|sn|itemno|serialno|num|#)$/i.test(rawKey);
    if (isSnColumn) continue;

    if (/^(title|salutation|prefix)$/i.test(rawKey)) {
      title = strVal;
      continue;
    }
    if (/^(surname|lastname|familyname)$/i.test(normKey)) {
      surname = cleanNameString(strVal);
      continue;
    }
    if (/^(firstname|givenname)$/i.test(normKey)) {
      firstName = cleanNameString(strVal);
      continue;
    }
    if (/^(othernames|othername|middlename|secondname)$/i.test(normKey)) {
      middleName = cleanNameString(strVal);
      continue;
    }

    const isNameCol =
      normKey.includes("fullname") ||
      normKey === "name" ||
      normKey === "names" ||
      normKey.includes("nameofinductee") ||
      normKey.includes("inducteename") ||
      normKey.includes("candidatename") ||
      normKey.includes("participantname") ||
      normKey.includes("membername") ||
      normKey.includes("recipient") ||
      normKey === "inductee" ||
      normKey === "member" ||
      normKey === "candidate" ||
      normKey === "participant" ||
      (normKey.includes("name") &&
        !normKey.includes("category") &&
        !normKey.includes("number") &&
        !normKey.includes("file") &&
        !normKey.includes("photo"));

    const isExcludedNumber =
      /(phone|serial|reg|cert|member|id|acc|bvn)no/i.test(normKey) || normKey.endsWith("number");

    if (isNameCol && !isExcludedNumber) {
      explicitFullName = cleanNameString(strVal);
      continue;
    }

    if (normKey.includes("categoryserial") || normKey.includes("catserial")) {
      continue;
    }
    if (
      normKey.includes("category") ||
      normKey.includes("class") ||
      normKey.includes("cadre") ||
      normKey.includes("grade") ||
      normKey.includes("tier") ||
      normKey.includes("type") ||
      normKey === "membershipcategory" ||
      normKey === "membershipclass"
    ) {
      normalized.membershipCategory = strVal;
      continue;
    }

    if (
      normKey.includes("newmembershipnumber") ||
      normKey.includes("newmemberno") ||
      normKey.includes("newno") ||
      normKey.includes("membershipnumber2026") ||
      normKey.includes("newcertno")
    ) {
      normalized.membershipNumber = strVal;
      continue;
    }

    if (
      normKey.includes("memberno") ||
      normKey.includes("membershipno") ||
      normKey.includes("regno") ||
      normKey.includes("certno") ||
      normKey.includes("certificateno") ||
      normKey === "id" ||
      normKey === "spspno" ||
      (normKey.includes("number") && !normKey.includes("phone"))
    ) {
      if (!normalized.membershipNumber) {
        normalized.membershipNumber = strVal;
      }
      continue;
    }

    if (normKey.includes("email") || normKey.includes("mail") || strVal.includes("@")) {
      normalized.email = strVal;
      continue;
    }

    if (
      normKey.includes("photo") ||
      normKey.includes("passport") ||
      normKey.includes("picture") ||
      normKey.includes("image") ||
      normKey.includes("headshot") ||
      normKey.includes("drivelink") ||
      normKey.includes("driveurl") ||
      normKey.includes("googledrive") ||
      ((normKey.includes("drive") ||
        normKey.includes("link") ||
        normKey.includes("url") ||
        normKey.includes("upload")) &&
        (strVal.includes("drive.google.com") ||
          strVal.includes("googleusercontent") ||
          strVal.startsWith("http")))
    ) {
      normalized.photoUrl = normalizeImageUrl(strVal);
      continue;
    }

    const isDateCol =
      normKey.includes("date") ||
      normKey.includes("induction") ||
      normKey.includes("admission") ||
      normKey.includes("admit") ||
      normKey.includes("issue") ||
      normKey.includes("issuance") ||
      normKey.includes("certdate") ||
      normKey.includes("effectivedate") ||
      normKey.includes("regdate") ||
      normKey === "year" ||
      normKey.includes("inductionyear") ||
      normKey.includes("admissionyear") ||
      normKey === "inducted" ||
      normKey === "admitted";

    if (isDateCol) {
      const parsedDate = parseDateValue(val) || parseDateValue(strVal);
      const valueToStore = parsedDate || strVal;
      if (
        normKey.includes("admission") ||
        normKey.includes("admit") ||
        normKey.includes("admissionyear")
      ) {
        normalized.admissionDate = valueToStore;
        if (!normalized.issueDate) normalized.issueDate = valueToStore;
      } else if (normKey.includes("issue") || normKey.includes("issuance")) {
        normalized.issueDate = valueToStore;
        if (!normalized.admissionDate) normalized.admissionDate = valueToStore;
      } else if (normKey.includes("expiry") || normKey.includes("expire")) {
        normalized.expiryDate = valueToStore;
      } else {
        normalized.issueDate = valueToStore;
        if (!normalized.admissionDate) normalized.admissionDate = valueToStore;
      }
      continue;
    }
  }

  if (explicitFullName) {
    normalized.fullName = explicitFullName;
  } else if (surname || firstName || middleName) {
    normalized.fullName = [title, surname, firstName, middleName].filter(Boolean).join(" ").trim();
  }

  if (!normalized.fullName) {
    for (const [key, val] of Object.entries(row)) {
      if (!val) continue;
      const strVal = cleanNameString(String(val));
      const rawKey = key.toLowerCase();

      if (/^(s\/?n|sn|no|#|id|email|date|category|cadre|phone|status|state)/i.test(rawKey)) continue;
      if (typeof val === "number" || /^\d+$/.test(strVal)) continue;
      if (strVal.includes("@")) continue;
      if (ALLOWED_CATEGORIES.some((c) => c.toLowerCase() === strVal.toLowerCase())) continue;
      if (/^\d{4}-\d{2}-\d{2}/.test(strVal)) continue;
      if (/^https?:\/\//i.test(strVal)) continue;

      if (/^[a-zA-Z\s\.\-'\(\)]{3,70}$/.test(strVal) && strVal.includes(" ")) {
        normalized.fullName = strVal;
        break;
      }
    }
  }

  if (!normalized.issueDate && !normalized.admissionDate) {
    for (const [key, val] of Object.entries(row)) {
      if (!val) continue;
      const rawKey = key.toLowerCase();
      if (
        /^(s\/?n|sn|no|#|id|email|category|cadre|phone|status|state|name|fullname|photo|url|image)/i.test(
          rawKey,
        )
      ) {
        continue;
      }
      const parsed = parseDateValue(val);
      if (parsed) {
        normalized.issueDate = parsed;
        normalized.admissionDate = parsed;
        break;
      }
    }
  }

  return normalized;
}

export function validateRecord(row: Record<string, any>, fallbackBulkDate?: string): ParsedRecord {
  const errors: string[] = [];

  const fullName = cleanNameString(String(row.fullName || ""));
  if (!fullName) {
    errors.push("Full Name is required");
  }

  let email = row.email ? String(row.email).trim() : undefined;
  if (email && (email.toLowerCase() === "n/a" || email.toLowerCase() === "nil" || email === "-")) {
    email = undefined;
  }
  if (email && !email.includes("@")) {
    errors.push(`Invalid Email format: "${row.email}"`);
  }

  let membershipCategory = String(row.membershipCategory || "").trim();
  if (!membershipCategory) {
    errors.push("Membership Category is required");
  } else {
    membershipCategory = normalizeCategory(membershipCategory);
    if (!ALLOWED_CATEGORIES.includes(membershipCategory)) {
      errors.push(`Invalid Category. Allowed: ${ALLOWED_CATEGORIES.join(", ")}`);
    }
  }

  const membershipNumber = row.membershipNumber ? String(row.membershipNumber).trim() : undefined;

  const parsedAdmission = parseDateValue(row.admissionDate);
  const parsedIssue = parseDateValue(row.issueDate);
  const fileDate = parsedIssue || parsedAdmission;

  const issueDate = parsedIssue || fileDate || fallbackBulkDate;
  const admissionDate = parsedAdmission || fileDate || issueDate;
  const expiryDate = parseDateValue(row.expiryDate);
  const photoUrl = row.photoUrl ? String(row.photoUrl).trim() : undefined;

  if (admissionDate && isNaN(new Date(admissionDate).getTime())) {
    errors.push(`Invalid Admission Date: "${row.admissionDate}"`);
  }
  if (issueDate && isNaN(new Date(issueDate).getTime())) {
    errors.push(`Invalid Issue Date: "${row.issueDate}"`);
  }

  return {
    _id: row._id || Math.random().toString(36).substring(2, 10),
    fullName,
    email: email || undefined,
    membershipCategory,
    membershipNumber: membershipNumber || undefined,
    admissionDate,
    issueDate,
    expiryDate,
    photoUrl: photoUrl || undefined,
    errors,
    isValid: errors.length === 0,
  };
}

export function applyDuplicateFlags(recs: ParsedRecord[]): ParsedRecord[] {
  const counts = new Map<string, number>();

  for (const r of recs) {
    const cleanName = cleanNameString(r.fullName).trim().toLowerCase();
    const cat = r.membershipCategory ? r.membershipCategory.trim().toLowerCase() : "";
    if (cleanName) {
      const key = `${cleanName}::${cat}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }

  return recs.map((r) => {
    const cleanName = cleanNameString(r.fullName).trim().toLowerCase();
    const cat = r.membershipCategory ? r.membershipCategory.trim().toLowerCase() : "";
    const key = `${cleanName}::${cat}`;
    const isDup = Boolean(cleanName && (counts.get(key) || 0) > 1);
    const errors = r.errors.filter((e) => !e.startsWith("Duplicate in file:"));
    if (isDup) {
      errors.push(
        `Duplicate in file: "${cleanNameString(r.fullName)}" appears multiple times under "${r.membershipCategory}"`,
      );
    }
    return {
      ...r,
      isDuplicateInFile: isDup,
      errors,
      isValid: errors.length === 0,
    };
  });
}
