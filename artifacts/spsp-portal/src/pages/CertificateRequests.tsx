import { useState, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { authFetch } from "@/lib/authFetch";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  FileText,
  Search,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  ExternalLink,
  Trash2,
  Edit,
  Mail,
  Phone,
  Calendar,
  Building2,
  Award,
} from "lucide-react";
import { Link } from "wouter";

interface CertificateRequest {
  id: string;
  request_type: string;
  certificate_type: "membership" | "conference";
  full_name: string;
  email: string;
  phone: string | null;
  membership_number: string | null;
  membership_category: string | null;
  conference_code: string | null;
  paper_title: string | null;
  institution: string | null;
  year_inducted_or_attended: string | null;
  correction_details: string;
  evidence_url: string | null;
  status: "pending" | "in_review" | "resolved" | "rejected";
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export default function CertificateRequests() {
  const { toast } = useToast();

  const [requests, setRequests] = useState<CertificateRequest[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [certTypeFilter, setCertTypeFilter] = useState("all");
  const [requestTypeFilter, setRequestTypeFilter] = useState("all");

  // Edit / Notes modal
  const [selectedRequest, setSelectedRequest] = useState<CertificateRequest | null>(null);
  const [editStatus, setEditStatus] = useState<string>("pending");
  const [editAdminNotes, setEditAdminNotes] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchRequests = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.append("status", statusFilter);
      if (certTypeFilter !== "all") params.append("certificateType", certTypeFilter);
      if (requestTypeFilter !== "all") params.append("requestType", requestTypeFilter);
      if (search.trim()) params.append("search", search.trim());

      const res = await authFetch(`/api/requests?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load requests");
      const data = await res.json();
      setRequests(data.requests || []);
    } catch (err: any) {
      toast({
        title: "Error Loading Requests",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [statusFilter, certTypeFilter, requestTypeFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchRequests();
  };

  const handleOpenEdit = (req: CertificateRequest) => {
    setSelectedRequest(req);
    setEditStatus(req.status);
    setEditAdminNotes(req.admin_notes || "");
  };

  const handleSaveEdit = async () => {
    if (!selectedRequest) return;
    setSavingEdit(true);
    try {
      const res = await authFetch(`/api/requests/${selectedRequest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          adminNotes: editAdminNotes.trim() || null,
        }),
      });

      if (!res.ok) throw new Error("Failed to update request");

