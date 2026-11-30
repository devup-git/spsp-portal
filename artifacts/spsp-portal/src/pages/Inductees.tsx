import { useState, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  UserCheck,
  UserX,
  Share2,
  Copy,
  CheckCircle,
  Search,
  RefreshCw,
  ExternalLink,
  Send,
  Sparkles,
  MessageSquare,
  Clock,
  Check,
  X,
  Package,
  MapPin,
  Eye,
  Trash2,
  Mail
} from "lucide-react";
import { PassportPhoto } from "@/components/PassportPhoto";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { getListCertificatesQueryKey, getGetCertificateStatsQueryKey } from "@workspace/api-client-react";
import { Link } from "wouter";
import { authFetch } from "@/lib/authFetch";

interface InducteeSubmission {
  id: string;
  fullName: string;
  membershipCategory: string;
  membershipNumber?: string | null;
  status?: string;
  cohort?: string | null;
  email: string;
  phone: string;
  stateOfResidence?: string | null;
  city?: string | null;
  state?: string | null;
  chapterAffiliation?: string | null;
  passportPhotoUrl?: string | null;
  photoUrl?: string | null;
  wantsHardCopy: boolean;
  deliveryAddress?: string | null;
  deliveryCityState?: string | null;
  deliveryPhone?: string | null;
  deliveryNotes?: string | null;
  submittedAt: string;
  updatedAt: string;
}

function getInitialInducteeParams() {
  if (typeof window === "undefined") {
    return { status: "all", search: "" };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    status: params.get("status") || "all",
    search: params.get("search") || "",
  };
}

