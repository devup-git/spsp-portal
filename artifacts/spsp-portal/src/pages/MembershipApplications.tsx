import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { authFetch } from "@/lib/authFetch";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  UserPlus,
  Search,
  RefreshCw,
  FileCheck,
  Mail,
  Send,
  GraduationCap,
  CheckCircle2,
  XCircle,
  Clock,
  Trash2,
  Copy,
  ExternalLink,
  Download,
  Edit,
  Eye,
  Users,
  Calendar,
  Plus,
  X,
} from "lucide-react";

type MembershipApplicationCategory = "Student Member" | "Associate Member" | "Full Member";
type MembershipApplicationStatus =
  | "pending"
  | "payment_verified"
  | "approved"
  | "date_confirmed"
  | "training_scheduled"
  | "inducted"
  | "declined";

interface MembershipApplication {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  membershipCategory: MembershipApplicationCategory;
  organization: string | null;
  qualificationSummary: string | null;
  city: string | null;
  state: string | null;
  paymentReference: string | null;
  paymentDate: string | null;
  amountPaid: number | null;
  paymentEvidencePath: string;
  availableDateOptions?: string[];
  confirmedDate?: string | null;
  dateConfirmedAt?: string | null;
  approvedAt?: string | null;
  confirmationEmailSent: boolean;
  confirmationEmailSentAt: string | null;
  trainingNotified: boolean;
  trainingNotifiedAt: string | null;
  trainingBatch: string | null;
  status: MembershipApplicationStatus;
  adminNotes: string | null;
  inducteeSubmissionId: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ApplicationStats {
  total: number;
  pending: number;
  paymentVerified: number;
  approved: number;
  dateConfirmed: number;
  trainingScheduled: number;
  inducted: number;
  declined: number;
}

interface EvidencePreviewState {
  app: MembershipApplication;
  url: string;
  contentType: string;
  filename: string;
}

const CATEGORY_FEE_MAP: Record<MembershipApplicationCategory, number> = {
  "Student Member": 15000,
  "Associate Member": 50000,
  "Full Member": 70000,
};

const STATUS_META: Record<
  MembershipApplicationStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Pending Review",
    className: "bg-amber-50 text-amber-700 border-amber-200",
  },
  payment_verified: {
    label: "Payment Verified",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  approved: {
    label: "Approved • Awaiting Date",
    className: "bg-teal-50 text-teal-800 border-teal-200",
  },
  date_confirmed: {
    label: "Date Confirmed",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  training_scheduled: {
    label: "Training Scheduled",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  inducted: {
    label: "Inducted / Promoted",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  declined: {
    label: "Declined",
    className: "bg-red-50 text-red-700 border-red-200",
  },
};

function formatNaira(amount: number): string {
  return `₦${amount.toLocaleString("en-NG")}`;
}

export default function MembershipApplications() {
  const { toast } = useToast();
  const [applications, setApplications] = useState<MembershipApplication[]>([]);
  const [stats, setStats] = useState<ApplicationStats>({
    total: 0,
    pending: 0,
    paymentVerified: 0,
    approved: 0,
    dateConfirmed: 0,
    trainingScheduled: 0,
    inducted: 0,
    declined: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Evidence viewer modal
  const [evidenceLoadingId, setEvidenceLoadingId] = useState<string | null>(null);
  const [evidencePreview, setEvidencePreview] = useState<EvidencePreviewState | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  // Review / edit status dialog
  const [editingApp, setEditingApp] = useState<MembershipApplication | null>(null);
  const [editStatus, setEditStatus] = useState<MembershipApplicationStatus>("pending");
  const [editBatch, setEditBatch] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Approve & Send Date Options dialog
  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [approveTargetIds, setApproveTargetIds] = useState<string[]>([]);
  const [dateOptionsDraft, setDateOptionsDraft] = useState<string[]>(["", ""]);
  const [approveCustomMessage, setApproveCustomMessage] = useState("");
  const [isApprovingAndInviting, setIsApprovingAndInviting] = useState(false);

  // Batch Training & Induction notification dialog
  const [notifyDialogOpen, setNotifyDialogOpen] = useState(false);
  const [notifyTargetIds, setNotifyTargetIds] = useState<string[]>([]);
  const [trainingBatch, setTrainingBatch] = useState("2026 Batch A");
  const [trainingDate, setTrainingDate] = useState("");
  const [trainingVenueOrLink, setTrainingVenueOrLink] = useState("");
  const [inductionDate, setInductionDate] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [isSendingNotify, setIsSendingNotify] = useState(false);

  // Promote to inductee dialog
  const [promotingApp, setPromotingApp] = useState<MembershipApplication | null>(null);
  const [promoteCohort, setPromoteCohort] = useState("2026 National Induction");
  const [isPromoting, setIsPromoting] = useState(false);

  // Delete confirmation dialog
  const [deletingApp, setDeletingApp] = useState<MembershipApplication | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const revokeActivePreviewUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeActivePreviewUrl();
    };
  }, [revokeActivePreviewUrl]);

  const fetchApplications = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await authFetch(`/api/membership-applications?${params.toString()}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to load membership applications");
      }
      const data = await res.json();
      setApplications(data.applications || []);
      if (data.stats) setStats(data.stats);
    } catch (err: any) {
      toast({
        title: "Could not load applications",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, categoryFilter, search, toast]);

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  // Prune selections no longer present after filtering/deleting
  useEffect(() => {
    const validIds = new Set(applications.map((a) => a.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [applications]);

  const joinPageUrl = useMemo(() => {
    if (typeof window === "undefined") return "/join";
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    return `${window.location.origin}${base}/join`;
  }, []);

  const handleCopyJoinLink = () => {
    navigator.clipboard.writeText(joinPageUrl);
    toast({ title: "Public application link copied", description: joinPageUrl });
  };

  const allVisibleSelected =
    applications.length > 0 && applications.every((a) => selectedIds.includes(a.id));

  const toggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(applications.map((a) => a.id));
    } else {
      setSelectedIds([]);
    }
  };

  const toggleRowSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((item) => item !== id),
    );
  };

  const handleOpenEvidence = async (app: MembershipApplication) => {
    setEvidenceLoadingId(app.id);
    try {
      const res = await authFetch(`/api/membership-applications/${app.id}/evidence`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Unable to fetch payment evidence");
      }
      const blob = await res.blob();
      const contentType = res.headers.get("content-type") || blob.type || "image/jpeg";
      const ext = contentType.includes("pdf")
        ? "pdf"
        : contentType.includes("png")
        ? "png"
        : contentType.includes("webp")
        ? "webp"
        : "jpg";
      const safeName = app.fullName.replace(/[^a-zA-Z0-9_-]+/g, "_");
      const filename = `SPSP_Payment_Evidence_${safeName}.${ext}`;

      revokeActivePreviewUrl();
      const url = URL.createObjectURL(blob);
      activeObjectUrlRef.current = url;
      setEvidencePreview({ app, url, contentType, filename });
    } catch (err: any) {
      toast({
        title: "Failed to load evidence",
        description: err.message || "Could not stream uploaded receipt.",
        variant: "destructive",
      });
    } finally {
      setEvidenceLoadingId(null);
    }
  };

  const handleCloseEvidence = () => {
    revokeActivePreviewUrl();
    setEvidencePreview(null);
  };

  const handleQuickStatus = async (
    app: MembershipApplication,
    status: MembershipApplicationStatus,
  ) => {
    try {
      const res = await authFetch(`/api/membership-applications/${app.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Update failed");
      }
      toast({
        title: `Marked as ${STATUS_META[status].label}`,
        description: app.fullName,
      });
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Status update failed",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const openEditDialog = (app: MembershipApplication) => {
    setEditingApp(app);
    setEditStatus(app.status);
    setEditBatch(app.trainingBatch || "");
    setEditNotes(app.adminNotes || "");
  };

  const handleSaveEdit = async () => {
    if (!editingApp) return;
    setIsSavingEdit(true);
    try {
      const res = await authFetch(`/api/membership-applications/${editingApp.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          trainingBatch: editBatch.trim() || null,
          adminNotes: editNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to update application");
      }
      toast({ title: "Application updated", description: editingApp.fullName });
      setEditingApp(null);
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Save failed",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsSavingEdit(false);
    }
  };

  const openApproveDatesDialog = (ids: string[]) => {
    setApproveTargetIds(ids);
    if (ids.length === 1) {
      const target = applications.find((a) => a.id === ids[0]);
      if (target?.availableDateOptions && target.availableDateOptions.length > 0) {
        setDateOptionsDraft(target.availableDateOptions);
      } else {
        setDateOptionsDraft(["", ""]);
      }
    } else {
      setDateOptionsDraft(["", ""]);
    }
    setApproveCustomMessage("");
    setApproveDialogOpen(true);
  };

  const handleApproveAndInviteDates = async () => {
    if (approveTargetIds.length === 0) return;
    const cleanedOptions = Array.from(new Set(dateOptionsDraft.map((d) => d.trim()).filter(Boolean)));
    if (cleanedOptions.length === 0) {
      toast({
        title: "Add at least one date option",
        description: "Enter one or more date options decided by the Admin for applicants to confirm.",
        variant: "destructive",
      });
      return;
    }

    setIsApprovingAndInviting(true);
    try {
      const res = await authFetch("/api/membership-applications/approve-and-invite-dates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: approveTargetIds,
          dateOptions: cleanedOptions,
          customMessage: approveCustomMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to approve and dispatch date options");
      }

      toast({
        title: "Approved & Date Options Emailed",
        description: data.message || `Sent date confirmation emails to ${data.sentCount} of ${data.total} applicant(s).`,
      });
      setApproveDialogOpen(false);
      setSelectedIds([]);
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Approval dispatch failed",
        description: err.message || "Please verify email configuration and try again.",
        variant: "destructive",
      });
    } finally {
      setIsApprovingAndInviting(false);
    }
  };

  const openNotifyDialog = (ids: string[]) => {
    setNotifyTargetIds(ids);
    setNotifyDialogOpen(true);
  };

  const handleSendTrainingNotifications = async () => {
    if (notifyTargetIds.length === 0) return;
    if (!trainingBatch.trim() || !trainingDate.trim() || !trainingVenueOrLink.trim()) {
      toast({
        title: "Required fields missing",
        description: "Provide the batch name, training date/time, and venue or meeting link.",
        variant: "destructive",
      });
      return;
    }

    setIsSendingNotify(true);
    try {
      const res = await authFetch("/api/membership-applications/notify-training", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: notifyTargetIds,
          trainingBatch: trainingBatch.trim(),
          trainingDate: trainingDate.trim(),
          trainingVenueOrLink: trainingVenueOrLink.trim(),
          inductionDate: inductionDate.trim() || null,
          customMessage: customMessage.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to send training notifications");
      }

      toast({
        title: "Training & induction notices sent",
        description: data.message || `Notified ${data.sentCount} of ${data.total} applicant(s).`,
      });
      setNotifyDialogOpen(false);
      setSelectedIds([]);
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Notification dispatch failed",
        description: err.message || "Please verify SMTP configuration and try again.",
        variant: "destructive",
      });
    } finally {
      setIsSendingNotify(false);
    }
  };

  const openPromoteDialog = (app: MembershipApplication) => {
    setPromotingApp(app);
    setPromoteCohort(app.trainingBatch || "2026 National Induction");
  };

  const handlePromoteToInductee = async () => {
    if (!promotingApp) return;
    setIsPromoting(true);
    try {
      const res = await authFetch(
        `/api/membership-applications/${promotingApp.id}/promote-to-inductee`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cohort: promoteCohort.trim() || undefined,
          }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to promote applicant");
      }
      toast({
        title: "Promoted to Inductee Approvals",
        description: data.message || `${promotingApp.fullName} moved to the induction queue.`,
      });
      setPromotingApp(null);
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Promotion failed",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsPromoting(false);
    }
  };

  const handleDeleteApplication = async () => {
    if (!deletingApp) return;
    setIsDeleting(true);
    try {
      const res = await authFetch(`/api/membership-applications/${deletingApp.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete application");
      }
      toast({
        title: "Application removed",
        description: `${deletingApp.fullName} has been deleted.`,
      });
      setDeletingApp(null);
      fetchApplications();
    } catch (err: any) {
      toast({
        title: "Delete failed",
        description: err.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-7xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Prospective Membership Applications</h1>
            <p className="text-muted-foreground mt-1">
              Verify First Bank payment evidence, schedule pre-induction training batches, and promote candidates to induction.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <Button
                  onClick={() => openApproveDatesDialog(selectedIds)}
                  className="bg-[#071e50] hover:bg-[#0b2b6f] text-white"
                >
                  <Calendar className="mr-2 h-4 w-4" />
                  Approve &amp; Send Dates ({selectedIds.length})
                </Button>
                <Button
                  onClick={() => openNotifyDialog(selectedIds)}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  <Send className="mr-2 h-4 w-4" />
                  Notify Training ({selectedIds.length})
                </Button>
              </>
            )}
            <Button variant="outline" onClick={fetchApplications} disabled={isLoading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Public /join share banner */}
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-emerald-950">Public Prospective Member Intake Portal</div>
              <div className="text-xs text-emerald-800 font-mono break-all">{joinPageUrl}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={handleCopyJoinLink} className="bg-white">
              <Copy className="mr-1.5 h-3.5 w-3.5" />
              Copy Link
            </Button>
            <Button variant="outline" size="sm" asChild className="bg-white">
              <a href="/join" target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                Open Form
              </a>
            </Button>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Total Applied</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.total}</span>
              <Users className="h-5 w-5 text-slate-400" />
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-amber-600 uppercase tracking-wider">Pending Review</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.pending}</span>
              <Clock className="h-5 w-5 text-amber-500/50" />
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-sky-600 uppercase tracking-wider">Payment Verified</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.paymentVerified}</span>
              <FileCheck className="h-5 w-5 text-sky-500/50" />
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-teal-700 uppercase tracking-wider">Date Confirmed</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.dateConfirmed}</span>
              <Calendar className="h-5 w-5 text-teal-600/50" />
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider">Training Scheduled</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.trainingScheduled}</span>
              <Mail className="h-5 w-5 text-indigo-500/50" />
            </div>
          </div>
          <div className="bg-white p-4 rounded-xl border border-border shadow-sm">
            <div className="text-xs font-bold text-emerald-600 uppercase tracking-wider">Promoted / Inducted</div>
            <div className="text-2xl font-bold text-foreground mt-1 flex items-center justify-between">
              <span>{stats.inducted}</span>
              <GraduationCap className="h-5 w-5 text-emerald-500/50" />
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-white rounded-xl shadow-sm border border-border p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, email, phone, payment ref, org..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchApplications()}
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-[185px]">
                <SelectValue placeholder="Filter by status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending Review</SelectItem>
                <SelectItem value="payment_verified">Payment Verified</SelectItem>
                <SelectItem value="approved">Approved • Awaiting Date</SelectItem>
                <SelectItem value="date_confirmed">Date Confirmed</SelectItem>
                <SelectItem value="training_scheduled">Training Scheduled</SelectItem>
                <SelectItem value="inducted">Inducted / Promoted</SelectItem>
                <SelectItem value="declined">Declined</SelectItem>
              </SelectContent>
            </Select>

            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-full sm:w-[195px]">
                <SelectValue placeholder="Filter by category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                <SelectItem value="Student Member">Student Member (₦15,000)</SelectItem>
                <SelectItem value="Associate Member">Associate Member (₦50,000)</SelectItem>
                <SelectItem value="Full Member">Full Member (₦70,000)</SelectItem>
              </SelectContent>
            </Select>

            {selectedIds.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setSelectedIds([])}>
                Clear Selection ({selectedIds.length})
              </Button>
            )}
          </div>
        </div>

        {/* Applications Table */}
        <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/50 text-xs font-bold uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-3.5 pl-4 pr-2 w-10">
                    <Checkbox
                      checked={allVisibleSelected}
                      onCheckedChange={(checked) => toggleSelectAll(Boolean(checked))}
                      aria-label="Select all visible applications"
                    />
                  </th>
                  <th className="py-3.5 px-4">Applicant</th>
                  <th className="py-3.5 px-4">Category & Payment</th>
                  <th className="py-3.5 px-4">Evidence & Comms</th>
                  <th className="py-3.5 px-4">Status & Batch</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">
                      <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-primary" />
                      Loading prospective membership applications...
                    </td>
                  </tr>
                ) : applications.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-muted-foreground">
                      No membership applications match the current filters.
                    </td>
                  </tr>
                ) : (
                  applications.map((app) => {
                    const statusInfo = STATUS_META[app.status];
                    const expectedFee = CATEGORY_FEE_MAP[app.membershipCategory] ?? 0;
                    const displayAmount = app.amountPaid ?? expectedFee;
                    const isChecked = selectedIds.includes(app.id);

                    return (
                      <tr key={app.id} className="hover:bg-muted/20 transition-colors align-top">
                        <td className="py-4 pl-4 pr-2">
                          <Checkbox
                            checked={isChecked}
                            onCheckedChange={(checked) => toggleRowSelect(app.id, Boolean(checked))}
                            aria-label={`Select ${app.fullName}`}
                          />
                        </td>

                        <td className="py-4 px-4">
                          <div className="font-semibold text-foreground">{app.fullName}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">{app.email}</div>
                          <div className="text-xs text-muted-foreground">{app.phone}</div>
                          {app.organization && (
                            <div className="text-xs text-slate-600 mt-1">{app.organization}</div>
                          )}
                          {(app.city || app.state) && (
                            <div className="text-[11px] text-muted-foreground mt-0.5">
                              {[app.city, app.state].filter(Boolean).join(", ")}
                            </div>
                          )}
                        </td>

                        <td className="py-4 px-4">
                          <div className="font-semibold text-foreground">{app.membershipCategory}</div>
                          <div className="text-xs font-medium text-emerald-700 mt-0.5">
                            {formatNaira(displayAmount)}
                          </div>
                          {app.paymentReference && (
                            <div className="text-xs font-mono text-muted-foreground mt-1">
                              Ref: {app.paymentReference}
                            </div>
                          )}
                          {app.paymentDate && (
                            <div className="text-[11px] text-muted-foreground">
                              Paid: {app.paymentDate}
                            </div>
                          )}
                        </td>

                        <td className="py-4 px-4 space-y-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenEvidence(app)}
                            disabled={evidenceLoadingId === app.id}
                            className="h-8 text-xs"
                          >
                            {evidenceLoadingId === app.id ? (
                              <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            View Receipt
                          </Button>

                          <div className="space-y-1 text-[11px]">
                            <div className="flex items-center gap-1 text-muted-foreground">
                              {app.confirmationEmailSent ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                              ) : (
                                <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                              )}
                              <span>
                                Confirmation: {app.confirmationEmailSent ? "Sent" : "Pending"}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 text-muted-foreground">
                              {app.trainingNotified ? (
                                <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                              ) : (
                                <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              )}
                              <span>
                                Training notice: {app.trainingNotified ? "Sent" : "Not yet sent"}
                              </span>
                            </div>
                          </div>
                        </td>

                        <td className="py-4 px-4 space-y-1.5">
                          <Badge variant="outline" className={statusInfo.className}>
                            {statusInfo.label}
                          </Badge>
                          {app.confirmedDate && (
                            <div className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5 inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3 shrink-0" />
                              {app.confirmedDate}
                            </div>
                          )}
                          {!app.confirmedDate && app.availableDateOptions && app.availableDateOptions.length > 0 && (
                            <div className="text-[11px] text-teal-800">
                              Options sent ({app.availableDateOptions.length}): awaiting reply
                            </div>
                          )}
                          {app.trainingBatch && (
                            <div className="text-xs font-medium text-indigo-700">
                              Batch: {app.trainingBatch}
                            </div>
                          )}
                          {app.adminNotes && (
                            <div className="text-[11px] text-muted-foreground max-w-[200px] line-clamp-2">
                              Note: {app.adminNotes}
                            </div>
                          )}
                          <div className="text-[11px] text-muted-foreground">
                            Applied: {new Date(app.createdAt).toLocaleDateString()}
                          </div>
                        </td>

                        <td className="py-4 px-4 text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {app.status === "pending" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleQuickStatus(app, "payment_verified")}
                                className="h-8 text-xs text-sky-700 border-sky-200 hover:bg-sky-50"
                              >
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                                Verify
                              </Button>
                            )}

                            {app.status !== "declined" && app.status !== "inducted" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openApproveDatesDialog([app.id])}
                                className="h-8 text-xs text-teal-800 border-teal-200 hover:bg-teal-50"
                                title="Approve application and send selectable training/induction date options"
                              >
                                <Calendar className="mr-1 h-3.5 w-3.5" />
                                {app.availableDateOptions && app.availableDateOptions.length > 0
                                  ? "Update Dates"
                                  : "Approve & Dates"}
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openNotifyDialog([app.id])}
                              className="h-8 text-xs text-indigo-700 border-indigo-200 hover:bg-indigo-50"
                            >
                              <Send className="mr-1 h-3.5 w-3.5" />
                              Notify
                            </Button>

                            {!app.inducteeSubmissionId && app.status !== "declined" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openPromoteDialog(app)}
                                className="h-8 text-xs text-emerald-700 border-emerald-200 hover:bg-emerald-50"
                              >
                                <GraduationCap className="mr-1 h-3.5 w-3.5" />
                                Promote
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => openEditDialog(app)}
                              className="h-8 px-2"
                              title="Edit status, batch & notes"
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </Button>

                            {app.status === "pending" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleQuickStatus(app, "declined")}
                                className="h-8 px-2 text-amber-700 hover:bg-amber-50"
                                title="Decline application"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeletingApp(app)}
                              className="h-8 px-2 text-red-600 hover:bg-red-50"
                              title="Delete application"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Authenticated Evidence Viewer Dialog */}
      <Dialog open={Boolean(evidencePreview)} onOpenChange={(open) => !open && handleCloseEvidence()}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Payment Evidence — {evidencePreview?.app.fullName}</DialogTitle>
            <DialogDescription>
              {evidencePreview?.app.membershipCategory} ({formatNaira(evidencePreview?.app.amountPaid ?? CATEGORY_FEE_MAP[evidencePreview?.app.membershipCategory ?? "Student Member"])})
              {evidencePreview?.app.paymentReference ? ` • Ref: ${evidencePreview.app.paymentReference}` : ""}
            </DialogDescription>
          </DialogHeader>

          {evidencePreview && (
            <div className="space-y-4">
              <div className="border border-border rounded-lg bg-slate-50 overflow-hidden flex items-center justify-center min-h-[340px] max-h-[65vh]">
                {evidencePreview.contentType.includes("pdf") ? (
                  <iframe
                    src={evidencePreview.url}
                    title={`Payment receipt for ${evidencePreview.app.fullName}`}
                    className="w-full h-[60vh] border-0"
                  />
                ) : (
                  <img
                    src={evidencePreview.url}
                    alt={`Payment receipt for ${evidencePreview.app.fullName}`}
                    className="max-w-full max-h-[60vh] object-contain"
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  Email: {evidencePreview.app.email} • Phone: {evidencePreview.app.phone}
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" asChild>
                    <a href={evidencePreview.url} download={evidencePreview.filename}>
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      Download File
                    </a>
                  </Button>
                  {evidencePreview.app.status === "pending" && (
                    <Button
                      size="sm"
                      onClick={() => {
                        const target = evidencePreview.app;
                        handleCloseEvidence();
                        handleQuickStatus(target, "payment_verified");
                      }}
                    >
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                      Mark Payment Verified
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit / Review Status Dialog */}
      <Dialog open={Boolean(editingApp)} onOpenChange={(open) => !open && setEditingApp(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review Application — {editingApp?.fullName}</DialogTitle>
            <DialogDescription>
              Update payment verification status, training batch assignment, and reviewer notes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Application Status</Label>
              <Select
                value={editStatus}
                onValueChange={(v) => setEditStatus(v as MembershipApplicationStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pending">Pending Review</SelectItem>
                  <SelectItem value="payment_verified">Payment Verified</SelectItem>
                  <SelectItem value="approved">Approved • Awaiting Date</SelectItem>
                  <SelectItem value="date_confirmed">Date Confirmed</SelectItem>
                  <SelectItem value="training_scheduled">Training Scheduled</SelectItem>
                  <SelectItem value="inducted">Inducted / Promoted</SelectItem>
                  <SelectItem value="declined">Declined</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-training-batch">Assigned Training Batch</Label>
              <Input
                id="edit-training-batch"
                placeholder="e.g. 2026 Batch A"
                value={editBatch}
                onChange={(e) => setEditBatch(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-admin-notes">Reviewer Notes</Label>
              <Textarea
                id="edit-admin-notes"
                rows={3}
                placeholder="Verification remarks, missing documents, or follow-up instructions..."
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingApp(null)} disabled={isSavingEdit}>
              Cancel
            </Button>
            <Button onClick={handleSaveEdit} disabled={isSavingEdit}>
              {isSavingEdit ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approve & Send Selectable Date Options Dialog */}
      <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Approve &amp; Send Training / Induction Date Options</DialogTitle>
            <DialogDescription>
              Approve {approveTargetIds.length} selected applicant(s) and email them a private confirmation link to pick one of the Admin-approved dates below.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-semibold">Selectable Date Options *</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDateOptionsDraft((prev) => [...prev, ""])}
                  className="h-8 text-xs"
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add Date Option
                </Button>
              </div>
              <div className="space-y-2">
                {dateOptionsDraft.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input
                      placeholder={`Option ${idx + 1} (e.g. Sat, June 20, 2026 — 10:00 AM Virtual)`}
                      value={opt}
                      onChange={(e) => {
                        const next = [...dateOptionsDraft];
                        next[idx] = e.target.value;
                        setDateOptionsDraft(next);
                      }}
                    />
                    {dateOptionsDraft.length > 1 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() =>
                          setDateOptionsDraft((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="shrink-0 text-slate-400 hover:text-red-600"
                        title="Remove option"
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Each applicant receives these exact options by email and confirms only one option on their standalone confirmation page.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="approve-custom-message">Optional Admin Note in Approval Email</Label>
              <Textarea
                id="approve-custom-message"
                rows={3}
                placeholder="e.g. Congratulations! Please confirm your preferred batch date within 48 hours."
                value={approveCustomMessage}
                onChange={(e) => setApproveCustomMessage(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setApproveDialogOpen(false)}
              disabled={isApprovingAndInviting}
            >
              Cancel
            </Button>
            <Button
              onClick={handleApproveAndInviteDates}
              disabled={isApprovingAndInviting}
              className="bg-[#071e50] hover:bg-[#0b2b6f] text-white"
            >
              {isApprovingAndInviting
                ? "Approving & Sending..."
                : `Approve & Email ${approveTargetIds.length} Applicant(s)`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Batch Training & Induction Notification Dialog */}
      <Dialog open={notifyDialogOpen} onOpenChange={setNotifyDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Send Training & Induction Notification</DialogTitle>
            <DialogDescription>
              Dispatch schedule instructions to {notifyTargetIds.length} selected applicant(s) and mark them as Training Scheduled.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="notify-batch">Training Batch *</Label>
              <Input
                id="notify-batch"
                placeholder="e.g. 2026 Batch A"
                value={trainingBatch}
                onChange={(e) => setTrainingBatch(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notify-date">Training Date & Time *</Label>
              <Input
                id="notify-date"
                placeholder="e.g. Saturday, July 18, 2026 at 10:00 AM WAT"
                value={trainingDate}
                onChange={(e) => setTrainingDate(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notify-venue">Venue or Online Meeting Link *</Label>
              <Input
                id="notify-venue"
                placeholder="e.g. Zoom link / University of Ibadan Peace Hall"
                value={trainingVenueOrLink}
                onChange={(e) => setTrainingVenueOrLink(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notify-induction-date">Expected Next Batch Induction Date (Optional)</Label>
              <Input
                id="notify-induction-date"
                placeholder="e.g. Thursday, August 20, 2026"
                value={inductionDate}
                onChange={(e) => setInductionDate(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notify-custom-msg">Additional Instructions (Optional)</Label>
              <Textarea
                id="notify-custom-msg"
                rows={3}
                placeholder="Optional preparation notes, dress code, or required materials..."
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setNotifyDialogOpen(false)}
              disabled={isSendingNotify}
            >
              Cancel
            </Button>
            <Button onClick={handleSendTrainingNotifications} disabled={isSendingNotify}>
              {isSendingNotify ? "Sending..." : `Send to ${notifyTargetIds.length} Applicant(s)`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Promote to Inductee Approvals Dialog */}
      <Dialog open={Boolean(promotingApp)} onOpenChange={(open) => !open && setPromotingApp(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Promote to Inductee Approvals Queue</DialogTitle>
            <DialogDescription>
              Move <strong>{promotingApp?.fullName}</strong> ({promotingApp?.membershipCategory}) into the Inductee Approvals roster for official certificate issuance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <Label htmlFor="promote-cohort">Induction Cohort / Batch</Label>
            <Input
              id="promote-cohort"
              value={promoteCohort}
              onChange={(e) => setPromoteCohort(e.target.value)}
              placeholder="e.g. 2026 National Induction"
            />
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPromotingApp(null)} disabled={isPromoting}>
              Cancel
            </Button>
            <Button
              onClick={handlePromoteToInductee}
              disabled={isPromoting}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {isPromoting ? "Promoting..." : "Promote to Inductee Queue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation AlertDialog */}
      <AlertDialog open={Boolean(deletingApp)} onOpenChange={(open) => !open && setDeletingApp(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Membership Application?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the application record and uploaded payment receipt for{" "}
              <strong>{deletingApp?.fullName}</strong>. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteApplication}
              disabled={isDeleting}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {isDeleting ? "Deleting..." : "Delete Application"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
