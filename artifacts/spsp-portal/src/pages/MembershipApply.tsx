import { useState, useRef, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { SlidingTopBanner } from "@/components/SlidingTopBanner";
import { PublicHeader } from "@/components/PublicHeader";
import { useAuth } from "@/components/SupabaseAuthProvider";
import { EditModeBanner, DuplicateConflictBanner } from "@/components/DuplicateSubmissionNotice";
import { getInitialEditToken, persistEditToken, syncEditTokenToUrl } from "@/lib/editTokenStorage";
import {
  Upload,
  X,
  CheckCircle2,
  Clock,
  Building2,
  ArrowRight,
  Sparkles,
  Phone,
  Mail,
  User,
  FileText,
  GraduationCap,
  MapPin,
  Receipt,
  Copy,
  Check,
  AlertCircle,
  Home as HomeIcon,
  Calendar,
  Edit3,
  Loader2,
} from "lucide-react";

const JOIN_EDIT_TOKEN_KEY = "spsp_join_edit_token";

type ApplicationCategory = "Student Member" | "Associate Member" | "Full Member";

const CATEGORY_TIERS: Array<{
  value: ApplicationCategory;
  label: string;
  fee: number;
  summary: string;
}> = [
  {
    value: "Student Member",
    label: "Student Member (SM)",
    fee: 15000,
    summary: "Undergraduate & postgraduate students in Peace, Security, Strategic, or Conflict Studies.",
  },
  {
    value: "Associate Member",
    label: "Associate Member (AM)",
    fee: 50000,
    summary: "Early-to-mid career practitioners advancing in conflict transformation and mediation.",
  },
  {
    value: "Full Member",
    label: "Full Member (FM)",
    fee: 70000,
    summary: "Certified practitioners, scholars, and professionals actively engaged in peacebuilding.",
  },
];

export default function MembershipApply() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    membershipCategory: "Associate Member" as ApplicationCategory,
    organization: "",
    qualificationSummary: "",
    city: "",
    state: "",
    paymentReference: "",
    paymentDate: "",
  });

  const [evidenceDataUrl, setEvidenceDataUrl] = useState<string>("");
  const [evidenceMeta, setEvidenceMeta] = useState<{
    name: string;
    mime: string;
    sizeKb: number;
  } | null>(null);
  const [existingEvidencePath, setExistingEvidencePath] = useState<string | null>(null);
  const [editToken, setEditToken] = useState<string | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [loadedApplication, setLoadedApplication] = useState<any | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{
    message: string;
    canResendEditLink?: boolean;
  } | null>(null);
  const [resendingLink, setResendingLink] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [copiedAcct, setCopiedAcct] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    applicationId: string;
    emailSent: boolean;
    message: string;
    amountPaid: number;
    isEdit?: boolean;
  } | null>(null);

  const isEditMode = Boolean(editToken);

  useEffect(() => {
    const token = getInitialEditToken(JOIN_EDIT_TOKEN_KEY);
    if (!token) return;
    setLoadingExisting(true);
    (async () => {
      try {
        const res = await fetch(`/api/membership-applications/by-token/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = await res.json();
        const app = data.application;
        if (!app) return;
        setEditToken(token);
        setLoadedApplication(app);
        setExistingEvidencePath(app.paymentEvidencePath || null);
        setFormData({
          fullName: app.fullName || "",
          email: app.email || "",
          phone: app.phone || "",
          membershipCategory: (app.membershipCategory as ApplicationCategory) || "Associate Member",
          organization: app.organization || "",
          qualificationSummary: app.qualificationSummary || "",
          city: app.city || "",
          state: app.state || "",
          paymentReference: app.paymentReference || "",
          paymentDate: app.paymentDate || "",
        });
      } catch {
        // Ignore unavailable stored token
      } finally {
        setLoadingExisting(false);
      }
    })();
  }, []);

  const activeTier =
    CATEGORY_TIERS.find((t) => t.value === formData.membershipCategory) || CATEGORY_TIERS[1];

  const handleCopyAccount = () => {
    navigator.clipboard.writeText("2009241840");
    setCopiedAcct(true);
    setTimeout(() => setCopiedAcct(false), 2000);
    toast({ title: "Account number copied (2009241840)" });
  };

  const handleEvidenceUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp", "application/pdf"];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast({
        title: "Unsupported file type",
        description: "Please upload a JPG, PNG, WebP image or a PDF payment receipt.",
        variant: "destructive",
      });
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      toast({
        title: "File too large",
        description: "Payment evidence file must be under 8 MB.",
        variant: "destructive",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      setEvidenceDataUrl(result);
      setEvidenceMeta({
        name: file.name,
        mime: file.type.toLowerCase(),
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
      });
      toast({ title: "Payment evidence attached" });
    };
    reader.readAsDataURL(file);
  };

  const clearEvidence = () => {
    setEvidenceDataUrl("");
    setEvidenceMeta(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleResendEditLink = async () => {
    if (!formData.email.trim()) return;
    setResendingLink(true);
    try {
      const res = await fetch("/api/membership-applications/resend-edit-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: formData.email.trim().toLowerCase() }),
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.fullName.trim() || !formData.email.trim() || !formData.phone.trim()) {
      toast({
        title: "Missing required details",
        description: "Please enter your Full Name, Email Address, and Phone / WhatsApp Number.",
        variant: "destructive",
      });
      return;
    }

    if (!isEditMode && !evidenceDataUrl) {
      toast({
        title: "Payment Evidence Required",
        description: "Please upload your payment receipt or bank transfer slip before submitting.",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    setDuplicateConflict(null);
    try {
      const endpoint = isEditMode
        ? `/api/membership-applications/by-token/${encodeURIComponent(editToken!)}`
        : "/api/membership-applications";

      const res = await fetch(endpoint, {
        method: isEditMode ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditMode
            ? {
                fullName: formData.fullName.trim(),
                phone: formData.phone.trim(),
                membershipCategory: formData.membershipCategory,
                organization: formData.organization.trim() || null,
                qualificationSummary: formData.qualificationSummary.trim() || null,
                city: formData.city.trim() || null,
                state: formData.state.trim() || null,
                paymentReference: formData.paymentReference.trim() || null,
                paymentDate: formData.paymentDate.trim() || null,
                amountPaid: activeTier.fee,
                ...(evidenceDataUrl ? { paymentEvidenceDataUrl: evidenceDataUrl } : {}),
              }
            : {
                ...formData,
                fullName: formData.fullName.trim(),
                email: formData.email.trim().toLowerCase(),
                phone: formData.phone.trim(),
                organization: formData.organization.trim() || null,
                qualificationSummary: formData.qualificationSummary.trim() || null,
                city: formData.city.trim() || null,
                state: formData.state.trim() || null,
                paymentReference: formData.paymentReference.trim() || null,
                paymentDate: formData.paymentDate.trim() || null,
                amountPaid: activeTier.fee,
                paymentEvidenceDataUrl: evidenceDataUrl,
              },
        ),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setDuplicateConflict({
            message:
              data.error ||
              "An application for this email address already exists. Duplicate submissions are not allowed.",
            canResendEditLink: Boolean(data.canResendEditLink),
          });
          setResendSent(false);
        }
        toast({
          title: res.status === 409 ? "Already Registered (Edit Only)" : "Submission Failed",
          description: data.error || "Unable to submit membership application.",
          variant: "destructive",
        });
        return;
      }

      const returnedToken = data.editToken || data.application?.editToken || editToken;
      if (returnedToken) {
        persistEditToken(JOIN_EDIT_TOKEN_KEY, returnedToken);
        syncEditTokenToUrl(returnedToken);
        setEditToken(returnedToken);
      }
      if (data.application) {
        setLoadedApplication(data.application);
        setExistingEvidencePath(data.application.paymentEvidencePath || existingEvidencePath);
      }

      setSubmittedResult({
        applicationId: data.application?.id || "",
        emailSent: Boolean(data.emailSent),
        message: data.message,
        amountPaid: data.application?.amountPaid ?? activeTier.fee,
        isEdit: isEditMode,
      });
      toast({
        title: isEditMode ? "Application Updated!" : "Application Submitted!",
        description: isEditMode
          ? "Your existing membership application changes have been saved."
          : data.emailSent
          ? `Confirmation email sent to ${formData.email.trim().toLowerCase()}`
          : "Your application has been received by the Secretariat.",
      });
    } catch {
      toast({
        title: "Network Error",
        description: "Failed to submit application. Please check your connection and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      <SlidingTopBanner />

      <PublicHeader
        variant="navy"
        mode="standalone"
        subtitle="Prospective Membership Portal"
        backHref={isAdmin ? "/" : undefined}
        backLabel={isAdmin ? "Back to Home" : undefined}
        maxWidthClass="max-w-4xl"
      />

      <main className="flex-1 max-w-3xl mx-auto w-full p-4 sm:p-6 md:py-10">
        {submittedResult ? (
          <div className="bg-white rounded-2xl p-8 sm:p-10 shadow-lg border border-slate-200 text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
            <div className="h-20 w-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <div className="space-y-2">
              <div className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                Application &amp; Payment Evidence Received
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                Thank You, {formData.fullName}!
              </h1>
              <p className="text-muted-foreground text-sm max-w-lg mx-auto">
                {submittedResult.message}
              </p>
            </div>

            <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 text-left space-y-3 max-w-lg mx-auto text-sm">
              {submittedResult.applicationId && (
                <div className="flex justify-between py-1 border-b border-slate-200 gap-2">
                  <span className="text-muted-foreground">Reference ID:</span>
                  <span className="font-mono font-bold text-[#071e50] text-xs">{submittedResult.applicationId}</span>
                </div>
              )}
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Applied Category:</span>
                <span className="font-semibold text-foreground">{formData.membershipCategory}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Registration &amp; Training Fee:</span>
                <span className="font-bold text-emerald-700">₦{submittedResult.amountPaid.toLocaleString()}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Email Acknowledgment:</span>
                <span className={`font-semibold ${submittedResult.emailSent ? "text-emerald-700" : "text-amber-700"}`}>
                  {submittedResult.emailSent ? `Sent to ${formData.email}` : "Logged (Check Spam / Secretariat)"}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Payment Evidence:</span>
                <span className="font-semibold text-emerald-700">Uploaded (Pending Verification)</span>
              </div>
            </div>

            <div className="p-5 bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border border-amber-200 text-xs text-amber-950 text-left space-y-3 shadow-sm max-w-lg mx-auto">
              <div className="font-bold text-sm text-amber-900 flex items-center gap-1.5 border-b border-amber-200/80 pb-2">
                <Clock className="h-4 w-4 text-amber-700" />
                What Happens Next?
              </div>
              <ol className="space-y-2 list-decimal pl-4 leading-relaxed">
                <li>
                  <strong>Secretariat Verification:</strong> Our finance &amp; membership desk verifies your uploaded payment evidence.
                </li>
                <li>
                  <strong>Pre-Induction Training Notification:</strong> You will receive an email at{" "}
                  <strong>{formData.email}</strong> with the date, venue/link, and curriculum for mandatory pre-induction training.
                </li>
                <li>
                  <strong>Next Batch Induction:</strong> Following training, you will be inducted in the next SPSP National Induction cohort and issued your permanent membership number and certificate.
                </li>
              </ol>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              {editToken && (
                <Button
                  type="button"
                  onClick={() => setSubmittedResult(null)}
                  variant="outline"
                  className="w-full sm:w-auto h-11 px-6 border-[#071e50] text-[#071e50] hover:bg-blue-50 font-bold rounded-xl"
                >
                  <Edit3 className="h-4 w-4 mr-2" />
                  Edit Submitted Application
                </Button>
              )}
              {isAdmin && (
                <Button
                  asChild
                  className="w-full sm:w-auto h-11 px-7 bg-[#071e50] hover:bg-[#0b2b6f] text-white font-bold rounded-xl shadow-md"
                >
                  <Link href="/" className="flex items-center justify-center gap-2">
                    <HomeIcon className="h-4 w-4" />
                    Return to Public Site
                  </Link>
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Hero / Journey Header Card */}
            <div className="bg-gradient-to-r from-[#071e50] via-[#0b2b6f] to-[#071e50] text-white rounded-2xl p-6 sm:p-8 shadow-xl">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/30 text-amber-300 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="h-3.5 w-3.5" />
                  Prospective Member Registration
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-white font-serif">
                  Join the Society for Peace Studies and Practice (SPSP)
                </h1>
                <p className="text-xs sm:text-sm text-slate-200 max-w-2xl leading-relaxed">
                  Complete your membership interest form, pay the registration &amp; training fee for your desired cadre, and upload your transfer receipt to receive confirmation and next-batch training &amp; induction updates.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-6 text-xs">
                <div className="bg-white/10 border border-white/15 rounded-xl p-3">
                  <div className="font-bold text-amber-300">1. Apply &amp; Pay</div>
                  <p className="text-slate-200 mt-0.5">Select your category, pay via First Bank, and upload your transfer receipt.</p>
                </div>
                <div className="bg-white/10 border border-white/15 rounded-xl p-3">
                  <div className="font-bold text-amber-300">2. Confirmation &amp; Review</div>
                  <p className="text-slate-200 mt-0.5">Receive instant email acknowledgment while the Secretariat verifies payment.</p>
                </div>
                <div className="bg-white/10 border border-white/15 rounded-xl p-3">
                  <div className="font-bold text-amber-300">3. Training &amp; Induction</div>
                  <p className="text-slate-200 mt-0.5">Get notified of your pre-induction training schedule and next induction batch.</p>
                </div>
              </div>
            </div>

            {/* Tier Fees + Bank Account Card */}
            <div className="bg-white rounded-2xl shadow-md border border-slate-200 p-4 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="font-bold text-base text-foreground flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-primary" />
                    Official Fee Schedule &amp; Bank Details
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Select a membership cadre below to view the applicable registration &amp; training fee.
                  </p>
                </div>
                <Badge className="bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold w-fit">
                  Selected Fee: ₦{activeTier.fee.toLocaleString()}
                </Badge>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {CATEGORY_TIERS.map((tier) => {
                  const selected = formData.membershipCategory === tier.value;
                  return (
                    <button
                      key={tier.value}
                      type="button"
                      onClick={() => setFormData({ ...formData, membershipCategory: tier.value })}
                      className={`text-left rounded-xl p-4 border transition-all cursor-pointer ${
                        selected
                          ? "border-[#071e50] bg-blue-50/70 ring-2 ring-[#071e50]/20"
                          : "border-slate-200 bg-slate-50/60 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-foreground">{tier.value}</span>
                        {selected && <CheckCircle2 className="h-4 w-4 text-[#071e50] shrink-0" />}
                      </div>
                      <div className="text-lg font-extrabold text-emerald-700 mt-1">
                        ₦{tier.fee.toLocaleString()}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{tier.summary}</p>
                    </button>
                  );
                })}
              </div>

              <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 text-xs space-y-2">
                <div className="font-bold text-amber-950 uppercase tracking-wider flex items-center gap-1.5">
                  <Receipt className="h-4 w-4 text-amber-700" />
                  Official SPSP Bank Account for Payment
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                  <div>
                    <span className="text-amber-800/80 text-[10px] uppercase block">Bank Name</span>
                    <span className="font-bold text-slate-900 text-sm">First Bank of Nigeria</span>
                  </div>
                  <div>
                    <span className="text-amber-800/80 text-[10px] uppercase block">Account Number</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-extrabold text-[#071e50] text-base tracking-wider">
                        2009241840
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={handleCopyAccount}
                        className="h-9 w-9 text-amber-900 hover:bg-amber-200/50"
                        title="Copy account number"
                      >
                        {copiedAcct ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      </Button>
                    </div>
                  </div>
                  <div>
                    <span className="text-amber-800/80 text-[10px] uppercase block">Account Name</span>
                    <span className="font-bold text-slate-900 text-sm">Society for Peace Studies and Practice</span>
                  </div>
                </div>
                <p className="text-[11px] text-amber-900/90 leading-relaxed">
                  Kindly complete your transfer of <strong>₦{activeTier.fee.toLocaleString()}</strong> to the account above before submitting this form, then upload your bank transfer slip or payment screenshot below. Note: Fellow and Honorary Fellow tiers are by nomination/conferral and are not open for direct self-application.
                </p>
              </div>
            </div>

            {/* Main Registration Form */}
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl shadow-xl border border-slate-200 p-4 sm:p-8 space-y-6">
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-lg font-bold text-foreground">
                  {isEditMode ? "Edit Applicant Details & Payment Evidence" : "Applicant Details & Payment Evidence"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  All fields marked with * are required.
                </p>
              </div>

              {loadingExisting && (
                <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#071e50]" />
                  Loading your existing submission...
                </div>
              )}

              {isEditMode && <EditModeBanner />}

              {isEditMode && loadedApplication?.dateConfirmationToken && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm">
                  <div>
                    <div className="font-bold text-emerald-900">
                      {loadedApplication.confirmedDate
                        ? `Approved & Date Confirmed: ${loadedApplication.confirmedDate}`
                        : "Application Approved — Select Your Training / Induction Date"}
                    </div>
                    <p className="text-emerald-800">
                      Use your dedicated date confirmation step to pick or update your approved cohort date.
                    </p>
                  </div>
                  <Button asChild size="sm" className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold shrink-0">
                    <Link href={`/join/confirm/${loadedApplication.dateConfirmationToken}`}>
                      <Calendar className="h-4 w-4 mr-1.5" />
                      {loadedApplication.confirmedDate ? "Change Date" : "Confirm Date"}
                    </Link>
                  </Button>
                </div>
              )}

              {duplicateConflict && (
                <DuplicateConflictBanner
                  message={duplicateConflict.message}
                  email={formData.email}
                  canResendEditLink={duplicateConflict.canResendEditLink}
                  onResendEditLink={handleResendEditLink}
                  resending={resendingLink}
                  resendSent={resendSent}
                />
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="fullName" className="text-sm font-semibold flex items-center gap-1.5">
                    <User className="h-4 w-4 text-primary" />
                    Full Legal Name (No Titles / Honorifics) *
                  </Label>
                  <Input
                    id="fullName"
                    placeholder="e.g. Amina Bello Okafor (do not include Dr., Prof., Mr., Mrs., etc.)"
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    required
                    className="h-11"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    SPSP official records and certificates bear legal names without personal titles or prefixes.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-sm font-semibold flex items-center gap-1.5">
                    <Mail className="h-4 w-4 text-primary" />
                    Email Address *
                  </Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    required
                    disabled={isEditMode}
                    className="h-11 disabled:bg-slate-100 disabled:text-slate-700"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {isEditMode
                      ? "Registered email is locked in Edit Mode to preserve your single application."
                      : "Used for your confirmation email, approval date selection, and induction updates."}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-sm font-semibold flex items-center gap-1.5">
                    <Phone className="h-4 w-4 text-primary" />
                    Phone / WhatsApp Number *
                  </Label>
                  <Input
                    id="phone"
                    placeholder="e.g. 0803 123 4567"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    required
                    className="h-11 font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold flex items-center gap-1.5">
                    <GraduationCap className="h-4 w-4 text-primary" />
                    Membership Category *
                  </Label>
                  <Select
                    value={formData.membershipCategory}
                    onValueChange={(val) =>
                      setFormData({ ...formData, membershipCategory: val as ApplicationCategory })
                    }
                  >
                    <SelectTrigger className="h-11">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORY_TIERS.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label} — ₦{t.fee.toLocaleString()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="organization" className="text-sm font-semibold flex items-center gap-1.5">
                    <Building2 className="h-4 w-4 text-primary" />
                    Organization / Institution
                  </Label>
                  <Input
                    id="organization"
                    placeholder="University, NGO, Ministry, or Agency"
                    value={formData.organization}
                    onChange={(e) => setFormData({ ...formData, organization: e.target.value })}
                    className="h-11"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="city" className="text-sm font-semibold flex items-center gap-1.5">
                    <MapPin className="h-4 w-4 text-primary" />
                    City / Town
                  </Label>
                  <Input
                    id="city"
                    placeholder="e.g. Abuja / Ibadan / Lagos"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="h-11"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="state" className="text-sm font-semibold">
                    State of Residence
                  </Label>
                  <Input
                    id="state"
                    placeholder="e.g. FCT Abuja / Oyo State"
                    value={formData.state}
                    onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                    className="h-11"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="qualificationSummary" className="text-sm font-semibold flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-primary" />
                    Academic Background / Peacebuilding Experience (Optional)
                  </Label>
                  <Textarea
                    id="qualificationSummary"
                    rows={3}
                    placeholder="Briefly describe your degree, institution, or experience in peace studies, mediation, security governance, or conflict resolution..."
                    value={formData.qualificationSummary}
                    onChange={(e) => setFormData({ ...formData, qualificationSummary: e.target.value })}
                  />
                </div>
              </div>

              {/* Payment Reference + Mandatory Evidence Upload */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <Label className="text-sm font-bold text-foreground flex items-center gap-1.5">
                      <Receipt className="h-4 w-4 text-primary" />
                      Upload Evidence of Payment *
                    </Label>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Attach your First Bank transfer receipt, teller, or screenshot (₦{activeTier.fee.toLocaleString()} for {formData.membershipCategory}). Required before submitting.
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[11px] border-red-200 bg-red-50 text-red-700 font-semibold">
                    Mandatory
                  </Badge>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="paymentReference" className="text-xs font-semibold text-slate-700">
                      Bank Transfer Reference / Session ID (Optional)
                    </Label>
                    <Input
                      id="paymentReference"
                      placeholder="e.g. NIP/FBN/123456789"
                      value={formData.paymentReference}
                      onChange={(e) => setFormData({ ...formData, paymentReference: e.target.value })}
                      className="bg-white h-10 text-xs font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="paymentDate" className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-500" />
                      Date of Payment (Optional)
                    </Label>
                    <Input
                      id="paymentDate"
                      type="date"
                      value={formData.paymentDate}
                      onChange={(e) => setFormData({ ...formData, paymentDate: e.target.value })}
                      className="bg-white h-10 text-xs"
                    />
                  </div>
                </div>

                {evidenceMeta ? (
                  <div className="flex items-center gap-4 bg-white p-3.5 rounded-lg border border-emerald-300 shadow-xs">
                    {evidenceMeta.mime.startsWith("image/") ? (
                      <img
                        src={evidenceDataUrl}
                        alt="Payment receipt preview"
                        className="h-16 w-16 object-cover rounded border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="h-16 w-16 rounded bg-red-50 border border-red-200 text-red-700 flex flex-col items-center justify-center text-[10px] font-bold shrink-0">
                        <FileText className="h-6 w-6 mb-0.5" />
                        PDF
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-foreground truncate">{evidenceMeta.name}</div>
                      <div className="text-xs text-emerald-700 font-medium flex items-center gap-1.5 mt-0.5">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Attached ({evidenceMeta.sizeKb} KB) — Ready to submit
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={clearEvidence}
                      className="text-destructive hover:bg-destructive/10 shrink-0"
                      title="Remove uploaded receipt"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 hover:border-primary rounded-xl p-6 text-center cursor-pointer bg-white hover:bg-primary/5 transition-all"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      onChange={handleEvidenceUpload}
                      className="hidden"
                    />
                    <Upload className="h-7 w-7 text-slate-400 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-foreground">
                      Click to upload payment receipt or transfer screenshot
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      JPG, PNG, WebP, or PDF (Max 8 MB)
                    </div>
                  </div>
                )}

                {!evidenceMeta && !existingEvidencePath && (
                  <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>Upload your evidence of payment above to enable submission.</span>
                  </div>
                )}

                {!evidenceMeta && existingEvidencePath && (
                  <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      Your previously uploaded payment evidence is already on file. Upload a new file above only if you wish to replace it.
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2">
                <Button
                  type="submit"
                  disabled={isSubmitting || (!isEditMode && !evidenceDataUrl) || loadedApplication?.status === "inducted"}
                  className="w-full h-12 text-base font-bold bg-[#071e50] hover:bg-[#0b2b6f] text-white shadow-md rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    isEditMode
                      ? "Saving Application Updates..."
                      : "Submitting Application & Sending Confirmation..."
                  ) : isEditMode ? (
                    <span className="flex items-center justify-center gap-2">
                      Save Changes to Application <ArrowRight className="h-4 w-4" />
                    </span>
                  ) : (
                    <span className="flex items-center justify-center gap-2">
                      Submit Membership Application <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </Button>
                <p className="text-center text-xs text-muted-foreground mt-3">
                  Upon submission, a confirmation email will be sent acknowledging your interest and outlining the upcoming pre-induction training &amp; next-batch induction process.
                </p>
              </div>
            </form>
          </div>
        )}
      </main>

      <footer className="bg-slate-100 border-t border-slate-200 py-6 text-center text-xs text-muted-foreground">
        <p>© {new Date().getFullYear()} Society for Peace Studies and Practice (SPSP). All Rights Reserved.</p>
      </footer>
    </div>
  );
}
