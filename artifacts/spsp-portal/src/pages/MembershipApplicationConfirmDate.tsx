import { useEffect, useState } from "react";
import { useParams } from "wouter";
import { SlidingTopBanner } from "@/components/SlidingTopBanner";
import { PublicHeader } from "@/components/PublicHeader";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Sparkles,
  User,
  XCircle,
} from "lucide-react";

interface DateConfirmApplication {
  id: string;
  fullName: string;
  email: string;
  membershipCategory: string;
  status: string;
  approvedAt: string | null;
  availableDateOptions: string[];
  confirmedDate: string | null;
  dateConfirmedAt: string | null;
}

export default function MembershipApplicationConfirmDate() {
  const params = useParams<{ token: string }>();
  const token = params?.token || "";
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [application, setApplication] = useState<DateConfirmApplication | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setNotFound(true);
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const res = await fetch(`/api/membership-applications/confirm-date/${encodeURIComponent(token)}`);
        if (!res.ok) {
          setNotFound(true);
          return;
        }
        const data = await res.json();
        const app: DateConfirmApplication | undefined = data.application;
        if (!app) {
          setNotFound(true);
          return;
        }
        setApplication(app);
        setSelectedDate(app.confirmedDate || app.availableDateOptions?.[0] || "");
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [token]);

  const handleConfirmOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!application || !selectedDate.trim()) {
      toast({ title: "Please choose one of the approved date options", variant: "destructive" });
      return;
    }

    const isEditMode = Boolean(application.confirmedDate);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/membership-applications/confirm-date/${encodeURIComponent(token)}`, {
        method: isEditMode ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedDate: selectedDate.trim() }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast({
          title: "Could Not Save Selection",
          description: data.error || "Unable to confirm your selected date.",
          variant: "destructive",
        });
        return;
      }

      if (data.application) {
        setApplication(data.application);
        setSelectedDate(data.application.confirmedDate || selectedDate);
      }
      toast({
        title: isEditMode ? "Selected Date Updated!" : "Date Confirmed!",
        description: data.message,
      });
    } catch {
      toast({
        title: "Network Error",
        description: "Unable to save your selection right now. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const hasConfirmed = Boolean(application?.confirmedDate);
  const options = application?.availableDateOptions || [];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <SlidingTopBanner />

      <PublicHeader
        variant="navy"
        mode="standalone"
        subtitle="Approval & Training Date Selection"
        maxWidthClass="max-w-4xl"
      />

      <main className="flex-1 max-w-2xl mx-auto w-full p-4 sm:p-6 md:py-10">
        {loading ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200 shadow-sm flex flex-col items-center justify-center gap-3 text-slate-600">
            <Loader2 className="h-8 w-8 animate-spin text-[#071e50]" />
            <p className="text-sm font-medium">Loading your approved date options...</p>
          </div>
        ) : notFound || !application ? (
          <div className="bg-white rounded-2xl p-8 sm:p-10 border border-slate-200 shadow-lg text-center space-y-4">
            <div className="h-16 w-16 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <XCircle className="h-8 w-8" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Confirmation Link Unavailable</h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              This date-confirmation link is invalid or expired. Please open the exact link sent in your approval email from the SPSP National Secretariat.
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-[#071e50] via-[#0b2b6f] to-[#071e50] text-white p-6 sm:p-8 space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/30 text-amber-300 text-xs font-bold uppercase tracking-wider">
                <Sparkles className="h-3.5 w-3.5" />
                Application Approved • Next Step
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-white font-serif">
                Confirm Your Preferred Training / Induction Date
              </h1>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                Select one of the scheduled dates decided by the SPSP National Secretariat Admin for your cohort.
              </p>
            </div>

            <form onSubmit={handleConfirmOrUpdate} className="p-5 sm:p-8 space-y-6">
              {/* Applicant Summary */}
              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 flex items-center gap-1.5">
                    <User className="h-4 w-4 text-[#071e50]" />
                    {application.fullName}
                  </span>
                  <Badge variant="outline" className="bg-blue-50 text-blue-800 border-blue-200">
                    {application.membershipCategory}
                  </Badge>
                </div>
                <div className="text-slate-600">
                  Registered Email: <span className="font-medium text-slate-800">{application.email}</span>
                </div>
                <div className="text-xs text-slate-500 font-mono">Ref: {application.id}</div>
              </div>

              {hasConfirmed && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs sm:text-sm">
                    <div className="font-bold text-emerald-900 flex items-center gap-2 flex-wrap">
                      <span>Confirmed Date: {application.confirmedDate}</span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold uppercase">
                        <Edit3 className="h-3 w-3" /> Edit Mode
                      </span>
                    </div>
                    <p className="text-emerald-800">
                      Your choice has been recorded. Duplicate confirmations are disabled; if you need to change your date, select a different option below and save changes.
                    </p>
                  </div>
                </div>
              )}

              {options.length === 0 ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs sm:text-sm text-amber-900 flex items-start gap-2.5">
                  <Clock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    The Admin has not published selectable date options for your application yet. Please check back once your options email arrives.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
                    Approved Date Options (Select One) *
                  </label>
                  <div className="space-y-2.5">
                    {options.map((opt) => {
                      const active = selectedDate === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setSelectedDate(opt)}
                          className={`w-full min-h-[52px] text-left p-4 rounded-xl border-2 transition-all flex items-center justify-between gap-3 ${
                            active
                              ? "border-[#071e50] bg-blue-50/70 shadow-sm"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                active ? "border-[#071e50] bg-[#071e50]" : "border-slate-300 bg-white"
                              }`}
                            >
                              {active && <span className="h-2 w-2 rounded-full bg-white" />}
                            </span>
                            <span className="font-semibold text-sm text-slate-900 break-words">{opt}</span>
                          </div>
                          <Calendar className={`h-4 w-4 shrink-0 ${active ? "text-[#071e50]" : "text-slate-400"}`} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting || options.length === 0 || !selectedDate}
                className="w-full min-h-[48px] bg-[#071e50] hover:bg-[#0b2b6f] text-white font-bold rounded-xl text-sm shadow-md"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {hasConfirmed ? "Saving Updated Date..." : "Confirming Date..."}
                  </>
                ) : hasConfirmed ? (
                  "Save Updated Date Selection"
                ) : (
                  "Confirm Selected Date"
                )}
              </Button>
            </form>
          </div>
        )}
      </main>

      <footer className="bg-white border-t border-slate-200 py-5 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Society for Peace Studies and Practice (SPSP) National Secretariat.
      </footer>
    </div>
  );
}
