import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth, useUser } from "@/components/SupabaseAuthProvider";
import { SlidingTopBanner } from "@/components/SlidingTopBanner";
import { PublicHeader } from "@/components/PublicHeader";
import { EditModeBanner, DuplicateConflictBanner } from "@/components/DuplicateSubmissionNotice";
import { getInitialEditToken, persistEditToken } from "@/lib/editTokenStorage";
import { useToast } from "@/hooks/use-toast";
import { 
  Search, 
  ShieldCheck, 
  Award, 
  QrCode, 
  CheckCircle2, 
  ArrowRight, 
  Package, 
  Users, 
  Sparkles, 
  ExternalLink,
  FileText,
  Truck,
  Frame,
  Check,
  Building2,
  Phone,
  MapPin,
  Clock
} from "lucide-react";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export default function Home() {
  const { isSignedIn } = useUser();
  const { isAdmin } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");

  // Hard Copy Direct Order Dialog state
  const HARDCOPY_TOKEN_KEY = "spsp_hardcopy_edit_token";
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [certQuery, setCertQuery] = useState("");
  const [verifiedCert, setVerifiedCert] = useState<any>(null);
  const [isVerifyingCert, setIsVerifyingCert] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderEditToken, setOrderEditToken] = useState<string | null>(null);
  const [orderConflictError, setOrderConflictError] = useState<string | null>(null);
  const [orderForm, setOrderForm] = useState({
    deliveryAddress: "",
    city: "",
    state: "",
    phone: "",
    deliveryNotes: "",
  });
  const [receiptData, setReceiptData] = useState<string | null>(null);

  useEffect(() => {
    if (!isOrderModalOpen) return;
    const savedToken = getInitialEditToken(HARDCOPY_TOKEN_KEY);
    if (!savedToken) return;
    (async () => {
      try {
        const res = await fetch(`/api/orders/hardcopy/by-token/${encodeURIComponent(savedToken)}`);
        if (!res.ok) return;
        const data = await res.json();
        const ord = data.order;
        if (!ord || ord.dispatchStatus === "dispatched" || ord.dispatchStatus === "delivered") return;
        setOrderEditToken(savedToken);
        setVerifiedCert({
          id: ord.certificateId,
          verificationCode: ord.verificationCode,
          membershipNumber: ord.membershipNumber,
          fullName: ord.recipientName,
          membershipCategory: ord.category,
        });
        setOrderForm({
          deliveryAddress: ord.deliveryAddress || "",
          city: ord.city || "",
          state: ord.state || "",
          phone: ord.phone || "",
          deliveryNotes: ord.deliveryNotes || "",
        });
      } catch {
        // Ignore stale token
      }
    })();
  }, [isOrderModalOpen]);

  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast({ title: "Receipt file must be under 10MB", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptData(reader.result as string);
      toast({ title: "Payment receipt attached successfully" });
    };
    reader.readAsDataURL(file);
  };

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;
    const clean = query.replace(/\//g, "-").replace(/\s+/g, "-");
    setLocation(`/verify/${encodeURIComponent(clean)}`);
  };

  const handleLookupForOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!certQuery.trim()) return;

    setIsVerifyingCert(true);
    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(certQuery.trim())}`);
      const data = await res.json();
      if (res.ok && data.found && data.certificate) {
        setVerifiedCert(data.certificate);
        setOrderForm(prev => ({
          ...prev,
          phone: data.certificate.phone || prev.phone,
        }));
      } else {
        toast({
          title: "Certificate Not Found",
          description: "Please verify your code (e.g. SPSP-FM-2026-0001) or full name.",
          variant: "destructive",
        });
      }
    } catch {
      toast({ title: "Network error verifying certificate", variant: "destructive" });
    } finally {
      setIsVerifyingCert(false);
    }
  };

  const handleCreateHardcopyOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifiedCert) return;

    setIsSubmittingOrder(true);
    setOrderConflictError(null);
    try {
      const endpoint = orderEditToken
        ? `/api/orders/hardcopy/by-token/${encodeURIComponent(orderEditToken)}`
        : "/api/orders/hardcopy";
      const res = await fetch(endpoint, {
        method: orderEditToken ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          orderEditToken
            ? {
                recipientName: verifiedCert.fullName,
                ...(receiptData ? { receiptUrl: receiptData } : {}),
                ...orderForm,
              }
            : {
                certificateId: verifiedCert.id,
                verificationCode: verifiedCert.verificationCode,
                membershipNumber: verifiedCert.membershipNumber,
                recipientName: verifiedCert.fullName,
                category: verifiedCert.membershipCategory,
                receiptUrl: receiptData,
                ...orderForm,
              },
        ),
      });

      const data = await res.json();
      if (res.ok) {
        const savedToken = data.editToken || data.order?.editToken || orderEditToken;
        if (savedToken) {
          persistEditToken(HARDCOPY_TOKEN_KEY, savedToken);
          setOrderEditToken(savedToken);
        }
        toast({
          title: orderEditToken ? "Hard Copy Order Updated!" : "Hard Copy Order Received!",
          description: orderEditToken
            ? "Your existing dispatch order has been updated."
            : "Your dispatch request has been logged with the Secretariat.",
        });
        setIsOrderModalOpen(false);
        setReceiptData(null);
      } else if (res.status === 409) {
        setOrderConflictError(
          data.error ||
            "An active hardcopy order already exists for this certificate. Only one order can be placed and edited.",
        );
      } else {
        toast({ title: data.error || "Failed to submit order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error submitting order", variant: "destructive" });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 font-sans selection:bg-amber-500 selection:text-slate-950">
      
      {/* ── Sliding Top Announcement Bar ─────────────────────────────────── */}
      <SlidingTopBanner />

      {/* ── Navbar ──────────────────────────────────────────────────────── */}
      <PublicHeader mode="home" variant="dark" isSignedIn={isSignedIn} />

      {/* ── Hero & Search Section ────────────────────────────────────────── */}
      <section className="relative pt-16 pb-20 md:pt-24 md:pb-28 overflow-hidden">
        {/* Glow Gradients */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-1/3 right-10 w-[400px] h-[400px] bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-5xl text-center relative z-10 space-y-8">
          
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-800/80 border border-slate-700/80 text-amber-400 text-xs font-semibold shadow-inner">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Blockchain-Grade National Registry Verification
          </div>

          <h1 className="text-[clamp(1.75rem,4.6vw,3.75rem)] font-extrabold text-white tracking-tight leading-[1.15] font-serif">
            Verify & Authenticate Official <br />
            <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-500 bg-clip-text text-transparent">
              SPSP Membership Credentials
            </span>
          </h1>

          <p className="text-base sm:text-lg text-slate-300 max-w-2xl mx-auto leading-relaxed">
            Instant digital validation for Fellows, Full Members, Associates, and Student Members of Nigeria's premier professional peacebuilding body.
          </p>

          {/* Search Verification Bar */}
          <div className="max-w-2xl mx-auto pt-4">
            <form onSubmit={handleVerifySubmit} className="relative group">
              <div className="absolute -inset-1 bg-gradient-to-r from-amber-500 via-blue-600 to-amber-500 rounded-2xl blur opacity-30 group-hover:opacity-60 transition duration-300" />
              <div className="relative bg-slate-900/90 border border-slate-700/80 rounded-2xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-center gap-2 shadow-2xl backdrop-blur-xl">
                <div className="relative flex-1 w-full">
                  <Search className="absolute left-3.5 top-3.5 h-5 w-5 text-slate-400" />
                  <Input
                    placeholder="Enter Verification Code, Member Number, or Name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-transparent border-0 text-white placeholder-slate-400 pl-11 text-sm sm:text-base focus-visible:ring-0 focus-visible:ring-offset-0 h-11"
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full sm:w-auto h-11 px-6 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-xl shadow-lg transition-all cursor-pointer"
                >
                  <span>Verify Now</span>
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>
              </div>
            </form>

            {/* Verified Example Lookups (Admin only) */}
            {isAdmin && (
              <div className="flex items-center justify-center gap-3 text-xs text-slate-400 mt-4 flex-wrap">
                <span className="text-slate-400 font-medium">Try verified example lookups:</span>
                <button
                  type="button"
                  onClick={() => setLocation("/verify/SPSP-FM-2026-0001")}
                  className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-amber-300 font-mono border border-slate-700 transition-colors cursor-pointer"
                >
                  SPSP-FM-2026-0001
                </button>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => setLocation("/verify/SPSP-F-2026-0001")}
                  className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-amber-300 font-mono border border-slate-700 transition-colors cursor-pointer"
                >
                  SPSP-F-2026-0001
                </button>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => setLocation("/verify/SPSP-AM-2026-0001")}
                  className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-emerald-300 font-mono border border-slate-700 transition-colors cursor-pointer"
                >
                  SPSP-AM-2026-0001
                </button>
              </div>
            )}
            {/* Certificate Correction / Recertification & Membership Join Banner */}
            <div className="mt-8 pt-6 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-center gap-3 text-xs text-slate-400">
              <span className="text-slate-300">Interested in joining SPSP or need certificate corrections?</span>
              <Link href="/join" className="text-emerald-400 font-semibold hover:underline flex items-center gap-1">
                Apply for Membership &rarr;
              </Link>
              <span className="hidden sm:inline text-slate-700">|</span>
              <Link href="/support" className="text-amber-400 font-semibold hover:underline flex items-center gap-1">
                Submit a Secretariat Request &rarr;
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── Hard Copy Executive Certificate Dispatch Showcase ─────────────── */}
      <section className="py-16 bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 border-t border-slate-800/80 relative overflow-hidden">
        <div className="absolute -top-32 right-1/4 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl relative z-10">
          <div className="bg-gradient-to-r from-slate-900 via-[#0a1e46] to-slate-900 border-2 border-amber-500/40 rounded-3xl p-5 sm:p-12 shadow-2xl relative overflow-hidden backdrop-blur-xl">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              
              <div className="lg:col-span-7 space-y-6 text-left">
                <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-amber-400/10 border border-amber-400/30 text-amber-300 text-xs font-bold uppercase tracking-wider">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Premium Secretariat Service
                </div>

                <h2 className="text-2xl sm:text-4xl font-extrabold text-white font-serif tracking-tight leading-tight">
                  <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-400 bg-clip-text text-transparent">
                    Official Framed Certificate up for grabs
                  </span>
                </h2>

                <p className="text-sm sm:text-base text-slate-300 leading-relaxed font-medium">
                  Display your peacebuilding credentials with pride. Order an executive museum-grade archival parchment certificate encased in a luxury handcrafted frame with gold fillet and tamper-proof security hologram.
                </p>

                {/* Selling Points Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div className="flex items-start gap-2.5 text-xs text-slate-200">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Executive Handcrafted Wooden Frame</strong> with luxury gold inner fillet</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-xs text-slate-200">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Archival Parchment Paper</strong> with security seal &amp; QR verification</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-xs text-slate-200">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Insured Doorstep Delivery</strong> across all 36 States &amp; FCT Abuja</span>
                  </div>
                  <div className="flex items-start gap-2.5 text-xs text-slate-200">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><strong>Priority 48-Hour Secretariat Dispatch</strong> with live courier tracking</span>
                  </div>
                </div>

                <div className="pt-4 flex flex-col sm:flex-row items-center gap-4">
                  <Button
                    onClick={() => setIsOrderModalOpen(true)}
                    className="w-full sm:w-auto h-12 px-8 bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-extrabold text-sm rounded-xl shadow-xl transition-all hover:scale-105 cursor-pointer"
                  >
                    <Package className="mr-2 h-4 w-4 text-slate-950" />
                    Order Framed Certificate Now!
                  </Button>
                  <div className="text-xs text-slate-400 flex items-center gap-1.5">
                    <Truck className="h-4 w-4 text-amber-400" />
                    Standard nationwide courier delivery included
                  </div>
                </div>
              </div>

              {/* Right Decorative Showcase Card */}
              <div className="lg:col-span-5 flex justify-center">
                <div className="relative group w-full max-w-sm">
                  <div className="absolute -inset-2 bg-gradient-to-r from-amber-500/20 to-blue-600/20 rounded-3xl blur-xl group-hover:opacity-100 transition duration-500" />
                  <div className="relative bg-slate-950/90 border border-amber-500/30 rounded-2xl p-6 shadow-2xl text-center space-y-4 backdrop-blur-md">
                    <div className="h-20 w-20 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center mx-auto shadow-inner">
                      <Frame className="h-10 w-10 text-amber-400" />
                    </div>
                    <div className="space-y-1">
                      <div className="text-base font-bold text-white font-serif">Executive Wall-Mounted Display</div>
                      <p className="text-xs text-slate-400">Standard A4 / Archival format customized with your inducted cadre seal</p>
                    </div>
                    <div className="bg-slate-900/80 rounded-xl p-3 border border-slate-800 text-left text-xs space-y-1.5">
                      <div className="flex justify-between text-slate-300">
                        <span>Official Processing:</span>
                        <span className="font-semibold text-white">Secretariat Approved</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Courier Dispatch:</span>
                        <span className="font-semibold text-emerald-400">Tracked Express</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>Delivery Scope:</span>
                        <span className="font-bold text-amber-400">36 States &amp; FCT Abuja</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

            </div>
          </div>
        </div>
      </section>

      {/* ── Membership Categories Showcase ─────────────────────────────── */}
      <section className="py-16 bg-slate-900 border-y border-slate-800">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl">
          <div className="text-center space-y-3 mb-12">
            <div className="text-xs font-bold text-amber-400 uppercase tracking-widest">
              Professional Membership Cadres
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white font-serif">
              Official SPSP Membership Categories
            </h2>
            <p className="text-sm text-slate-400 max-w-lg mx-auto">
              Each tier represents distinct professional criteria, ethical dedication, and accredited contribution to peacebuilding.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            
            {/* Fellow */}
            <div className="bg-slate-950 border border-amber-500/30 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between hover:border-amber-500/60 transition-all shadow-lg">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center font-bold">
                  <Award className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white font-serif">Fellow (FSPSP)</h3>
                  <div className="text-xs font-mono text-amber-400 font-semibold">Post-nominal: , fspsp</div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Highest honor awarded to distinguished scholars, practitioners, and leaders with over 10 years of senior peace practice.
                </p>
              </div>
            </div>

            {/* Full Member */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between hover:border-blue-500/50 transition-all shadow-lg">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center font-bold">
                  <Users className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white font-serif">Full Member (FM)</h3>
                  <div className="text-xs font-mono text-blue-400 font-semibold">Category: Full Practice</div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Certified professionals and researchers actively engaged in conflict resolution, dialogue facilitation, and security studies.
                </p>
              </div>
            </div>

            {/* Associate Member */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between hover:border-emerald-500/50 transition-all shadow-lg">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center font-bold">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white font-serif">Associate Member</h3>
                  <div className="text-xs font-mono text-emerald-400 font-semibold">Category: Associate</div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Early-to-mid career practitioners advancing their expertise in non-violent conflict transformation and mediation.
                </p>
              </div>
            </div>

            {/* Student Member */}
            <div className="bg-slate-950 border border-slate-800 rounded-2xl p-6 relative overflow-hidden flex flex-col justify-between hover:border-purple-500/50 transition-all shadow-lg">
              <div className="space-y-3">
                <div className="h-10 w-10 rounded-xl bg-purple-500/10 text-purple-400 flex items-center justify-center font-bold">
                  <FileText className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-white font-serif">Student Member</h3>
                  <div className="text-xs font-mono text-purple-400 font-semibold">Category: Academic</div>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Undergraduate and postgraduate researchers in peace, security, strategic, and international relations disciplines.
                </p>
              </div>
            </div>

          </div>
        </div>
      </section>

      {/* ── Hard Copy Direct Ordering Dialog ──────────────────────────────── */}
      {/* ── Hard Copy Direct Ordering Dialog ──────────────────────────────── */}
      <Dialog open={isOrderModalOpen} onOpenChange={setIsOrderModalOpen}>
        <DialogContent 
          className="sm:max-w-[520px] max-h-[90vh] flex flex-col p-0 overflow-hidden bg-slate-900 border-slate-800 text-white shadow-2xl"
          onPointerDownOutside={(e) => {
            // Prevent accidental dismiss while filling order details
            if (verifiedCert) e.preventDefault();
          }}
        >
          <div className="p-6 pb-3 border-b border-slate-800/80 shrink-0">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-white font-serif text-lg">
                <Package className="h-5 w-5 text-amber-400" />
                Official Framed Certificate up for grabs
              </DialogTitle>
              <DialogDescription className="text-slate-400 text-xs">
                Display your peacebuilding credentials with pride. Direct nationwide doorstep dispatch by accredited courier across all 36 States &amp; FCT Abuja.
              </DialogDescription>
            </DialogHeader>
          </div>

          <div className="p-6 pt-3 overflow-y-auto flex-1 space-y-4">
            {!verifiedCert ? (
              <form onSubmit={handleLookupForOrder} className="space-y-4 pt-1">
                <div className="space-y-1.5 text-left">
                  <Label className="text-xs font-semibold text-slate-200">
                    Enter Verification Code or Certificate Number
                  </Label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="e.g. SPSP-FM-2026-0001"
                      value={certQuery}
                      onChange={(e) => setCertQuery(e.target.value)}
                      required
                      className="h-11 bg-slate-950 border-slate-800 text-white font-mono text-sm"
                    />
                    <Button
                      type="submit"
                      disabled={isVerifyingCert}
                      className="w-full sm:w-auto min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shrink-0"
                    >
                      {isVerifyingCert ? "Verifying..." : "Find"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Lookup your certificate to auto-fill member name and category details.
                  </p>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCreateHardcopyOrder} className="space-y-4 pt-1 text-left">
                {orderEditToken && (
                  <EditModeBanner
                    tone="dark"
                    title="Edit Mode — Existing Hardcopy Order"
                    description="You already have an active framed certificate dispatch order. Update your delivery details or receipt below."
                  />
                )}
                {orderConflictError && (
                  <DuplicateConflictBanner tone="dark" message={orderConflictError} />
                )}
                {/* Official Bank Details Card */}
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 text-xs space-y-2">
                  <div className="font-bold text-amber-400 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                    <Building2 className="h-4 w-4" /> Official Bank Details for Payment (₦50,000)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5 font-mono text-slate-200">
                    <div><span className="text-slate-400 block text-[10px] uppercase font-sans">Bank</span>First Bank</div>
                    <div><span className="text-slate-400 block text-[10px] uppercase font-sans">Account No.</span><span className="text-amber-400 font-bold text-sm tracking-wider">2009241840</span></div>
                    <div><span className="text-slate-400 block text-[10px] uppercase font-sans">Account Name</span>Society for Peace Studies and Practice</div>
                  </div>
                  <p className="text-[11px] text-amber-200/80 leading-relaxed pt-0.5">
                    Kindly transfer ₦50,000 to the First Bank account above, then attach your payment receipt below for prompt courier dispatch.
                  </p>
                </div>

                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Recipient Member:</span>
                    <span className="font-bold text-white">{verifiedCert.fullName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Cadre:</span>
                    <span className="font-semibold text-amber-400">{verifiedCert.membershipCategory}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Code / Number:</span>
                    <span className="font-mono text-slate-300">{verifiedCert.verificationCode}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Delivery Street Address *</Label>
                  <Input
                    placeholder="e.g. 12 Peace Avenue, Victoria Island"
                    value={orderForm.deliveryAddress}
                    onChange={(e) => setOrderForm({ ...orderForm, deliveryAddress: e.target.value })}
                    required
                    className="bg-slate-950 border-slate-800 text-white text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">City / Town *</Label>
                    <Input
                      placeholder="e.g. Lagos"
                      value={orderForm.city}
                      onChange={(e) => setOrderForm({ ...orderForm, city: e.target.value })}
                      required
                      className="bg-slate-950 border-slate-800 text-white text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-300">State *</Label>
                    <Input
                      placeholder="e.g. Lagos State"
                      value={orderForm.state}
                      onChange={(e) => setOrderForm({ ...orderForm, state: e.target.value })}
                      required
                      className="bg-slate-950 border-slate-800 text-white text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Contact Phone / WhatsApp *</Label>
                  <Input
                    placeholder="e.g. 0803 123 4567"
                    value={orderForm.phone}
                    onChange={(e) => setOrderForm({ ...orderForm, phone: e.target.value })}
                    required
                    className="bg-slate-950 border-slate-800 text-white text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-300">Delivery Notes (Optional)</Label>
                  <Input
                    placeholder="Apartment number, landmark or reception instructions"
                    value={orderForm.deliveryNotes}
                    onChange={(e) => setOrderForm({ ...orderForm, deliveryNotes: e.target.value })}
                    className="bg-slate-950 border-slate-800 text-white text-sm"
                  />
                </div>

                {/* Payment Receipt Upload */}
                <div className="space-y-1">
                  <Label className="text-xs text-slate-300 flex items-center justify-between">
                    <span>Upload Payment Receipt / Transfer Slip</span>
                    <span className="text-[10px] text-amber-400 font-semibold">Recommended</span>
                  </Label>
                  <Input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleReceiptUpload}
                    className="bg-slate-950 border-slate-800 text-white cursor-pointer text-xs"
                  />
                  {receiptData && (
                    <p className="text-[11px] text-emerald-400 flex items-center gap-1 mt-1 font-medium">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Payment receipt attached successfully
                    </p>
                  )}
                </div>

                <DialogFooter className="pt-3 sticky bottom-0 bg-slate-900/95 py-2 -mx-2 px-2 border-t border-slate-800 flex flex-col-reverse sm:flex-row gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setVerifiedCert(null)}
                    className="w-full sm:w-auto min-h-[44px] text-slate-400 hover:text-white text-xs"
                  >
                    Change Member
                  </Button>
                  <Button
                    type="submit"
                    disabled={isSubmittingOrder}
                    className="w-full sm:w-auto min-h-[44px] bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold shadow-lg"
                  >
                    {isSubmittingOrder
                      ? orderEditToken
                        ? "Saving Order Changes..."
                        : "Submitting Dispatch Request..."
                      : orderEditToken
                      ? "Save Updated Order"
                      : "Confirm Framed Certificate Order"}
                  </Button>
                </DialogFooter>
              </form>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer className="bg-slate-900 border-t border-slate-800 py-10 text-slate-400 text-xs">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
          <div className="flex items-center gap-3">
            <img src={`${basePath}/logo.jpeg`} alt="SPSP" className="h-8 w-8 bg-white rounded p-1 object-contain" />
            <div>
              <div className="font-bold text-white">Society for Peace Studies and Practice (SPSP)</div>
              <div className="text-slate-500">Incorporated Trustees • Est. 2006</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
            <Link href="/join" className="hover:text-emerald-400 transition-colors">
              Join SPSP
            </Link>
            <Link href="/support" className="hover:text-amber-400 transition-colors">
              Corrections &amp; Claims
            </Link>
            <Link href="/admin/dashboard" className="hover:text-amber-400 transition-colors">
              {isSignedIn || isAdmin ? "Admin Portal" : "Admin Login"}
            </Link>
            {isAdmin && (
              <>
                <a href="https://spsp.org.ng" target="_blank" rel="noreferrer" className="hover:text-amber-400 transition-colors flex items-center gap-1">
                  Official Website <ExternalLink className="h-3 w-3" />
                </a>
                <Link href="/inductees/register" className="hover:text-amber-400 transition-colors">
                  Inductees Portal
                </Link>
              </>
            )}
          </div>
        </div>

        <div className="text-center text-[11px] text-slate-600 mt-8">
          © {new Date().getFullYear()} Society for Peace Studies and Practice. All Rights Reserved.
        </div>
      </footer>

    </div>
  );
}
