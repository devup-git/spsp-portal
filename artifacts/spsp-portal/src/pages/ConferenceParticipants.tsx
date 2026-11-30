import { useState, useEffect, useCallback } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import {
  Search,
  Mail,
  MailCheck,
  Trash2,
  Send,
  Users,
  Upload,
  RefreshCw,
  FileText,
  CheckCircle2,
  Clock,
  ExternalLink,
  PlusCircle,
  Download,
  Copy,
  GraduationCap,
  Building,
  User,
  Loader2,
  AlertTriangle,
  Layers,
  ChevronRight,
} from "lucide-react";
import { authFetch } from "@/lib/authFetch";
import { usePersistedTableState } from "@/hooks/usePersistedTableState";
import { TablePagination } from "@/components/TablePagination";

const API_BASE = "/api";

interface Participant {
  id: string;
  fullName: string;
  email: string | null;
  paperTitle: string;
  institution: string | null;
  verificationCode: string;
  downloadToken: string;
  emailSent: boolean;
  status: string;
  createdAt: string | null;
}

interface Stats {
  total: number;
  emailSent: number;
  emailPending: number;
  active: number;
}

async function apiFetch(url: string, options?: RequestInit) {
  const res = await authFetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
  });
  return res;
}

export default function ConferenceParticipants() {
  const { toast } = useToast();

  // Persistent table state (Page, Limit, Search, Filter, Scroll Position)
  const {
    page,
    pageSize,
    search,
    filters,
    setPage,
    setPageSize,
    setSearch,
    setFilter,
    restoreScroll,
  } = usePersistedTableState("spsp_conf_participants_registry", {
    page: 1,
    pageSize: 50,
    search: "",
    filters: { emailStatus: "all" },
  });

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [stats, setStats] = useState<Stats>({ total: 0, emailSent: 0, emailPending: 0, active: 0 });
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  // Duplicate Audit State
  const [duplicateAudit, setDuplicateAudit] = useState<{
    totalDuplicateGroups: number;
    totalRedundantRecords: number;
    groups: any[];
  } | null>(null);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [isResolvingDuplicates, setIsResolvingDuplicates] = useState(false);

  // Single Certificate Generation Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [createdSuccess, setCreatedSuccess] = useState<any | null>(null);
  const [createForm, setCreateForm] = useState({
    fullName: "",
    paperTitle: "",
    email: "",
    institution: "",
    sendEmail: true,
  });

  const fetchParticipants = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (filters.emailStatus && filters.emailStatus !== "all") {
        params.set("emailStatus", filters.emailStatus);
      }
      params.set("page", String(page));
      params.set("limit", String(pageSize));

      const res = await apiFetch(`${API_BASE}/conference/participants?${params}`);
      if (res.ok) {
        const data = await res.json();
        setParticipants(data.participants || []);
        setTotalRecords(data.total || 0);
        restoreScroll(80);
      }
    } catch (err) {
      console.error("Failed to fetch participants:", err);
    } finally {
      setLoading(false);
    }
  }, [search, filters.emailStatus, page, pageSize, restoreScroll]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/stats`);
      if (res.ok) {
        setStats(await res.json());
      }
    } catch (err) {
      console.error("Failed to fetch stats:", err);
    }
  }, []);

  const fetchDuplicateAudit = useCallback(async () => {
    try {
      const res = await apiFetch(`${API_BASE}/conference/duplicates`);
      if (res.ok) {
        const data = await res.json();
        setDuplicateAudit(data);
      }
    } catch (err) {
      console.error("Failed to audit duplicates:", err);
    }
  }, []);

  useEffect(() => {
    fetchParticipants();
    fetchStats();
    fetchDuplicateAudit();
  }, [fetchParticipants, fetchStats, fetchDuplicateAudit]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchParticipants();
  };

  const handleResolveDuplicates = async (group: any, action: "revoke" | "delete") => {
    const primaryId = group.records[0].id;
    const duplicateIds = group.records.slice(1).map((r: any) => r.id);

    setIsResolvingDuplicates(true);
    try {
      const res = await apiFetch(`${API_BASE}/conference/resolve-duplicates`, {
        method: "POST",
        body: JSON.stringify({ primaryId, duplicateIds, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to resolve duplicates");

      toast({
        title: "Duplicates Resolved",
        description: `Resolved ${duplicateIds.length} duplicate entries for "${group.fullName}".`,
      });

      fetchDuplicateAudit();
      fetchParticipants();
      fetchStats();
    } catch (err: any) {
      toast({
        title: "Resolution Failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setIsResolvingDuplicates(false);
    }
  };

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createForm.fullName.trim() || !createForm.paperTitle.trim()) {
      toast({
        title: "Validation Error",
        description: "Participant Full Name and Paper Title are required.",
        variant: "destructive",
      });
      return;
    }

    setIsCreating(true);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants`, {
        method: "POST",
        body: JSON.stringify({
          fullName: createForm.fullName.trim(),
          paperTitle: createForm.paperTitle.trim(),
          email: createForm.email.trim() || null,
          institution: createForm.institution.trim() || null,
          sendEmail: createForm.sendEmail && !!createForm.email.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate certificate");

      setCreatedSuccess(data.participant);
      toast({
        title: "Certificate Generated",
        description: `Generated A4 portrait certificate for ${data.participant.fullName}`,
      });

      fetchParticipants();
      fetchStats();
    } catch (err: any) {
      toast({
        title: "Generation Failed",
        description: err.message || "Failed to generate certificate",
        variant: "destructive",
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleSendEmail = async (id: string) => {
    setActionLoading(id);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/${id}/send-email`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Email sent successfully!" });
        setParticipants(prev => prev.map(p => p.id === id ? { ...p, emailSent: true } : p));
        fetchStats();
      } else {
        toast({ title: "Failed to send email", description: data.error, variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error sending email", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleRegenerate = async (p: Participant) => {
    setActionLoading(`regen-${p.id}`);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/${p.id}/regenerate-pdf`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        toast({
          title: "PDF Regenerated",
          description: `Updated portrait PDF for ${p.fullName}`,
        });
      } else {
        toast({ title: "Regeneration failed", description: data.error, variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error regenerating PDF", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleDelete = (id: string) => {
    setDeleteTargetId(id);
  };

  const executeDeleteParticipant = async () => {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    setDeleteTargetId(null);
    setActionLoading(id);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/${id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        toast({ title: "Participant deleted successfully" });
        setParticipants(prev => prev.filter(p => p.id !== id));
        fetchStats();
      } else {
        toast({ title: "Failed to delete participant", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error deleting participant", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleBulkSendEmails = async () => {
    if (selectedIds.size === 0) return;
    setActionLoading("bulk");
    let sent = 0;
    let failed = 0;

    for (const id of Array.from(selectedIds)) {
      try {
        const res = await apiFetch(`${API_BASE}/conference/participants/${id}/send-email`, {
          method: "POST",
        });
        if (res.ok) sent++;
        else failed++;
      } catch {
        failed++;
      }
    }

    toast({
      title: "Bulk Email Complete",
      description: `Sent: ${sent}, Failed: ${failed}`,
    });

    fetchParticipants();
    fetchStats();
    setSelectedIds(new Set());
    setActionLoading(null);
  };

  const handleBulkRegenerate = async () => {
    const targetIds = Array.from(selectedIds);
    if (targetIds.length === 0) return;

    setActionLoading("bulk-regen");
    let succeeded = 0;
    let failed = 0;

    const BATCH_SIZE = 25;
    for (let i = 0; i < targetIds.length; i += BATCH_SIZE) {
      const batchIds = targetIds.slice(i, i + BATCH_SIZE);
      try {
        const res = await apiFetch(`${API_BASE}/conference/participants/bulk-regenerate`, {
          method: "POST",
          body: JSON.stringify({ ids: batchIds }),
        });
        const data = await res.json();
        if (res.ok) {
          succeeded += data.succeededCount || 0;
          failed += data.failedCount || 0;
        } else {
          failed += batchIds.length;
        }
      } catch {
        failed += batchIds.length;
      }
    }

    fetchParticipants();
    fetchStats();
    setSelectedIds(new Set());
    setActionLoading(null);

    toast({
      title: "Bulk Regeneration Complete",
      description: `Successfully regenerated ${succeeded} portrait certificate PDFs.${failed > 0 ? ` (${failed} failed)` : ""}`,
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === participants.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(participants.map(p => p.id)));
    }
  };

  const handleCopyLink = (code: string) => {
    const url = `${window.location.origin}/conference/verify/${code}`;
    navigator.clipboard.writeText(url);
    toast({ title: "Verification link copied to clipboard!" });
  };

  const resetModal = () => {
    setCreateForm({
      fullName: "",
      paperTitle: "",
      email: "",
      institution: "",
      sendEmail: true,
    });
    setCreatedSuccess(null);
    setCreateModalOpen(false);
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <GraduationCap className="h-6 w-6 text-teal-700" />
              Conference Participants Roster
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              20th SPSP Annual Conference — A4 Portrait Participation Certificates
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Duplicate Audit Alert Badge / Button */}
            {duplicateAudit && duplicateAudit.totalDuplicateGroups > 0 && (
              <Button
                variant="outline"
                onClick={() => setIsDuplicateModalOpen(true)}
                className="gap-2 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 font-semibold text-xs"
              >
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Duplicate Audit ({duplicateAudit.totalDuplicateGroups} Groups)
              </Button>
            )}

            {/* Single Certificate Generation Button */}
            <Button
              onClick={() => {
                setCreatedSuccess(null);
                setCreateModalOpen(true);
              }}
              className="gap-2 bg-teal-700 hover:bg-teal-800 text-white font-bold shadow-sm text-xs"
            >
              <PlusCircle className="h-4 w-4" />
              Generate Single
            </Button>

            <Link href="/admin/conference/bulk">
              <Button variant="outline" className="gap-2 border-slate-300 text-slate-700 hover:bg-slate-50 text-xs">
                <Upload className="h-4 w-4" />
                Bulk Register
              </Button>
            </Link>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="flex items-center gap-2 text-slate-500 text-xs mb-1">
              <Users className="h-4 w-4" />
              Total Participants
            </div>
            <div className="text-2xl font-bold text-slate-900">{stats.total}</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="flex items-center gap-2 text-emerald-600 text-xs mb-1">
              <MailCheck className="h-4 w-4" />
              Emails Sent
            </div>
            <div className="text-2xl font-bold text-emerald-700">{stats.emailSent}</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="flex items-center gap-2 text-amber-600 text-xs mb-1">
              <Clock className="h-4 w-4" />
              Email Pending
            </div>
            <div className="text-2xl font-bold text-amber-700">{stats.emailPending}</div>
          </div>
          <div className="bg-white rounded-xl border p-4 shadow-sm">
            <div className="flex items-center gap-2 text-blue-600 text-xs mb-1">
              <CheckCircle2 className="h-4 w-4" />
              Active
            </div>
            <div className="text-2xl font-bold text-blue-700">{stats.active}</div>
          </div>
        </div>

        {/* Search & Actions Bar */}
        <div className="flex flex-col md:flex-row gap-3">
          <form onSubmit={handleSearchSubmit} className="flex-1 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search by name, paper title, email, or verification code..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-10 text-sm"
              />
            </div>
            <Button type="submit" variant="secondary" className="text-xs">
              Search
            </Button>
          </form>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:flex-wrap w-full lg:w-auto">
            <Select
              value={filters.emailStatus || "all"}
              onValueChange={val => setFilter("emailStatus", val)}
            >
              <SelectTrigger className="w-full sm:w-[140px] text-xs h-9 bg-white">
                <SelectValue placeholder="Email Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Email Status</SelectItem>
                <SelectItem value="sent">Email Sent</SelectItem>
                <SelectItem value="pending">Email Pending</SelectItem>
              </SelectContent>
            </Select>

            <Button
              variant="outline"
              size="sm"
              onClick={() => { fetchParticipants(); fetchStats(); }}
              className="gap-1.5 h-9 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>

            {selectedIds.size > 0 && (
              <>
                <Button
                  size="sm"
                  onClick={handleBulkRegenerate}
                  disabled={actionLoading === "bulk-regen" || actionLoading === "bulk"}
                  className="gap-1.5 h-9 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${actionLoading === "bulk-regen" ? "animate-spin" : ""}`} />
                  Regenerate ({selectedIds.size})
                </Button>
                <Button
                  size="sm"
                  onClick={handleBulkSendEmails}
                  disabled={actionLoading === "bulk" || actionLoading === "bulk-regen"}
                  className="gap-1.5 h-9 bg-teal-700 hover:bg-teal-800 text-white text-xs"
                >
                  <Send className="h-3.5 w-3.5" />
                  Email ({selectedIds.size})
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Content Listing (Dual-view: Desktop Table + Mobile Cards) */}
        <div className="bg-white rounded-xl border border-border shadow-sm overflow-hidden">
          {/* Desktop Table View */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50/80 border-b text-xs text-slate-500 uppercase tracking-wider">
                  <th className="p-3.5 text-left w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.size === participants.length && participants.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                  </th>
                  <th className="p-3.5 text-left font-semibold text-slate-700">Participant</th>
                  <th className="p-3.5 text-left font-semibold text-slate-700">Paper Title / Presentation</th>
                  <th className="p-3.5 text-left font-semibold text-slate-700">Email Status</th>
                  <th className="p-3.5 text-left font-semibold text-slate-700">Verification Code</th>
                  <th className="p-3.5 text-right font-semibold text-slate-700">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-slate-400">
                      <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-teal-600" />
                      Loading conference participants...
                    </td>
                  </tr>
                ) : participants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-12 text-center text-slate-400">
                      No conference participants found matching your criteria.
                    </td>
                  </tr>
                ) : (
                  participants.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="p-3.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                        />
                      </td>

                      <td className="p-3.5">
                        <div className="font-semibold text-slate-900 text-sm">{p.fullName}</div>
                        {p.institution && (
                          <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <Building className="h-3 w-3" />
                            {p.institution}
                          </div>
                        )}
                        {p.email && (
                          <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3" />
                            {p.email}
                          </div>
                        )}
                      </td>

                      <td className="p-3.5 max-w-xs">
                        <p className="text-xs text-slate-700 line-clamp-2 italic leading-relaxed">
                          "{p.paperTitle}"
                        </p>
                      </td>

                      <td className="p-3.5">
                        {p.email ? (
                          p.emailSent ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-semibold gap-1">
                              <MailCheck className="h-3 w-3" /> Sent
                            </Badge>
                          ) : (
                            <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-semibold gap-1">
                              <Clock className="h-3 w-3" /> Pending
                            </Badge>
                          )
                        ) : (
                          <span className="text-xs text-slate-400 italic">No email</span>
                        )}
                      </td>

                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5 font-mono text-xs text-slate-700">
                          <span>{p.verificationCode}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyLink(p.verificationCode)}
                            className="text-slate-400 hover:text-slate-600 transition-colors"
                            title="Copy verification link"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="p-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {p.email && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleSendEmail(p.id)}
                              disabled={actionLoading === p.id}
                              className="h-8 w-8 p-0 text-teal-700 hover:text-teal-900 hover:bg-teal-50"
                              title={p.emailSent ? "Resend certificate email" : "Send certificate email"}
                            >
                              <Send className="h-3.5 w-3.5" />
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRegenerate(p)}
                            disabled={actionLoading === `regen-${p.id}`}
                            className="h-8 w-8 p-0 text-slate-500 hover:text-teal-700 hover:bg-teal-50"
                            title="Regenerate portrait PDF"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${actionLoading === `regen-${p.id}` ? "animate-spin text-teal-700" : ""}`} />
                          </Button>

                          <a
                            href={`/api/conference/pdf/conf-${encodeURIComponent(p.verificationCode)}.pdf`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center h-8 w-8 rounded-md text-blue-600 hover:text-blue-800 hover:bg-blue-50 transition-colors"
                            title="Download portrait certificate PDF"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>

                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDelete(p.id)}
                            disabled={actionLoading === p.id}
                            className="h-8 w-8 p-0 text-red-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete participant"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (Visible only on mobile) */}
          <div className="md:hidden divide-y divide-slate-100">
            {loading ? (
              <div className="p-8 text-center text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin mx-auto mb-2 text-teal-600" />
                Loading participants...
              </div>
            ) : participants.length === 0 ? (
              <div className="p-8 text-center text-slate-400">
                No conference participants found.
              </div>
            ) : (
              participants.map((p) => (
                <div key={p.id} className="p-4 space-y-3 bg-white">
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleSelect(p.id)}
                        className="mt-1 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                      />
                      <div>
                        <div className="font-bold text-slate-900 text-base">{p.fullName}</div>
                        {p.institution && (
                          <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <Building className="h-3 w-3" />
                            {p.institution}
                          </div>
                        )}
                        {p.email && (
                          <div className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3" />
                            {p.email}
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      {p.email ? (
                        p.emailSent ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-semibold">
                            Sent
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-semibold">
                            Pending
                          </Badge>
                        )
                      ) : null}
                    </div>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 text-xs italic text-slate-700 leading-relaxed">
                    "{p.paperTitle}"
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                    <div className="flex items-center gap-1 font-mono text-slate-600 font-semibold">
                      <span>{p.verificationCode}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyLink(p.verificationCode)}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      {p.email && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleSendEmail(p.id)}
                          className="h-8 px-2 text-teal-700 hover:bg-teal-50 text-xs"
                        >
                          <Send className="h-3.5 w-3.5 mr-1" /> Email
                        </Button>
                      )}
                      <a
                        href={`/api/conference/pdf/conf-${encodeURIComponent(p.verificationCode)}.pdf`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center h-8 px-2.5 rounded-md bg-blue-50 text-blue-700 font-semibold text-xs"
                      >
                        <Download className="h-3.5 w-3.5 mr-1" /> PDF
                      </a>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(p.id)}
                        className="h-8 w-8 p-0 text-red-500 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Table Pagination */}
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={totalRecords}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>

        {/* Duplicate Audit Resolution Modal */}
        {isDuplicateModalOpen && duplicateAudit && (
          <Dialog open={isDuplicateModalOpen} onOpenChange={setIsDuplicateModalOpen}>
            <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  <AlertTriangle className="h-5 w-5 text-amber-600" />
                  Conference Participant Duplicates ({duplicateAudit.totalDuplicateGroups} Groups)
                </DialogTitle>
                <DialogDescription>
                  Review and deduplicate participant records with matching names or papers. Keeping the primary record preserves the earliest active entry while marking duplicates as revoked or deleting them.
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto space-y-4 py-3 pr-1">
                {duplicateAudit.groups.map((group, idx) => (
                  <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{group.fullName}</div>
                        <div className="text-xs text-slate-500">
                          {group.count} duplicate registrations found
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isResolvingDuplicates}
                          onClick={() => handleResolveDuplicates(group, "revoke")}
                          className="h-8 text-xs border-amber-300 text-amber-800 hover:bg-amber-100"
                        >
                          Keep First &amp; Revoke Rest
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isResolvingDuplicates}
                          onClick={() => handleResolveDuplicates(group, "delete")}
                          className="h-8 text-xs bg-red-600 hover:bg-red-700"
                        >
                          Delete Duplicates
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {group.records.map((r: any, rIdx: number) => (
                        <div
                          key={r.id}
                          className={`flex items-center justify-between p-2 rounded text-xs ${
                            rIdx === 0
                              ? "bg-emerald-50 border border-emerald-200 text-emerald-900"
                              : "bg-white border border-slate-200 text-slate-600"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Badge variant={rIdx === 0 ? "default" : "outline"} className="text-[10px]">
                              {rIdx === 0 ? "Primary (Keep)" : `Duplicate #${rIdx}`}
                            </Badge>
                            <span className="font-mono text-[11px]">{r.verification_code}</span>
                            <span className="truncate max-w-[220px] italic">"{r.paper_title}"</span>
                          </div>
                          <span className="text-[10px] text-slate-400">
                            {r.created_at ? new Date(r.created_at).toLocaleDateString() : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              <DialogFooter>
                <Button variant="outline" onClick={() => setIsDuplicateModalOpen(false)}>
                  Close Audit
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}

        {/* Single Certificate Generation Modal */}
        {createModalOpen && (
          <Dialog open={createModalOpen} onOpenChange={resetModal}>
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-xl font-bold flex items-center gap-2 text-teal-900">
                  <GraduationCap className="h-6 w-6 text-teal-700" />
                  Generate Conference Certificate
                </DialogTitle>
                <DialogDescription>
                  Generate an official A4 portrait certificate of participation for the 20th SPSP Annual Conference.
                </DialogDescription>
              </DialogHeader>

              {createdSuccess ? (
                <div className="space-y-4 py-2">
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-center space-y-2">
                    <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                    <h3 className="font-bold text-emerald-900 text-base">Certificate Successfully Issued!</h3>
                    <p className="text-xs text-emerald-800">
                      Generated for <strong>{createdSuccess.fullName}</strong>
                    </p>
                    <div className="font-mono text-xs text-slate-700 font-bold bg-white px-3 py-1 rounded inline-block border">
                      {createdSuccess.verificationCode}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2 pt-2">
                    <a
                      href={`/api/conference/pdf/conf-${encodeURIComponent(createdSuccess.verificationCode)}.pdf`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full"
                    >
                      <Button className="w-full bg-teal-700 hover:bg-teal-800 text-white font-semibold">
                        <Download className="h-4 w-4 mr-2" /> Download A4 Portrait PDF
                      </Button>
                    </a>
                    <Button variant="outline" onClick={resetModal} className="w-full">
                      Done / Close
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateSingle} className="space-y-4 py-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cFullName" className="text-xs font-semibold">
                      Participant Full Name <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="cFullName"
                      placeholder="e.g. Prof. Oladipo Johnson"
                      value={createForm.fullName}
                      onChange={e => setCreateForm(prev => ({ ...prev, fullName: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cPaperTitle" className="text-xs font-semibold">
                      Paper Title / Conference Role <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="cPaperTitle"
                      placeholder="e.g. Traditional Peacebuilding Mechanisms in West Africa"
                      value={createForm.paperTitle}
                      onChange={e => setCreateForm(prev => ({ ...prev, paperTitle: e.target.value }))}
                      required
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="cEmail" className="text-xs font-semibold">
                        Email Address (Optional)
                      </Label>
                      <Input
                        id="cEmail"
                        type="email"
                        placeholder="johnson@example.com"
                        value={createForm.email}
                        onChange={e => setCreateForm(prev => ({ ...prev, email: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="cInstitution" className="text-xs font-semibold">
                        Institution / Affiliation
                      </Label>
                      <Input
                        id="cInstitution"
                        placeholder="e.g. University of Ibadan"
                        value={createForm.institution}
                        onChange={e => setCreateForm(prev => ({ ...prev, institution: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="cSendEmail"
                      checked={createForm.sendEmail}
                      onChange={e => setCreateForm(prev => ({ ...prev, sendEmail: e.target.checked }))}
                      className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <Label htmlFor="cSendEmail" className="text-xs text-slate-600 cursor-pointer">
                      Automatically send certificate email if email is provided
                    </Label>
                  </div>

                  <DialogFooter className="pt-2">
                    <Button type="button" variant="outline" onClick={resetModal}>
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={isCreating}
                      className="bg-teal-700 hover:bg-teal-800 text-white font-bold"
                    >
                      {isCreating ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                      Generate Certificate
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </DialogContent>
          </Dialog>
        )}

        {/* Delete Participant Confirmation AlertDialog */}
        <AlertDialog open={Boolean(deleteTargetId)} onOpenChange={(open) => !open && setDeleteTargetId(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Participant Record?</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete this conference participant record? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={executeDeleteParticipant}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete Participant
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AdminLayout>
  );
}