      toast({
        title: "Request Updated",
        description: `Status updated to ${editStatus}.`,
      });
      setSelectedRequest(null);
      fetchRequests();
    } catch (err: any) {
      toast({
        title: "Update Failed",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to delete the request from ${name}?`)) return;

    try {
      const res = await authFetch(`/api/requests/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete request");

      toast({ title: "Request deleted successfully" });
      setRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (err: any) {
      toast({
        title: "Delete Failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  // Metrics
  const totalCount = requests.length;
  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const inReviewCount = requests.filter((r) => r.status === "in_review").length;
  const resolvedCount = requests.filter((r) => r.status === "resolved").length;

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header Title */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              <FileText className="h-6 w-6 text-amber-400" />
              Certificate Requests &amp; Corrections
            </h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Self-service recertification requests, missing certificates, and member corrections.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchRequests}
              className="border-white/10 text-white/80 hover:bg-white/5"
            >
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Link href="/support">
              <Button size="sm" className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-semibold">
                <ExternalLink className="h-4 w-4 mr-1.5" /> Open Public Form
              </Button>
            </Link>
          </div>
        </div>

        {/* Metrics Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-slate-900/60 border border-white/5 rounded-xl p-4">
            <span className="text-xs text-slate-400 font-medium">Total Requests</span>
            <div className="text-2xl font-bold text-white mt-1">{totalCount}</div>
          </div>
          <div className="bg-slate-900/60 border border-amber-500/20 rounded-xl p-4">
            <span className="text-xs text-amber-400 font-medium">Pending Review</span>
            <div className="text-2xl font-bold text-amber-400 mt-1">{pendingCount}</div>
          </div>
          <div className="bg-slate-900/60 border border-sky-500/20 rounded-xl p-4">
            <span className="text-xs text-sky-400 font-medium">In Review</span>
            <div className="text-2xl font-bold text-sky-400 mt-1">{inReviewCount}</div>
          </div>
          <div className="bg-slate-900/60 border border-emerald-500/20 rounded-xl p-4">
            <span className="text-xs text-emerald-400 font-medium">Resolved</span>
            <div className="text-2xl font-bold text-emerald-400 mt-1">{resolvedCount}</div>
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="bg-slate-900/40 border border-white/5 rounded-xl p-4 space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <form onSubmit={handleSearchSubmit} className="flex-1 flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <Input
                  placeholder="Search by name, email, membership no, conference code..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 bg-black/40 border-white/10 text-white placeholder:text-slate-500 text-sm"
                />
              </div>
              <Button type="submit" variant="secondary" className="bg-white/10 hover:bg-white/15 text-white">
                Search
              </Button>
            </form>

            <div className="flex flex-wrap gap-2">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[130px] bg-black/40 border-white/10 text-white text-xs">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-white/10 text-white">
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="in_review">In Review</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>

              <Select value={certTypeFilter} onValueChange={setCertTypeFilter}>
                <SelectTrigger className="w-[140px] bg-black/40 border-white/10 text-white text-xs">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent className="bg-slate-900 border-white/10 text-white">
                  <SelectItem value="all">All Certificates</SelectItem>
                  <SelectItem value="membership">Membership</SelectItem>
                  <SelectItem value="conference">Conference</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Content Listing (Responsive dual layout: Table on desktop, Cards on mobile) */}
        {loading ? (
          <div className="p-16 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-amber-400 mx-auto mb-3" />
            <p className="text-sm text-slate-400">Loading certificate requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="bg-slate-900/30 border border-white/5 rounded-2xl p-12 text-center">
            <FileText className="h-12 w-12 text-slate-600 mx-auto mb-3" />
            <h3 className="text-white font-semibold text-base">No Certificate Requests Found</h3>
            <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
              There are no support or correction submissions matching your current filters.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View (Hidden on mobile < md) */}
            <div className="hidden md:block bg-slate-900/40 border border-white/5 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="bg-black/40 text-slate-400 uppercase tracking-wider text-[11px] border-b border-white/5">
                    <tr>
                      <th className="py-3 px-4">Member / Participant</th>
                      <th className="py-3 px-4">Type &amp; Category</th>
                      <th className="py-3 px-4">Details / Correction</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white text-sm">{r.full_name}</div>
                          <div className="text-slate-400 text-xs flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3 text-slate-500" /> {r.email}
                          </div>
                          {r.phone && (
                            <div className="text-slate-500 text-[11px] flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {r.phone}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={`text-[10px] uppercase font-semibold ${
                              r.certificate_type === "membership"
                                ? "border-amber-500/30 text-amber-400 bg-amber-500/10"
                                : "border-teal-500/30 text-teal-400 bg-teal-500/10"
                            }`}
                          >
                            {r.certificate_type}
                          </Badge>
                          <div className="font-medium text-slate-300 mt-1 capitalize text-[11px]">
                            {r.request_type.replace(/_/g, " ")}
                          </div>
                          {r.membership_number && (
                            <div className="font-mono text-slate-400 text-[11px]">{r.membership_number}</div>
                          )}
                          {r.conference_code && (
                            <div className="font-mono text-teal-400 text-[11px]">{r.conference_code}</div>
                          )}
                        </td>

                        <td className="py-3 px-4 max-w-xs">
                          <p className="text-slate-300 line-clamp-2 text-xs leading-relaxed">
                            {r.correction_details}
                          </p>
                          {r.evidence_url && (
                            <a
                              href={r.evidence_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-amber-400 hover:underline text-[11px] flex items-center gap-1 mt-1"
                            >
                              <ExternalLink className="h-3 w-3" /> View Evidence Link
                            </a>
                          )}
                          {r.admin_notes && (
                            <div className="mt-1 text-[11px] text-amber-300/80 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                              Note: {r.admin_notes}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              r.status === "pending"
                                ? "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                                : r.status === "in_review"
                                ? "bg-sky-500/10 text-sky-400 border border-sky-500/20"
                                : r.status === "resolved"
                                ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                : "bg-red-500/10 text-red-400 border border-red-500/20"
                            }`}
                          >
                            {r.status.replace(/_/g, " ")}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-slate-400 text-[11px]">
                          {new Date(r.created_at).toLocaleDateString()}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOpenEdit(r)}
                              className="h-8 px-2 text-slate-300 hover:text-white hover:bg-white/10 text-xs"
                            >
                              <Edit className="h-3.5 w-3.5 mr-1" /> Review
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleDelete(r.id, r.full_name)}
                              className="h-8 w-8 p-0 text-red-400 hover:text-red-300 hover:bg-red-500/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Card Layout (Visible only on mobile < md) */}
            <div className="md:hidden space-y-3">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="bg-slate-900/60 border border-white/10 rounded-xl p-4 space-y-3 shadow-lg"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-bold text-white text-base">{r.full_name}</div>
                      <div className="text-slate-400 text-xs flex items-center gap-1 mt-0.5">
                        <Mail className="h-3 w-3 text-slate-500" /> {r.email}
                      </div>
                      {r.phone && (
                        <div className="text-slate-400 text-xs flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3 text-slate-500" /> {r.phone}
                        </div>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                        r.status === "pending"
                          ? "bg-amber-500/15 text-amber-400 border border-amber-500/30"
                          : r.status === "in_review"
                          ? "bg-sky-500/15 text-sky-400 border border-sky-500/30"
                          : r.status === "resolved"
                          ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                          : "bg-red-500/15 text-red-400 border border-red-500/30"
                      }`}
                    >
                      {r.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <Badge
                      variant="outline"
                      className={`text-[10px] uppercase font-semibold ${
                        r.certificate_type === "membership"
                          ? "border-amber-500/30 text-amber-400 bg-amber-500/10"
                          : "border-teal-500/30 text-teal-400 bg-teal-500/10"
                      }`}
                    >
                      {r.certificate_type}
                    </Badge>
                    <span className="text-slate-300 font-medium capitalize">
                      {r.request_type.replace(/_/g, " ")}
                    </span>
                    {r.membership_number && (
                      <span className="font-mono text-slate-400">{r.membership_number}</span>
                    )}
                    {r.conference_code && (
                      <span className="font-mono text-teal-400">{r.conference_code}</span>
                    )}
                  </div>

                  <div className="bg-black/30 border border-white/5 rounded-lg p-3 text-xs text-slate-300 leading-relaxed">
                    {r.correction_details}
                  </div>

                  {r.evidence_url && (
                    <a
                      href={r.evidence_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-amber-400 hover:underline text-xs flex items-center gap-1"
                    >
                      <ExternalLink className="h-3 w-3" /> View Evidence Attachment
                    </a>
                  )}

                  {r.admin_notes && (
                    <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded p-2">
                      <strong>Admin Note:</strong> {r.admin_notes}
                    </div>
                  )}

                  <div className="pt-2 flex justify-between items-center border-t border-white/5 text-xs">
                    <span className="text-slate-500">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenEdit(r)}
                        className="h-8 border-white/10 text-white text-xs"
                      >
                        <Edit className="h-3 w-3 mr-1" /> Review
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(r.id, r.full_name)}
                        className="h-8 w-8 p-0 text-red-400 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* Edit / Status Review Modal */}
        {selectedRequest && (
          <Dialog open={Boolean(selectedRequest)} onOpenChange={() => setSelectedRequest(null)}>
            <DialogContent className="bg-slate-900 border-white/10 text-white max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-lg font-bold">Review Request: {selectedRequest.full_name}</DialogTitle>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="bg-white/[0.03] border border-white/5 rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Category:</span>
                    <span className="font-semibold text-white capitalize">{selectedRequest.certificate_type}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Type:</span>
                    <span className="font-semibold text-amber-300 capitalize">{selectedRequest.request_type.replace(/_/g, " ")}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Email:</span>
                    <span className="font-semibold text-white">{selectedRequest.email}</span>
                  </div>
                  {selectedRequest.phone && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Phone:</span>
                      <span className="font-semibold text-white">{selectedRequest.phone}</span>
                    </div>
                  )}
                  {selectedRequest.membership_number && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Membership No:</span>
                      <span className="font-mono text-teal-300">{selectedRequest.membership_number}</span>
                    </div>
                  )}
                  {selectedRequest.conference_code && (
                    <div className="flex justify-between">
                      <span className="text-slate-400">Conference Code:</span>
                      <span className="font-mono text-teal-300">{selectedRequest.conference_code}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-slate-400">Request / Correction Details</Label>
                  <div className="bg-black/30 border border-white/10 rounded-lg p-3 text-xs text-slate-200 leading-relaxed max-h-36 overflow-y-auto">
                    {selectedRequest.correction_details}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="editStatus" className="text-xs text-slate-400 font-medium">
                    Update Workflow Status
                  </Label>
                  <Select value={editStatus} onValueChange={setEditStatus}>
                    <SelectTrigger className="bg-black/40 border-white/15 text-white">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent className="bg-slate-900 border-white/15 text-white">
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="in_review">In Review</SelectItem>
                      <SelectItem value="resolved">Resolved (Approved / Certificate Issued)</SelectItem>
                      <SelectItem value="rejected">Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adminNotes" className="text-xs text-slate-400 font-medium">
                    Admin Secretariat Notes
                  </Label>
                  <Textarea
                    id="adminNotes"
                    rows={3}
                    placeholder="Add internal verification notes or resolution details..."
                    value={editAdminNotes}
                    onChange={(e) => setEditAdminNotes(e.target.value)}
                    className="bg-black/40 border-white/15 text-white text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="ghost"
                  onClick={() => setSelectedRequest(null)}
                  className="text-slate-400 hover:text-white"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleSaveEdit}
                  disabled={savingEdit}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
                >
                  {savingEdit ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                  Save Updates
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </AdminLayout>
  );
}
