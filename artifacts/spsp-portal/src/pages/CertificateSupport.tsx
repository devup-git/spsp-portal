import { useState } from "react";
import { Link } from "wouter";
import {
  FileText,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
  User,
  Mail,
  Phone,
  HelpCircle,
  Award,
  Calendar,
  Sparkles,
  Building2,
  Paperclip,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function CertificateSupport() {
  const { toast } = useToast();

  const [certType, setCertType] = useState<"membership" | "conference">("membership");
  const [requestType, setRequestType] = useState<string>("recertification");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [membershipNumber, setMembershipNumber] = useState("");
  const [membershipCategory, setMembershipCategory] = useState("Full Member");
  const [conferenceCode, setConferenceCode] = useState("");
  const [paperTitle, setPaperTitle] = useState("");
  const [institution, setInstitution] = useState("");
  const [yearAttended, setYearAttended] = useState("");
  const [correctionDetails, setCorrectionDetails] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState<any | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!fullName.trim()) {
      toast({ title: "Please enter your full name", variant: "destructive" });
      return;
    }
    if (!email.trim() || !email.includes("@")) {
      toast({ title: "Please enter a valid email address", variant: "destructive" });
      return;
    }
    if (!correctionDetails.trim()) {
      toast({
        title: "Please explain your request or what needs correction",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          certificateType: certType,
          requestType,
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim() || null,
          membershipNumber: certType === "membership" ? membershipNumber.trim() || null : null,
          membershipCategory: certType === "membership" ? membershipCategory : null,
          conferenceCode: certType === "conference" ? conferenceCode.trim() || null : null,
          paperTitle: certType === "conference" ? paperTitle.trim() || null : null,
          institution: institution.trim() || null,
          yearInductedOrAttended: yearAttended.trim() || null,
          correctionDetails: correctionDetails.trim(),
          evidenceUrl: evidenceUrl.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit request");
      }

      setSubmittedRequest(data.request || { id: data.requestId });
      toast({
        title: "Request Submitted Successfully",
        description: "Your submission has been received by the SPSP Secretariat.",
      });
    } catch (err: any) {
      toast({
        title: "Submission Error",
        description: err.message || "Failed to submit request",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReset = () => {
    setSubmittedRequest(null);
    setCorrectionDetails("");
    setEvidenceUrl("");
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-teal-950 flex flex-col items-center justify-start p-4 md:p-8">
      {/* Background glow decorations */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-0 right-1/4 w-96 h-96 bg-amber-500/5 rounded-full blur-3xl" />
        <div className="absolute bottom-0 left-1/4 w-96 h-96 bg-teal-500/5 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-2xl">
        {/* Navigation / Header */}
        <div className="mb-6 flex items-center justify-between">
          <Link href="/">
            <Button variant="ghost" className="text-white/70 hover:text-white hover:bg-white/10 -ml-2">
              <ArrowLeft className="h-4 w-4 mr-2" /> Back to Home
            </Button>
          </Link>
          <div className="flex gap-2">
            <Link href="/verify">
              <Button variant="outline" size="sm" className="border-white/20 text-white/80 hover:bg-white/10 text-xs">
                Registry Verification
              </Button>
            </Link>
          </div>
        </div>

        {/* Portal Branding Card */}
        <div className="text-center mb-8">
          <img
            src={`${basePath}/logo.jpeg`}
            alt="SPSP Logo"
            className="h-16 w-16 mx-auto bg-white rounded-xl p-1.5 shadow-xl shadow-black/20 object-contain mb-3"
          />
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Certificate Support &amp; Corrections Portal
          </h1>
          <p className="text-sm text-white/60 mt-1 max-w-md mx-auto">
            Official self-service desk for SPSP Membership Recertification, missing certificate claims, and detail corrections.
          </p>
        </div>

        {/* Success Confirmation State */}
        {submittedRequest ? (
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/10 rounded-2xl p-8 text-center shadow-2xl space-y-6">
            <div className="h-16 w-16 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-10 w-10" />
            </div>

            <div>
              <h2 className="text-xl font-bold text-white">Request Received Successfully</h2>
              <p className="text-sm text-white/70 mt-2 max-w-md mx-auto leading-relaxed">
                Thank you, <strong className="text-amber-300">{fullName}</strong>. Your {certType} certificate request has been assigned tracking ID:
              </p>
              <div className="mt-3 inline-block bg-black/40 border border-white/20 px-4 py-2 rounded-xl font-mono text-sm text-teal-300">
                {submittedRequest.id}
              </div>
            </div>

            <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4 text-left text-xs text-white/70 space-y-2">
              <div className="flex justify-between">
                <span className="text-white/40">Category:</span>
                <span className="font-semibold text-white capitalize">{certType} Certificate</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/40">Request Type:</span>
                <span className="font-semibold text-amber-300 capitalize">{requestType.replace(/_/g, " ")}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/40">Email Notification:</span>
                <span className="font-semibold text-white">{email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/40">Status:</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold text-[10px]">
                  Pending Secretariat Review
                </span>
              </div>
            </div>

            <p className="text-xs text-white/50">
              Our secretariat team will verify your records and contact you via email as soon as the certificate is processed.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
              <Button
                onClick={handleReset}
                variant="outline"
                className="border-white/20 text-white hover:bg-white/10"
              >
                Submit Another Request
              </Button>
              <Link href="/">
                <Button className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold">
                  Return to Home
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          /* Submission Form */
          <div className="bg-white/[0.06] backdrop-blur-xl border border-white/10 rounded-2xl p-6 md:p-8 shadow-2xl">
            {/* Certificate Type Toggle */}
            <div className="mb-6">
              <Label className="text-xs font-semibold text-white/60 uppercase tracking-wider block mb-2">
                1. Select Certificate Category
              </Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setCertType("membership")}
                  className={`p-4 rounded-xl border text-left transition-all ${
                    certType === "membership"
                      ? "bg-amber-500/20 border-amber-500/50 text-white shadow-lg shadow-amber-500/10"
                      : "bg-white/[0.02] border-white/10 text-white/60 hover:bg-white/[0.05]"
                  }`}
                >
                  <Award className={`h-5 w-5 mb-1.5 ${certType === "membership" ? "text-amber-400" : "text-white/40"}`} />
                  <div className="font-semibold text-sm">Membership Certificate</div>
                  <div className="text-[11px] text-white/50 mt-0.5">Induction &amp; Recertification</div>
                </button>

                <button
                  type="button"
                  onClick={() => setCertType("conference")}
                  className={`p-4 rounded-xl border text-left transition-all ${
                    certType === "conference"
                      ? "bg-teal-500/20 border-teal-500/50 text-white shadow-lg shadow-teal-500/10"
                      : "bg-white/[0.02] border-white/10 text-white/60 hover:bg-white/[0.05]"
                  }`}
                >
                  <FileText className={`h-5 w-5 mb-1.5 ${certType === "conference" ? "text-teal-400" : "text-white/40"}`} />
                  <div className="font-semibold text-sm">Conference Certificate</div>
                  <div className="text-[11px] text-white/50 mt-0.5">Annual Conference Participation</div>
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Request Type */}
              <div className="space-y-1.5">
                <Label htmlFor="requestType" className="text-xs text-white/80 font-medium">
                  Nature of Request
                </Label>
                <Select value={requestType} onValueChange={setRequestType}>
                  <SelectTrigger className="bg-black/30 border-white/15 text-white">
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-900 border-white/15 text-white">
                    {certType === "membership" ? (
                      <>
                        <SelectItem value="recertification">Recertification (Renew Existing Membership)</SelectItem>
                        <SelectItem value="missing_certificate">Missing Certificate (Inducted but not received)</SelectItem>
                        <SelectItem value="name_correction">Name Spelling / Correction</SelectItem>
                        <SelectItem value="correction">Category Upgrade / Details Update</SelectItem>
                        <SelectItem value="other">Other Inquiry</SelectItem>
                      </>
                    ) : (
                      <>
                        <SelectItem value="missing_certificate">Missing Certificate (Attended but not received)</SelectItem>
                        <SelectItem value="name_correction">Name Spelling Correction</SelectItem>
                        <SelectItem value="correction">Paper Title / Topic Correction</SelectItem>
                        <SelectItem value="other">Other Conference Inquiry</SelectItem>
                      </>
                    )}
                  </SelectContent>
                </Select>
              </div>

              {/* Personal Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="fullName" className="text-xs text-white/80 font-medium">
                    Full Name <span className="text-amber-400">*</span>
                  </Label>
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                    <Input
                      id="fullName"
                      placeholder="e.g. Dr. Olumide Adeleke"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      required
                      className="pl-9 bg-black/30 border-white/15 text-white placeholder:text-white/30"
                    />
                  </div>
                  <p className="text-[11px] text-white/40">Enter name exactly as it should appear on your certificate.</p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-xs text-white/80 font-medium">
                    Email Address <span className="text-amber-400">*</span>
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="adeleke@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      className="pl-9 bg-black/30 border-white/15 text-white placeholder:text-white/30"
                    />
                  </div>
                  <p className="text-[11px] text-white/40">Certificate notification will be sent here.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phone" className="text-xs text-white/80 font-medium">
                    Phone / WhatsApp Number
                  </Label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                    <Input
                      id="phone"
                      placeholder="+234 801 234 5678"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="pl-9 bg-black/30 border-white/15 text-white placeholder:text-white/30"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="institution" className="text-xs text-white/80 font-medium">
                    Institution / Organization
                  </Label>
                  <div className="relative">
                    <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                    <Input
                      id="institution"
                      placeholder="e.g. University of Ibadan"
                      value={institution}
                      onChange={(e) => setInstitution(e.target.value)}
                      className="pl-9 bg-black/30 border-white/15 text-white placeholder:text-white/30"
                    />
                  </div>
                </div>
              </div>

              {/* Conditional Membership Fields */}
              {certType === "membership" && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-white/[0.02] border border-white/5">
                  <div className="space-y-1.5">
                    <Label htmlFor="membershipNumber" className="text-xs text-white/80 font-medium">
                      Membership No. (If Known)
                    </Label>
                    <Input
                      id="membershipNumber"
                      placeholder="e.g. SPSP/FM/2022/012"
                      value={membershipNumber}
                      onChange={(e) => setMembershipNumber(e.target.value)}
                      className="bg-black/30 border-white/15 text-white placeholder:text-white/30 font-mono text-xs"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="membershipCategory" className="text-xs text-white/80 font-medium">
                      Membership Cadre
                    </Label>
                    <Select value={membershipCategory} onValueChange={setMembershipCategory}>
                      <SelectTrigger className="bg-black/30 border-white/15 text-white text-xs">
                        <SelectValue placeholder="Category" />
                      </SelectTrigger>
                      <SelectContent className="bg-slate-900 border-white/15 text-white">
                        <SelectItem value="Fellow">Fellow</SelectItem>
                        <SelectItem value="Full Member">Full Member</SelectItem>
                        <SelectItem value="Associate Member">Associate Member</SelectItem>
                        <SelectItem value="Student Member">Student Member</SelectItem>
                        <SelectItem value="Honorary Fellow">Honorary Fellow</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="yearAttended" className="text-xs text-white/80 font-medium">
                      Induction Year
                    </Label>
                    <Input
                      id="yearAttended"
                      placeholder="e.g. 2018 or 2022"
                      value={yearAttended}
                      onChange={(e) => setYearAttended(e.target.value)}
                      className="bg-black/30 border-white/15 text-white placeholder:text-white/30 text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Conditional Conference Fields */}
              {certType === "conference" && (
                <div className="space-y-4 p-4 rounded-xl bg-white/[0.02] border border-white/5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="conferenceCode" className="text-xs text-white/80 font-medium">
                        Verification Code (If Known)
                      </Label>
                      <Input
                        id="conferenceCode"
                        placeholder="e.g. CONF-2024-001"
                        value={conferenceCode}
                        onChange={(e) => setConferenceCode(e.target.value)}
                        className="bg-black/30 border-white/15 text-white placeholder:text-white/30 font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="yearAttended" className="text-xs text-white/80 font-medium">
                        Conference Year
                      </Label>
                      <Input
                        id="yearAttended"
                        placeholder="e.g. 2026 (Lead City Univ)"
                        value={yearAttended}
                        onChange={(e) => setYearAttended(e.target.value)}
                        className="bg-black/30 border-white/15 text-white placeholder:text-white/30 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="paperTitle" className="text-xs text-white/80 font-medium">
                      Title of Paper / Presentation
                    </Label>
                    <Input
                      id="paperTitle"
                      placeholder="e.g. Traditional Institutions and Conflict Mitigation in Nigeria"
                      value={paperTitle}
                      onChange={(e) => setPaperTitle(e.target.value)}
                      className="bg-black/30 border-white/15 text-white placeholder:text-white/30"
                    />
                  </div>
                </div>
              )}

              {/* Request Details */}
              <div className="space-y-1.5">
                <Label htmlFor="correctionDetails" className="text-xs text-white/80 font-medium">
                  Explain What Needs Correction or Your Request Details <span className="text-amber-400">*</span>
                </Label>
                <Textarea
                  id="correctionDetails"
                  rows={4}
                  placeholder="Please state clearly what needs to be corrected, your induction cohort details, or why you need recertification..."
                  value={correctionDetails}
                  onChange={(e) => setCorrectionDetails(e.target.value)}
                  required
                  className="bg-black/30 border-white/15 text-white placeholder:text-white/30 text-sm leading-relaxed"
                />
              </div>

              {/* Evidence Link / URL */}
              <div className="space-y-1.5">
                <Label htmlFor="evidenceUrl" className="text-xs text-white/80 font-medium">
                  Supporting Document Link (Google Drive / Cloud Link, Optional)
                </Label>
                <div className="relative">
                  <Paperclip className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
                  <Input
                    id="evidenceUrl"
                    placeholder="https://drive.google.com/file/d/... or proof of payment link"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    className="pl-9 bg-black/30 border-white/15 text-white placeholder:text-white/30 text-xs"
                  />
                </div>
                <p className="text-[11px] text-white/40">
                  You may paste a link to a scanned old certificate, induction letter, or conference receipt.
                </p>
              </div>

              {/* Submit Button */}
              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-12 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold shadow-xl shadow-amber-500/20 text-base"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin mr-2" /> Submitting Request...
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5 mr-2" /> Submit Request to Secretariat
                  </>
                )}
              </Button>
            </form>
          </div>
        )}

        {/* Footer info */}
        <p className="text-center text-white/40 text-xs mt-6">
          Official Support Portal &bull; Society for Peace Studies and Practice (SPSP)
        </p>
      </div>
    </div>
  );
}
