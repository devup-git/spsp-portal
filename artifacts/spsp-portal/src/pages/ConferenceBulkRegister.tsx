import { useState, useRef } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "wouter";
import Papa from "papaparse";
import {
  Upload,
  FileSpreadsheet,
  Send,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowLeft,
  Download,
  Loader2,
  PlusCircle,
} from "lucide-react";
import { authFetch } from "@/lib/authFetch";

const API_BASE = "/api";

interface ParsedRow {
  fullName: string;
  email: string;
  paperTitle: string;
  institution: string;
  valid: boolean;
  error?: string;
}

interface UploadResult {
  succeeded: number;
  failed: number;
  total: number;
  errors: Array<{ index: number; error: string; record: any }>;
}

export default function ConferenceBulkRegister() {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [fileName, setFileName] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [sendEmails, setSendEmails] = useState(true);
  const [result, setResult] = useState<UploadResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setResult(null);

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const parsed: ParsedRow[] = results.data.map((row: any) => {
          // Try different column name variations
          const fullName = (
            row["Full Name"] || row["fullName"] || row["full_name"] ||
            row["Name"] || row["name"] || row["FULL NAME"] || row["Full name"] || ""
          ).trim();

          const email = (
            row["Email"] || row["email"] || row["EMAIL"] ||
            row["Email Address"] || row["email_address"] || ""
          ).trim();

          const paperTitle = (
            row["Paper Title"] || row["paperTitle"] || row["paper_title"] ||
            row["Title"] || row["title"] || row["PAPER TITLE"] || row["Paper title"] || ""
          ).trim();

          const institution = (
            row["Institution"] || row["institution"] || row["INSTITUTION"] ||
            row["University"] || row["university"] || row["Affiliation"] || row["affiliation"] || ""
          ).trim();

          let valid = true;
          let error = "";

          if (!fullName) {
            valid = false;
            error = "Missing full name";
          } else if (!paperTitle) {
            valid = false;
            error = "Missing paper title";
          }

          return { fullName, email, paperTitle, institution, valid, error };
        });

        setRows(parsed);
      },
      error: (err) => {
        console.error("CSV parse error:", err);
      },
    });
  };

  const handleUpload = async () => {
    const validRows = rows.filter(r => r.valid);
    if (validRows.length === 0) return;

    setUploading(true);
    setResult(null);

    try {
      const res = await authFetch(`${API_BASE}/conference/participants/bulk`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          records: validRows.map(r => ({
            fullName: r.fullName,
            email: r.email || null,
            paperTitle: r.paperTitle,
            institution: r.institution || null,
          })),
          sendEmails,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setResult({
          succeeded: data.succeeded,
          failed: data.failed,
          total: data.total,
          errors: data.errors || [],
        });
      } else {
        const errData = await res.json().catch(() => ({}));
        setResult({
          succeeded: 0,
          failed: validRows.length,
          total: validRows.length,
          errors: [{ index: -1, error: errData.error || "Unknown error", record: null }],
        });
      }
    } catch (err: any) {
      setResult({
        succeeded: 0,
        failed: validRows.length,
        total: validRows.length,
        errors: [{ index: -1, error: err.message, record: null }],
      });
    }

    setUploading(false);
  };

  const validCount = rows.filter(r => r.valid).length;
  const invalidCount = rows.filter(r => !r.valid).length;

  const handleDownloadTemplate = () => {
    const csv = "Full Name,Email,Paper Title,Institution\nJohn Doe,john@example.com,\"An Analysis of Peace Building in West Africa\",University of Ibadan\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "conference_participants_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-4xl">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link href="/admin/conference/participants">
              <Button variant="ghost" size="sm" className="gap-2">
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
            </Link>
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Bulk Register Participants</h1>
              <p className="text-sm text-slate-500 mt-1">Upload a CSV file to register multiple conference participants at once</p>
            </div>
          </div>
          <Link href="/admin/conference/new">
            <Button variant="outline" className="gap-2 border-slate-300 text-slate-700 hover:bg-slate-50 text-xs">
              <PlusCircle className="h-4 w-4 text-teal-700" />
              Generate Single Certificate
            </Button>
          </Link>
        </div>

        {/* Upload Area */}
        <div className="bg-white rounded-lg border p-6">
          <div className="flex flex-col sm:flex-row items-center gap-4 mb-6">
            <Button
              variant="outline"
              onClick={handleDownloadTemplate}
              className="gap-2 text-sm"
            >
              <Download className="h-4 w-4" />
              Download CSV Template
            </Button>
            <span className="text-xs text-slate-400">
              Required columns: <strong>Full Name</strong>, <strong>Paper Title</strong> | Optional: <strong>Email</strong>, <strong>Institution</strong>
            </span>
          </div>

          <div
            className="border-2 border-dashed rounded-lg p-8 text-center cursor-pointer hover:border-teal-400 hover:bg-teal-50/30 transition-colors"
            onClick={() => fileRef.current?.click()}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleFileSelect}
              className="hidden"
            />
            {fileName ? (
              <div className="flex items-center justify-center gap-3">
                <FileSpreadsheet className="h-8 w-8 text-teal-600" />
                <div>
                  <div className="font-medium text-slate-900">{fileName}</div>
                  <div className="text-sm text-slate-500">{rows.length} rows parsed</div>
                </div>
              </div>
            ) : (
              <div>
                <Upload className="h-10 w-10 mx-auto text-slate-300 mb-3" />
                <div className="text-sm text-slate-500">Click to select a CSV file</div>
                <div className="text-xs text-slate-400 mt-1">or drag and drop</div>
              </div>
            )}
          </div>
        </div>

        {/* Preview Table */}
        {rows.length > 0 && !result && (
          <div className="bg-white rounded-lg border overflow-hidden">
            <div className="p-4 border-b flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-slate-700">
                  Preview: {rows.length} records
                </span>
                {validCount > 0 && (
                  <span className="text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
                    ✓ {validCount} valid
                  </span>
                )}
                {invalidCount > 0 && (
                  <span className="text-xs text-red-600 bg-red-50 px-2 py-0.5 rounded-full">
                    ✗ {invalidCount} invalid
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendEmails}
                    onChange={e => setSendEmails(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <Send className="h-3.5 w-3.5" />
                  Send emails immediately
                </label>
                <Button
                  onClick={handleUpload}
                  disabled={uploading || validCount === 0}
                  className="gap-2 bg-teal-700 hover:bg-teal-800"
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  Register {validCount} Participants
                </Button>
              </div>
            </div>

            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 sticky top-0">
                  <tr>
                    <th className="p-3 text-left font-semibold text-slate-700 w-8">#</th>
                    <th className="p-3 text-left font-semibold text-slate-700">Full Name</th>
                    <th className="p-3 text-left font-semibold text-slate-700">Email</th>
                    <th className="p-3 text-left font-semibold text-slate-700">Paper Title</th>
                    <th className="p-3 text-left font-semibold text-slate-700">Institution</th>
                    <th className="p-3 text-left font-semibold text-slate-700 w-20">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr
                      key={i}
                      className={`border-b ${!row.valid ? "bg-red-50/50" : "hover:bg-slate-50/50"}`}
                    >
                      <td className="p-3 text-slate-400">{i + 1}</td>
                      <td className="p-3 font-medium text-slate-900">{row.fullName || "—"}</td>
                      <td className="p-3 text-slate-600">{row.email || "—"}</td>
                      <td className="p-3 text-slate-600 max-w-xs truncate" title={row.paperTitle}>{row.paperTitle || "—"}</td>
                      <td className="p-3 text-slate-500">{row.institution || "—"}</td>
                      <td className="p-3">
                        {row.valid ? (
                          <CheckCircle2 className="h-4 w-4 text-green-500" />
                        ) : (
                          <span className="flex items-center gap-1 text-red-600 text-xs">
                            <XCircle className="h-4 w-4" />
                            {row.error}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Result */}
        {result && (
          <div className="bg-white rounded-lg border p-6">
            <div className="flex items-center gap-3 mb-4">
              {result.failed === 0 ? (
                <CheckCircle2 className="h-8 w-8 text-green-500" />
              ) : result.succeeded === 0 ? (
                <XCircle className="h-8 w-8 text-red-500" />
              ) : (
                <AlertTriangle className="h-8 w-8 text-amber-500" />
              )}
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  Registration Complete
                </h2>
                <p className="text-sm text-slate-500">
                  {result.succeeded} of {result.total} participants registered successfully
                  {sendEmails && result.succeeded > 0 && " — emails are being sent in the background"}
                </p>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="mt-4 p-4 bg-red-50 rounded-lg border border-red-100">
                <h3 className="text-sm font-semibold text-red-800 mb-2">Errors:</h3>
                <ul className="text-sm text-red-700 space-y-1">
                  {result.errors.map((e, i) => (
                    <li key={i}>
                      {e.index >= 0 ? `Row ${e.index + 1}: ` : ""}{e.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3 mt-6">
              <Link href="/admin/conference/participants">
                <Button className="gap-2 bg-teal-700 hover:bg-teal-800">
                  View All Participants
                </Button>
              </Link>
              <Button
                variant="outline"
                onClick={() => {
                  setRows([]);
                  setResult(null);
                  setFileName("");
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                Upload Another File
              </Button>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
