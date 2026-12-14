import { AlertTriangle, CheckCircle2, Edit3, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";

interface EditModeBannerProps {
  title?: string;
  description?: string;
  tone?: "light" | "dark";
}

export function EditModeBanner({
  title = "Edit Mode — Existing Submission Loaded",
  description = "To prevent duplicate entries, SPSP allows only one submission per applicant. Update your existing details below and save your changes.",
  tone = "light",
}: EditModeBannerProps) {
  const isDark = tone === "dark";
  return (
    <div
      className={`rounded-xl border p-4 flex items-start gap-3 text-xs sm:text-sm ${
        isDark
          ? "bg-sky-950/60 border-sky-500/40 text-sky-100"
          : "bg-sky-50 border-sky-200 text-sky-950"
      }`}
    >
      <Edit3 className={`h-5 w-5 shrink-0 mt-0.5 ${isDark ? "text-sky-400" : "text-sky-700"}`} />
      <div className="space-y-1">
        <div className="font-bold flex items-center gap-2 flex-wrap">
          <span>{title}</span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${
              isDark ? "bg-sky-500/20 text-sky-300" : "bg-sky-100 text-sky-800"
            }`}
          >
            <CheckCircle2 className="h-3 w-3" /> Single Submission Active
          </span>
        </div>
        <p className={isDark ? "text-sky-200/90 leading-relaxed" : "text-sky-800 leading-relaxed"}>
          {description}
        </p>
      </div>
    </div>
  );
}

interface DuplicateConflictBannerProps {
  message: string;
  email?: string;
  canResendEditLink?: boolean;
  onResendEditLink?: () => void;
  resending?: boolean;
  resendSent?: boolean;
  tone?: "light" | "dark";
}

export function DuplicateConflictBanner({
  message,
  email,
  canResendEditLink = false,
  onResendEditLink,
  resending = false,
  resendSent = false,
  tone = "light",
}: DuplicateConflictBannerProps) {
  const isDark = tone === "dark";
  return (
    <div
      className={`rounded-xl border p-4 space-y-3 text-xs sm:text-sm ${
        isDark
          ? "bg-amber-950/60 border-amber-500/50 text-amber-100"
          : "bg-amber-50 border-amber-300 text-amber-950"
      }`}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className={`h-5 w-5 shrink-0 mt-0.5 ${isDark ? "text-amber-400" : "text-amber-700"}`} />
        <div className="space-y-1 flex-1">
          <div className="font-bold">Existing Submission Detected (Duplicate Blocked)</div>
          <p className={isDark ? "text-amber-200/90 leading-relaxed" : "text-amber-900 leading-relaxed"}>
            {message}
          </p>
        </div>
      </div>

      {canResendEditLink && onResendEditLink && (
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pl-8">
          <Button
            type="button"
            size="sm"
            disabled={resending || resendSent}
            onClick={onResendEditLink}
            className="w-full sm:w-auto min-h-[40px] bg-amber-600 hover:bg-amber-500 text-white font-semibold"
          >
            {resending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Sending Private Edit Link...
              </>
            ) : resendSent ? (
              <>
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Edit Link Sent to {email || "Your Email"}
              </>
            ) : (
              <>
                <Mail className="h-4 w-4 mr-2" />
                Email Me My Private Edit Link
              </>
            )}
          </Button>
          {resendSent && (
            <span className={`text-xs ${isDark ? "text-emerald-300" : "text-emerald-700"} font-medium`}>
              Check your inbox and open the link to edit your existing form.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
