import { useState, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { useAuth } from "@/components/SupabaseAuthProvider";
import { EditModeBanner, DuplicateConflictBanner } from "@/components/DuplicateSubmissionNotice";
import { getInitialEditToken, persistEditToken, syncEditTokenToUrl } from "@/lib/editTokenStorage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import {
  ArrowLeft,
  GraduationCap,
  Download,
  CheckCircle2,
  Send,
  Loader2,
  PlusCircle,
  Copy,
  Mail,
  FileText,
  User,
  Phone,
  Sparkles,
  MessageCircle,
  Award,
  Eye,
  RotateCcw,
  Check
} from "lucide-react";
import { authFetch } from "@/lib/authFetch";

const API_BASE = "/api";
const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
const CONF_EDIT_TOKEN_KEY = "spsp_conference_edit_token";

const CONFERENCE_ROLES = [
  { id: "presenter", label: "Paper Presenter", defaultPaper: "" },
  { id: "speaker", label: "Keynote / Guest Speaker", defaultPaper: "Keynote Address: 20th SPSP Annual Conference" },
  { id: "panelist", label: "Panelist / Discussant", defaultPaper: "Panel Discussion: Contemporary Peace & Security Architecture" },
  { id: "chair", label: "Session Chair", defaultPaper: "Scientific Session Leadership & Moderation" },
  { id: "delegate", label: "Conference Delegate / Attendee", defaultPaper: "General Participation: 20th SPSP Annual National Conference" },
  { id: "loc", label: "LOC / Organizing Committee", defaultPaper: "Service on the 20th SPSP Local Organizing Committee" },
];

interface CreatedCertificate {
  id: string;
  fullName: string;
  email: string | null;
  paperTitle: string;
  institution: string | null;
  verificationCode: string;
  verificationUrl: string;
  downloadToken: string;
  pdfUrl?: string | null;
}

