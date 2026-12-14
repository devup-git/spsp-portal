import { useState, useEffect } from "react";
import { useParams, useLocation, Link } from "wouter";
import { format } from "date-fns";
import { 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  ShieldCheck, 
  Package, 
  Copy, 
  ExternalLink, 
  Award,
  Sparkles,
  Calendar,
  User,
  Hash,
  Building2,
  Search
} from "lucide-react";
import { PassportPhoto } from "@/components/PassportPhoto";
import { PublicHeader } from "@/components/PublicHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { SlidingTopBanner } from "@/components/SlidingTopBanner";
import { useAuth } from "@/components/SupabaseAuthProvider";
import { EditModeBanner, DuplicateConflictBanner } from "@/components/DuplicateSubmissionNotice";
import { getInitialEditToken, persistEditToken } from "@/lib/editTokenStorage";

export default function VerifyCertificate() {
  const params = useParams<any>();
  const [location, setLocation] = useLocation();
  const { isAdmin } = useAuth();
  const { toast } = useToast();
  const HARDCOPY_TOKEN_KEY = "spsp_hardcopy_edit_token";
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  // Search input state for direct searches on this page
  const [searchInput, setSearchInput] = useState("");

  // Extract query identifier from route params or URL search string
  const searchParams = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
  const searchCode = searchParams.get("code") || searchParams.get("q") || searchParams.get("id");

  let rawParam = (params?.verificationCode || params?.slug || params?.["*"] || params?.["0"] || searchCode || "") as string;
  if (!rawParam && location.startsWith("/verify/")) {
    rawParam = location.substring("/verify/".length);
  } else if (!rawParam && location.startsWith("/member/")) {
    rawParam = location.substring("/member/".length);
  } else if (!rawParam && location.startsWith("/verification/")) {
    rawParam = location.substring("/verification/".length);
  }

  const queryParam = decodeURIComponent(rawParam).trim().replace(/^\/+|\/+$/g, "");

  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isError, setIsError] = useState(false);

  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [receiptData, setReceiptData] = useState<string | null>(null);
  const [orderEditToken, setOrderEditToken] = useState<string | null>(null);
  const [orderConflictError, setOrderConflictError] = useState<string | null>(null);
  const [orderForm, setOrderForm] = useState({
    deliveryAddress: "",
    city: "",
    state: "",
    phone: "",
    deliveryNotes: "",
  });

  useEffect(() => {
    if (!orderModalOpen) return;
    const savedToken = getInitialEditToken(HARDCOPY_TOKEN_KEY);
    if (!savedToken) return;
    (async () => {
      try {
        const res = await fetch(`/api/orders/hardcopy/by-token/${encodeURIComponent(savedToken)}`);
        if (!res.ok) return;
        const json = await res.json();
        const ord = json.order;
        if (!ord || ord.dispatchStatus === "dispatched" || ord.dispatchStatus === "delivered") return;
        setOrderEditToken(savedToken);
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
  }, [orderModalOpen]);

  const handleManualSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const query = searchInput.trim();
    if (!query) return;
    const clean = query.replace(/\//g, "-").replace(/\s+/g, "-");
    setLocation(`/verify/${encodeURIComponent(clean)}`);
  };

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

  useEffect(() => {
    if (!queryParam) {
      setIsLoading(false);
      setData(null);
      setIsError(false);
      return;
    }

    setIsLoading(true);
    setIsError(false);

    const fetchVerification = async () => {
      try {
        const cleanForApi = queryParam.replace(/\//g, "-");
        const res = await fetch(`/api/verify/${encodeURIComponent(cleanForApi)}`);
        const json = await res.json();

        if (json.isConference && json.conferenceRedirectUrl) {
          setLocation(json.conferenceRedirectUrl);
          return;
        }

        if (!res.ok || !json.found || !json.certificate) {
          setIsError(true);
          setData(null);
        } else {
          setData(json);
          setIsError(false);
          // Auto-open hardcopy delivery modal if hardcopy or order query param is present
          try {
            const searchParams = new URLSearchParams(window.location.search);
            if (searchParams.get("hardcopy") === "true" || searchParams.get("order") === "true") {
              setOrderModalOpen(true);
            }
          } catch {
            // fallback
          }
        }
      } catch {
        setIsError(true);
        setData(null);
      } finally {
        setIsLoading(false);
      }
    };

    fetchVerification();
  }, [queryParam]);



  const handleCreateHardcopyOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data?.certificate) return;
    if (!orderForm.deliveryAddress || !orderForm.city || !orderForm.state || !orderForm.phone) {
      toast({ title: "Please fill in all required delivery fields", variant: "destructive" });
      return;
    }

    setIsSubmittingOrder(true);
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
                recipientName: data.certificate.fullName,
                ...(receiptData ? { receiptUrl: receiptData } : {}),
                ...orderForm,
              }
            : {
                certificateId: data.certificate.id,
                verificationCode: data.certificate.verificationCode,
                membershipNumber: data.certificate.membershipNumber,
                recipientName: data.certificate.fullName,
                category: data.certificate.membershipCategory,
                receiptUrl: receiptData,
                ...orderForm,
              },
        ),
      });
      const resData = await res.json();
      if (res.ok) {
        const savedToken = resData.editToken || resData.order?.editToken || orderEditToken;
        if (savedToken) {
          persistEditToken(HARDCOPY_TOKEN_KEY, savedToken);
          setOrderEditToken(savedToken);
        }
        toast({
          title: orderEditToken
            ? "Hard copy certificate order updated!"
            : "Hard copy certificate order received! The Secretariat will arrange nationwide courier dispatch.",
        });
        setOrderModalOpen(false);
        setReceiptData(null);
      } else if (res.status === 409) {
        setOrderConflictError(
          resData.error ||
            "An active hardcopy order already exists for this certificate. Duplicate orders are not permitted.",
        );
      } else {
        toast({ title: resData.error || "Failed to place order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error submitting order", variant: "destructive" });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 font-sans">
      {/* Sliding Top Banner */}
      <SlidingTopBanner />

      {/* Header */}
      <PublicHeader
        mode="standalone"
        variant="dark"
        brandTitle="SPSP National Registry"
        subtitle="Official Credential Verification"
        backHref={isAdmin ? "/" : undefined}
        backLabel={isAdmin ? "Search Registry" : undefined}
        maxWidthClass="max-w-4xl"
      />

      {/* Main Body */}
      <main className="flex-1 container mx-auto px-4 sm:px-6 lg:px-8 max-w-3xl py-10 sm:py-14 relative overflow-hidden">
        
        {/* Glow */}
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[500px] h-[500px] bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

        {isLoading ? (
          <div className="space-y-6">
            <Skeleton className="h-28 w-full rounded-2xl bg-slate-800" />
            <Skeleton className="h-[420px] w-full rounded-2xl bg-slate-800" />
          </div>
        ) : !queryParam ? (
          <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-8 sm:p-12 shadow-2xl backdrop-blur-xl relative overflow-hidden">
            <div className="text-center max-w-xl mx-auto space-y-5">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-800/80 border border-slate-700/80 text-amber-400 text-xs font-semibold shadow-inner">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                SPSP National Credential Registry
              </div>

              <h2 className="text-2xl sm:text-4xl font-extrabold text-white font-serif tracking-tight">
                Verify SPSP Certificate
              </h2>

              <p className="text-sm text-slate-300 leading-relaxed">
                Enter a Certificate Verification Code (e.g. <span className="font-mono text-amber-400">SPSP-SM-2026-0013</span>), Official Membership Number (e.g. <span className="font-mono text-amber-400">SPSP/SM/2026/0014</span>), or Full Inductee Name.
              </p>

              <form onSubmit={handleManualSearch} className="pt-3 space-y-3">
                <div className="relative">
                  <Search className="absolute left-4 top-3.5 h-5 w-5 text-slate-400" />
                  <Input
                    type="text"
                    placeholder="Enter Code, Number, or Name..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="w-full h-12 bg-slate-950/80 border-slate-700 text-white placeholder:text-slate-500 pl-12 pr-4 rounded-xl text-sm sm:text-base focus-visible:ring-amber-500"
                    autoFocus
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full h-12 bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-bold rounded-xl shadow-lg transition-all"
                >
                  <ShieldCheck className="mr-2 h-5 w-5" />
                  Verify Credential Now
                </Button>
              </form>

              {isAdmin && (
                <div className="pt-6 border-t border-slate-800/80">
                  <p className="text-xs text-slate-400 mb-2.5 font-medium">Quick example lookups:</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {["SPSP-SM-2026-0013", "SPSP-SM-2026-0014", "SPSP-SM-2026-0015"].map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => {
                          setSearchInput(ex);
                          setLocation(`/verify/${ex}`);
                        }}
                        className="px-3 py-1 text-xs rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-mono border border-slate-700 transition-colors cursor-pointer"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : isError || !data?.found || !data.certificate ? (
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-8 sm:p-12 text-center shadow-xl space-y-6">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-red-950/50 border border-red-900/50 text-red-400 mb-2">
              <AlertCircle className="h-10 w-10" />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-white mb-2 font-serif">Certificate Record Not Found</h2>
              <p className="text-slate-400 max-w-md mx-auto text-sm leading-relaxed">
                The query identifier <strong className="text-amber-400 font-mono">"{queryParam}"</strong> does not match any authenticated certificate or member profile in the SPSP National Registry.
              </p>
            </div>

            <form onSubmit={handleManualSearch} className="max-w-md mx-auto pt-2 space-y-3">
              <div className="relative">
                <Search className="absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                <Input
                  type="text"
                  placeholder="Enter another code or name..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="w-full h-11 bg-slate-950 border-slate-700 text-white placeholder:text-slate-500 pl-10 pr-3 rounded-xl text-sm"
                />
              </div>
              <Button type="submit" className="w-full h-11 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-xl">
                Try Search Again
              </Button>
            </form>

            {isAdmin && (
              <div className="pt-2">
                <Button asChild variant="ghost" size="sm" className="text-slate-400 hover:text-white">
                  <Link href="/">← Return to Home</Link>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6 animate-in fade-in zoom-in-95 duration-300">
            
            {/* Status Banner */}
            {data.certificate.status === "active" ? (
              <div className="bg-gradient-to-r from-emerald-950/80 via-emerald-900/40 to-slate-900 border border-emerald-500/40 rounded-2xl p-6 shadow-xl flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-4">
                  <div className="h-12 w-12 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
                    <ShieldCheck className="h-7 w-7" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">Authentic Credential</span>
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    </div>
                    <h2 className="text-lg font-bold text-white">Officially Verified & Active in National Registry</h2>
                  </div>
                </div>
                <Badge className="bg-emerald-500 text-slate-950 font-extrabold px-3 py-1 text-xs uppercase tracking-wider">
                  VERIFIED ACTIVE
                </Badge>
              </div>
            ) : data.certificate.status === "revoked" ? (
              <div className="bg-red-950/80 border border-red-500/50 rounded-2xl p-6 shadow-xl flex items-center gap-4">
                <div className="h-12 w-12 rounded-xl bg-red-500/20 text-red-400 flex items-center justify-center shrink-0">
                  <XCircle className="h-7 w-7" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-red-400">Status Notice</div>
                  <h2 className="text-lg font-bold text-white">This Certificate Has Been Revoked</h2>
                  <p className="text-xs text-red-300 mt-1">This credential is no longer valid on the SPSP National Registry.</p>
                </div>
              </div>
            ) : null}

            {/* Credential Card */}
            <div className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden backdrop-blur-xl">
              
              {/* Header Gradient */}
              <div className="bg-gradient-to-r from-[#071e50] via-[#0d3b82] to-[#071e50] p-6 sm:p-8 text-white border-b border-blue-900/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
                <div className="space-y-1">
                  <div className="text-amber-400 text-xs font-bold uppercase tracking-widest flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" /> Society for Peace Studies and Practice
                  </div>
                  <h1 className="text-2xl sm:text-3xl font-bold text-white font-serif tracking-tight">
                    {data.certificate.fullName}
                  </h1>
                  <div className="text-xs font-semibold text-slate-300 flex items-center gap-2 pt-1">
                    <span className="text-amber-400 font-bold">{data.certificate.membershipCategory}</span>
                    <span>•</span>
                    <span className="font-mono text-red-400 font-bold">{data.certificate.membershipNumber}</span>
                  </div>
                </div>

                {/* Member Passport Photo or Seal */}
                {["Fellow", "Honorary Fellow", "Full Member", "Institutional Member"].includes(data.certificate.membershipCategory) || data.certificate.photoUrl ? (
                  <div className="relative shrink-0">
                    <PassportPhoto
                      src={data.certificate.photoUrl}
                      alt={data.certificate.fullName}
                      className="h-24 w-20 object-cover rounded-xl border-2 border-amber-400/60 shadow-lg bg-slate-800"
                      useCrestFallback={true}
                    />
                    <div className="absolute -bottom-2 -right-2 bg-emerald-500 text-slate-950 p-1 rounded-full shadow">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                  </div>
                ) : (
                  <div className="h-20 w-20 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 shadow-inner">
                    <Award className="h-10 w-10" />
                  </div>
                )}
              </div>

              {/* Credential Data Grid */}
              <div className="p-6 sm:p-8 space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800/80 space-y-1">
                    <div className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Hash className="h-3.5 w-3.5 text-amber-400" />
                      Verified Membership Number
                    </div>
                    <div className="font-mono font-bold text-red-400 text-base">
                      {data.certificate.membershipNumber}
                    </div>
                  </div>

                  <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800/80 space-y-1">
                    <div className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Award className="h-3.5 w-3.5 text-blue-400" />
                      Membership Cadre
                    </div>
                    <div className="font-semibold text-white text-base">
                      {data.certificate.membershipCategory}
                    </div>
                  </div>

                  <div className="bg-slate-950/60 p-4 rounded-xl border border-slate-800/80 space-y-1">
                    <div className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-emerald-400" />
                      Issue / Induction Date
                    </div>
                    <div className="font-semibold text-white text-sm">
                      {format(new Date(data.certificate.issueDate), "MMMM d, yyyy")}
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="pt-2 flex flex-col sm:flex-row items-center gap-3">
                  {/* Hard Copy Dispatch Modal */}
                  <Dialog open={orderModalOpen} onOpenChange={setOrderModalOpen}>
                    <DialogTrigger asChild>
                      <Button className="w-full sm:w-auto h-12 bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-400 text-slate-950 font-extrabold text-sm px-8 rounded-xl shadow-xl transition-all hover:scale-105 cursor-pointer">
                        <Package className="mr-2 h-4 w-4 text-slate-950" />
                        Order Framed Certificate Now!
                      </Button>
                    </DialogTrigger>
                    <DialogContent 
                      className="sm:max-w-[520px] max-h-[90vh] flex flex-col p-0 overflow-hidden bg-slate-900 border-slate-800 text-white shadow-2xl"
                      onPointerDownOutside={(e) => {
                        e.preventDefault();
                      }}
                    >
                      <div className="p-6 pb-2 border-b border-slate-800">
                        <DialogHeader>
                          <DialogTitle className="flex items-center gap-2 text-white font-serif">
                            <Package className="h-5 w-5 text-amber-400" />
                            Official Framed Certificate up for grabs
                          </DialogTitle>
                          <DialogDescription className="text-slate-400 text-xs">
                            Display your peacebuilding credentials with pride. Request an executive framed archival certificate dispatched by accredited courier across all 36 States &amp; FCT Abuja.
                          </DialogDescription>
                        </DialogHeader>
                      </div>
                      <form onSubmit={handleCreateHardcopyOrder} className="flex flex-col flex-1 overflow-hidden text-left">
                        <div className="p-6 pt-3 overflow-y-auto flex-1 space-y-4">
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
                          {/* Official Bank Payment Card */}
                          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3.5 text-xs space-y-2.5">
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

                          <div className="space-y-1">
                            <Label className="text-xs text-slate-300">Recipient Name</Label>
                            <Input value={data.certificate.fullName} disabled className="bg-slate-950 border-slate-800 text-slate-300" />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-slate-300">Delivery Street Address *</Label>
                            <Input
                              placeholder="e.g. 12 Peace Avenue, Victoria Island"
                              value={orderForm.deliveryAddress}
                              onChange={(e) => setOrderForm({ ...orderForm, deliveryAddress: e.target.value })}
                              required
                              className="bg-slate-950 border-slate-800 text-white"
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
                                className="bg-slate-950 border-slate-800 text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs text-slate-300">State *</Label>
                              <Input
                                placeholder="e.g. Lagos State"
                                value={orderForm.state}
                                onChange={(e) => setOrderForm({ ...orderForm, state: e.target.value })}
                                required
                                className="bg-slate-950 border-slate-800 text-white"
                              />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-slate-300">Contact Phone Number *</Label>
                            <Input
                              placeholder="e.g. 0803 123 4567"
                              value={orderForm.phone}
                              onChange={(e) => setOrderForm({ ...orderForm, phone: e.target.value })}
                              required
                              className="bg-slate-950 border-slate-800 text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-slate-300">Delivery Notes</Label>
                            <Input
                              placeholder="Optional landmark or apartment number"
                              value={orderForm.deliveryNotes}
                              onChange={(e) => setOrderForm({ ...orderForm, deliveryNotes: e.target.value })}
                              className="bg-slate-950 border-slate-800 text-white"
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
                        </div>

                        <DialogFooter className="p-4 bg-slate-900/95 border-t border-slate-800 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
                          <Button type="button" variant="ghost" onClick={() => setOrderModalOpen(false)} className="w-full sm:w-auto min-h-[44px] text-slate-400 hover:text-white">
                            Cancel
                          </Button>
                          <Button type="submit" disabled={isSubmittingOrder} className="w-full sm:w-auto min-h-[44px] bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold shadow-lg">
                            {isSubmittingOrder
                              ? orderEditToken
                                ? "Saving Order Updates..."
                                : "Submitting Order..."
                              : orderEditToken
                              ? "Save Updated Order"
                              : "Confirm Framed Certificate Order"}
                          </Button>
                        </DialogFooter>
                      </form>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>

              {/* Footer Trust Info */}
              <div className="bg-slate-950/80 px-6 py-4 border-t border-slate-800/80 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-2">
                <span>Incorporated Trustees • Est. 2006</span>
                <span>Cryptographically Validated</span>
              </div>
            </div>

          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 border-t border-slate-800 py-6 text-center text-xs text-slate-500">
        <p>© {new Date().getFullYear()} Society for Peace Studies and Practice (SPSP). All Rights Reserved.</p>
      </footer>
    </div>
  );
}
