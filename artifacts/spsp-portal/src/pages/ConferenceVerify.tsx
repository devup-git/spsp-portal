import { useState, useEffect } from "react";
import { useParams, useLocation, Link } from "wouter";
import {
  ShieldCheck,
  XCircle,
  Loader2,
  Calendar,
  MapPin,
  FileText,
  ArrowLeft,
  Search,
  Download,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/components/SupabaseAuthProvider";

const API_BASE = "/api";
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

interface ParticipantData {
  id?: string;
  fullName: string;
  paperTitle: string;
  institution?: string | null;
  verificationCode: string;
  status: string;
}

export default function ConferenceVerify() {
  const params = useParams<any>();
  const [location, setLocation] = useLocation();

  // Robust code extraction across all routing patterns and query parameters
  let rawCode = (params?.code || params?.["*"] || params?.["0"] || "") as string;
  if (!rawCode && typeof window !== "undefined") {
    const pathname = window.location.pathname;
    const match = pathname.match(/\/conference\/verify\/(.+)$/);
    if (match && match[1]) {
      rawCode = match[1];
    } else {
      const urlParams = new URLSearchParams(window.location.search);
      rawCode = urlParams.get("code") || urlParams.get("q") || urlParams.get("id") || "";
    }
  }

  const code = decodeURIComponent(rawCode).trim().replace(/^\/+|\/+$/g, "");

  const [searchInput, setSearchInput] = useState(code);
  const [participant, setParticipant] = useState<ParticipantData | null>(null);
  const [loading, setLoading] = useState(Boolean(code));
  const [notFound, setNotFound] = useState(false);

  const { isAdmin } = useAuth();
  const isSuperAdmin = isAdmin;

  useEffect(() => {
    if (!code) {
      setLoading(false);
      setParticipant(null);
      setNotFound(false);
      return;
    }

    setLoading(true);
    setNotFound(false);

    (async () => {
      try {
        const res = await fetch(`${API_BASE}/conference/verify/${encodeURIComponent(code)}`);
        if (res.ok) {
          const data = await res.json();
          if (data.found && data.participant) {
            setParticipant(data.participant);
            setNotFound(false);
          } else {
            setNotFound(true);
            setParticipant(null);
          }
        } else {
          setNotFound(true);
          setParticipant(null);
        }
      } catch {
        setNotFound(true);
        setParticipant(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [code]);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchInput.trim();
    if (!query) return;
    setLocation(`/conference/verify/${encodeURIComponent(query)}`);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 flex flex-col items-center justify-center p-4">
      {/* Background Glow */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-teal-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-lg">
        {/* Header Branding */}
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
            Official Conference Certificate Verification
          </p>
        </div>

        {/* Verification Card */}
        <div className="bg-white/[0.07] backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden shadow-2xl">
          {/* Quick Search bar if empty or not found */}
          {(!code || notFound) && (
            <div className="p-4 sm:p-6 border-b border-white/10 bg-white/[0.02]">
              <form onSubmit={handleManualSearch} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                  <Input
                    placeholder="Enter code (e.g. CONF-2024-001)..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="h-11 pl-9 bg-black/40 border-white/20 text-white placeholder:text-white/40 focus:border-amber-400"
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full sm:w-auto min-h-[44px] bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-semibold"
                >
                  Verify
                </Button>
              </form>
            </div>
          )}

          {loading ? (
            <div className="p-12 text-center">
              <Loader2 className="h-10 w-10 animate-spin text-teal-400 mx-auto mb-4" />
              <p className="text-white/70 text-sm font-medium">Verifying certificate authenticity...</p>
            </div>
          ) : notFound || !participant ? (
            <div className="p-8 text-center space-y-4">
              <div className="h-16 w-16 rounded-full bg-red-500/20 flex items-center justify-center mx-auto text-red-400">
                <XCircle className="h-10 w-10" />
              </div>
              <div>
                <h3 className="text-white font-bold text-lg">Certificate Not Found</h3>
                <p className="text-white/60 text-sm mt-1 max-w-xs mx-auto">
                  {code ? (
                    <>
                      No conference participation record matches code{" "}
                      <span className="font-mono text-amber-300 font-semibold">{code}</span>.
                    </>
                  ) : (
                    "Please enter a valid conference verification code above."
                  )}
                </p>
              </div>
              {isSuperAdmin && (
                <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
                  <Link href="/">
                    <Button variant="outline" className="border-white/20 text-white hover:bg-white/10 w-full sm:w-auto">
                      <ArrowLeft className="h-4 w-4 mr-2" />
                      Back to Portal
                    </Button>
                  </Link>
                  <Link href="/conference/register">
                    <Button variant="outline" className="border-white/20 text-white hover:bg-white/10 w-full sm:w-auto">
                      Conference Register
                    </Button>
                  </Link>
                  <Link href="/support">
                    <Button variant="secondary" className="bg-teal-500/20 text-teal-300 hover:bg-teal-500/30 w-full sm:w-auto">
                      Submit Correction Request
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Verified Header Badge */}
              <div className="bg-gradient-to-r from-teal-700/40 to-emerald-600/30 px-6 py-5 border-b border-white/10">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-full bg-emerald-500/20 flex items-center justify-center">
                    <ShieldCheck className="h-6 w-6 text-emerald-400" />
                  </div>
                  <div>
                    <span className="text-emerald-400 text-xs font-semibold uppercase tracking-wider block">
                      ✓ Official &amp; Verified Certificate
                    </span>
                    <h1 className="text-white font-bold text-lg">Certificate of Participation</h1>
                  </div>
                </div>
              </div>

              {/* Certificate Details */}
              <div className="p-6 space-y-5">
                {/* Participant Name */}
                <div className="space-y-1">
                  <span className="text-xs text-white/40 uppercase tracking-wider font-semibold">
                    Presented To
                  </span>
                  <div className="text-white font-serif text-2xl font-bold tracking-wide">
                    {participant.fullName}
                  </div>
                  {participant.institution && (
                    <div className="text-white/60 text-xs">
                      {participant.institution}
                    </div>
                  )}
                </div>

                {/* Paper Title */}
                <div className="space-y-1 bg-white/[0.04] p-4 rounded-xl border border-white/5">
                  <span className="text-[11px] text-teal-300 uppercase tracking-wider font-semibold flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" /> Title of Paper Presented
                  </span>
                  <p className="text-white/90 text-sm font-medium leading-relaxed italic">
                    "{participant.paperTitle}"
                  </p>
                </div>

                {/* Conference Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-white/[0.03] p-3 rounded-lg border border-white/5">
                    <span className="text-white/40 flex items-center gap-1 mb-1">
                      <Calendar className="h-3 w-3 text-teal-400" /> Dates
                    </span>
                    <span className="text-white/80 font-medium">October 6th – 8th, 2026</span>
                  </div>

                  <div className="bg-white/[0.03] p-3 rounded-lg border border-white/5">
                    <span className="text-white/40 flex items-center gap-1 mb-1">
                      <MapPin className="h-3 w-3 text-amber-400" /> Venue
                    </span>
                    <span className="text-white/80 font-medium">Lead City University, Ibadan</span>
                  </div>
                </div>

                {/* Theme & Verification Info */}
                <div className="border-t border-white/10 pt-4 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 text-xs">
                    <span className="text-white/50">Conference Theme:</span>
                    <span className="text-amber-300 font-medium sm:text-right break-words">
                      Security Governance &amp; Global Uncertainties
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1 text-xs">
                    <span className="text-white/50">Verification Code:</span>
                    <span className="font-mono text-teal-300 font-semibold break-all">{participant.verificationCode}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-white/50">Status:</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold text-[11px]">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      Active / Valid
                    </span>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
                  <a
                    href={`/api/conference/pdf/conf-${encodeURIComponent(participant.verificationCode)}.pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex-1"
                  >
                    <Button className="w-full min-h-[44px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold shadow-lg shadow-amber-500/20">
                      <Download className="h-4 w-4 mr-2" /> Download A4 Portrait PDF
                    </Button>
                  </a>
                  {isSuperAdmin && (
                    <Link href="/support" className="flex-1">
                      <Button variant="outline" className="w-full min-h-[44px] border-white/10 text-white/80 hover:bg-white/10 hover:text-white">
                        Need Corrections?
                      </Button>
                    </Link>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <p className="text-center text-white/30 text-xs mt-6">
          &copy; 2026 Society for Peace Studies and Practice. All rights reserved.
        </p>
      </div>
    </div>
  );
}