export default function ConferenceNewCertificate() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const isSuperAdmin = isAdmin;

  const [form, setForm] = useState({
    fullName: "",
    role: "presenter",
    paperTitle: "",
    email: "",
    phone: "",
    sendEmail: true,
  });

  const [loading, setLoading] = useState(false);
  const [createdCert, setCreatedCert] = useState<CreatedCertificate | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showPreview, setShowPreview] = useState(true);
  const [editToken, setEditToken] = useState<string | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [duplicateConflict, setDuplicateConflict] = useState<{
    message: string;
    canResendEditLink?: boolean;
  } | null>(null);
  const [resendingLink, setResendingLink] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  const isEditMode = !isSuperAdmin && Boolean(editToken);

  useEffect(() => {
    if (isSuperAdmin) return;
    const token = getInitialEditToken(CONF_EDIT_TOKEN_KEY);
    if (!token) return;
    setLoadingExisting(true);
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/conference/participants/submission/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = await res.json();
        const p = data.participant;
        if (!p) return;
        setEditToken(token);
        setForm((prev) => ({
          ...prev,
          fullName: p.fullName || "",
          email: p.email || "",
          paperTitle: p.paperTitle || "",
        }));
      } catch {
        // Ignore unavailable token
      } finally {
        setLoadingExisting(false);
      }
    })();
  }, [isSuperAdmin]);

  const handleResendEditLink = async () => {
    if (!form.email.trim()) return;
    setResendingLink(true);
    try {
      const res = await fetch(`${API_BASE}/conference/participants/resend-edit-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.email.trim().toLowerCase() }),
      });
      const data = await res.json();
      if (res.ok) {
        setResendSent(true);
        toast({ title: "Edit Link Sent", description: data.message });
      } else {
        toast({ title: data.error || "Failed to send edit link", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error sending edit link", variant: "destructive" });
    } finally {
      setResendingLink(false);
    }
  };

  const handleNameChange = (val: string) => {
    setForm(prev => ({
      ...prev,
      fullName: val,
    }));
  };

  const handleRoleChange = (roleId: string) => {
    const roleObj = CONFERENCE_ROLES.find(r => r.id === roleId);
    setForm(prev => ({
      ...prev,
      role: roleId,
      paperTitle: !prev.paperTitle.trim() && roleObj?.defaultPaper ? roleObj.defaultPaper : prev.paperTitle,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const finalName = form.fullName.trim();
    const finalPaper = form.paperTitle.trim() || "Active Participant: 20th SPSP Annual National Conference & General Assembly";

    if (!finalName) {
      toast({
        title: "Validation Error",
        description: "Participant Full Name is required.",
        variant: "destructive",
      });
      return;
    }

    setLoading(true);
    setDuplicateConflict(null);
    try {
      const endpoint = isEditMode
        ? `${API_BASE}/conference/participants/submission/${encodeURIComponent(editToken!)}`
        : `${API_BASE}/conference/participants`;
      const res = await authFetch(endpoint, {
        method: isEditMode ? "PATCH" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          fullName: finalName,
          paperTitle: finalPaper,
          email: form.email.trim() || null,
          institution: null,
          sendEmail: form.sendEmail && Boolean(form.email.trim()),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const participant = data.participant || data;
        const returnedToken = data.editToken || participant?.editToken || editToken;
        if (!isSuperAdmin && returnedToken) {
          persistEditToken(CONF_EDIT_TOKEN_KEY, returnedToken);
          syncEditTokenToUrl(returnedToken);
          setEditToken(returnedToken);
        }
        setCreatedCert(participant);
        toast({
          title: isEditMode ? "Registration Updated Successfully!" : "Certificate Issued Successfully!",
          description: `Verification Code: ${participant.verificationCode}`,
        });
      } else {
        const err = await res.json().catch(() => ({}));
        if (res.status === 409) {
          setDuplicateConflict({
            message:
              err.error ||
              "A conference registration already exists for this email or paper. Only editing is allowed.",
            canResendEditLink: Boolean(err.canResendEditLink),
          });
          setResendSent(false);
        }
        toast({
          title: res.status === 409 ? "Already Registered (Edit Only)" : "Registration Failed",
          description: err.error || "Unable to register participant or generate certificate.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({
        title: "Network Error",
        description: err.message || "Failed to reach server.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleCopyLink = (url: string) => {
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
    toast({ title: "Public verification link copied to clipboard!" });
  };

  const handleShareWhatsApp = (cert: CreatedCertificate) => {
    const verifyUrl = cert.verificationUrl || `${window.location.origin}/conference/verify/${cert.verificationCode}`;
    const downloadUrl = `/api/conference/download/${cert.downloadToken}`;
    const fullDownloadUrl = `${window.location.origin}${downloadUrl}`;

    const message = `*Society for Peace Studies and Practice (SPSP)*\n_20th Annual National Conference & General Assembly_\n\nDear *${cert.fullName}*,\n\nCongratulations on your active participation and contribution to the 20th SPSP Annual National Conference!\n\n📄 *Presentation / Role:* ${cert.paperTitle}\n🔐 *Verification Code:* ${cert.verificationCode}\n\n🔗 *Verify Online:* ${verifyUrl}\n📥 *Direct PDF Download:* ${fullDownloadUrl}\n\n_National Secretariat, Society for Peace Studies and Practice (SPSP)_`;

    navigator.clipboard.writeText(message);
    toast({ title: "WhatsApp broadcast notification copied to clipboard!" });

    const phoneClean = form.phone.replace(/[^0-9]/g, "");
    const waUrl = phoneClean
      ? `https://api.whatsapp.com/send?phone=${phoneClean}&text=${encodeURIComponent(message)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;

    window.open(waUrl, "_blank");
  };

  const resetForm = () => {
    setForm({
      fullName: "",
      role: "presenter",
      paperTitle: "",
      email: "",
      phone: "",
      sendEmail: true,
    });
    setCreatedCert(null);
  };

  const pageContent = (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Navigation / Header - Only shown for Super Admin rextofiz@gmail.com */}
      {isSuperAdmin && (
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <Link href="/admin/conference/participants">
              <Button variant="ghost" size="sm" className="gap-1.5 text-slate-600 hover:text-slate-900">
                <ArrowLeft className="h-4 w-4" />
                Back to Conference Roster
              </Button>
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/admin/conference/bulk">
              <Button variant="outline" size="sm" className="gap-1.5 text-xs border-slate-300">
                Switch to Bulk Upload
              </Button>
            </Link>
          </div>
        </div>
      )}

      {/* Page Title & Context Banner - SPSP Branded Header with Bold Crest */}
      <div className="relative overflow-hidden bg-gradient-to-br from-[#07363d] via-[#0b4d57] to-[#041d22] text-white rounded-3xl p-6 sm:p-8 md:p-10 shadow-2xl border-b-4 border-amber-400">
        {/* Subtle decorative background glows */}
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-teal-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col sm:flex-row items-center sm:items-start gap-6 text-center sm:text-left">
          {/* SPSP Crest - Featuring Boldly */}
          <div className="shrink-0">
            <div className="h-24 w-24 sm:h-28 sm:w-28 md:h-32 md:w-32 rounded-2xl bg-white p-2.5 shadow-2xl border-2 border-amber-400 ring-4 ring-amber-400/20 flex items-center justify-center transition-transform hover:scale-105 duration-200">
              <img
                src={`${basePath}/spsp_crest.png`}
                alt="SPSP Official Crest"
                className="h-full w-full object-contain filter drop-shadow-md"
              />
            </div>
          </div>

          {/* Heading Content */}
          <div className="space-y-2 flex-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 font-extrabold text-xs sm:text-sm uppercase tracking-wider">
              <span className="h-2 w-2 rounded-full bg-amber-400 animate-pulse" />
              20th Annual National Conference 2026
            </div>
            <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black text-white font-serif tracking-tight leading-tight">
              Conference Registration Form
            </h1>
            <p className="text-sm sm:text-base md:text-lg text-amber-200/95 font-medium italic pt-1">
              Theme: <span className="font-bold text-white not-italic">"Security Governance and Global Uncertainties"</span>
            </p>
          </div>
        </div>
      </div>

      {/* Success Card on Completion */}
      {createdCert ? (
        <div className="bg-white rounded-3xl border-2 border-emerald-500/50 p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-start justify-between flex-wrap gap-4">
            <div className="flex items-start gap-4">
              <div className="h-12 w-12 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 shadow-inner">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 bg-emerald-100 px-3 py-1 rounded-full">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                  Participant Registered &amp; Certificate Generated
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 font-serif">{createdCert.fullName}</h2>
                <p className="text-xs sm:text-sm text-slate-600 italic">"{createdCert.paperTitle}"</p>
              </div>
            </div>

            <Badge variant="outline" className="font-mono text-sm px-3.5 py-1.5 bg-teal-50 border-teal-300 text-teal-900 font-bold">
              {createdCert.verificationCode}
            </Badge>
          </div>

          {/* Credential Details Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 font-semibold block uppercase tracking-wider text-[10px]">Verification Code</span>
              <span className="font-mono font-bold text-teal-900 text-sm mt-0.5 block">{createdCert.verificationCode}</span>
            </div>
            <div>
              <span className="text-slate-500 font-semibold block uppercase tracking-wider text-[10px]">Registration Status</span>
              <span className="text-emerald-700 font-bold mt-0.5 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Verified &amp; Issued
              </span>
            </div>
            <div>
              <span className="text-slate-500 font-semibold block uppercase tracking-wider text-[10px]">Email Dispatch</span>
              <span className="text-slate-800 font-medium mt-0.5 flex items-center gap-1">
                <Send className="h-3 w-3 text-emerald-600" />
                {createdCert.email ? `Queued for ${createdCert.email}` : "No email registered"}
              </span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <a
              href={`/api/conference/download/${createdCert.downloadToken}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-xl bg-teal-800 hover:bg-teal-900 text-white font-bold text-sm shadow-md transition-all hover:scale-[1.01]"
            >
              <Download className="h-4 w-4" />
              Download Certificate PDF
            </a>

            <Button
              variant="outline"
              onClick={() => handleCopyLink(createdCert.verificationUrl || `${window.location.origin}/conference/verify/${createdCert.verificationCode}`)}
              className="h-11 px-4 gap-2 text-slate-700 border-slate-300 rounded-xl"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? "Copied!" : "Copy Link"}
            </Button>

            <Button
              onClick={() => handleShareWhatsApp(createdCert)}
              className="h-11 px-4 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-sm"
            >
              <MessageCircle className="h-4 w-4" />
              Share on WhatsApp
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowPreview(!showPreview)}
              className="text-xs text-slate-500 hover:text-slate-900 ml-auto"
            >
              <Eye className="h-3.5 w-3.5 mr-1" />
              {showPreview ? "Hide Preview" : "Show Preview"}
            </Button>
          </div>

          {/* Embedded Live Preview */}
          {showPreview && (
            <div className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-100 p-2 shadow-inner">
              <div className="bg-slate-200 px-3 py-1.5 text-xs text-slate-600 flex items-center justify-between font-mono rounded-t-lg">
                <span>Certificate Viewer ({createdCert.verificationCode})</span>
                <span>Official SPSP Digital Credential</span>
              </div>
              <iframe
                src={`/api/conference/download/${createdCert.downloadToken}#toolbar=0`}
                title="Conference Certificate Preview"
                className="w-full h-[480px] bg-white rounded-lg border border-slate-300"
              />
            </div>
          )}

          {/* Footer Options */}
          <div className="border-t border-slate-200 pt-5 flex items-center justify-between flex-wrap gap-3">
            {isSuperAdmin ? (
              <Button onClick={resetForm} variant="outline" className="gap-2 text-teal-800 border-teal-300 hover:bg-teal-50 font-bold">
                <PlusCircle className="h-4 w-4" />
                Register Another Participant
              </Button>
            ) : (
              <Button
                type="button"
                onClick={() => setCreatedCert(null)}
                variant="outline"
                className="gap-2 text-teal-800 border-teal-300 hover:bg-teal-50 font-bold"
              >
                <RotateCcw className="h-4 w-4" />
                Edit Registration Details
              </Button>
            )}

            {isSuperAdmin && (
              <Link href="/admin/conference/participants">
                <Button variant="ghost" className="text-slate-600 hover:text-slate-900">
                  Return to Conference Roster
                </Button>
              </Link>
            )}
          </div>
        </div>
      ) : (
        /* Main Conference Registration Form */
        <form onSubmit={handleSubmit} className="bg-white rounded-3xl border border-border shadow-md overflow-hidden space-y-0">
          <div className="p-6 sm:p-8 md:p-10 space-y-8">
            {loadingExisting && (
              <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
                Loading your existing conference registration...
              </div>
            )}
            {isEditMode && <EditModeBanner />}
            {duplicateConflict && (
              <DuplicateConflictBanner
                message={duplicateConflict.message}
                email={form.email}
                canResendEditLink={duplicateConflict.canResendEditLink}
                onResendEditLink={handleResendEditLink}
                resending={resendingLink}
                resendSent={resendSent}
              />
            )}

            {/* Section 1: Participant Identity */}
            <div className="space-y-4">
              <div className="border-b border-border pb-2 flex items-center justify-between">
                <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <User className="h-4 w-4 text-teal-700" />
                  1. Participant Identification
                </h3>
                <span className="text-xs text-muted-foreground">* Required fields</span>
              </div>

              {/* Full Name */}
              <div className="space-y-2">
                <Label htmlFor="fullName" className="text-slate-900 font-semibold flex items-center gap-1.5 text-sm">
                  Participant Full Name (No Titles/Honorifics) *
                </Label>
                <Input
                  id="fullName"
                  placeholder="e.g. Firstname Middlename Lastname (no Dr, Prof, Barr, etc.)"
                  value={form.fullName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  required
                  className="h-11 text-base bg-white border-slate-300 focus-visible:ring-teal-600"
                />
                <p className="text-xs text-muted-foreground">
                  SPSP statutory certificates strictly do not bear titles or honorifics. Enter official legal names only.
                </p>
              </div>

              {/* Contact Grid: Phone & Email (Institution Removed) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Phone / WhatsApp */}
                <div className="space-y-2">
                  <Label htmlFor="phone" className="text-slate-900 font-semibold flex items-center gap-1.5 text-sm">
                    <Phone className="h-4 w-4 text-teal-700" />
                    Phone / WhatsApp Number
                  </Label>
                  <Input
                    id="phone"
                    placeholder="e.g. +234 803 123 4567"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="h-11 text-sm bg-white border-slate-300 focus-visible:ring-teal-600"
                  />
                </div>

                {/* Email Address (Clean placeholder, old participant@university.edu.ng removed) */}
                <div className="space-y-2">
                  <Label htmlFor="email" className="text-slate-900 font-semibold flex items-center gap-1.5 text-sm">
                    <Mail className="h-4 w-4 text-teal-700" />
                    Email Address <span className="text-xs text-muted-foreground font-normal">(For instant delivery)</span>
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="Enter email address"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="h-11 text-sm bg-white border-slate-300 focus-visible:ring-teal-600"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Conference Participation Details (Attendance Mode Removed) */}
            <div className="space-y-4 pt-2">
              <div className="border-b border-border pb-2">
                <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <Award className="h-4 w-4 text-teal-700" />
                  2. Conference Participation &amp; Presentation Details
                </h3>
              </div>

              {/* Conference Role */}
              <div className="space-y-2">
                <Label className="text-slate-900 font-semibold text-sm">
                  Conference Role / Participation Type
                </Label>
                <Select value={form.role} onValueChange={handleRoleChange}>
                  <SelectTrigger className="h-11 text-sm bg-white border-slate-300 focus:ring-teal-600">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONFERENCE_ROLES.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Paper Title */}
              <div className="space-y-2">
                <Label htmlFor="paperTitle" className="text-slate-900 font-semibold flex items-center gap-1.5 text-sm">
                  <FileText className="h-4 w-4 text-teal-700" />
                  Paper Title / Presentation Topic / Role Description *
                </Label>
                <Textarea
                  id="paperTitle"
                  placeholder="e.g. Assessing Multi-Agency Conflict Resolution Paradigms in Sub-Saharan Governance"
                  value={form.paperTitle}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setForm({ ...form, paperTitle: e.target.value })}
                  required
                  rows={3}
                  className="text-sm bg-white border-slate-300 focus-visible:ring-teal-600 resize-none"
                />
                <p className="text-xs text-muted-foreground">
                  This text will be printed verbatim as the acknowledged research paper or participation citation on the certificate.
                </p>
              </div>
            </div>

            {/* Section 3: Delivery Options */}
            <div className="space-y-3 pt-2">
              <div className="border-b border-border pb-2">
                <h3 className="font-bold text-base text-foreground flex items-center gap-2">
                  <Send className="h-4 w-4 text-teal-700" />
                  3. Certificate Issuance &amp; Dispatch
                </h3>
              </div>

              {form.email.trim() ? (
                <div className="bg-teal-50/70 border border-teal-200 rounded-xl p-4 flex items-center gap-3">
                  <input
                    id="sendEmail"
                    type="checkbox"
                    checked={form.sendEmail}
                    onChange={(e) => setForm({ ...form, sendEmail: e.target.checked })}
                    className="h-4 w-4 rounded border-teal-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                  />
                  <Label htmlFor="sendEmail" className="text-xs sm:text-sm text-slate-800 font-medium cursor-pointer">
                    Automatically transmit certificate download link and verification code to <strong className="text-teal-900">{form.email.trim()}</strong> upon creation
                  </Label>
                </div>
              ) : (
                <p className="text-xs text-slate-500 italic">
                  Add an email address above to enable automatic email dispatch of the certificate upon registration.
                </p>
              )}
            </div>

          </div>

          {/* Footer Submission Bar */}
          <div className="bg-slate-50 px-6 sm:px-8 md:px-10 py-5 border-t border-border flex items-center justify-between gap-4">
            {isSuperAdmin ? (
              <Link href="/admin/conference/participants">
                <Button type="button" variant="ghost" className="text-slate-600">
                  Cancel
                </Button>
              </Link>
            ) : !isEditMode ? (
              <Button type="button" variant="ghost" onClick={resetForm} className="text-slate-500 hover:text-slate-800 gap-1.5">
                <RotateCcw className="h-4 w-4" />
                Clear Form
              </Button>
            ) : (
              <span className="text-xs text-slate-500">Editing your single conference entry</span>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="w-full sm:w-auto min-h-[48px] bg-teal-800 hover:bg-teal-900 text-white font-bold px-8 h-12 gap-2 shadow-md text-sm sm:ml-auto"
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" />
                  {isEditMode ? "Saving Updated Details..." : "Registering & Generating Certificate PDF..."}
                </>
              ) : (
                <>
                  <GraduationCap className="h-5 w-5" />
                  {isEditMode ? "Save Updated Conference Details" : "Register Participant & Issue Certificate"}
                </>
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  );

  // If superadmin (rextofiz@gmail.com), render inside AdminLayout with full navigation
  if (isSuperAdmin) {
    return <AdminLayout>{pageContent}</AdminLayout>;
  }

  // Isolated standalone view for all shared recipients and non-superadmin users
  return (
    <div className="min-h-screen bg-slate-100 py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
      {pageContent}
      {/* Official SPSP Standalone Footer without any site navigation links */}
      <div className="text-center mt-8 text-slate-500 text-xs">
        <p>&copy; 2026 Society for Peace Studies and Practice (SPSP). All rights reserved.</p>
        <p className="mt-1 text-teal-800 font-semibold">20th Annual National Conference &amp; General Assembly</p>
      </div>
    </div>
  );
}
