import { useState, useRef, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { useBulkCreateCertificates, getListCertificatesQueryKey, getGetCertificateStatsQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { 
  ArrowLeft, 
  Upload, 
  FileText, 
  AlertCircle, 
  CheckCircle2, 
  RefreshCw, 
  HelpCircle, 
  Download, 
  Eye, 
  Send, 
  MessageCircle,
  Edit, 
  Sparkles, 
  Calendar, 
  Building2, 
  Hash, 
  CheckCheck,
  ExternalLink,
  X,
  FileCheck,
  Trash2,
  AlertTriangle
} from "lucide-react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import mammoth from "mammoth";
import JSZip from "jszip";
import { authFetch } from "@/lib/authFetch";
import { PassportPhoto } from "@/components/PassportPhoto";
import { normalizeImageUrl } from "@/lib/imageUtils";

const ALLOWED_CATEGORIES = [
  "Student Member",
  "Associate Member",
  "Full Member",
  "Fellow",
  "Honorary Fellow",
  "Institutional Member",
];

const CATEGORY_CODES: Record<string, string> = {
  "Fellow": "F",
  "Full Member": "FM",
  "Associate Member": "AM",
  "Student Member": "SM",
  "Honorary Fellow": "HF",
  "Institutional Member": "IM",
};

interface ParsedRecord {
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

interface GeneratedCertResult {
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

export default function BulkGenerate() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const bulkCreate = useBulkCreateCertificates();
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  
  const [file, setFile] = useState<File | null>(null);
  const [records, setRecords] = useState<ParsedRecord[]>([]);
  const [parsing, setParsing] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [isProcessing, setIsProcessing] = useState(false);
  
  // Issuance Mode & Category Filter State
  const [issuanceMode, setIssuanceMode] = useState<"recertification" | "induction">("recertification");
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>("all");

  // Bulk Quick-Fill State
  const [bulkCategory, setBulkCategory] = useState<string>("Full Member");
  const [bulkDate, setBulkDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [bulkPrefix, setBulkPrefix] = useState<string>("SPSP/FM/2026/");
  
  // Progress & Results
  const [progressInfo, setProgressInfo] = useState<{
    processed: number;
    total: number;
    currentBatch: number;
    totalBatches: number;
    succeeded: number;
    failed: number;
  } | null>(null);

  const [generatedCerts, setGeneratedCerts] = useState<GeneratedCertResult[]>([]);
  const [results, setResults] = useState<{
    succeeded: number;
    failed: number;
    total: number;
    errors: any[];
  } | null>(null);

  // Preview & Edit Modals
  const [previewCert, setPreviewCert] = useState<GeneratedCertResult | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editFormData, setEditFormData] = useState<ParsedRecord | null>(null);
  const [isSendingEmail, setIsSendingEmail] = useState<{ [id: string]: boolean }>({});
  const [isSendingAll, setIsSendingAll] = useState(false);

  // Pre-generation Database Duplicate Check State
  const [dbDuplicateCheck, setDbDuplicateCheck] = useState<{
    open: boolean;
    checking: boolean;
    duplicates: Array<{
      index: number;
      fullName: string;
      membershipCategory: string;
      existingCertificates: Array<{
        id: string;
        fullName: string;
        membershipNumber: string;
        category: string;
        status: string;
        verificationCode: string;
      }>;
    }>;
    cleanCount: number;
  }>({
    open: false,
    checking: false,
    duplicates: [],
    cleanCount: 0,
  });

  // Scroll to results when bulk generation finishes
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (results && resultsRef.current) {
      timer = setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [results]);

  // Scroll to preview table when a file is parsed successfully
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (records.length > 0 && previewRef.current) {
      timer = setTimeout(() => {
        previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [records.length]);

  // Clean raw strings (remove bullet points, numbers e.g. "1. Dr. John", "2) Prof.")
  const cleanNameString = (name: string): string => {
    return String(name || "")
      .replace(/^[\s\d]+[\.\)\-]\s*/, "") // Remove "1. ", "02) ", etc.
      .replace(/^[\*\-•]\s*/, "")        // Remove "* ", "- ", "• "
      .trim();
  };

  // Helper to locate the true table header row in a 2D grid (skipping title banners & cover text)
  const findHeaderRowIndex = (grid: any[][]): number => {
    const headerKeywords = [
      "name", "fullname", "names", "surname", "firstname", 
      "inductee", "candidate", "participant", "member", "category", "cadre", 
      "s/n", "sn", "serial", "email", "date", "induction", "admission", "year"
    ];

    for (let r = 0; r < Math.min(grid.length, 20); r++) {
      const row = grid[r];
      if (!row || !Array.isArray(row)) continue;
      
      const nonEmptyCells = row.filter((c: any) => c !== undefined && c !== null && String(c).trim().length > 0);
      // Table header rows typically have at least 2 non-empty columns (avoid title banners spanning single cells)
      if (nonEmptyCells.length < 2) continue;

      let matchCount = 0;
      let hasNameOrSn = false;

      for (const cell of nonEmptyCells) {
        if (typeof cell === "string") {
          const clean = cell.toLowerCase().trim().replace(/[\s_\-\/\.]/g, "");
          if (headerKeywords.some((kw) => clean.includes(kw.replace(/[\s_\-\/\.]/g, "")))) {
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
    return 0; // Default to first row
  };

  // Normalize header names to expected property keys and handle split name columns
  const normalizeRow = (row: Record<string, any>): Record<string, any> => {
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

      // Check if this is an S/N or sequential number column
      const isSnColumn = /^(s\/?n|sn|itemno|serialno|num|#)$/i.test(rawKey);
      if (isSnColumn) continue;

      // 1. Separate Name Parts (Title, Surname, First Name, Middle/Other Names)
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

      // 2. Full Name / Name of Inductee / Candidate / Participant / Member
      const isNameCol = (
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
        (normKey.includes("name") && !normKey.includes("category") && !normKey.includes("number") && !normKey.includes("file") && !normKey.includes("photo"))
      );

      // Avoid matching number/phone/cert columns as names
      const isExcludedNumber = /(phone|serial|reg|cert|member|id|acc|bvn)no/i.test(normKey) || normKey.endsWith("number");

      if (isNameCol && !isExcludedNumber) {
        explicitFullName = cleanNameString(strVal);
        continue;
      }

      // 3. Membership Category (ignore category serial columns)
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

      // 4. Membership Number
      // Priority 4a: Explicit New Membership Number (e.g. "New Membership Number (2026)")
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

      // Priority 4b: General / Previous Membership Number (only if not already set by new number)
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

      // 5. Email
      if (normKey.includes("email") || normKey.includes("mail") || strVal.includes("@")) {
        normalized.email = strVal;
        continue;
      }

      // 6. Photo / Passport URL
      if (
        normKey.includes("photo") ||
        normKey.includes("passport") ||
        normKey.includes("picture") ||
        normKey.includes("image") ||
        normKey.includes("headshot") ||
        normKey.includes("drivelink") ||
        normKey.includes("driveurl") ||
        normKey.includes("googledrive") ||
        ((normKey.includes("drive") || normKey.includes("link") || normKey.includes("url") || normKey.includes("upload")) && (strVal.includes("drive.google.com") || strVal.includes("googleusercontent") || strVal.startsWith("http")))
      ) {
        normalized.photoUrl = normalizeImageUrl(strVal);
        continue;
      }

      // 7. Dates (Induction Date, Admission Date, Issue Date, Year, Date of Induction, Date of Admission, etc.)
      const isDateCol = (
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
        normKey === "admitted"
      );

      if (isDateCol) {
        // Try parsing directly from raw val or strVal
        const parsedDate = parseDateValue(val) || parseDateValue(strVal);
        if (parsedDate) {
          if (normKey.includes("admission") || normKey.includes("admit") || normKey.includes("admissionyear")) {
            normalized.admissionDate = parsedDate;
            if (!normalized.issueDate) normalized.issueDate = parsedDate;
          } else if (normKey.includes("issue") || normKey.includes("issuance")) {
            normalized.issueDate = parsedDate;
            if (!normalized.admissionDate) normalized.admissionDate = parsedDate;
          } else if (normKey.includes("expiry") || normKey.includes("expire")) {
            normalized.expiryDate = parsedDate;
          } else {
            // General Date / Induction Date / Year / Effective Date
            normalized.issueDate = parsedDate;
            if (!normalized.admissionDate) normalized.admissionDate = parsedDate;
          }
        } else {
          // If not formatted yet, preserve string value for validateRecord
          if (normKey.includes("admission") || normKey.includes("admit")) {
            normalized.admissionDate = strVal;
            if (!normalized.issueDate) normalized.issueDate = strVal;
          } else if (normKey.includes("expiry")) {
            normalized.expiryDate = strVal;
          } else {
            normalized.issueDate = strVal;
            if (!normalized.admissionDate) normalized.admissionDate = strVal;
          }
        }
        continue;
      }
    }

    // Assemble full name from separate parts or explicit full name
    if (explicitFullName) {
      normalized.fullName = explicitFullName;
    } else if (surname || firstName || middleName) {
      const parts = [title, surname, firstName, middleName].filter(Boolean);
      normalized.fullName = parts.join(" ").trim();
    }

    // Heuristic Fallback: If fullName is still empty, scan row values for a name-like string
    if (!normalized.fullName) {
      for (const [key, val] of Object.entries(row)) {
        if (!val) continue;
        const strVal = cleanNameString(String(val));
        const rawKey = key.toLowerCase();

        // Skip known non-name columns
        if (/^(s\/?n|sn|no|#|id|email|date|category|cadre|phone|status|state)/i.test(rawKey)) continue;
        if (typeof val === "number" || /^\d+$/.test(strVal)) continue; // purely numeric
        if (strVal.includes("@")) continue; // email
        if (ALLOWED_CATEGORIES.some((c) => c.toLowerCase() === strVal.toLowerCase())) continue; // category
        if (/^\d{4}-\d{2}-\d{2}/.test(strVal)) continue; // date
        if (/^https?:\/\//i.test(strVal)) continue; // url

        // If string contains letters and spaces (2-4 words) and is between 3 and 70 characters
        if (/^[a-zA-Z\s\.\-'\(\)]{3,70}$/.test(strVal) && strVal.includes(" ")) {
          normalized.fullName = strVal;
          break;
        }
      }
    }

    // Heuristic Fallback for Dates: If no date column matched yet, scan row values for date-like string or Excel serial
    if (!normalized.issueDate && !normalized.admissionDate) {
      for (const [key, val] of Object.entries(row)) {
        if (!val) continue;
        const rawKey = key.toLowerCase();
        if (/^(s\/?n|sn|no|#|id|email|category|cadre|phone|status|state|name|fullname|photo|url|image)/i.test(rawKey)) continue;
        const parsed = parseDateValue(val);
        if (parsed) {
          normalized.issueDate = parsed;
          normalized.admissionDate = parsed;
          break;
        }
      }
    }

    return normalized;
  };

  const parseDateValue = (val: any): string | undefined => {
    if (val === undefined || val === null) return undefined;

    // 1. If it's already a JS Date instance (e.g. from SheetJS cellDates: true)
    if (val instanceof Date) {
      if (isNaN(val.getTime())) return undefined;
      const y = val.getFullYear();
      const m = String(val.getMonth() + 1).padStart(2, "0");
      const d = String(val.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }

    const str = String(val).trim();
    if (!str || str.toLowerCase() === "n/a" || str.toLowerCase() === "nil" || str === "-" || str.toLowerCase() === "none" || str.toLowerCase() === "null") {
      return undefined;
    }

    // 2. Numeric Excel date serial (e.g. 44123 or "44123")
    const num = typeof val === "number" ? val : Number(str);
    if (!isNaN(num) && num > 10000 && num < 85000) {
      try {
        const dateObj = XLSX.SSF.parse_date_code(num);
        if (dateObj && dateObj.y && dateObj.m && dateObj.d) {
          const y = dateObj.y;
          const m = String(dateObj.m).padStart(2, "0");
          const d = String(dateObj.d).padStart(2, "0");
          return `${y}-${m}-${d}`;
        }
      } catch (e) {
        // Fallthrough
      }
    }

    // 3. 4-digit Year only (e.g. 2018 or "2018")
    if (/^\d{4}$/.test(str)) {
      const year = parseInt(str, 10);
      if (year >= 1970 && year <= 2099) {
        return `${year}-01-01`;
      }
    }

    // 4. ISO Date (YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss...)
    if (/^\d{4}-\d{2}-\d{2}/.test(str)) {
      return str.split("T")[0];
    }

    // 5. YYYY/MM/DD or YYYY.MM.DD
    const ymdMatch = str.match(/^(\d{4})[\/\.](\d{1,2})[\/\.](\d{1,2})$/);
    if (ymdMatch) {
      const y = ymdMatch[1];
      const m = ymdMatch[2].padStart(2, "0");
      const d = ymdMatch[3].padStart(2, "0");
      return `${y}-${m}-${d}`;
    }

    // 6. DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, D/M/YYYY
    const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
    if (dmyMatch) {
      const d = dmyMatch[1].padStart(2, "0");
      const m = dmyMatch[2].padStart(2, "0");
      const y = dmyMatch[3];
      return `${y}-${m}-${d}`;
    }

    // 7. Month name formats (e.g. "12th May 2018", "12 May, 2018", "May 12, 2018", "12-May-2018", "May 2018")
    const cleanedStr = str.replace(/(\d+)(st|nd|rd|th)/i, "$1").replace(/,/g, " ");
    const parsed = new Date(cleanedStr);
    if (!isNaN(parsed.getTime())) {
      const y = parsed.getFullYear();
      const m = String(parsed.getMonth() + 1).padStart(2, "0");
      const d = String(parsed.getDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }

    return undefined;
  };

  const normalizeCategory = (cat: string): string => {
    const trimmed = cat.trim();
    const matched = ALLOWED_CATEGORIES.find(
      (allowed) => allowed.toLowerCase() === trimmed.toLowerCase()
    );
    if (matched) return matched;
    
    // Fuzzy matching
    const lower = trimmed.toLowerCase();
    if (lower.includes("fellow") && !lower.includes("honorary")) return "Fellow";
    if (lower.includes("honorary")) return "Honorary Fellow";
    if (lower.includes("full")) return "Full Member";
    if (lower.includes("associate")) return "Associate Member";
    if (lower.includes("student")) return "Student Member";
    if (lower.includes("institution")) return "Institutional Member";

    return trimmed;
  };

  const validateRecord = (row: Record<string, any>): ParsedRecord => {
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
    
    // Retain member-specific date from file (from admissionDate, issueDate, induction date, year, etc.)
    const parsedAdmission = parseDateValue(row.admissionDate);
    const parsedIssue = parseDateValue(row.issueDate);
    const fileDate = parsedIssue || parsedAdmission;

    // Maintain member's date from the file; only default if no date was present in the file for this member
    const issueDate = parsedIssue || fileDate || bulkDate;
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
  };

  // Parse DOCX file using mammoth & JSZip for tables/paragraphs with smart header detection
  const parseDocxFile = async (docxFile: File): Promise<any[]> => {
    const arrayBuffer = await docxFile.arrayBuffer();
    const rows: any[] = [];

    try {
      // 1. Try extracting tables using JSZip XML parser with header detection
      const zip = await JSZip.loadAsync(arrayBuffer);
      const documentXml = await zip.file("word/document.xml")?.async("string");
      
      if (documentXml) {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(documentXml, "application/xml");
        
        const tables = xmlDoc.getElementsByTagName("w:tbl");
        if (tables.length > 0) {
          for (let t = 0; t < tables.length; t++) {
            const tbl = tables[t];
            const trs = tbl.getElementsByTagName("w:tr");
            const tableGrid: string[][] = [];
            
            for (let r = 0; r < trs.length; r++) {
              const tr = trs[r];
              const tcs = tr.getElementsByTagName("w:tc");
              const cellTexts: string[] = [];
              
              for (let c = 0; c < tcs.length; c++) {
                const tc = tcs[c];
                const ps = tc.getElementsByTagName("w:p");
                let tcText = "";
                for (let p = 0; p < ps.length; p++) {
                  const ts = ps[p].getElementsByTagName("w:t");
                  for (let i = 0; i < ts.length; i++) {
                    tcText += ts[i].textContent || "";
                  }
                }
                cellTexts.push(tcText.trim());
              }
              
              if (cellTexts.some((txt) => txt.length > 0)) {
                tableGrid.push(cellTexts);
              }
            }

            if (tableGrid.length > 0) {
              const headerIndex = findHeaderRowIndex(tableGrid);
              const headerRow = tableGrid[headerIndex] || [];
              const headers = headerRow.map((h, idx) => (h ? String(h).trim() : `col_${idx}`));
              const dataRows = tableGrid.slice(headerIndex + 1);

              for (const rowCells of dataRows) {
                if (!rowCells.some((c) => c.length > 0)) continue;
                const rowObj: Record<string, any> = {};
                headers.forEach((hdr, idx) => {
                  rowObj[hdr] = rowCells[idx] || "";
                });
                rows.push(rowObj);
              }
            }
          }
        }
      }

      // 2. If no tables found in XML, parse plain paragraphs using mammoth
      if (rows.length === 0) {
        const result = await mammoth.extractRawText({ arrayBuffer });
        const text = result.value;
        const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
        
        for (const line of lines) {
          if (/^(list of|society for|spsp|inductees|members|table|s\/n|no\.)/i.test(line)) {
            continue;
          }
          
          if (line.includes(",") || line.includes("\t")) {
            const parts = line.split(/[,\t]+/).map((p) => p.trim());
            const rowObj: Record<string, any> = { fullName: cleanNameString(parts[0]) };
            if (parts[1]) {
              if (parts[1].includes("@")) rowObj.email = parts[1];
              else rowObj.membershipCategory = parts[1];
            }
            if (parts[2]) {
              if (parts[2].includes("@")) rowObj.email = parts[2];
              else if (parts[2].includes("SPSP")) rowObj.membershipNumber = parts[2];
              else rowObj.issueDate = parts[2];
            }
            rows.push(rowObj);
          } else {
            rows.push({
              fullName: cleanNameString(line),
              membershipCategory: bulkCategory,
              issueDate: bulkDate,
            });
          }
        }
      }
    } catch (e: any) {
      // Fallback to mammoth plain text extraction
      const result = await mammoth.extractRawText({ arrayBuffer });
      const lines = result.value.split("\n").map((l) => l.trim()).filter((l) => l.length > 1);
      for (const line of lines) {
        if (!/^(list|society|spsp|inductee|members)/i.test(line)) {
          rows.push({
            fullName: cleanNameString(line),
            membershipCategory: bulkCategory,
            issueDate: bulkDate,
          });
        }
      }
    }

    return rows;
  };

  const handleFile = async (selectedFile: File) => {
    setFile(selectedFile);
    setParsing(true);
    setResults(null);
    setGeneratedCerts([]);

    const fileName = selectedFile.name.toLowerCase();
    const isExcel = /\.(xlsx|xls|xlsm|xlsb)$/i.test(fileName);
    const isDocx = /\.docx$/i.test(fileName);
    
    try {
      let rawData: any[] = [];
      
      if (isDocx) {
        rawData = await parseDocxFile(selectedFile);
      } else if (isExcel) {
        rawData = await new Promise<any[]>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (e) => {
            try {
              const data = e.target?.result;
              const workbook = XLSX.read(data, { type: "array", cellDates: true });
              
              // Multi-sheet detection: Pick the sheet that contains the most rows
              let targetSheet = workbook.Sheets[workbook.SheetNames[0]];
              let maxRowCount = 0;
              for (const sheetName of workbook.SheetNames) {
                const s = workbook.Sheets[sheetName];
                const r = XLSX.utils.sheet_to_json<any[]>(s, { header: 1, blankrows: false, defval: "" });
                if (r.length > maxRowCount) {
                  maxRowCount = r.length;
                  targetSheet = s;
                }
              }

              const rawGrid = XLSX.utils.sheet_to_json<any[]>(targetSheet, { header: 1, blankrows: false, defval: "" });
              if (!rawGrid || rawGrid.length === 0) {
                resolve([]);
                return;
              }

              const headerIndex = findHeaderRowIndex(rawGrid);
              const headerRow = rawGrid[headerIndex] || [];
              const headers = headerRow.map((h: any, idx: number) => {
                const str = String(h ?? "").trim();
                return str.length > 0 ? str : `col_${idx}`;
              });

              const dataRows = rawGrid.slice(headerIndex + 1);
              const recordsList: any[] = [];

              for (const rowCells of dataRows) {
                if (!Array.isArray(rowCells) || !rowCells.some((c) => c !== undefined && c !== null && String(c).trim().length > 0)) {
                  continue; // Skip blank rows
                }
                const rowObj: Record<string, any> = {};
                headers.forEach((hdr, idx) => {
                  rowObj[hdr] = rowCells[idx];
                });
                recordsList.push(rowObj);
              }

              resolve(recordsList);
            } catch (err) {
              reject(err);
            }
          };
          reader.onerror = (err) => reject(err);
          reader.readAsArrayBuffer(selectedFile);
        });
      } else {
        // CSV parsing using PapaParse in 2D array mode to handle title banners cleanly
        rawData = await new Promise<any[]>((resolve, reject) => {
          Papa.parse(selectedFile, {
            header: false,
            skipEmptyLines: true,
            complete: (results) => {
              const rawGrid = (results.data || []) as any[][];
              if (!rawGrid.length) {
                resolve([]);
                return;
              }
              const headerIndex = findHeaderRowIndex(rawGrid);
              const headerRow = rawGrid[headerIndex] || [];
              const headers = headerRow.map((h: any, idx: number) => {
                const str = String(h ?? "").trim();
                return str.length > 0 ? str : `col_${idx}`;
              });
              const dataRows = rawGrid.slice(headerIndex + 1);
              const recordsList: any[] = [];

              for (const rowCells of dataRows) {
                if (!Array.isArray(rowCells) || !rowCells.some((c) => c !== undefined && c !== null && String(c).trim().length > 0)) {
                  continue;
                }
                const rowObj: Record<string, any> = {};
                headers.forEach((hdr, idx) => {
                  rowObj[hdr] = rowCells[idx];
                });
                recordsList.push(rowObj);
              }
              resolve(recordsList);
            },
            error: (err) => reject(err),
          });
        });
      }

      const parsed = rawData
        .map((row) => validateRecord(normalizeRow(row)))
        .filter((record) => {
          // Filter out rows that are entirely empty or summary totals
          if (!record.fullName && !record.membershipNumber && !record.email) return false;
          if (record.fullName && /^(total|summary|grand total|subtotal|count)\b/i.test(record.fullName)) return false;
          return true;
        });

      const flagged = applyDuplicateFlags(parsed);
      setRecords(flagged);
      setCurrentPage(1);
      
      const readyCount = flagged.filter((r) => r.isValid && !r.isDuplicateInFile).length;
      const dupCount = flagged.filter((r) => r.isDuplicateInFile).length;
      const fileDatesCount = flagged.filter((r) => !!r.issueDate && r.issueDate !== bulkDate).length;
      toast({
        title: "File parsed successfully",
        description: `Extracted ${flagged.length} inductee records (${readyCount} ready${dupCount > 0 ? `, ${dupCount} duplicates flagged` : ""}${fileDatesCount > 0 ? `, ${fileDatesCount} member dates preserved from file` : ""}).`,
      });
    } catch (err: any) {
      toast({
        title: "Failed to parse file",
        description: err.message || "Unknown file parsing error",
        variant: "destructive",
      });
      setFile(null);
    } finally {
      setParsing(false);
    }
  };

  // Duplicate detection across full name and category
  const applyDuplicateFlags = (recs: ParsedRecord[]): ParsedRecord[] => {
    const counts = new Map<string, number>();

    // First pass: count occurrences of normalized name + category
    for (const r of recs) {
      const cleanName = cleanNameString(r.fullName).trim().toLowerCase();
      const cat = r.membershipCategory ? r.membershipCategory.trim().toLowerCase() : "";
      if (cleanName) {
        const key = `${cleanName}::${cat}`;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }

    // Second pass: assign duplicate flags and error messages
    return recs.map((r) => {
      const cleanName = cleanNameString(r.fullName).trim().toLowerCase();
      const cat = r.membershipCategory ? r.membershipCategory.trim().toLowerCase() : "";
      const key = `${cleanName}::${cat}`;
      const isDup = Boolean(cleanName && (counts.get(key) || 0) > 1);
      const errors = r.errors.filter((e) => !e.startsWith("Duplicate in file:"));
      if (isDup) {
        errors.push(`Duplicate in file: "${cleanNameString(r.fullName)}" appears multiple times under "${r.membershipCategory}"`);
      }
      return {
        ...r,
        isDuplicateInFile: isDup,
        errors,
        isValid: errors.length === 0,
      };
    });
  };

  // Remove duplicate entries from table with one click (keeps first occurrence)
  const handleRemoveDuplicates = () => {
    const seen = new Set<string>();
    const deduplicated: ParsedRecord[] = [];
    let removedCount = 0;

    for (const r of records) {
      const cleanName = cleanNameString(r.fullName).trim().toLowerCase();
      const cat = r.membershipCategory ? r.membershipCategory.trim().toLowerCase() : "";
      const key = `${cleanName}::${cat}`;

      if (cleanName && seen.has(key)) {
        removedCount++;
        continue;
      }
      if (cleanName) {
        seen.add(key);
      }
      deduplicated.push(r);
    }

    const updated = applyDuplicateFlags(deduplicated);
    setRecords(updated);
    setCurrentPage(1);
    toast({
      title: "Duplicates removed",
      description: `Removed ${removedCount} duplicate record(s). Retained first occurrence for each inductee.`,
    });
  };

  // Bulk Quick-Fill actions
  const fillMissingDates = () => {
    const targetDate = bulkDate || new Date().toISOString().split("T")[0];
    let filledCount = 0;
    setRecords(prev => applyDuplicateFlags(prev.map(r => {
      if (!r.issueDate && !r.admissionDate) {
        filledCount++;
        return validateRecord({
          ...r,
          issueDate: targetDate,
          admissionDate: targetDate,
        });
      }
      return r;
    })));
    toast({
      title: "Missing dates populated",
      description: `Populated date ${targetDate} for ${filledCount} record(s) without dates. Existing file dates preserved.`,
    });
  };

  const applyDateToAll = () => {
    const targetDate = bulkDate || new Date().toISOString().split("T")[0];
    setRecords(prev => applyDuplicateFlags(prev.map(r => validateRecord({
      ...r,
      issueDate: targetDate,
      admissionDate: targetDate,
    }))));
    toast({
      title: `Applied date to all records`,
      description: `Set date to ${targetDate} across all ${records.length} inductee records.`,
    });
  };

  const handleUseTodayDate = () => {
    const today = new Date().toISOString().split("T")[0];
    setBulkDate(today);
    toast({
      title: "Date picker set to today",
      description: `Selected ${today}. Use "Fill Missing" to keep existing file dates intact.`,
    });
  };

  const applyCategoryToAll = () => {
    if (!bulkCategory) return;
    setRecords(prev => applyDuplicateFlags(prev.map(r => validateRecord({
      ...r,
      membershipCategory: bulkCategory,
    }))));
    toast({ title: `Applied category "${bulkCategory}" to all records.` });
  };

  const autoAllocateNumbers = async () => {
    if (records.length === 0) {
      toast({ title: "No records to allocate numbers to", variant: "destructive" });
      return;
    }

    toast({ title: "Querying database for existing sequential serial numbers..." });

    try {
      const categories = Array.from(new Set(records.map(r => r.membershipCategory || bulkCategory || "Full Member")));
      const year = new Date().getFullYear();

      // Fetch current max serial from server for each category
      const categoryMaxes: Record<string, number> = {};
      await Promise.all(
        categories.map(async (cat) => {
          try {
            const res = await authFetch(`/api/certificates/max-serial?category=${encodeURIComponent(cat)}&year=${year}`);
            if (res.ok) {
              const data = await res.json();
              categoryMaxes[cat] = typeof data.maxSerial === "number" ? data.maxSerial : 0;
            } else {
              categoryMaxes[cat] = 0;
            }
          } catch {
            categoryMaxes[cat] = 0;
          }
        })
      );

      const categoryCounters: Record<string, number> = { ...categoryMaxes };

      setRecords(prev => {
        const updated = prev.map((r) => {
          const cat = r.membershipCategory || bulkCategory || "Full Member";
          const code = CATEGORY_CODES[cat] || "FM";
          categoryCounters[cat] = (categoryCounters[cat] || 0) + 1;
          const serial = String(categoryCounters[cat]).padStart(4, "0");
          
          const allocatedNum = (selectedCategoryTab !== "all" && bulkPrefix)
            ? `${bulkPrefix}${serial}`
            : `SPSP/${code}/${year}/${serial}`;

          return validateRecord({
            ...r,
            membershipNumber: allocatedNum,
          });
        });
        return applyDuplicateFlags(updated);
      });

      const summary = categories.map(c => `${c}: starts at ${String((categoryMaxes[c] || 0) + 1).padStart(4, "0")}`).join(", ");
      toast({
        title: "Sequential numbers allocated from database",
        description: summary,
      });
    } catch (err: any) {
      toast({ title: "Error querying max serial numbers", description: err.message, variant: "destructive" });
    }
  };

  // Remove individual record from batch list prior to generation
  const handleRemoveRecord = (recordToRemove: ParsedRecord) => {
    setRecords(prev => {
      const updated = prev.filter((r) => r._id !== recordToRemove._id);
      return applyDuplicateFlags(updated);
    });
    toast({
      title: "Record removed",
      description: `Removed "${recordToRemove.fullName || "Inductee"}" from the batch generation list.`,
    });
  };

  // Inline table edit by unique record ID
  const updateRecordField = (recordId: string, field: keyof ParsedRecord, value: any) => {
    setRecords(prev => {
      const updated = prev.map((r) => {
        if (r._id === recordId) {
          const updatedRecord = { ...r, [field]: value };
          if (field === "issueDate" && value) {
            updatedRecord.admissionDate = value;
          } else if (field === "admissionDate" && value) {
            updatedRecord.issueDate = value;
          }
          return validateRecord(updatedRecord);
        }
        return r;
      });
      return applyDuplicateFlags(updated);
    });
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => {
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const triggerFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFile(e.target.files[0]);
    }
  };

  const executeGeneration = async (recordsToProcess: ParsedRecord[], mode: "recertification" | "induction") => {
    setIsProcessing(true);
    const BATCH_SIZE = 3;
    const totalBatches = Math.ceil(recordsToProcess.length / BATCH_SIZE);

    let accumulatedSucceeded = 0;
    let accumulatedFailed = 0;
    const accumulatedErrors: any[] = [];
    const createdList: GeneratedCertResult[] = [];

    setProgressInfo({
      processed: 0,
      total: recordsToProcess.length,
      currentBatch: 1,
      totalBatches,
      succeeded: 0,
      failed: 0,
    });

    for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
      const startIdx = batchIdx * BATCH_SIZE;
      const batchRecords = recordsToProcess.slice(startIdx, startIdx + BATCH_SIZE);

      setProgressInfo({
        processed: startIdx,
        total: recordsToProcess.length,
        currentBatch: batchIdx + 1,
        totalBatches,
        succeeded: accumulatedSucceeded,
        failed: accumulatedFailed,
      });

      try {
        const resData: any = await bulkCreate.mutateAsync({
          data: {
            mode,
            isRecertification: mode === "recertification",
            records: batchRecords.map((r) => ({
              fullName: r.fullName,
              email: r.email || undefined,
              membershipCategory: r.membershipCategory as any,
              membershipNumber: r.membershipNumber || undefined,
              admissionDate: r.admissionDate || r.issueDate || undefined,
              issueDate: r.issueDate || r.admissionDate || undefined,
              expiryDate: r.expiryDate || undefined,
              photoUrl: r.photoUrl || undefined,
            })),
          } as any,
        });

        accumulatedSucceeded += resData.succeeded;
        accumulatedFailed += resData.failed;

        if (resData.certificates && Array.isArray(resData.certificates)) {
          resData.certificates.forEach((c: any) => {
            createdList.push({
              id: c.id,
              fullName: c.fullName,
              membershipCategory: c.membershipCategory,
              membershipNumber: c.membershipNumber,
              email: c.email,
              issueDate: c.issueDate,
              admissionDate: c.admissionDate,
              verificationCode: c.verificationCode,
              verificationUrl: c.verificationUrl,
              pdfUrl: c.pdfUrl,
              photoUrl: c.photoUrl,
              emailSent: !!c.email,
            });
          });
        }

        if (resData.errors && resData.errors.length > 0) {
          const adjustedErrors = resData.errors.map((err: any) => ({
            ...err,
            index: startIdx + (err.index ?? 0),
          }));
          accumulatedErrors.push(...adjustedErrors);
        }
      } catch (err: any) {
        accumulatedFailed += batchRecords.length;
        accumulatedErrors.push({
          index: startIdx,
          error: err?.response?.data?.error || err?.message || "Batch generation error",
          record: batchRecords[0],
        });
      }

      setProgressInfo({
        processed: Math.min(startIdx + batchRecords.length, recordsToProcess.length),
        total: recordsToProcess.length,
        currentBatch: batchIdx + 1,
        totalBatches,
        succeeded: accumulatedSucceeded,
        failed: accumulatedFailed,
      });

      // Throttle delay to prevent hitting Vercel/server rate limits and CPU bottlenecks
      if (batchIdx < totalBatches - 1) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    setIsProcessing(false);
    setGeneratedCerts(createdList);
    setResults({
      succeeded: accumulatedSucceeded,
      failed: accumulatedFailed,
      total: recordsToProcess.length,
      errors: accumulatedErrors,
    });

    toast({
      title: "Bulk generation complete",
      description: `Successfully generated ${accumulatedSucceeded} certificates. You can now preview, edit, or approve and email them to members.`,
    });

    queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
  };

  const handleGenerate = async () => {
    const duplicatesInFile = records.filter((r) => r.isDuplicateInFile);
    if (duplicatesInFile.length > 0) {
      toast({
        title: "Duplicate names detected in file",
        description: `Found ${duplicatesInFile.length} duplicate record(s). Please click 'Remove Duplicates' or edit records before generating.`,
        variant: "destructive",
      });
      return;
    }

    const validRecords = records.filter((r) => r.isValid && !r.isDuplicateInFile);
    if (validRecords.length === 0) {
      toast({ title: "No valid records to process. Please correct missing fields.", variant: "destructive" });
      return;
    }

    // Pre-generation duplicate check against database
    if (issuanceMode !== "recertification") {
      setDbDuplicateCheck(prev => ({ ...prev, checking: true }));
      try {
        const checkRes = await authFetch("/api/certificates/check-duplicates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            records: validRecords.map(r => ({
              fullName: r.fullName,
              membershipCategory: r.membershipCategory,
            })),
          }),
        });

        if (checkRes.ok) {
          const checkData = await checkRes.json();
          if (checkData.duplicateCount > 0) {
            setDbDuplicateCheck({
              open: true,
              checking: false,
              duplicates: checkData.duplicates || [],
              cleanCount: checkData.cleanCount || 0,
            });
            return;
          }
        }
      } catch (err: any) {
        console.warn("Pre-check duplicates failed, proceeding with generation:", err);
      } finally {
        setDbDuplicateCheck(prev => ({ ...prev, checking: false }));
      }
    }

    await executeGeneration(validRecords, issuanceMode);
  };

  const handleSkipDbDuplicatesAndProceed = async () => {
    const dupNames = new Set(dbDuplicateCheck.duplicates.map(d => d.fullName.toLowerCase().trim()));
    const cleanRecords = records.filter(r => !dupNames.has(r.fullName.toLowerCase().trim()) && r.isValid && !r.isDuplicateInFile);
    
    setRecords(prev => applyDuplicateFlags(prev.filter(r => !dupNames.has(r.fullName.toLowerCase().trim()))));
    setDbDuplicateCheck(prev => ({ ...prev, open: false }));

    if (cleanRecords.length === 0) {
      toast({ title: "All records in the batch already exist in the database.", variant: "destructive" });
      return;
    }

    toast({ title: `Skipped ${dbDuplicateCheck.duplicates.length} duplicate(s). Proceeding with ${cleanRecords.length} new record(s).` });
    await executeGeneration(cleanRecords, issuanceMode);
  };

  const handleSwitchToRecertificationAndProceed = async () => {
    setIssuanceMode("recertification");
    setDbDuplicateCheck(prev => ({ ...prev, open: false }));
    const validRecords = records.filter((r) => r.isValid && !r.isDuplicateInFile);
    toast({ title: "Switched to Re-Certification Mode. Updating existing certificates..." });
    await executeGeneration(validRecords, "recertification");
  };

  // Dispatch email to individual member
  const handleSendEmail = async (cert: GeneratedCertResult) => {
    if (!cert.id) return;
    if (!cert.email) {
      toast({ title: "No email address found for this member.", variant: "destructive" });
      return;
    }

    setIsSendingEmail(prev => ({ ...prev, [cert.id!]: true }));
    try {
      const res = await authFetch(`/api/certificates/${cert.id}/send-email`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({ title: `Certificate dispatched to ${cert.email} successfully.` });
        setGeneratedCerts(prev => prev.map(c => c.id === cert.id ? { ...c, emailSent: true } : c));
      } else {
        throw new Error(data.error || "Failed to send email");
      }
    } catch (err: any) {
      toast({ title: err.message || "Failed to transmit certificate email", variant: "destructive" });
    } finally {
      setIsSendingEmail(prev => ({ ...prev, [cert.id!]: false }));
    }
  };

  // Dispatch email to all generated members
  const handleSendAllEmails = async () => {
    const certsWithEmail = generatedCerts.filter(c => c.id && c.email);
    if (certsWithEmail.length === 0) {
      toast({ title: "No certificates with registered email addresses found.", variant: "destructive" });
      return;
    }

    setIsSendingAll(true);
    try {
      const res = await authFetch(`/api/certificates/bulk-send-emails`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ids: certsWithEmail.map(c => c.id) })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({ title: `Dispatched certificates to ${data.succeeded} members via email.` });
        setGeneratedCerts(prev => prev.map(c => ({ ...c, emailSent: true })));
      } else {
        throw new Error(data.error || "Failed to bulk send emails");
      }
    } catch (err: any) {
      toast({ title: err.message || "Bulk email dispatch error", variant: "destructive" });
    } finally {
      setIsSendingAll(false);
    }
  };

  // Dispatch individual WhatsApp link & notice
  const handleSendWhatsApp = (cert: GeneratedCertResult) => {
    const verifyUrl = cert.verificationUrl || `${window.location.origin}/verify/${cert.verificationCode}`;
    const message = `Dear ${cert.fullName},\n\nCongratulations on your official certification with the Society for Peace Studies and Practice (SPSP)!\n\nOfficial Credentials:\n• Full Name: ${cert.fullName}\n• Category: ${cert.membershipCategory}\n• Membership Number: ${cert.membershipNumber}\n\nAccess and download your official digital certificate here:\n${verifyUrl}\n\nSociety for Peace Studies and Practice (SPSP)\nNational Secretariat`;

    navigator.clipboard.writeText(message);
    toast({ title: `WhatsApp notification message for ${cert.fullName} copied to clipboard!` });

    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    window.open(waUrl, "_blank");
  };

  // Broadcast all generated certificates via WhatsApp
  const handleSendAllWhatsApp = () => {
    if (generatedCerts.length === 0) return;

    const rosterText = generatedCerts.map((c, i) => {
      const vUrl = c.verificationUrl || `${window.location.origin}/verify/${c.verificationCode}`;
      return `${i + 1}. *${c.fullName}* (${c.membershipCategory})\n   Membership No: ${c.membershipNumber}\n   Download Link: ${vUrl}`;
    }).join("\n\n");

    const header = `*SPSP Verified Digital Certificates (${generatedCerts.length} Members)*\n\n${rosterText}\n\nSociety for Peace Studies and Practice (SPSP)\nNational Secretariat`;
    navigator.clipboard.writeText(header);
    toast({ title: `WhatsApp broadcast roster for all ${generatedCerts.length} members copied to clipboard!` });

    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(header)}`;
    window.open(waUrl, "_blank");
  };

  const downloadTemplateExcel = () => {
    const headers = ["Full Name", "Email", "Membership Category", "Membership Number", "Admission Date", "Issue Date", "Passport Photo URL"];
    const rows = [
      headers,
      ["Dr. John Tor Tsuwa", "dr.tsuwa@example.com", "Full Member", "SPSP/FM/2026/0001", "2026-03-09", "2026-03-09", "https://drive.google.com/file/d/1A2B3C4D5E6F/view"],
      ["Prof. Mary Okon", "mary.okon@example.com", "Fellow", "SPSP/FS/2026/0002", "2026-03-09", "2026-03-09", ""],
      ["Chief Paul Adebayo", "paul.adebayo@example.com", "Associate Member", "", "2026-03-09", "2026-03-09", ""],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Inductees");
    XLSX.writeFile(wb, "spsp_bulk_template.xlsx");
  };

  const downloadTemplateCSV = () => {
    const headers = ["Full Name", "Email", "Membership Category", "Membership Number", "Admission Date", "Issue Date", "Expiry Date", "Passport Photo URL"];
    const sampleRow = ["Dr. John Tor Tsuwa", "dr.tsuwa@example.com", "Full Member", "SPSP/FM/2026/0001", "2026-03-09", "2026-03-09", "", "https://drive.google.com/file/d/1A2B3C4D5E6F/view"];
    const csvContent = "data:text/csv;charset=utf-8," 
      + [headers.join(","), sampleRow.join(",")].join("\n");
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "spsp_bulk_template.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const duplicateCount = records.filter((r) => r.isDuplicateInFile).length;
  const validCount = records.filter((r) => r.isValid && !r.isDuplicateInFile).length;
  const invalidCount = records.length - validCount - duplicateCount;
  const fileDatesCount = records.filter((r) => Boolean(r.issueDate || r.admissionDate)).length;
  const missingDatesCount = records.length - fileDatesCount;

  return (
    <AdminLayout>
      <div className="space-y-8 max-w-7xl mx-auto pb-16">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Button asChild variant="ghost" size="icon" className="h-8 w-8 -ml-2 text-muted-foreground">
                <Link href="/admin/certificates"><ArrowLeft className="h-4 w-4" /></Link>
              </Button>
              <h1 className="text-3xl font-bold text-foreground font-serif">Batch Certificate Generation</h1>
            </div>
            <p className="text-sm text-muted-foreground">
              Upload Word (.docx), Excel (.xlsx/.xls), or CSV files to batch-generate and transmit SPSP credentials.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={downloadTemplateExcel} className="border-border">
              <Download className="mr-2 h-4 w-4" /> Download Excel Template
            </Button>
            <Button variant="outline" size="sm" onClick={downloadTemplateCSV} className="border-border">
              <Download className="mr-2 h-4 w-4" /> Download Sample CSV
            </Button>
          </div>
        </div>

        {!results ? (
          <>
            {/* Upload Zone */}
            {!records.length && (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={triggerFileSelect}
                className={`border-2 border-dashed rounded-2xl p-12 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-4 bg-white shadow-sm ${
                  dragOver ? "border-primary bg-primary/5 scale-[1.01]" : "border-slate-300 hover:border-primary/60 hover:bg-slate-50/50"
                }`}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                  accept=".docx,.csv,.xlsx,.xls,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" 
                  className="hidden" 
                />
                <div className="p-4 bg-primary/10 rounded-2xl text-primary shadow-inner">
                  <Upload className="h-10 w-10" />
                </div>
                <div>
                  <p className="font-bold text-xl text-foreground">
                    {file ? file.name : "Drag & drop Word (.docx), Excel, or CSV file here"}
                  </p>
                  <p className="text-sm text-muted-foreground mt-1.5 max-w-md mx-auto">
                    Supports Microsoft Word documents with inductee lists/tables, Excel sheets, and CSVs up to 15MB.
                  </p>
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200">Word (.docx)</Badge>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-800 border-emerald-200">Excel (.xlsx/.xls)</Badge>
                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200">CSV Sheet</Badge>
                </div>
                <Button type="button" variant="secondary" className="mt-2 font-medium">
                  Browse Device Files
                </Button>
              </div>
            )}

            {/* Processing Spinner */}
            {isProcessing && progressInfo && (
              <div className="bg-white border-2 border-primary/30 rounded-2xl p-8 shadow-lg space-y-5 animate-in fade-in">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <h3 className="font-bold text-xl text-foreground flex items-center gap-2.5">
                      <RefreshCw className="h-6 w-6 text-primary animate-spin" />
                      Generating High-Resolution Signed Certificates...
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">
                      Batch {progressInfo.currentBatch} of {progressInfo.totalBatches} ({progressInfo.processed} of {progressInfo.total} members processed)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-sm px-3 py-1">
                      {progressInfo.succeeded} Succeeded
                    </Badge>
                    {progressInfo.failed > 0 && (
                      <Badge variant="destructive" className="text-sm px-3 py-1">
                        {progressInfo.failed} Failed
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Progress value={Math.round((progressInfo.processed / progressInfo.total) * 100)} className="h-3.5 rounded-full" />
                  <div className="flex justify-between text-xs text-muted-foreground font-mono">
                    <span>Progress: {progressInfo.processed} / {progressInfo.total}</span>
                    <span>{Math.round((progressInfo.processed / progressInfo.total) * 100)}%</span>
                  </div>
                </div>
              </div>
            )}

            {/* Parsed Preview Table & Quick-Fill Toolbar */}
            {records.length > 0 && !isProcessing && (
              <div ref={previewRef} className="space-y-6">
                
                {/* Batch Quick-Fill Toolbar for Missing Details */}
                <div className="bg-gradient-to-r from-slate-900 to-[#071e50] text-white rounded-2xl p-6 shadow-md space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2 text-amber-400 font-bold text-sm uppercase tracking-wider">
                      <Sparkles className="h-4 w-4" />
                      Batch Quick-Fill & Missing Details Toolbar
                    </div>
                    <span className="text-xs text-slate-300">
                      Instantly populate induction dates, categories, and numbering across all {records.length} parsed members.
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-2">
                    {/* Issuance Mode Dropdown */}
                    <div className="bg-white/10 rounded-xl p-3.5 space-y-2 border border-white/15 min-w-0">
                      <Label className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
                        <RefreshCw className="h-3.5 w-3.5 shrink-0" /> Engine Mode
                      </Label>
                      <Select value={issuanceMode} onValueChange={(v: any) => setIssuanceMode(v)}>
                        <SelectTrigger className="h-9 w-full bg-slate-950/80 border-slate-700 text-white text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="recertification">
                            🔄 Re-Certification (2026 Renewal)
                          </SelectItem>
                          <SelectItem value="induction">
                            🎓 New Induction (New Members)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-slate-300">
                        {issuanceMode === "recertification" ? "Updates existing certificate serials" : "Enrolls new inductees into registry"}
                      </p>
                    </div>

                    {/* Batch Date */}
                    <div className="bg-white/10 rounded-xl p-3.5 space-y-2 border border-white/15 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <Label className="text-xs text-amber-300 font-semibold flex items-center gap-1.5 truncate">
                          <Calendar className="h-3.5 w-3.5 shrink-0" /> Induction / Issue Date
                        </Label>
                        <button
                          type="button"
                          onClick={handleUseTodayDate}
                          className="text-[11px] text-amber-300 hover:text-amber-200 underline font-medium shrink-0 whitespace-nowrap"
                        >
                          Use Today
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="date"
                          value={bulkDate}
                          onChange={(e) => setBulkDate(e.target.value)}
                          className="h-9 min-w-0 flex-1 bg-slate-950/80 border-slate-700 text-white text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={fillMissingDates}
                          className="h-9 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shrink-0 whitespace-nowrap px-2.5"
                          title="Only apply date to members who do not have a date in the uploaded file"
                        >
                          Fill Missing
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={applyDateToAll}
                          className="h-9 text-slate-300 hover:text-white hover:bg-white/10 text-xs px-2 shrink-0 whitespace-nowrap"
                          title="Overwrite date for all records (even if present in file)"
                        >
                          All
                        </Button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-300">
                        <span className="text-emerald-400 font-medium">
                          ✓ {fileDatesCount} file dates preserved
                        </span>
                        {missingDatesCount > 0 && (
                          <span className="text-amber-300">
                            {missingDatesCount} missing
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Batch Category */}
                    <div className="bg-white/10 rounded-xl p-3.5 space-y-2 border border-white/15 min-w-0">
                      <Label className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
                        <Building2 className="h-3.5 w-3.5 shrink-0" /> Default Category
                      </Label>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <Select value={bulkCategory} onValueChange={setBulkCategory}>
                            <SelectTrigger className="h-9 w-full bg-slate-950/80 border-slate-700 text-white text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ALLOWED_CATEGORIES.map((cat) => (
                                <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <Button type="button" size="sm" onClick={applyCategoryToAll} className="h-9 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shrink-0 whitespace-nowrap px-3">
                          Apply All
                        </Button>
                      </div>
                      <p className="text-[11px] text-slate-300 truncate">
                        Active default: {bulkCategory || "None"}
                      </p>
                    </div>

                    {/* Batch Auto Numbering */}
                    <div className="bg-white/10 rounded-xl p-3.5 space-y-2 border border-white/15 min-w-0">
                      <Label className="text-xs text-amber-300 font-semibold flex items-center gap-1.5">
                        <Hash className="h-3.5 w-3.5 shrink-0" /> Auto-Numbering
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          value={bulkPrefix}
                          onChange={(e) => setBulkPrefix(e.target.value)}
                          placeholder="e.g. SPSP/FM/2026/"
                          className="h-9 min-w-0 flex-1 bg-slate-950/80 border-slate-700 text-white text-xs font-mono"
                        />
                        <Button type="button" size="sm" onClick={autoAllocateNumbers} className="h-9 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs shrink-0 whitespace-nowrap px-3">
                          Auto-Number
                        </Button>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        Consecutive registry numbering
                      </p>
                    </div>
                  </div>
                </div>

                {/* Multi-Category Filter Bar */}
                <div className="flex flex-wrap items-center gap-2 bg-white border border-border rounded-xl p-3 shadow-xs">
                  <span className="text-xs font-bold text-muted-foreground mr-1 uppercase tracking-wider">
                    Category Filter:
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedCategoryTab === "all" ? "default" : "outline"}
                    onClick={() => { setSelectedCategoryTab("all"); setCurrentPage(1); }}
                    className={`h-8 text-xs font-semibold rounded-full ${selectedCategoryTab === "all" ? "bg-primary text-white" : ""}`}
                  >
                    All Categories ({records.length})
                  </Button>
                  {ALLOWED_CATEGORIES.map((cat) => {
                    const count = records.filter((r) => r.membershipCategory === cat).length;
                    if (count === 0) return null;
                    const isActive = selectedCategoryTab === cat;
                    return (
                      <Button
                        key={cat}
                        type="button"
                        size="sm"
                        variant={isActive ? "default" : "outline"}
                        onClick={() => { setSelectedCategoryTab(cat); setCurrentPage(1); }}
                        className={`h-8 text-xs font-semibold rounded-full gap-1.5 ${isActive ? "bg-primary text-white" : ""}`}
                      >
                        <span>{cat}</span>
                        <Badge variant="secondary" className={`px-1.5 py-0 text-[10px] h-4 ${isActive ? "bg-white/20 text-white" : ""}`}>
                          {count}
                        </Badge>
                      </Button>
                    );
                  })}
                </div>

                {/* Actions & Status Header */}
                <div className="bg-white border border-border rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-3 bg-primary/10 text-primary rounded-xl shrink-0">
                      <FileCheck className="h-6 w-6" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-base text-foreground truncate max-w-xs sm:max-w-md" title={file?.name || "Uploaded Document"}>
                          {file?.name || "Uploaded Document"}
                        </span>
                        <Badge variant="outline" className="text-xs shrink-0">{records.length} Inductees</Badge>
                        <Badge className={`text-xs shrink-0 ${issuanceMode === "recertification" ? "bg-purple-100 text-purple-800 border-purple-200" : "bg-blue-100 text-blue-800 border-blue-200"}`}>
                          {issuanceMode === "recertification" ? "🔄 Re-Certification Mode" : "🎓 New Induction Mode"}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs mt-1.5">
                        <span className="text-emerald-700 font-semibold flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" /> {validCount} Ready for Generation
                        </span>
                        <span className="text-slate-600 font-medium flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-slate-500" /> {fileDatesCount} File Dates Preserved
                        </span>
                        {duplicateCount > 0 && (
                          <span className="text-amber-800 bg-amber-100/70 border border-amber-300 px-2 py-0.5 rounded-full font-semibold flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" /> {duplicateCount} Duplicate{duplicateCount > 1 ? "s" : ""}
                          </span>
                        )}
                        {invalidCount > 0 && (
                          <span className="text-destructive font-semibold flex items-center gap-1">
                            <AlertCircle className="h-3.5 w-3.5" /> {invalidCount} Needs Attention
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full lg:w-auto justify-end shrink-0">
                    <Button variant="outline" onClick={() => { setFile(null); setRecords([]); }} className="shrink-0">
                      Clear & Upload Another
                    </Button>
                    <Button 
                      onClick={handleGenerate} 
                      disabled={validCount === 0 || duplicateCount > 0 || isProcessing}
                      className={`font-bold px-6 shadow-md shrink-0 whitespace-nowrap ${
                        duplicateCount > 0 
                          ? "bg-amber-600 hover:bg-amber-700 text-white cursor-not-allowed" 
                          : "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950"
                      }`}
                    >
                      {duplicateCount > 0 ? `Duplicates Detected (${duplicateCount})` : `Generate ${validCount} Certificates`}
                    </Button>
                  </div>
                </div>

                {/* In-File Duplicates Warning Alert Banner */}
                {duplicateCount > 0 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-amber-900 shadow-sm">
                    <div className="flex items-start sm:items-center gap-3">
                      <div className="p-2 bg-amber-100 rounded-xl text-amber-700 shrink-0">
                        <AlertTriangle className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-amber-950">
                          {duplicateCount} duplicate inductee record{duplicateCount > 1 ? "s" : ""} detected in this file
                        </p>
                        <p className="text-xs text-amber-800 mt-0.5">
                          Identical name and membership category entries appear multiple times. Certificates cannot be generated until duplicates are resolved.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleRemoveDuplicates}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-bold shrink-0 shadow-xs"
                    >
                      <Trash2 className="h-4 w-4 mr-1.5" /> Remove {duplicateCount} Duplicate{duplicateCount > 1 ? "s" : ""}
                    </Button>
                  </div>
                )}

                {/* Interactive Editable Table */}
                <div className="bg-white rounded-2xl shadow-sm border border-border overflow-hidden">
                  <div className="p-4 border-b border-border bg-slate-50/70 flex items-center justify-between">
                    <div>
                      <h4 className="font-bold text-sm text-foreground">
                        Parsed Inductee Records {selectedCategoryTab !== "all" ? `(${selectedCategoryTab})` : ""}
                      </h4>
                      <p className="text-xs text-muted-foreground">
                        Click any field below to edit details or use the trash icon to remove an inductee before generation.
                      </p>
                    </div>
                    {(() => {
                      const displayed = selectedCategoryTab === "all"
                        ? records
                        : records.filter((r) => r.membershipCategory === selectedCategoryTab);
                      return (
                        <div className="text-xs text-muted-foreground font-mono">
                          Page {currentPage} of {Math.max(1, Math.ceil(displayed.length / 10))}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader className="bg-slate-100/70">
                        <TableRow>
                          <TableHead className="w-12 text-center">#</TableHead>
                          <TableHead className="min-w-[200px]">Full Name *</TableHead>
                          <TableHead className="min-w-[175px]">Membership Category *</TableHead>
                          <TableHead className="min-w-[160px]">Member Number</TableHead>
                          <TableHead className="min-w-[165px]">Induction Date</TableHead>
                          <TableHead className="min-w-[180px]">Email Address</TableHead>
                          <TableHead className="min-w-[200px]">Passport Photo URL</TableHead>
                          <TableHead className="w-24 text-center">Status</TableHead>
                          <TableHead className="w-16 text-center">Remove</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(() => {
                          const displayed = selectedCategoryTab === "all"
                            ? records
                            : records.filter((r) => r.membershipCategory === selectedCategoryTab);

                          return displayed
                            .slice((currentPage - 1) * 10, currentPage * 10)
                            .map((record, relativeIndex) => {
                              const actualIndex = (currentPage - 1) * 10 + relativeIndex;
                              return (
                                <TableRow key={record._id || actualIndex} className={
                                  record.isDuplicateInFile 
                                    ? "bg-amber-50/60 hover:bg-amber-100/50 border-l-4 border-l-amber-500" 
                                    : record.isValid 
                                      ? "hover:bg-slate-50" 
                                      : "bg-red-50/30 hover:bg-red-50/50"
                                }>
                                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                                    {actualIndex + 1}
                                  </TableCell>
                                  <TableCell>
                                    <Input
                                      value={record.fullName}
                                      onChange={(e) => updateRecordField(record._id, "fullName", e.target.value)}
                                      placeholder="Enter full name"
                                      className="h-8 text-xs font-semibold bg-white/80 border-slate-300 focus:bg-white"
                                    />
                                  </TableCell>
                                  <TableCell>
                                    <Select
                                      value={record.membershipCategory}
                                      onValueChange={(val) => updateRecordField(record._id, "membershipCategory", val)}
                                    >
                                      <SelectTrigger className="h-8 text-xs bg-white/80 border-slate-300 focus:bg-white">
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {ALLOWED_CATEGORIES.map((cat) => (
                                          <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </TableCell>
                                  <TableCell>
                                    <Input
                                      value={record.membershipNumber || ""}
                                      onChange={(e) => updateRecordField(record._id, "membershipNumber", e.target.value)}
                                      placeholder="Auto-allocate"
                                      className="h-8 text-xs font-mono bg-white/80 border-slate-300 focus:bg-white"
                                    />
                                  </TableCell>
                                  <TableCell>
                                    <div className="space-y-0.5">
                                      <Input
                                        type="date"
                                        value={record.issueDate || ""}
                                        onChange={(e) => updateRecordField(record._id, "issueDate", e.target.value)}
                                        className="h-8 text-xs bg-white/80 border-slate-300 focus:bg-white w-full"
                                      />
                                      <div className="text-[10px] pl-1 font-medium">
                                        {record.issueDate ? (
                                          <span className="text-emerald-700">✓ File Date</span>
                                        ) : (
                                          <span className="text-amber-700">⚠ No Date</span>
                                        )}
                                      </div>
                                    </div>
                                  </TableCell>
                                  <TableCell>
                                    <Input
                                      type="email"
                                      value={record.email || ""}
                                      onChange={(e) => updateRecordField(record._id, "email", e.target.value)}
                                      placeholder="member@email.com"
                                      className="h-8 text-xs bg-white/80 border-slate-300 focus:bg-white"
                                    />
                                  </TableCell>
                                  <TableCell>
                                    <div className="flex items-center gap-2 min-w-[190px]">
                                      {record.photoUrl ? (
                                        <PassportPhoto
                                          src={record.photoUrl}
                                          alt={record.fullName}
                                          className="h-8 w-7 rounded object-cover border border-slate-300 shadow-xs shrink-0 bg-slate-100"
                                          fallbackInitials={record.fullName.charAt(0)}
                                        />
                                      ) : null}
                                      <Input
                                        value={record.photoUrl || ""}
                                        onChange={(e) => updateRecordField(record._id, "photoUrl", normalizeImageUrl(e.target.value))}
                                        placeholder="Drive/Web URL"
                                        className="h-8 text-xs bg-white/80 border-slate-300 focus:bg-white flex-1"
                                      />
                                    </div>
                                  </TableCell>
                                  <TableCell className="text-center">
                                    {record.isDuplicateInFile ? (
                                      <Badge className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[10px]" title="Duplicate entry: Same name and category in file">
                                        Duplicate
                                      </Badge>
                                    ) : record.isValid ? (
                                      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 text-[11px] font-semibold">
                                        Ready
                                      </Badge>
                                    ) : (
                                      <Badge variant="destructive" className="text-[10px]" title={record.errors.join(", ")}>
                                        Invalid
                                      </Badge>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-center">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      onClick={() => handleRemoveRecord(record)}
                                      className="h-7 w-7 text-slate-400 hover:text-red-600 hover:bg-red-50"
                                      title={`Remove ${record.fullName || "member"} from list`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            });
                        })()}
                      </TableBody>
                    </Table>
                  </div>

                  {/* Pagination Footer */}
                  {(() => {
                    const displayed = selectedCategoryTab === "all"
                      ? records
                      : records.filter((r) => r.membershipCategory === selectedCategoryTab);
                    const totalPages = Math.ceil(displayed.length / 10);

                    return (
                      <div className="p-4 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-50/50">
                        <div className="text-xs text-muted-foreground">
                          Showing <strong>{displayed.length > 0 ? (currentPage - 1) * 10 + 1 : 0}</strong> to{" "}
                          <strong>{Math.min(displayed.length, currentPage * 10)}</strong> of{" "}
                          <strong>{displayed.length}</strong> inductees {selectedCategoryTab !== "all" ? `in ${selectedCategoryTab}` : ""}
                        </div>
                        
                        {displayed.length > 10 && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                              disabled={currentPage === 1}
                              className="h-8 text-xs"
                            >
                              Previous
                            </Button>
                            <span className="text-xs font-semibold px-2">
                              Page {currentPage} of {totalPages}
                            </span>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                              disabled={currentPage === totalPages}
                              className="h-8 text-xs"
                            >
                              Next
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </>
        ) : (
          /* Post-Generation Review & Dispatch Panel */
          <div ref={resultsRef} className="space-y-8 animate-in fade-in">
            {/* Header Summary Banner */}
            <div className="bg-gradient-to-r from-[#071e50] via-[#0b2b6f] to-[#071e50] text-white rounded-2xl p-8 shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-5 text-left">
                <div className="p-4 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30">
                  <CheckCircle2 className="h-10 w-10" />
                </div>
                <div>
                  <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
                    <Sparkles className="h-4 w-4" />
                    Batch Generation Completed
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                    {results.succeeded} Certificates Generated & Ready
                  </h2>
                  <p className="text-slate-200 text-xs sm:text-sm mt-1">
                    You can inspect previews, perform instant edits, or approve and dispatch official credentials to member emails.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
                <Button
                  onClick={handleSendAllEmails}
                  disabled={isSendingAll || generatedCerts.length === 0}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-lg h-11 px-5"
                >
                  {isSendingAll ? (
                    <>
                      <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                      Sending All Emails...
                    </>
                  ) : (
                    <>
                      <Send className="mr-2 h-4 w-4" />
                      Send All Batch Emails
                    </>
                  )}
                </Button>

                <Button
                  onClick={handleSendAllWhatsApp}
                  disabled={generatedCerts.length === 0}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg h-11 px-5"
                >
                  <MessageCircle className="mr-2 h-4 w-4" />
                  Send WhatsApp Broadcast
                </Button>

                <Button
                  variant="outline"
                  onClick={() => { setFile(null); setRecords([]); setResults(null); setGeneratedCerts([]); }}
                  className="bg-white/10 hover:bg-white/20 text-white border-white/20 h-11"
                >
                  Generate Another Batch
                </Button>
              </div>
            </div>

            {/* Generated Certificates List for Review & Dispatch */}
            <div className="bg-white rounded-2xl shadow-sm border border-border overflow-hidden">
              <div className="p-5 border-b border-border bg-slate-50/70 flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base text-foreground">Generated Member Certificates</h3>
                  <p className="text-xs text-muted-foreground">Review rendered certificates, launch full previews, or transmit emails &amp; WhatsApp links individually.</p>
                </div>
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 font-bold">
                  {generatedCerts.length} Verified
                </Badge>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-slate-100/70">
                    <TableRow>
                      <TableHead className="w-12 text-center">#</TableHead>
                      <TableHead className="min-w-[190px]">Recipient Full Name</TableHead>
                      <TableHead className="min-w-[140px]">Category</TableHead>
                      <TableHead className="min-w-[150px]">Membership Number</TableHead>
                      <TableHead className="min-w-[130px]">Certificate Date</TableHead>
                      <TableHead className="min-w-[180px]">Email Address</TableHead>
                      <TableHead className="min-w-[130px]">Public Verification</TableHead>
                      <TableHead className="min-w-[290px] text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {generatedCerts.map((cert, idx) => (
                      <TableRow key={cert.id || idx} className="hover:bg-slate-50">
                        <TableCell className="text-center font-mono text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="font-bold text-foreground text-sm">{cert.fullName}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className="bg-amber-50 text-amber-900 border-amber-200 text-xs font-semibold whitespace-nowrap">
                            {cert.membershipCategory}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">{cert.membershipNumber}</TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                          {cert.issueDate || cert.admissionDate || "N/A"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {cert.email ? (
                            <span className="font-medium text-foreground">{cert.email}</span>
                          ) : (
                            <span className="italic text-slate-400">No email registered</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {cert.verificationUrl ? (
                            <a
                              href={cert.verificationUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs text-blue-600 hover:text-blue-800 underline font-mono flex items-center gap-1 whitespace-nowrap"
                            >
                              Verify Online <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">N/A</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2 shrink-0 whitespace-nowrap">
                            {/* Preview Button */}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setPreviewCert(cert)}
                              className="h-8 text-xs border-slate-300 shrink-0"
                            >
                              <Eye className="h-3.5 w-3.5 mr-1 text-primary" /> Preview
                            </Button>

                            {/* Email Dispatch Button */}
                            <Button
                              size="sm"
                              onClick={() => handleSendEmail(cert)}
                              disabled={isSendingEmail[cert.id!] || !cert.email}
                              className={`h-8 text-xs font-semibold shrink-0 ${
                                cert.emailSent 
                                  ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300" 
                                  : "bg-blue-600 text-white hover:bg-blue-700"
                              }`}
                            >
                              {isSendingEmail[cert.id!] ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : cert.emailSent ? (
                                <>
                                  <CheckCheck className="h-3.5 w-3.5 mr-1" /> Sent
                                </>
                              ) : (
                                <>
                                  <Send className="h-3.5 w-3.5 mr-1" /> Send Email
                                </>
                              )}
                            </Button>

                            {/* WhatsApp Link Button */}
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleSendWhatsApp(cert)}
                              className="h-8 text-xs font-semibold border-emerald-500 text-emerald-700 hover:bg-emerald-50 shrink-0"
                            >
                              <MessageCircle className="h-3.5 w-3.5 mr-1 text-emerald-600" /> WhatsApp
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}

        {/* Certificate Preview Modal */}
        <Dialog open={!!previewCert} onOpenChange={(open) => !open && setPreviewCert(null)}>
          <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-6">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold font-serif flex items-center gap-2">
                <FileCheck className="h-5 w-5 text-amber-500" />
                Certificate Preview: {previewCert?.fullName}
              </DialogTitle>
              <DialogDescription>
                {previewCert?.membershipCategory} • {previewCert?.membershipNumber} • Issue Date: {previewCert?.issueDate}
              </DialogDescription>
            </DialogHeader>

            <div className="py-4 space-y-4">
              {/* PDF Preview Frame */}
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100 flex items-center justify-center min-h-[500px]">
                {previewCert?.pdfUrl ? (
                  <iframe
                    src={`${previewCert.pdfUrl}#toolbar=0`}
                    title="Certificate Preview"
                    className="w-full h-[550px] rounded-lg"
                  />
                ) : previewCert?.id ? (
                  <iframe
                    src={`/api/certificates/${previewCert.id}/download`}
                    title="Certificate Preview"
                    className="w-full h-[550px] rounded-lg"
                  />
                ) : (
                  <div className="p-8 text-center text-muted-foreground">
                    Preview link generating...
                  </div>
                )}
              </div>

              {/* Action Bar */}
              <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div className="text-xs text-muted-foreground">
                  Verification Code: <strong className="font-mono text-foreground">{previewCert?.verificationCode}</strong>
                </div>
                <div className="flex items-center gap-2">
                  {previewCert?.pdfUrl && (
                    <Button asChild variant="outline" size="sm" className="h-9">
                      <a href={previewCert.pdfUrl} target="_blank" rel="noreferrer" download>
                        <Download className="h-4 w-4 mr-1.5" /> Download PDF
                      </a>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    onClick={() => previewCert && handleSendEmail(previewCert)}
                    disabled={!previewCert?.email || Boolean(previewCert?.id && isSendingEmail[previewCert.id])}
                    className="bg-primary hover:bg-primary/90 text-white font-semibold h-9"
                  >
                    <Send className="h-4 w-4 mr-1.5" /> Approve & Transmit Email
                  </Button>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setPreviewCert(null)}>
                Close Preview
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Pre-generation Database Duplicates Modal */}
        <Dialog open={dbDuplicateCheck.open} onOpenChange={(open) => !open && setDbDuplicateCheck(prev => ({ ...prev, open: false }))}>
          <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto p-6">
            <DialogHeader>
              <DialogTitle className="text-xl font-bold flex items-center gap-2 text-amber-900">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                Database Duplicates Detected ({dbDuplicateCheck.duplicates.length})
              </DialogTitle>
              <DialogDescription>
                The following {dbDuplicateCheck.duplicates.length} member(s) in this file already have active certificates recorded in the National Registry database. Choose how to handle them:
              </DialogDescription>
            </DialogHeader>

            <div className="py-3 space-y-3">
              <div className="border border-amber-200 rounded-xl overflow-hidden divide-y divide-amber-100 bg-amber-50/50 max-h-60 overflow-y-auto">
                {dbDuplicateCheck.duplicates.map((d, i) => (
                  <div key={i} className="p-3 text-xs flex items-center justify-between gap-4">
                    <div>
                      <div className="font-bold text-slate-900">{d.fullName}</div>
                      <div className="text-muted-foreground">{d.membershipCategory}</div>
                    </div>
                    <div className="text-right">
                      {d.existingCertificates?.map((ec: any, j: number) => (
                        <div key={j} className="font-mono text-[11px] text-amber-800">
                          Existing: {ec.membershipNumber} ({ec.status})
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-2 text-slate-700">
                <p>
                  <strong>Option 1 (Skip Duplicates):</strong> Generate certificates only for the remaining <strong>{dbDuplicateCheck.cleanCount}</strong> new inductees.
                </p>
                <p>
                  <strong>Option 2 (Re-Certification):</strong> Update existing records with fresh sequential numbers, superseding prior versions.
                </p>
              </div>
            </div>

            <DialogFooter className="flex-col sm:flex-row gap-2">
              <Button
                variant="outline"
                onClick={() => setDbDuplicateCheck(prev => ({ ...prev, open: false }))}
                className="text-xs"
              >
                Cancel
              </Button>
              <Button
                onClick={handleSkipDbDuplicatesAndProceed}
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
              >
                Skip Duplicates & Generate ({dbDuplicateCheck.cleanCount})
              </Button>
              <Button
                onClick={handleSwitchToRecertificationAndProceed}
                className="bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold"
              >
                Re-Certify & Overwrite All ({dbDuplicateCheck.duplicates.length + dbDuplicateCheck.cleanCount})
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
