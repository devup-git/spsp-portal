import { useState, useEffect, useCallback } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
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
} from "lucide-react";
import { authFetch } from "@/lib/authFetch";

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
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, emailSent: 0, emailPending: 0, active: 0 });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [actionLoading, setActionLoading] = useState<string | null>(null);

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
      if (search) params.set("search", search);
      params.set("limit", "200");
      const res = await apiFetch(`${API_BASE}/conference/participants?${params}`);
      if (res.ok) {
        const data = await res.json();
        setParticipants(data.participants || []);
      }
    } catch (err) {
      console.error("Failed to fetch participants:", err);
    }
    setLoading(false);
  }, [search]);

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

  useEffect(() => {
    fetchParticipants();
    fetchStats();
  }, [fetchParticipants, fetchStats]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    fetchParticipants();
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
          sendEmail: createForm.sendEmail && Boolean(createForm.email.trim()),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        setCreatedSuccess(data);
        toast({
          title: "Certificate Generated Successfully!",
          description: `Code: ${data.verificationCode}`,
        });
        fetchParticipants();
        fetchStats();
      } else {
        const err = await res.json().catch(() => ({}));
        toast({
          title: "Generation Failed",
          description: err.error || "Failed to generate conference certificate.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({
        title: "Network Error",
        description: err.message || "Failed to communicate with server.",
        variant: "destructive",
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleRegenerate = async (p: Participant) => {
    setActionLoading(`regen-${p.id}`);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/${p.id}/regenerate`, { method: "POST" });
      if (res.ok) {
        toast({ title: `Certificate regenerated for ${p.fullName}!` });
      } else {
        toast({ title: "Failed to regenerate certificate", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleSendEmail = async (id: string) => {
    setActionLoading(id);
    try {
      const res = await apiFetch(`${API_BASE}/conference/participants/${id}/send-email`, { method: "POST" });
      if (res.ok) {
        setParticipants(prev =>
          prev.map(p => (p.id === id ? { ...p, emailSent: true } : p))
        );
        fetchStats();
        toast({ title: "Certificate download link sent successfully!" });
      } else {
        toast({ title: "Failed to send email", variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Send email network error", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this participant?")) return;
    setActionLoading(id);
    try {
      await apiFetch(`${API_BASE}/conference/participants/${id}`, { method: "DELETE" });
      setParticipants(prev => prev.filter(p => p.id !== id));
      fetchStats();
      toast({ title: "Participant removed." });
    } catch (err) {
      toast({ title: "Delete failed", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleBulkSendEmails = async () => {
    if (selectedIds.size === 0) return;
    setActionLoading("bulk");
    try {
      await apiFetch(`${API_BASE}/conference/participants/bulk-send-emails`, {
        method: "POST",
        body: JSON.stringify({ ids: Array.from(selectedIds) }),
      });
      fetchParticipants();
      fetchStats();
      setSelectedIds(new Set());
      toast({ title: `Initiated email transmission for ${selectedIds.size} participants!` });
    } catch (err) {
      toast({ title: "Bulk send failed", variant: "destructive" });
    }
    setActionLoading(null);
  };

  const handleBulkRegenerate = async () => {
    if (selectedIds.size === 0) return;
    setActionLoading("bulk-regen");
    const targetIds = Array.from(selectedIds);
    toast({ title: `Initiating bulk regeneration for ${targetIds.length} conference certificate(s)...` });

    let succeeded = 0;
    let failed = 0;
    const BATCH_SIZE = 5;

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
      description: `Successfully regenerated ${succeeded} conference certificate PDFs.${failed > 0 ? ` (${failed} failed)` : ""}`,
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

  const handleCopyLink = (url: string) => {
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
            <h1 className="text-2xl font-bold text-slate-900">Conference Participants</h1>
            <p className="text-sm text-slate-500 mt-1">
              20th SPSP Conference &amp; General Assembly — Participation Certificates
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Single Certificate Generation Button */}
            <Button
              onClick={() => {
                setCreatedSuccess(null);
                setCreateModalOpen(true);
              }}
              className="gap-2 bg-teal-700 hover:bg-teal-800 text-white font-bold shadow-sm"
            >
              <PlusCircle className="h-4 w-4" />
              Generate Single Certificate
            </Button>

            <Link href="/admin/conference/bulk">
              <Button variant="outline" className="gap-2 border-slate-300 text-slate-700 hover:bg-slate-50">
                <Upload className="h-4 w-4" />
                Bulk Register
              </Button>
            </Link>
          </div>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-lg border p-4">
            <div className="flex items-center gap-2 text-slate-500 text-sm mb-1">
              <Users className="h-4 w-4" />
              Total Participants
            </div>
            <div className="text-2xl font-bold text-slate-900">{stats.total}</div>
          </div>
          <div className="bg-white rounded-lg border p-4">
            <div className="flex items-center gap-2 text-green-600 text-sm mb-1">
              <MailCheck className="h-4 w-4" />
              Emails Sent
            </div>
            <div className="text-2xl font-bold text-green-700">{stats.emailSent}</div>
          </div>
          <div className="bg-white rounded-lg border p-4">
            <div className="flex items-center gap-2 text-amber-600 text-sm mb-1">
              <Clock className="h-4 w-4" />
              Email Pending
            </div>
            <div className="text-2xl font-bold text-amber-700">{stats.emailPending}</div>
          </div>
          <div className="bg-white rounded-lg border p-4">
            <div className="flex items-center gap-2 text-blue-600 text-sm mb-1">
              <CheckCircle2 className="h-4 w-4" />
              Active
            </div>
            <div className="text-2xl font-bold text-blue-700">{stats.active}</div>
          </div>
        </div>

        {/* Search & Actions Bar */}
        <div className="flex flex-col sm:flex-row gap-3">
          <form onSubmit={handleSearch} className="flex-1 flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search by name, paper title, email, or code..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            <Button type="submit" variant="outline">Search</Button>
          </form>

          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => { fetchParticipants(); fetchStats(); }}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </Button>
            {selectedIds.size > 0 && (
              <>
                <Button
                  onClick={handleBulkRegenerate}
                  disabled={actionLoading === "bulk-regen" || actionLoading === "bulk"}
                  className="gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium"
                >
                  <RefreshCw className={`h-4 w-4 ${actionLoading === "bulk-regen" ? "animate-spin" : ""}`} />
                  Bulk Regenerate ({selectedIds.size})
                </Button>
                <Button
                  onClick={handleBulkSendEmails}
                  disabled={actionLoading === "bulk" || actionLoading === "bulk-regen"}
                  className="gap-2 bg-teal-700 hover:bg-teal-800 text-white"
                >
                  <Send className="h-4 w-4" />
                  Send Emails ({selectedIds.size})
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Table */}
        <div className="bg-white rounded-lg border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b">
                  <th className="p-3 text-left w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.size === participants.length && participants.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300"
                    />
                  </th>
                  <th className="p-3 text-left font-semibold text-slate-700">Participant</th>
                  <th className="p-3 text-left font-semibold text-slate-700">Paper Title</th>
                  <th className="p-3 text-left font-semibold text-slate-700">Email Status</th>
                  <th className="p-3 text-left font-semibold text-slate-700">Code</th>
                  <th className="p-3 text-right font-semibold text-slate-700">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      <div className="animate-spin h-6 w-6 border-2 border-teal-600 border-t-transparent rounded-full mx-auto" />
                    </td>
                  </tr>
                ) : participants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-400">
                      <FileText className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      No conference participants registered yet.
                      <div className="mt-3">
                        <Button
                          onClick={() => { setCreatedSuccess(null); setCreateModalOpen(true); }}
                          variant="outline"
                          size="sm"
                          className="gap-2 text-teal-700 border-teal-200 hover:bg-teal-50"
                        >
                          <PlusCircle className="h-4 w-4" />
                          Generate First Certificate
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  participants.map(p => (
                    <tr key={p.id} className="border-b hover:bg-slate-50/50 transition-colors">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          className="rounded border-slate-300"
                        />
                      </td>
                      <td className="p-3">
                        <div className="font-medium text-slate-900">{p.fullName}</div>
                        {p.email && (
                          <div className="text-xs text-slate-500 mt-0.5">{p.email}</div>
                        )}
                        {p.institution && (
                          <div className="text-xs text-slate-400 mt-0.5">{p.institution}</div>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="text-slate-700 max-w-xs truncate" title={p.paperTitle}>
                          {p.paperTitle}
                        </div>
                      </td>
                      <td className="p-3">
                        {p.emailSent ? (
                          <Badge className="bg-green-100 text-green-800 hover:bg-green-100 gap-1">
                            <MailCheck className="h-3 w-3" />
                            Sent
                          </Badge>
                        ) : p.email ? (
                          <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 gap-1">
                            <Clock className="h-3 w-3" />
                            Pending
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-slate-400 gap-1">
                            <Mail className="h-3 w-3" />
                            No Email
                          </Badge>
                        )}
                      </td>
                      <td className="p-3">
                        <code className="text-xs bg-slate-100 px-1.5 py-0.5 rounded text-teal-700 font-mono">
                          {p.verificationCode}
                        </code>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center justify-end gap-1">
                          {/* Send / Resend Email */}
                          {p.email && !p.emailSent && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleSendEmail(p.id)}
                              disabled={actionLoading === p.id}
                              className="h-8 w-8 p-0 text-teal-700 hover:text-teal-900 hover:bg-teal-50"
                              title="Send certificate download email"
                            >
                              <Send className="h-4 w-4" />
                            </Button>
                          )}
                          {p.email && p.emailSent && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleSendEmail(p.id)}
                              disabled={actionLoading === p.id}
                              className="h-8 w-8 p-0 text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                              title="Resend email"
                            >
                              <Send className="h-3.5 w-3.5" />
                            </Button>
                          )}

                          {/* Regenerate Certificate PDF Button */}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleRegenerate(p)}
                            disabled={actionLoading === `regen-${p.id}`}
                            className="h-8 w-8 p-0 text-slate-400 hover:text-teal-700 hover:bg-teal-50"
                            title="Regenerate Certificate PDF"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${actionLoading === `regen-${p.id}` ? "animate-spin text-teal-700" : ""}`} />
                          </Button>

                          {/* Download PDF */}
                          <a
                            href={`/api/conference/download/${p.downloadToken}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center h-8 w-8 rounded-md text-blue-600 hover:text-blue-800 hover:bg-blue-50 transition-colors"
                            title="Download certificate PDF"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>

                          {/* Delete */}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDelete(p.id)}
                            disabled={actionLoading === p.id}
                            className="h-8 w-8 p-0 text-red-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete participant"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Quick Modal for Single Certificate Generation */}
        <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
          <DialogContent className="sm:max-w-[540px] bg-white border-slate-200">
            {createdSuccess ? (
              <div className="space-y-5 py-2">
                <DialogHeader>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <div>
                      <DialogTitle className="text-lg font-bold text-slate-900">Certificate Generated!</DialogTitle>
                      <DialogDescription className="text-xs text-slate-500">
                        Official participation credential is registered and ready.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>

                <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-2 text-left">
                  <div>
                    <span className="text-xs text-slate-400 font-medium">Presenter Name</span>
                    <div className="font-bold text-slate-900 text-base">{createdSuccess.fullName}</div>
                  </div>
                  <div>
                    <span className="text-xs text-slate-400 font-medium">Paper Title</span>
                    <div className="text-xs text-slate-600 italic">"{createdSuccess.paperTitle}"</div>
                  </div>
                  <div className="pt-1 flex items-center justify-between">
                    <div>
                      <span className="text-xs text-slate-400 font-medium">Verification Code</span>
                      <div className="font-mono font-bold text-teal-800 text-sm">{createdSuccess.verificationCode}</div>
                    </div>
                    {createdSuccess.email && (
                      <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100 text-xs">
                        Email Queued
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2 pt-2">
                  <a
                    href={`/api/conference/download/${createdSuccess.downloadToken}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold text-xs shadow-sm transition-colors"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF
                  </a>
                  <a
                    href={`/conference/verify/${createdSuccess.verificationCode}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs transition-colors"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Verification Page
                  </a>
                </div>

                <DialogFooter className="pt-2 flex items-center justify-between gap-2 sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setCreatedSuccess(null);
                      setCreateForm({
                        fullName: "",
                        paperTitle: "",
                        email: "",
                        institution: "",
                        sendEmail: true,
                      });
                    }}
                    className="text-teal-700 border-teal-200 hover:bg-teal-50 text-xs"
                  >
                    Generate Another
                  </Button>
                  <Button type="button" onClick={resetModal} className="bg-slate-900 text-white text-xs">
                    Close
                  </Button>
                </DialogFooter>
              </div>
            ) : (
              <form onSubmit={handleCreateSingle} className="space-y-4">
                <DialogHeader>
                  <div className="flex items-center gap-2 text-teal-700">
                    <GraduationCap className="h-5 w-5" />
                    <DialogTitle className="text-lg font-bold text-slate-900">
                      Generate Conference Certificate
                    </DialogTitle>
                  </div>
                  <DialogDescription className="text-xs text-slate-500">
                    Enter the presenter details below to generate an official Certificate of Participation.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-3 py-1 text-left">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-teal-700" />
                      Participant Full Name (No Titles/Honorifics) *
                    </Label>
                    <Input
                      placeholder="e.g. Ngozi Chidinma Eze (no Dr., Prof., etc.)"
                      value={createForm.fullName}
                      onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                      required
                      className="h-9 text-sm"
                    />
                    <p className="text-[11px] text-muted-foreground">SPSP certificates strictly do not bear titles or honorifics. Enter official legal names only.</p>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                      <FileText className="h-3.5 w-3.5 text-teal-700" />
                      Paper / Presentation Title *
                    </Label>
                    <Textarea
                      placeholder="e.g. Youth Radicalization and Preventive Peacebuilding in the Sahel"
                      value={createForm.paperTitle}
                      onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setCreateForm({ ...createForm, paperTitle: e.target.value })}
                      required
                      rows={2}
                      className="text-xs resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Building className="h-3.5 w-3.5 text-teal-700" />
                        Institution (Optional)
                      </Label>
                      <Input
                        placeholder="e.g. University of Lagos"
                        value={createForm.institution}
                        onChange={(e) => setCreateForm({ ...createForm, institution: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5 text-teal-700" />
                        Email (Optional)
                      </Label>
                      <Input
                        type="email"
                        placeholder="e.g. presenter@unilag.edu.ng"
                        value={createForm.email}
                        onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  {createForm.email.trim() && (
                    <div className="bg-teal-50/70 border border-teal-200/80 rounded-lg p-2.5 flex items-center gap-2 mt-2">
                      <input
                        id="modalSendEmail"
                        type="checkbox"
                        checked={createForm.sendEmail}
                        onChange={(e) => setCreateForm({ ...createForm, sendEmail: e.target.checked })}
                        className="h-3.5 w-3.5 rounded border-teal-300 text-teal-700 focus:ring-teal-600 cursor-pointer"
                      />
                      <Label htmlFor="modalSendEmail" className="text-xs text-slate-700 cursor-pointer">
                        Email download link immediately upon generation
                      </Label>
                    </div>
                  )}
                </div>

                <DialogFooter className="pt-2 flex items-center justify-between sm:justify-between">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCreateModalOpen(false)}
                    className="text-slate-500"
                  >
                    Cancel
                  </Button>
                  <div className="flex items-center gap-2">
                    <Link href="/admin/conference/new">
                      <Button type="button" variant="outline" size="sm" className="text-xs border-slate-300">
                        Open Full Page
                      </Button>
                    </Link>
                    <Button
                      type="submit"
                      disabled={isCreating}
                      className="bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs h-9 gap-1.5 shadow-sm"
                    >
                      {isCreating ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <GraduationCap className="h-3.5 w-3.5" />
                          Generate Certificate
                        </>
                      )}
                    </Button>
                  </div>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