export default function Inductees() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const initialParams = getInitialInducteeParams();
  const [submissions, setSubmissions] = useState<InducteeSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>(initialParams.status);
  const [search, setSearch] = useState(initialParams.search);
  const [cohortName, setCohortName] = useState("2026-National-Induction");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [approveTarget, setApproveTarget] = useState<InducteeSubmission | null>(null);
  const [declineTarget, setDeclineTarget] = useState<InducteeSubmission | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<InducteeSubmission | null>(null);
  const [batchHardcopyMode, setBatchHardcopyMode] = useState<"interested" | "all_approved" | null>(null);

  // URL state persistence
  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search) params.set("search", search);

    const query = params.toString();
    const newUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }, [statusFilter, search]);

  useEffect(() => {
    const onPopState = () => {
      const p = getInitialInducteeParams();
      setStatusFilter(p.status);
      setSearch(p.search);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Scroll position persistence
  useEffect(() => {
    let scrollTimer: any;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        try {
          sessionStorage.setItem("spsp_inductees_scrollY", String(window.scrollY || 0));
        } catch { }
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimer);
    };
  }, []);

  const portalOrigin = window.location.origin;
  const shareableRegistrationUrl = `${portalOrigin}/inductees/register?cohort=${encodeURIComponent(cohortName)}`;

  const whatsappMessage = `🏛️ *SOCIETY FOR PEACE STUDIES AND PRACTICE (SPSP)*\n\nDear Inductee,\n\nPlease complete your official induction certification form using the link below to generate your verified digital membership certificate and permanent membership number:\n\n👉 *Registration Link:* ${shareableRegistrationUrl}\n\nKindly ensure you have your passport photograph ready for upload and verify the exact spelling of your full name.\n\n*Secretariat*\nSociety for Peace Studies and Practice (SPSP)\n${portalOrigin}`;

  const fetchSubmissions = async () => {
    setIsLoading(true);
    try {
      const res = await authFetch(`/api/inductees?status=${statusFilter}&search=${encodeURIComponent(search)}`);
      const data = await res.json();
      if (res.ok) {
        setSubmissions(data.submissions || []);
        setTimeout(() => {
          try {
            const savedY = sessionStorage.getItem("spsp_inductees_scrollY");
            if (savedY) {
              const y = parseFloat(savedY);
              if (!isNaN(y) && y > 0) window.scrollTo({ top: y, behavior: "instant" });
            }
          } catch { }
        }, 80);
      } else {
        toast({ title: data.error || "Failed to load inductees", variant: "destructive" });
      }
    } catch {
      toast({ title: "Failed to load inductee submissions", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, [statusFilter]);

  const handleCopyLink = () => {
    navigator.clipboard.writeText(shareableRegistrationUrl);
    toast({ title: "Registration link copied to clipboard!" });
  };

  const handleCopyWhatsApp = () => {
    navigator.clipboard.writeText(whatsappMessage);
    toast({ title: "WhatsApp invitation message copied! Ready to paste into groups." });
  };

  const handleOpenWhatsApp = () => {
    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappMessage)}`;
    window.open(waUrl, "_blank");
  };

  const handleApprove = (inductee: InducteeSubmission) => {
    setApproveTarget(inductee);
  };

  const executeApprove = async () => {
    if (!approveTarget) return;
    const inductee = approveTarget;
    setApproveTarget(null);
    setProcessingId(inductee.id);
    try {
      const res = await authFetch(`/api/inductees/${inductee.id}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: data.message || "Inductee approved & certificate generated successfully!" });
        if (data.whatsAppUrl) {
          window.open(data.whatsAppUrl, "_blank");
        }
        fetchSubmissions();
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
      } else {
        toast({ title: data.error || "Failed to approve inductee", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error during approval", variant: "destructive" });
    } finally {
      setProcessingId(null);
    }
  };

  const handleDecline = (inductee: InducteeSubmission) => {
    setDeclineReason("Incomplete documentation or unverified induction status");
    setDeclineTarget(inductee);
  };

  const executeDecline = async () => {
    if (!declineTarget) return;
    const inductee = declineTarget;
    const reason = declineReason.trim();
    setDeclineTarget(null);
    setProcessingId(inductee.id);
    try {
      const res = await authFetch(`/api/inductees/${inductee.id}/decline`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason })
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Application marked as declined" });
        fetchSubmissions();
      } else {
        toast({ title: data.error || "Failed to decline", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = (inductee: InducteeSubmission) => {
    setDeleteTarget(inductee);
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    const inductee = deleteTarget;
    setDeleteTarget(null);
    setProcessingId(inductee.id);
    try {
      const res = await authFetch(`/api/inductees/${inductee.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Inductee application deleted successfully" });
        fetchSubmissions();
      } else {
        toast({ title: data.error || "Failed to delete inductee", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error while deleting inductee", variant: "destructive" });
    } finally {
      setProcessingId(null);
    }
  };

  const handleNotifyHardcopy = async (inductee: InducteeSubmission) => {
    setProcessingId(inductee.id);
    try {
      const res = await authFetch(`/api/inductees/${inductee.id}/notify-hardcopy`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: data.message || "Hard copy order link sent to inductee email!" });
      } else {
        toast({ title: data.error || "Failed to send hard copy link", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error sending notification", variant: "destructive" });
    } finally {
      setProcessingId(null);
    }
  };

  const hardcopyCount = submissions.filter(s => s.wantsHardCopy && s.email).length;

  const handleBatchNotifyHardcopy = () => {
    setBatchHardcopyMode(hardcopyCount > 0 ? "interested" : "all_approved");
  };

  const executeBatchNotifyHardcopy = async () => {
    if (!batchHardcopyMode) return;
    const notifyAllApproved = batchHardcopyMode === "all_approved";
    setBatchHardcopyMode(null);

    setIsLoading(true);
    try {
      const res = await authFetch(`/api/inductees/notify-hardcopy-batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notifyAllApproved })
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: data.message || "Hard copy notification emails sent!" });
      } else {
        toast({ title: data.error || "Failed to send batch notifications", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error during batch notification", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  const pendingCount = submissions.filter(s => s.status === "pending").length;
  const approvedCount = submissions.filter(s => s.status === "approved").length;

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Inductee Onboarding &amp; Approvals</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Review submissions from the public inductee registration portal, approve to generate certificates, or issue framed copies.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              size="sm"
              onClick={handleBatchNotifyHardcopy}
              disabled={isLoading}
              className="border-amber-400 text-amber-900 bg-amber-50 hover:bg-amber-100 font-semibold cursor-pointer shadow-xs"
              title="Send 1-click hard copy order links to candidates"
            >
              <Package className="mr-1.5 h-4 w-4 text-amber-600" />
              Notify Hard Copy Candidates {hardcopyCount > 0 ? `(${hardcopyCount})` : ""}
            </Button>
            <Button variant="outline" size="sm" onClick={fetchSubmissions} disabled={isLoading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button asChild size="sm" className="bg-[#071e50] hover:bg-[#0b2b6f] text-white">
              <Link href="/inductees/register">
                <ExternalLink className="mr-2 h-4 w-4" />
                Open Public Form
              </Link>
            </Button>
          </div>
        </div>

        {/* Shareable Link Hero Banner */}
        <div className="bg-gradient-to-r from-[#071e50] via-[#0d3b82] to-[#071e50] text-white rounded-2xl p-6 shadow-lg border border-blue-900">
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/20 text-amber-300 text-xs font-bold uppercase tracking-wider border border-amber-400/30">
                <Sparkles className="h-3.5 w-3.5" />
                Shareable Induction Onboarding Link
              </div>
              <h2 className="text-xl font-bold text-white">Distribute Induction Registration Link to Candidates</h2>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                Send this link to inductees via WhatsApp, Telegram, or Email so they can submit their details and passport photos for certificate generation.
              </p>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-xs text-amber-300 font-semibold">Cohort Tag:</span>
                <input
                  type="text"
                  value={cohortName}
                  onChange={(e) => setCohortName(e.target.value)}
                  className="bg-white/10 border border-white/20 rounded px-2.5 py-1 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  placeholder="e.g. 2026-National-Induction"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 w-full sm:w-auto">
              <Button onClick={handleCopyWhatsApp} className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow cursor-pointer">
                <MessageSquare className="mr-2 h-4 w-4" />
                Copy WhatsApp Invitation
              </Button>
              <div className="flex gap-2">
                <Button onClick={handleCopyLink} variant="secondary" className="bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs flex-1 cursor-pointer">
                  <Copy className="mr-1.5 h-3.5 w-3.5" />
                  Copy Link Only
                </Button>
                <Button onClick={handleOpenWhatsApp} variant="secondary" className="bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs flex-1 cursor-pointer">
                  <Share2 className="mr-1.5 h-3.5 w-3.5" />
                  Open WhatsApp
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Stats & Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-muted-foreground uppercase">Pending Review</div>
              <div className="text-2xl font-bold text-amber-600 mt-0.5">{pendingCount}</div>
            </div>
            <Clock className="h-8 w-8 text-amber-500/20" />
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-muted-foreground uppercase">Approved &amp; Issued</div>
              <div className="text-2xl font-bold text-emerald-600 mt-0.5">{approvedCount}</div>
            </div>
            <CheckCircle className="h-8 w-8 text-emerald-500/20" />
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-muted-foreground uppercase">Total Applications</div>
              <div className="text-2xl font-bold text-foreground mt-0.5">{submissions.length}</div>
            </div>
            <UserCheck className="h-8 w-8 text-primary/20" />
          </div>
        </div>

        {/* Search & Filter */}
        <div className="bg-white rounded-xl shadow-sm border border-border p-4 flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-80">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search inductee name, email, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchSubmissions()}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-[170px]">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending Review</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="declined">Declined</SelectItem>
              </SelectContent>
            </Select>
            <Button variant="secondary" onClick={fetchSubmissions} className="cursor-pointer">Filter</Button>
          </div>
        </div>

        {/* Submissions Table */}
        <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/70">
                  <TableHead className="font-semibold">Inductee</TableHead>
                  <TableHead className="font-semibold">Category</TableHead>
                  <TableHead className="font-semibold">Contact / WhatsApp</TableHead>
                  <TableHead className="font-semibold">Framed Copy</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="font-semibold">Submitted</TableHead>
                  <TableHead className="text-right font-semibold">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      Loading inductee submissions...
                    </TableCell>
                  </TableRow>
                ) : submissions.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      No inductee applications found. Share the WhatsApp link above to collect responses.
                    </TableCell>
                  </TableRow>
                ) : (
                  submissions.map((item) => (
                    <TableRow key={item.id} className={item.status === "pending" ? "bg-amber-50/30" : ""}>
                      <TableCell className="font-medium">
                        <div className="flex items-center gap-3">
                          <PassportPhoto
                            src={item.photoUrl}
                            alt={item.fullName}
                            className="h-10 w-10 rounded-full object-cover border border-slate-300 shadow-sm shrink-0 bg-slate-100"
                            fallbackInitials={item.fullName.charAt(0)}
                          />
                          <div>
                            <div className="font-bold text-foreground">{item.fullName}</div>
                            {item.membershipNumber && (
                              <div className="text-xs font-mono font-bold text-red-600">{item.membershipNumber}</div>
                            )}
                            <div className="text-[11px] text-muted-foreground">{item.cohort || "2026 Induction"}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-medium">{item.membershipCategory}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{item.email}</div>
                        {item.phone && <div className="text-muted-foreground font-mono">{item.phone}</div>}
                      </TableCell>
                      <TableCell className="text-xs">
                        {item.wantsHardCopy ? (
                          <div className="space-y-0.5">
                            <Badge className="bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                              <Package className="h-3 w-3 mr-1 text-amber-700" />
                              Framed Hardcopy
                            </Badge>
                            {item.deliveryAddress && (
                              <div className="text-[11px] text-slate-500 truncate max-w-[150px]" title={`${item.deliveryAddress}, ${item.city || ""}, ${item.state || ""}`}>
                                {item.city || item.deliveryAddress}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs">Digital Only</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.status === "approved" ? "default" : item.status === "declined" ? "destructive" : "secondary"}
                          className={item.status === "approved" ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200" : item.status === "pending" ? "bg-amber-100 text-amber-800 hover:bg-amber-100 border border-amber-200" : ""}
                        >
                          {(item.status || "pending").toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {format(new Date(item.submittedAt), "MMM d, yyyy")}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {item.status === "pending" && (
                            <>
                              <Button
                                size="sm"
                                onClick={() => handleApprove(item)}
                                disabled={processingId === item.id}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 px-3 font-semibold cursor-pointer"
                              >
                                <Check className="mr-1 h-3.5 w-3.5" />
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleDecline(item)}
                                disabled={processingId === item.id}
                                className="text-destructive hover:bg-destructive/10 text-xs h-8 px-2.5 cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                              </Button>
                            </>
                          )}
                          {item.status === "declined" && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDelete(item)}
                              disabled={processingId === item.id}
                              className="text-destructive border-red-200 hover:bg-red-50 hover:text-red-700 text-xs h-8 px-2.5 font-medium cursor-pointer"
                              title="Delete declined application"
                            >
                              <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                              Delete
                            </Button>
                          )}
                          {item.status === "approved" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleNotifyHardcopy(item)}
                                disabled={processingId === item.id || !item.email}
                                className={`text-xs h-8 font-semibold cursor-pointer ${item.wantsHardCopy
                                  ? "text-amber-800 bg-amber-50 hover:bg-amber-100 border-amber-400"
                                  : "text-amber-700 hover:text-amber-900 hover:bg-amber-50/60 border-amber-300"
                                  }`}
                                title={item.email ? `Send 1-click Hard Copy Order & Verification Link to ${item.email}` : "No email registered for this inductee"}
                              >
                                <Package className="mr-1.5 h-3.5 w-3.5 text-amber-600" />
                                Send Order Link
                              </Button>
                              {item.membershipNumber && (
                                <Button
                                  asChild
                                  size="sm"
                                  variant="outline"
                                  className="text-xs h-8 text-blue-600 hover:text-blue-700 hover:bg-blue-50 border-blue-200"
                                >
                                  <Link href={`/verify/${item.membershipNumber.replace(/\//g, "-")}`}>
                                    <Eye className="mr-1 h-3.5 w-3.5" />
                                    View Cert
                                  </Link>
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>

      {/* Approve Induction AlertDialog */}
      <AlertDialog open={Boolean(approveTarget)} onOpenChange={(open) => !open && setApproveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve Induction &amp; Issue Certificate?</AlertDialogTitle>
            <AlertDialogDescription>
              Approve induction for <strong>{approveTarget?.fullName}</strong> ({approveTarget?.membershipCategory})? This will generate their official certificate, issue their permanent membership number, and transmit an email.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={executeApprove} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              Approve &amp; Issue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Decline Application Reason Dialog */}
      <Dialog open={Boolean(declineTarget)} onOpenChange={(open) => !open && setDeclineTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline Inductee Application</DialogTitle>
            <DialogDescription>
              Provide a reason for declining <strong>{declineTarget?.fullName}</strong>&apos;s induction submission.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="decline-reason">Reason for Declining</Label>
            <Textarea
              id="decline-reason"
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeclineTarget(null)}>
              Cancel
            </Button>
            <Button onClick={executeDecline} variant="destructive">
              Decline Application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Inductee AlertDialog */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Inductee Submission?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the application for <strong>{deleteTarget?.fullName}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={executeDelete} className="bg-red-600 hover:bg-red-700 text-white">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Batch Hardcopy Link Notification AlertDialog */}
      <AlertDialog open={Boolean(batchHardcopyMode)} onOpenChange={(open) => !open && setBatchHardcopyMode(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Send Hard Copy Ordering Links?</AlertDialogTitle>
            <AlertDialogDescription>
              {batchHardcopyMode === "interested"
                ? `Send 1-click hard copy ordering links to candidates who indicated interest (${hardcopyCount} candidate${hardcopyCount > 1 ? "s" : ""})?`
                : `No candidates currently have the "Wants Hard Copy" checkbox flagged. Send 1-click hard copy ordering links to all ${approvedCount} approved members instead?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={executeBatchNotifyHardcopy}>Send Links</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
