import { useState, useEffect } from "react";
import { useParams } from "wouter";
import { Download, CheckCircle2, XCircle, Loader2, Shield, FileText } from "lucide-react";

const API_BASE = "/api";
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

interface CertInfo {
  fullName: string;
  paperTitle: string;
  institution: string | null;
  verificationCode: string;
  status: string;
}

export default function ConferenceCertDownload() {
  const params = useParams<{ token: string }>();
  const token = params?.token;

  const [info, setInfo] = useState<CertInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!token) return;

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/conference/download-info/${token}`);
        if (res.ok) {
          setInfo(await res.json());
        } else {
          setNotFound(true);
        }
      } catch {
        setNotFound(true);
      }
      setLoading(false);
    })();
  }, [token]);

  const handleDownload = async () => {
    if (!token) return;
    setDownloading(true);
    try {
      const res = await fetch(`${API_BASE}/conference/download/${token}`);
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const safeName = info?.fullName?.replace(/[^a-zA-Z0-9\s]/g, "").replace(/\s+/g, "_") || "certificate";
        a.download = `SPSP_Conference_Certificate_${safeName}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      console.error("Download failed:", err);
    }
    setDownloading(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 flex flex-col items-center justify-center p-4">
      {/* Background Decoration */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-teal-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-lg">
        {/* Logo */}
        <div className="text-center mb-8">
          <img
            src={`${basePath}/logo.jpeg`}
            alt="SPSP Logo"
            className="h-16 w-16 mx-auto bg-white rounded-xl p-1.5 shadow-xl shadow-black/20 object-contain mb-4"
          />
          <h2 className="text-white/90 text-sm font-semibold tracking-widest uppercase">
            Society for Peace Studies and Practice
          </h2>
          <p className="text-amber-400/90 text-xs mt-1 tracking-wider font-medium">
            20th Conference &amp; General Assembly
          </p>
        </div>

        {/* Card */}
        <div className="bg-white/[0.07] backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden shadow-2xl">
          {/* Card Header */}
          <div className="bg-gradient-to-r from-teal-700/40 to-teal-600/20 px-6 py-5 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-teal-500/20 flex items-center justify-center">
                <FileText className="h-5 w-5 text-teal-300" />
              </div>
              <div>
                <h1 className="text-white font-bold text-lg">Certificate of Participation</h1>
                <p className="text-white/60 text-xs">Download your official conference certificate</p>
              </div>
            </div>
          </div>

          {/* Card Body */}
          <div className="p-6">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 text-white/50">
                <Loader2 className="h-8 w-8 animate-spin mb-3" />
                <p className="text-sm">Loading certificate information...</p>
              </div>
            ) : notFound || !info ? (
              <div className="flex flex-col items-center justify-center py-12">
                <XCircle className="h-12 w-12 text-red-400 mb-3" />
                <h2 className="text-white font-semibold text-lg mb-1">Certificate Not Found</h2>
                <p className="text-white/50 text-sm text-center">
                  This download link may be invalid or expired.<br />
                  Please contact the SPSP Secretariat for assistance.
                </p>
              </div>
            ) : info.status !== "active" ? (
              <div className="flex flex-col items-center justify-center py-12">
                <XCircle className="h-12 w-12 text-amber-400 mb-3" />
                <h2 className="text-white font-semibold text-lg mb-1">Certificate Unavailable</h2>
                <p className="text-white/50 text-sm text-center">
                  This certificate is no longer available for download.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                {/* Participant Info */}
                <div className="space-y-3">
                  <div>
                    <label className="text-white/40 text-xs uppercase tracking-wider font-medium">Participant</label>
                    <p className="text-white font-semibold text-lg mt-0.5">{info.fullName}</p>
                  </div>
                  <div>
                    <label className="text-white/40 text-xs uppercase tracking-wider font-medium">Paper Presented</label>
                    <p className="text-white/80 text-sm mt-0.5 leading-relaxed">{info.paperTitle}</p>
                  </div>
                  {info.institution && (
                    <div>
                      <label className="text-white/40 text-xs uppercase tracking-wider font-medium">Institution</label>
                      <p className="text-white/70 text-sm mt-0.5">{info.institution}</p>
                    </div>
                  )}
                </div>

                {/* Conference Info */}
                <div className="bg-white/5 rounded-lg p-4 border border-white/5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-white/40">Conference</span>
                      <p className="text-white/80 font-medium mt-0.5">20th SPSP Conference</p>
                    </div>
                    <div>
                      <span className="text-white/40">Dates</span>
                      <p className="text-white/80 font-medium mt-0.5">Oct 6–9, 2026</p>
                    </div>
                    <div>
                      <span className="text-white/40">Venue</span>
                      <p className="text-white/80 font-medium mt-0.5">Lead City University, Ibadan</p>
                    </div>
                    <div>
                      <span className="text-white/40">Reference</span>
                      <p className="text-teal-400 font-mono font-medium mt-0.5">{info.verificationCode}</p>
                    </div>
                  </div>
                </div>

                {/* Download Button */}
                <button
                  onClick={handleDownload}
                  disabled={downloading}
                  className="w-full bg-gradient-to-r from-teal-600 to-teal-700 hover:from-teal-500 hover:to-teal-600 text-white font-bold py-4 px-6 rounded-xl flex items-center justify-center gap-3 transition-all duration-200 shadow-lg shadow-teal-900/30 hover:shadow-xl hover:shadow-teal-900/40 disabled:opacity-50"
                >
                  {downloading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Download className="h-5 w-5" />
                  )}
                  {downloading ? "Downloading..." : "Download Certificate (PDF)"}
                </button>

                {/* Verification Badge */}
                <div className="flex items-center justify-center gap-2 text-xs text-white/40">
                  <Shield className="h-3.5 w-3.5 text-teal-500" />
                  <span>Verified by the SPSP National Secretariat</span>
                  <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="text-center mt-6 text-white/30 text-xs">
          <p>Society for Peace Studies and Practice (SPSP)</p>
          <p className="mt-1">
            Theme: <em>"Security Governance and Global Uncertainties"</em>
          </p>
        </div>
      </div>
    </div>
  );
}
