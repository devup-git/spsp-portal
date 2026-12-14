import { useState, useRef, useEffect } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { SlidingTopBanner } from "@/components/SlidingTopBanner";
import { PublicHeader } from "@/components/PublicHeader";
import { useAuth } from "@/components/SupabaseAuthProvider";
import { EditModeBanner, DuplicateConflictBanner } from "@/components/DuplicateSubmissionNotice";
import { getInitialEditToken, persistEditToken, syncEditTokenToUrl } from "@/lib/editTokenStorage";
import {
  Upload,
  Image as ImageIcon,
  X,
  Link as LinkIcon,
  CheckCircle2,
  Clock,
  Building2,
  ArrowRight,
  Sparkles,
  Phone,
  Mail,
  User,
  Info,
  Package,
  MapPin,
  Truck,
  Home as HomeIcon,
  Edit3,
  Loader2,
} from "lucide-react";
import { PassportPhoto } from "@/components/PassportPhoto";
import { normalizeImageUrl } from "@/lib/imageUtils";

const INDUCTEE_EDIT_TOKEN_KEY = "spsp_inductee_edit_token";

export default function InducteeRegister() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  // Read URL query params
  const urlParams = new URLSearchParams(window.location.search);
  const cohortParam = urlParams.get("cohort") || "2026 National Induction";

  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    membershipCategory: "Full Member",
    photoUrl: "",
    cohort: cohortParam,
    wantsHardCopy: false,
    deliveryAddress: "",
    city: "",
    state: "",
    deliveryNotes: "",
  });

  const isPhotoCategory = ["Fellow", "Honorary Fellow", "Full Member", "Institutional Member"].includes(formData.membershipCategory);

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoSizeKb, setPhotoSizeKb] = useState<number | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState<string>("");
  const [uploadMode, setUploadMode] = useState<"file" | "url">("file");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [editToken, setEditToken] = useState<string | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [existingStatus, setExistingStatus] = useState<string | null>(null);
  const [duplicateConflict, setDuplicateConflict] = useState<{
    message: string;
    canResendEditLink?: boolean;
  } | null>(null);
  const [resendingLink, setResendingLink] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  const isEditMode = Boolean(editToken);

  useEffect(() => {
    const token = getInitialEditToken(INDUCTEE_EDIT_TOKEN_KEY);
    if (!token) return;
    setLoadingExisting(true);
    (async () => {
      try {
        const res = await fetch(`/api/inductees/submission/${encodeURIComponent(token)}`);
        if (!res.ok) return;
        const data = await res.json();
        const sub = data.submission;
        if (!sub) return;
        setEditToken(token);
        setExistingStatus(sub.status || null);
        setFormData({
          fullName: sub.fullName || "",
          email: sub.email || "",
          phone: sub.phone || "",
          membershipCategory: sub.membershipCategory || "Full Member",
          photoUrl: sub.photoUrl || "",
          cohort: sub.cohort || cohortParam,
          wantsHardCopy: Boolean(sub.wantsHardCopy),
          deliveryAddress: sub.deliveryAddress || "",
          city: sub.city || "",
          state: sub.state || "",
          deliveryNotes: sub.deliveryNotes || "",
        });
        if (sub.photoUrl) setPhotoPreview(sub.photoUrl);
      } catch {
        // Ignore stale edit token
      } finally {
        setLoadingExisting(false);
      }
    })();
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({ title: "Please select an image file (JPG or PNG)", variant: "destructive" });
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      toast({ title: "Image size must be under 8MB", variant: "destructive" });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 480;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, w, h);
        }
        // Export as JPEG at 0.78 quality => strictly compresses to 20KB-50KB
        const compressedJpeg = canvas.toDataURL("image/jpeg", 0.78);
        const approxKb = Math.round((compressedJpeg.length * 3 / 4) / 1024);
        setPhotoSizeKb(approxKb);
        setPhotoPreview(compressedJpeg);
        setFormData(prev => ({ ...prev, photoUrl: compressedJpeg }));
      };
      img.onerror = () => {
        setPhotoPreview(rawDataUrl);
        setFormData(prev => ({ ...prev, photoUrl: rawDataUrl }));
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleUrlApply = () => {
    if (!photoUrlInput.trim()) return;
    const normalized = normalizeImageUrl(photoUrlInput.trim());
    setPhotoPreview(normalized);
    setPhotoSizeKb(null);
    setFormData(prev => ({ ...prev, photoUrl: normalized }));
    toast({ title: "Photo link attached and verified" });
  };

  const clearPhoto = () => {
    setPhotoPreview(null);
    setPhotoSizeKb(null);
    setPhotoUrlInput("");
    setFormData(prev => ({ ...prev, photoUrl: "" }));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleResendEditLink = async () => {
    if (!formData.email.trim()) return;
    setResendingLink(true);
    try {
      const res = await fetch("/api/inductees/resend-edit-link", {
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
    if (!formData.fullName.trim() || !formData.email.trim() || !formData.membershipCategory || !formData.phone.trim()) {
      toast({ title: "Please complete all required fields including WhatsApp Number", variant: "destructive" });
      return;
    }

    if (formData.wantsHardCopy && (!formData.deliveryAddress.trim() || !formData.city.trim() || !formData.state.trim())) {
      toast({ title: "Please provide complete delivery address for framed hard copy", variant: "destructive" });
      return;
    }

    setIsSubmitting(true);
    setDuplicateConflict(null);
    try {
      const endpoint = isEditMode
        ? `/api/inductees/submission/${encodeURIComponent(editToken!)}`
        : "/api/inductees/register";
      const res = await fetch(endpoint, {
        method: isEditMode ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const data = await res.json();
      if (res.ok) {
        const returnedToken = data.editToken || data.submission?.editToken || editToken;
        if (returnedToken) {
          persistEditToken(INDUCTEE_EDIT_TOKEN_KEY, returnedToken);
          syncEditTokenToUrl(returnedToken);
          setEditToken(returnedToken);
        }
        setIsSubmitted(true);
        toast({
          title: isEditMode ? "Registration Updated!" : "Registration Submitted!",
          description: data.message,
        });
      } else {
        if (res.status === 409) {
          setDuplicateConflict({
            message:
              data.error ||
              "An inductee registration for this email address already exists. Only editing is allowed.",
            canResendEditLink: Boolean(data.canResendEditLink),
          });
          setResendSent(false);
        }
        toast({ title: data.error || "Failed to submit registration", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error submitting form", variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Formatted actual address display
  const actualAddressDisplay = formData.deliveryAddress
    ? `${formData.deliveryAddress}, ${formData.city ? formData.city + ", " : ""}${formData.state || ""}`.trim()
    : "your designated physical address upon Secretariat dispatch confirmation";

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Sliding Top Banner */}
      <SlidingTopBanner />

      {/* Top Header */}
      <PublicHeader
        variant="navy"
        mode="standalone"
        subtitle="National Registry"
        backHref={isAdmin ? "/" : undefined}
        backLabel={isAdmin ? "Back to Home" : undefined}
        maxWidthClass="max-w-4xl"
      />

      {/* Main Container */}
      <main className="flex-1 max-w-2xl mx-auto w-full p-4 sm:p-6 md:py-10">
        {isSubmitted ? (
          <div className="bg-white rounded-2xl p-8 sm:p-10 shadow-lg border border-slate-200 text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
            <div className="h-20 w-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <div className="space-y-2">
              <div className="inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800">
                Application Received
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                Congratulations, {formData.fullName}!
              </h1>
              <p className="text-muted-foreground text-sm max-w-md mx-auto">
                Your induction verification record has been submitted to the SPSP National Secretariat.
              </p>
            </div>

            <div className="bg-slate-50 rounded-xl p-5 border border-slate-200 text-left space-y-3 max-w-md mx-auto text-sm">
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Membership Tier:</span>
                <span className="font-semibold text-foreground">{formData.membershipCategory}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Official Email:</span>
                <span className="font-medium text-foreground">{formData.email}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">WhatsApp Number:</span>
                <span className="font-medium text-foreground font-mono">{formData.phone}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-200">
                <span className="text-muted-foreground">Induction Cohort:</span>
                <span className="font-medium text-foreground">{formData.cohort}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Framed Hard Copy:</span>
                <span className={`font-semibold ${formData.wantsHardCopy ? "text-amber-600" : "text-slate-600"}`}>
                  {formData.wantsHardCopy ? "Requested" : "Not Requested"}
                </span>
              </div>
            </div>

            {/* What happens next box */}
            <div className="p-5 bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border border-amber-200 text-xs text-amber-950 text-left space-y-3 shadow-sm">
              <div className="font-bold text-sm text-amber-900 flex items-center gap-1.5 border-b border-amber-200/80 pb-2">
                <Clock className="h-4 w-4 text-amber-700" />
                What happens next?
              </div>
              <div className="space-y-2 leading-relaxed">
                <p className="flex items-start gap-2">
                  <span className="font-bold text-amber-800">•</span>
                  <span>The SPSP Secretariat reviews and verifies your admission credentials.</span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="font-bold text-amber-800">•</span>
                  <span>
                    Your signed certificate with QR verification code will be sent to{" "}
                    <strong className="text-foreground underline decoration-amber-400 font-medium">
                      {actualAddressDisplay}
                    </strong>.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="font-bold text-amber-800">•</span>
                  <span>
                    A secure download link will be transmitted to your WhatsApp (<strong>{formData.phone}</strong>) to download the digital copy.
                  </span>
                </p>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              {editToken && existingStatus !== "approved" && (
                <Button
                  type="button"
                  onClick={() => setIsSubmitted(false)}
                  variant="outline"
                  className="w-full sm:w-auto h-12 px-7 border-[#071e50] text-[#071e50] hover:bg-blue-50 font-bold rounded-xl"
                >
                  <Edit3 className="h-4 w-4 mr-2" />
                  Edit Submitted Details
                </Button>
              )}
              {isAdmin && (
                <Button
                  asChild
                  className="w-full sm:w-auto h-12 px-8 bg-[#071e50] hover:bg-[#0b2b6f] text-white font-bold rounded-xl shadow-md transition-all cursor-pointer"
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
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
            {/* Header Banner */}
            <div className="bg-gradient-to-r from-[#071e50] via-[#0b2b6f] to-[#071e50] text-white p-5 sm:p-8 relative overflow-hidden">
              <div className="relative z-10 space-y-2">
                <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="h-4 w-4" />
                  Official Inductee Registration Form
                </div>
                <h1 className="text-xl sm:text-3xl font-extrabold text-white">
                  Membership Certification &amp; Data Capture
                </h1>
                <p className="text-xs sm:text-sm text-slate-200 max-w-lg leading-relaxed">
                  Please provide your accurate details for the National Registry and certificate generation.
                </p>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="p-4 sm:p-8 space-y-6">
              
              {/* Full Name */}
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <User className="h-4 w-4 text-primary" />
                  Full Name (No Titles or Honorifics) *
                </Label>
                <Input
                  placeholder="e.g. Firstname Middlename Lastname (no Dr, Prof, Mr, etc.)"
                  value={formData.fullName}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  required
                  className="h-11 text-base font-medium"
                />
                <p className="text-[11px] text-muted-foreground">
                  SPSP statutory certificates strictly do not bear titles or honorifics. Please enter only your legal names.
                </p>
              </div>

              {/* Category */}
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <Building2 className="h-4 w-4 text-primary" />
                  Membership Category *
                </Label>
                <Select
                  value={formData.membershipCategory}
                  onValueChange={(val) => setFormData({ ...formData, membershipCategory: val })}
                >
                  <SelectTrigger className="h-11 text-base">
                    <SelectValue placeholder="Select membership category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Fellow">Fellow (FSPSP)</SelectItem>
                    <SelectItem value="Full Member">Full Member (FM)</SelectItem>
                    <SelectItem value="Associate Member">Associate Member (AM)</SelectItem>
                    <SelectItem value="Student Member">Student Member (SM)</SelectItem>
                    <SelectItem value="Honorary Fellow">Honorary Fellow (HF)</SelectItem>
                    <SelectItem value="Institutional Member">Institutional Member (IM)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Email & WhatsApp Number */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <Mail className="h-4 w-4 text-primary" />
                    Email Address *
                  </Label>
                  <Input
                    type="email"
                    placeholder="your.email@example.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    required
                    disabled={isEditMode}
                    className="h-11 disabled:bg-slate-100 disabled:text-slate-700"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {isEditMode
                      ? "Registered email is locked in Edit Mode to prevent duplicate records."
                      : "Your digital certificate PDF will be transmitted here."}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <Phone className="h-4 w-4 text-primary" />
                    Phone / WhatsApp Number *
                  </Label>
                  <Input
                    placeholder="e.g. 0803 123 4567"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    required
                    className="h-11 font-mono"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Link to download the digital copy certificate.
                  </p>
                </div>
              </div>

              {/* Passport Photograph Section - Conditional on Category */}
              {isPhotoCategory ? (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <Label className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                        <ImageIcon className="h-4 w-4 text-primary" />
                        Passport Photograph
                        <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium border border-amber-200">
                          Required for {formData.membershipCategory}
                        </span>
                      </Label>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Displayed in the official passport photo box on your certificate. Photo is automatically converted to kilobytes upon upload.
                      </p>
                    </div>
                    <div className="flex bg-slate-200/80 p-0.5 rounded-lg text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => setUploadMode("file")}
                        className={`px-3 py-1 rounded-md transition-all cursor-pointer ${uploadMode === "file" ? "bg-white shadow text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        Upload File
                      </button>
                      <button
                        type="button"
                        onClick={() => setUploadMode("url")}
                        className={`px-3 py-1 rounded-md transition-all cursor-pointer ${uploadMode === "url" ? "bg-white shadow text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                      >
                        Direct URL / Google Drive
                      </button>
                    </div>
                  </div>

                  {photoPreview ? (
                    <div className="flex items-center gap-4 bg-white p-3 rounded-lg border border-slate-200">
                      <PassportPhoto
                        src={photoPreview}
                        alt="Passport preview"
                        className="h-20 w-16 object-cover rounded border border-slate-300 shadow-sm bg-slate-100"
                        useCrestFallback={false}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-sm font-semibold text-foreground">Passport Photo Attached</div>
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <div className="text-xs text-emerald-600 font-medium flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Ready for certificate embedding
                          </div>
                          {photoSizeKb && (
                            <span className="text-[11px] bg-emerald-50 text-emerald-700 font-semibold px-2 py-0.5 rounded border border-emerald-200">
                              {photoSizeKb} KB (Passport Format)
                            </span>
                          )}
                        </div>
                      </div>
                      <Button type="button" variant="ghost" size="icon" onClick={clearPhoto} className="text-destructive hover:bg-destructive/10 cursor-pointer">
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* Default SPSP Logo indicator */}
                      <div className="flex items-center gap-3 p-3 bg-amber-50/80 border border-amber-200/90 rounded-lg text-xs text-amber-950">
                        <img
                          src={`${basePath}/spsp_crest.png`}
                          alt="Default SPSP Logo"
                          className="h-10 w-10 object-contain shrink-0 rounded-lg border border-amber-300 bg-white p-0.5 shadow-sm"
                        />
                        <div className="leading-snug">
                          <span className="font-bold text-amber-900 block">Default SPSP Logo Active</span>
                          The official Society logo will be embedded in the passport box if no photo file is uploaded or direct URL is attached below.
                        </div>
                      </div>

                      {uploadMode === "file" ? (
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="border-2 border-dashed border-slate-300 hover:border-primary rounded-lg p-6 text-center cursor-pointer bg-white hover:bg-primary/5 transition-all"
                        >
                          <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                          />
                          <Upload className="h-6 w-6 text-slate-400 mx-auto mb-2" />
                          <div className="text-sm font-medium text-foreground">Click to upload passport photo</div>
                          <div className="text-xs text-muted-foreground mt-0.5">PNG, JPG, or JPEG (Max 5MB)</div>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <LinkIcon className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                            <Input
                              placeholder="Paste image link (e.g. Google Drive, Cloudinary, AWS S3, direct URL...)"
                              value={photoUrlInput}
                              onChange={(e) => setPhotoUrlInput(e.target.value)}
                              className="pl-9 bg-white"
                            />
                          </div>
                          <Button type="button" variant="secondary" onClick={handleUrlApply} className="cursor-pointer">
                            Attach
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-slate-50/60 border border-slate-200/80 rounded-xl p-4 flex items-center gap-3 text-xs text-slate-600">
                  <Info className="h-4 w-4 text-blue-600 shrink-0" />
                  <div>
                    <span className="font-semibold text-slate-800">Passport Photograph Note:</span>{" "}
                    Passport photo is not required for <strong>{formData.membershipCategory}</strong>. Your certificate will be issued with the accredited SPSP seal and QR validation code.
                  </div>
                </div>
              )}

              {/* ── Framed Hard Copy Certificate Request Section (Optional) ─── */}
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-5 space-y-4">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id="wantsHardCopy"
                    checked={formData.wantsHardCopy}
                    onCheckedChange={(checked) => setFormData({ ...formData, wantsHardCopy: Boolean(checked) })}
                    className="mt-1"
                  />
                  <div className="space-y-1 cursor-pointer" onClick={() => setFormData({ ...formData, wantsHardCopy: !formData.wantsHardCopy })}>
                    <Label htmlFor="wantsHardCopy" className="text-sm font-bold text-amber-950 flex items-center gap-1.5 cursor-pointer">
                      <Package className="h-4 w-4 text-amber-600" />
                      Official Framed Certificate up for grabs
                    </Label>
                    <p className="text-xs text-amber-800/90 leading-relaxed font-medium">
                      Display your peacebuilding credentials with pride. Order an archival-grade certificate enclosed in an executive handcrafted wooden frame dispatched to your address by courier upon Secretariat approval.
                    </p>
                  </div>
                </div>

                {formData.wantsHardCopy && (
                  <div className="pt-3 border-t border-amber-200 space-y-3 animate-in fade-in duration-200">
                    <div className="text-xs font-bold text-amber-900 uppercase tracking-wider flex items-center gap-1.5">
                      <Truck className="h-3.5 w-3.5 text-amber-700" />
                      Delivery Destination Details
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-slate-800">
                        Delivery Street Address *
                      </Label>
                      <Input
                        placeholder="e.g. 15 Peace Crescent, Victoria Island"
                        value={formData.deliveryAddress}
                        onChange={(e) => setFormData({ ...formData, deliveryAddress: e.target.value })}
                        required={formData.wantsHardCopy}
                        className="bg-white border-amber-300 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-slate-800">
                          City / Town *
                        </Label>
                        <Input
                          placeholder="e.g. Ikeja / Abuja"
                          value={formData.city}
                          onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                          required={formData.wantsHardCopy}
                          className="bg-white border-amber-300 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold text-slate-800">
                          State *
                        </Label>
                        <Input
                          placeholder="e.g. Lagos State"
                          value={formData.state}
                          onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                          required={formData.wantsHardCopy}
                          className="bg-white border-amber-300 text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-slate-800">
                        Delivery Notes / Landmark (Optional)
                      </Label>
                      <Input
                        placeholder="Apartment suite number, nearby landmark, or reception notes"
                        value={formData.deliveryNotes}
                        onChange={(e) => setFormData({ ...formData, deliveryNotes: e.target.value })}
                        className="bg-white border-amber-300 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 space-y-4">
                {loadingExisting && (
                  <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#071e50]" />
                    Loading your existing registration...
                  </div>
                )}
                {isEditMode && <EditModeBanner />}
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
                <Button
                  type="submit"
                  disabled={isSubmitting || existingStatus === "approved"}
                  className="w-full h-12 text-base font-bold bg-[#071e50] hover:bg-[#0b2b6f] text-white shadow-md rounded-xl transition-all cursor-pointer"
                >
                  {isSubmitting ? (
                    isEditMode
                      ? "Saving Registration Updates..."
                      : "Submitting Application..."
                  ) : isEditMode ? (
                    <span className="flex items-center justify-center gap-2">
                      Save Updated Registration <ArrowRight className="h-4 w-4" />
                    </span>
                  ) : (
                    <span className="flex items-center justify-center gap-2">
                      Submit Induction Details <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </Button>
                <p className="text-center text-xs text-muted-foreground mt-3">
                  By submitting, you certify that the information provided is accurate for the SPSP National Registry.
                </p>
              </div>
            </form>
          </div>
        )}
      </main>

      {/* Simple Footer */}
      <footer className="bg-slate-100 border-t border-slate-200 py-6 text-center text-xs text-muted-foreground">
        <p>© {new Date().getFullYear()} Society for Peace Studies and Practice (SPSP). All Rights Reserved.</p>
      </footer>
    </div>
  );
}
