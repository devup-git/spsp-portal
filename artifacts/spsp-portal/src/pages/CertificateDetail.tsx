import { useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { 
  useGetCertificate, 
  useRevokeCertificate, 
  useDownloadCertificate,
  useDeleteCertificate,
  useSendCertificateEmailTrigger,
  getGetCertificateQueryKey,
  getListCertificatesQueryKey,
  getGetCertificateStatsQueryKey
} from "@workspace/api-client-react";
import { useParams, Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { 
  ArrowLeft, 
  Download, 
  ShieldAlert, 
  CheckCircle, 
  Copy, 
  Edit, 
  Trash2, 
  Send, 
  RefreshCw, 
  Package, 
  MessageCircle,
  Image as ImageIcon,
  ExternalLink,
  Mail 
} from "lucide-react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { authFetch } from "@/lib/authFetch";
import { PassportPhoto } from "@/components/PassportPhoto";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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

export default function CertificateDetail() {
  const { id } = useParams<{ id: string }>();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const { data: cert, isLoading } = useGetCertificate(id || "", {
    query: { enabled: !!id, queryKey: getGetCertificateQueryKey(id || "") }
  });
  
  const revokeCert = useRevokeCertificate();
  const deleteCert = useDeleteCertificate();
  const [, setLocation] = useLocation();
  const { refetch: getDownloadUrl, isFetching: isDownloading } = useDownloadCertificate(id || "", {
    query: { enabled: false, queryKey: ["download", id] }
  });
  const sendEmail = useSendCertificateEmailTrigger();

  const [isRegenerating, setIsRegenerating] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [orderForm, setOrderForm] = useState({
    deliveryAddress: "",
    city: "",
    state: "",
    phone: "",
    deliveryNotes: "",
  });

  // Email & WhatsApp Dispatch Modals
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailInput, setEmailInput] = useState("");
  const [isSendingEmailCustom, setIsSendingEmailCustom] = useState(false);
  const [whatsappModalOpen, setWhatsappModalOpen] = useState(false);
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [isSendingHardcopyEmail, setIsSendingHardcopyEmail] = useState(false);

  const handleSendHardcopyNotification = async () => {
    if (!id || !cert?.email) {
      toast({ title: "No email address found for this certificate", variant: "destructive" });
      return;
    }
    setIsSendingHardcopyEmail(true);
    try {
      const res = await authFetch(`/api/certificates/${id}/notify-hardcopy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cert.email }),
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: data.message || "Hard copy order link emailed to member!" });
      } else {
        toast({ title: data.error || "Failed to send hard copy link", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error sending hard copy link", variant: "destructive" });
    } finally {
      setIsSendingHardcopyEmail(false);
    }
  };

  const handleSendEmailDirect = async () => {
    if (!id || !cert) return;
    if (!cert.email || !cert.email.includes("@")) {
      setEmailInput(cert.email || "");
      setEmailModalOpen(true);
      return;
    }

    setIsSendingEmailCustom(true);
    try {
      const res = await authFetch(`/api/certificates/${id}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          force: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({ title: `Official certificate email dispatched to ${cert.email}.` });
      } else {
        toast({ title: data.error || "Failed to send email", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error transmitting email", variant: "destructive" });
    } finally {
      setIsSendingEmailCustom(false);
    }
  };

  const handleOpenEmailModal = () => {
    setEmailInput(cert?.email || "");
    setEmailModalOpen(true);
  };

  const handleSendEmailCustom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!id) return;
    const recipient = emailInput.trim() || cert?.email;
    if (!recipient || !recipient.includes("@")) {
      toast({ title: "Please enter a valid email address.", variant: "destructive" });
      return;
    }

    setIsSendingEmailCustom(true);
    try {
      const res = await authFetch(`/api/certificates/${id}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: recipient,
          force: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({ title: `Official certificate email dispatched to ${recipient}.` });
        setEmailModalOpen(false);
        queryClient.invalidateQueries({ queryKey: getGetCertificateQueryKey(id) });
      } else {
        toast({ title: data.error || "Failed to send email", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error transmitting email", variant: "destructive" });
    } finally {
      setIsSendingEmailCustom(false);
    }
  };

  const handleOpenWhatsAppModal = () => {
    setWhatsappModalOpen(true);
  };

  const handleLaunchWhatsAppDirect = () => {
    if (!cert) return;
    const verifyUrl = cert.verificationUrl || `${window.location.origin}/verify/${cert.verificationCode}`;
    const message = `🏛️ *SOCIETY FOR PEACE STUDIES AND PRACTICE (SPSP)*\n\nDear ${cert.fullName},\n\nCongratulations on your official certification with SPSP!\n\n• Full Name: *${cert.fullName}*\n• Category: *${cert.membershipCategory}*\n• Membership Number: *${cert.membershipNumber}*\n• Access & Verification Link: ${verifyUrl}\n\n*National Secretariat*\nSociety for Peace Studies and Practice (SPSP)`;

    navigator.clipboard.writeText(message);
    toast({ title: `Opening direct WhatsApp transmission for ${cert.fullName}...` });

    const cleanDigits = (whatsappPhone || (cert as any).phone || "").replace(/[^0-9]/g, "");
    const normalizedPhone = cleanDigits.startsWith("0") ? `234${cleanDigits.slice(1)}` : cleanDigits;
    const waUrl = normalizedPhone 
      ? `https://api.whatsapp.com/send?phone=${normalizedPhone}&text=${encodeURIComponent(message)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    window.open(waUrl, "_blank");
  };

  const handleLaunchWhatsApp = () => {
    handleLaunchWhatsAppDirect();
  };

  const handleRegeneratePdf = async () => {
    if (!id) return;
    setIsRegenerating(true);
    try {
      const res = await authFetch(`/api/certificates/${id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Certificate PDF regenerated successfully with latest template" });
        queryClient.invalidateQueries({ queryKey: getGetCertificateQueryKey(id) });
      } else {
        toast({ title: data.error || "Failed to regenerate PDF", variant: "destructive" });
      }
    } catch {
      toast({ title: "Failed to regenerate PDF", variant: "destructive" });
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleRevoke = () => {
    if (!id) return;
    revokeCert.mutate({ id }, {
      onSuccess: (data) => {
        toast({ title: "Certificate revoked successfully" });
        queryClient.setQueryData(getGetCertificateQueryKey(id), data);
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
      },
      onError: () => {
        toast({ title: "Failed to revoke certificate", variant: "destructive" });
      }
    });
  };

  const handleDelete = () => {
    if (!id) return;
    deleteCert.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Certificate permanently deleted" });
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
        setLocation("/admin/certificates");
      },
      onError: (err: any) => {
        toast({ title: err?.message || "Failed to delete certificate", variant: "destructive" });
      }
    });
  };

  const handleDownload = async () => {
    try {
      const { data } = await getDownloadUrl();
      if (data?.url) {
        window.open(data.url, '_blank');
      } else if (cert?.pdfUrl) {
        window.open(cert.pdfUrl, '_blank');
      } else {
        toast({ title: "PDF not available yet. Try clicking 'Regenerate PDF'.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Failed to generate download URL", variant: "destructive" });
    }
  };

  const copyVerificationLink = () => {
    if (cert?.verificationUrl) {
      navigator.clipboard.writeText(cert.verificationUrl);
      toast({ title: "Copied verification link to clipboard" });
    }
  };

  const handleCreateHardcopyOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cert) return;
    if (!orderForm.deliveryAddress || !orderForm.city || !orderForm.state || !orderForm.phone) {
      toast({ title: "Please fill in all required delivery fields", variant: "destructive" });
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const res = await fetch("/api/orders/hardcopy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          certificateId: cert.id,
          verificationCode: cert.verificationCode,
          membershipNumber: cert.membershipNumber,
          recipientName: cert.fullName,
          category: cert.membershipCategory,
          ...orderForm,
        })
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Hardcopy dispatch order logged successfully!" });
        setOrderModalOpen(false);
      } else {
        toast({ title: data.error || "Failed to place order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error creating order", variant: "destructive" });
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  if (isLoading) {
    return (
      <AdminLayout>
        <div className="space-y-6">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="h-[400px] w-full rounded-xl" />
        </div>
      </AdminLayout>
    );
  }

  if (!cert) {
    return (
      <AdminLayout>
        <div className="p-8 text-center text-muted-foreground">Certificate not found.</div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" asChild className="shrink-0">
              <Link href="/admin/certificates"><ArrowLeft className="h-5 w-5" /></Link>
            </Button>
            <div>
              <h1 className="text-3xl font-bold text-foreground">{cert.fullName}</h1>
              <div className="flex items-center gap-3 mt-1">
                <p className="font-mono text-sm font-semibold text-red-600">{cert.membershipNumber}</p>
                <Badge variant={cert.status === 'active' ? 'default' : cert.status === 'revoked' ? 'destructive' : 'secondary'}
                       className={cert.status === 'active' ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200" : ""}
                >
                  {cert.status.toUpperCase()}
                </Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <Button variant="outline" asChild>
              <Link href={`/admin/certificates/${cert.id}/edit`}>
                <Edit className="mr-2 h-4 w-4" />
                Edit
              </Link>
            </Button>

            <Button variant="outline" onClick={handleRegeneratePdf} disabled={isRegenerating} title="Rebuild PDF with latest calibrated template">
              <RefreshCw className={`mr-2 h-4 w-4 ${isRegenerating ? "animate-spin" : ""}`} />
              {isRegenerating ? "Regenerating..." : "Regenerate PDF"}
            </Button>

            <Button variant="default" onClick={handleDownload} disabled={isDownloading} className="bg-primary hover:bg-primary/90">
              <Download className="mr-2 h-4 w-4" />
              {isDownloading ? "Preparing..." : "Download PDF"}
            </Button>

            {/* 1-Click Direct Send Email Button */}
            <Button 
              variant="default" 
              onClick={handleSendEmailDirect} 
              disabled={isSendingEmailCustom}
              className="bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-sm cursor-pointer"
              title={cert?.email ? `Send official certificate email directly to ${cert.email}` : "Specify email to send certificate"}
            >
              <Send className={`mr-2 h-4 w-4 ${isSendingEmailCustom ? "animate-spin" : ""}`} />
              {isSendingEmailCustom ? "Transmitting Email..." : cert?.email ? `Send Official Email` : "Send Email"}
            </Button>

            {/* 1-Click Direct WhatsApp Button */}
            <Button 
              variant="outline" 
              onClick={handleLaunchWhatsAppDirect}
              className="border-emerald-600/60 text-emerald-700 hover:bg-emerald-50 font-semibold shadow-sm cursor-pointer"
              title="Send official credentials directly via WhatsApp"
            >
              <MessageCircle className="mr-2 h-4 w-4 text-emerald-600" />
              Send WhatsApp
            </Button>

            {/* Hardcopy Dispatch Request Dialog */}
            <Dialog open={orderModalOpen} onOpenChange={setOrderModalOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" className="border-amber-500 text-amber-800 hover:bg-amber-50 cursor-pointer">
                  <Package className="mr-2 h-4 w-4 text-amber-600" />
                  Order Framed Certificate Now!
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[480px]">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2 font-serif">
                    <Package className="h-5 w-5 text-amber-600" />
                    Official Framed Certificate up for grabs
                  </DialogTitle>
                  <DialogDescription>
                    Display your peacebuilding credentials with pride. Dispatch an executive framed official certificate to the member anywhere in Nigeria.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreateHardcopyOrder} className="space-y-4 pt-2">
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Recipient Name</Label>
                    <Input value={cert.fullName} disabled className="bg-muted text-foreground" />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Delivery Street Address *</Label>
                    <Input
                      placeholder="e.g. Suite 4B, Peace Towers, Central Business District"
                      value={orderForm.deliveryAddress}
                      onChange={(e) => setOrderForm({ ...orderForm, deliveryAddress: e.target.value })}
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-medium">City / Town *</Label>
                      <Input
                        placeholder="e.g. Abuja"
                        value={orderForm.city}
                        onChange={(e) => setOrderForm({ ...orderForm, city: e.target.value })}
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-medium">State *</Label>
                      <Input
                        placeholder="e.g. FCT / Lagos"
                        value={orderForm.state}
                        onChange={(e) => setOrderForm({ ...orderForm, state: e.target.value })}
                        required
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Recipient Contact Phone *</Label>
                    <Input
                      placeholder="e.g. 0803 123 4567"
                      value={orderForm.phone}
                      onChange={(e) => setOrderForm({ ...orderForm, phone: e.target.value })}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-medium">Special Delivery Notes</Label>
                    <Input
                      placeholder="Optional gate code or landmark"
                      value={orderForm.deliveryNotes}
                      onChange={(e) => setOrderForm({ ...orderForm, deliveryNotes: e.target.value })}
                    />
                  </div>
                  <DialogFooter className="pt-3">
                    <Button type="button" variant="outline" onClick={() => setOrderModalOpen(false)}>Cancel</Button>
                    <Button type="submit" disabled={isSubmittingOrder} className="bg-amber-600 hover:bg-amber-700 text-white font-semibold">
                      {isSubmittingOrder ? "Submitting Order..." : "Log Order (₦50,000)"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            {cert?.email && (
              <Button
                variant="outline"
                onClick={handleSendHardcopyNotification}
                disabled={isSendingHardcopyEmail}
                className="border-amber-500/80 text-amber-900 bg-amber-50/60 hover:bg-amber-100 font-semibold cursor-pointer"
                title="Send 1-click hard copy order & verification link directly to member email"
              >
                <Mail className={`mr-2 h-4 w-4 text-amber-600 ${isSendingHardcopyEmail ? "animate-spin" : ""}`} />
                {isSendingHardcopyEmail ? "Sending Link..." : "Email Hard Copy Link"}
              </Button>
            )}

            {cert.status === 'active' && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">
                    <ShieldAlert className="mr-2 h-4 w-4" />
                    Revoke
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will revoke the certificate for <strong>{cert.fullName}</strong> ({cert.membershipNumber}) and invalidate public verification.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleRevoke} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      Yes, revoke certificate
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="icon" className="text-destructive hover:bg-destructive/10">
                  <Trash2 className="h-4 w-4" />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Permanently delete certificate?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This will permanently delete the certificate record for <strong>{cert.fullName}</strong> ({cert.membershipNumber}) and purge any associated PDF files.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    Yes, delete permanently
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
            <div className="px-6 py-4 border-b border-border bg-slate-50/50 flex items-center justify-between">
              <h3 className="font-semibold text-foreground">Certificate Details</h3>
              <Badge variant="outline" className="text-xs">{cert.membershipCategory}</Badge>
            </div>
            <div className="p-6 space-y-6">
              {/* Photo Display if available, or SPSP Logo fallback */}
              {["Fellow", "Full Member", "Honorary Fellow", "Institutional Member"].includes(cert.membershipCategory) || (cert as any).photoUrl ? (
                <div className="flex items-center gap-4 p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <PassportPhoto
                    src={(cert as any).photoUrl}
                    alt={cert.fullName}
                    className="h-16 w-14 object-cover rounded border border-slate-300 shadow-sm"
                    useCrestFallback={true}
                  />
                  <div>
                    <div className="text-sm font-semibold text-foreground">
                      {(cert as any).photoUrl ? "Passport Photo Embedded" : "Official SPSP Logo Embedded"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {(cert as any).photoUrl ? "Featured on printed Fellow/Full Member certificate" : "Using official Society logo in place of passport photo"}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-y-6 gap-x-4">
                <div>
                  <div className="text-sm font-medium text-muted-foreground mb-1">Full Name</div>
                  <div className="font-semibold text-foreground text-base">{cert.fullName}</div>
                </div>
                <div>
                  <div className="text-sm font-medium text-muted-foreground mb-1">Membership Number</div>
                  <div className="font-mono font-bold text-red-600 text-base">{cert.membershipNumber}</div>
                </div>
                <div>
                  <div className="text-sm font-medium text-muted-foreground mb-1">Category</div>
                  <div className="font-medium text-foreground">{cert.membershipCategory}</div>
                </div>
                <div>
                  <div className="text-sm font-medium text-muted-foreground mb-1">Verification Code</div>
                  <div className="font-mono text-xs bg-slate-100 px-2 py-1 rounded inline-block text-foreground border border-slate-200 font-semibold">
                    {cert.verificationCode}
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="text-sm font-medium text-muted-foreground mb-1">Email Address</div>
                  <div className="font-medium text-foreground">{cert.email || <span className="italic text-muted-foreground text-sm">None associated</span>}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            {/* Digital Certificate Delivery & Dispatch Card */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden border-t-4 border-t-emerald-600">
              <div className="px-6 py-4 border-b border-border bg-slate-50/50 flex items-center justify-between">
                <h3 className="font-semibold text-foreground flex items-center gap-2">
                  <Send className="h-4 w-4 text-emerald-600" />
                  Credentials Delivery &amp; Transmission
                </h3>
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-xs font-semibold">
                  Instant Dispatch
                </Badge>
              </div>
              <div className="p-6 space-y-4">
                {/* Email Delivery Block */}
                <div className="p-3.5 bg-blue-50/60 border border-blue-100 rounded-lg flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                      <Send className="h-3.5 w-3.5 text-blue-600" />
                      Email Dispatch
                    </div>
                    <div className="text-xs text-blue-700 font-mono">
                      {cert.email ? cert.email : <span className="italic text-slate-400">No email registered yet</span>}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleOpenEmailModal}
                    className="bg-blue-600 hover:bg-blue-700 text-white text-xs h-8 px-3 font-semibold shadow-sm shrink-0"
                  >
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                    {cert.email ? "Send Email" : "Add Email & Send"}
                  </Button>
                </div>

                {/* WhatsApp Delivery Block */}
                <div className="p-3.5 bg-emerald-50/60 border border-emerald-100 rounded-lg flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                      WhatsApp Link Delivery
                    </div>
                    <div className="text-xs text-emerald-700">
                      Transmit direct download link &amp; notice
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={handleOpenWhatsAppModal}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 px-3 font-semibold shadow-sm shrink-0"
                  >
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                    Send WhatsApp Link
                  </Button>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden border-l-4 border-l-primary">
              <div className="px-6 py-4 border-b border-border bg-slate-50/50">
                <h3 className="font-semibold text-foreground">Timeline &amp; Registry Record</h3>
              </div>
              <div className="p-6 space-y-4">
                {cert.admissionDate && (
                  <div className="flex justify-between items-center pb-4 border-b border-border">
                    <span className="text-sm font-medium text-muted-foreground">Initial Admission</span>
                    <span className="text-sm font-medium text-foreground">{format(new Date(cert.admissionDate), "MMMM d, yyyy")}</span>
                  </div>
                )}
                <div className="flex justify-between items-center pb-4 border-b border-border">
                  <span className="text-sm font-medium text-muted-foreground">Certificate Issued</span>
                  <span className="text-sm font-medium text-foreground">{format(new Date(cert.issueDate), "MMMM d, yyyy")}</span>
                </div>
                {cert.expiryDate && (
                  <div className="flex justify-between items-center">
                    <span className="text-sm font-medium text-muted-foreground">Expires</span>
                    <span className="text-sm font-medium text-foreground">{format(new Date(cert.expiryDate), "MMMM d, yyyy")}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
               <div className="p-6 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-foreground">Public Verification Link</h3>
                    <a href={cert.verificationUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1 font-medium">
                      Open Public Page <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="flex gap-2">
                    <input 
                      readOnly 
                      value={cert.verificationUrl} 
                      className="flex h-10 w-full rounded-md border border-input bg-muted px-3 py-2 text-sm font-mono text-muted-foreground focus-visible:outline-none"
                    />
                    <Button variant="secondary" size="icon" onClick={copyVerificationLink} className="shrink-0" title="Copy link">
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
               </div>
            </div>
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
