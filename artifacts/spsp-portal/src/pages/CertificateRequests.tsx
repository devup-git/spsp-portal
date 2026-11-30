import { useCallback, useEffect, useState } from "react";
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
  FileText,
  Search,
  Loader2,
  RefreshCw,
  ExternalLink,
  Trash2,
  Edit,
  Mail,
  Phone,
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

const REQUEST_STATUS_CLASSES: Record<CertificateRequest["status"], string> = {
  pending: "bg-amber-50 text-amber-800 border border-amber-200",
  in_review: "bg-sky-50 text-sky-800 border border-sky-200",
  resolved: "bg-emerald-50 text-emerald-800 border border-emerald-200",
  rejected: "bg-red-50 text-red-800 border border-red-200",
};

export default function CertificateRequests() {
  const { toast } = useToast();

  const [requests, setRequests] = useState<CertificateRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [certTypeFilter, setCertTypeFilter] = useState("all");
  const [requestTypeFilter] = useState("all");

  // Edit / Notes modal
  const [selectedRequest, setSelectedRequest] = useState<CertificateRequest | null>(null);
  const [editStatus, setEditStatus] = useState<string>("pending");
  const [editAdminNotes, setEditAdminNotes] = useState<string>("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<CertificateRequest | null>(null);

  const fetchRequests = useCallback(async () => {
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
  }, [statusFilter, certTypeFilter, requestTypeFilter, search, toast]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);

    try {
      const res = await authFetch(`/api/requests/${target.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete request");

      toast({ title: "Request deleted successfully" });
      setRequests((prev) => prev.filter((r) => r.id !== target.id));
    } catch (err: any) {
      toast({
        title: "Delete Failed",
        description: err.message,
        variant: "destructive",
      });
    }
  };

  const totalCount = requests.length;
  const pendingCount = requests.filter((r) => r.status === "pending").length;
  const inReviewCount = requests.filter((r) => r.status === "in_review").length;
  const resolvedCount = requests.filter((r) => r.status === "resolved").length;

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Header Title */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <FileText className="h-7 w-7 text-primary" />
              Certificate Requests &amp; Corrections
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Self-service recertification requests, missing certificates, and member corrections.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={fetchRequests}>
              <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Link href="/support">
              <Button size="sm">
                <ExternalLink className="h-4 w-4 mr-1.5" /> Open Public Form
              </Button>
            </Link>
          </div>
        </div>

        {/* Metrics Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Total Requests
            </span>
            <div className="text-2xl font-bold text-foreground mt-1">{totalCount}</div>
          </div>
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-600">
              Pending Review
            </span>
            <div className="text-2xl font-bold text-foreground mt-1">{pendingCount}</div>
          </div>
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-sky-600">
              In Review
            </span>
            <div className="text-2xl font-bold text-foreground mt-1">{inReviewCount}</div>
          </div>
          <div className="bg-white border border-border rounded-xl p-4 shadow-sm">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
              Resolved
            </span>
            <div className="text-2xl font-bold text-foreground mt-1">{resolvedCount}</div>
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="bg-white border border-border rounded-xl p-4 shadow-sm space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <form onSubmit={handleSearchSubmit} className="flex-1 flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name, email, membership no, conference code..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 text-sm"
                />
              </div>
              <Button type="submit" variant="secondary">
                Search
              </Button>
            </form>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full sm:w-[140px] text-xs">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="in_review">In Review</SelectItem>
                  <SelectItem value="resolved">Resolved</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>

              <Select value={certTypeFilter} onValueChange={setCertTypeFilter}>
                <SelectTrigger className="w-full sm:w-[155px] text-xs">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Certificates</SelectItem>
                  <SelectItem value="membership">Membership</SelectItem>
                  <SelectItem value="conference">Conference</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* Content Listing */}
        {loading ? (
          <div className="bg-white border border-border rounded-xl p-16 text-center shadow-sm">
            <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">Loading certificate requests...</p>
          </div>
        ) : requests.length === 0 ? (
          <div className="bg-white border border-border rounded-xl p-12 text-center shadow-sm">
            <FileText className="h-12 w-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-foreground font-semibold text-base">No Certificate Requests Found</h3>
            <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
              There are no support or correction submissions matching your current filters.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table View */}
            <div className="hidden md:block bg-white border border-border rounded-xl overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-foreground">
                  <thead className="bg-slate-50 text-muted-foreground uppercase tracking-wider text-[11px] border-b border-border">
                    <tr>
                      <th className="py-3 px-4">Member / Participant</th>
                      <th className="py-3 px-4">Type &amp; Category</th>
                      <th className="py-3 px-4">Details / Correction</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-foreground text-sm">{r.full_name}</div>
                          <div className="text-muted-foreground text-xs flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3" /> {r.email}
                          </div>
                          {r.phone && (
                            <div className="text-muted-foreground text-[11px] flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {r.phone}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <Badge
                            variant="outline"
                            className={`text-[10px] uppercase font-semibold ${
                              r.certificate_type === "membership"
                                ? "border-amber-200 text-amber-800 bg-amber-50"
                                : "border-teal-200 text-teal-800 bg-teal-50"
                            }`}
                          >
                            {r.certificate_type}
                          </Badge>
                          <div className="font-medium text-foreground mt-1 capitalize text-[11px]">
                            {r.request_type.replace(/_/g, " ")}
                          </div>
                          {r.membership_number && (
                            <div className="font-mono text-muted-foreground text-[11px]">
                              {r.membership_number}
                            </div>
                          )}
                          {r.conference_code && (
                            <div className="font-mono text-teal-700 text-[11px]">
                              {r.conference_code}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 max-w-xs">
                          <p className="text-slate-700 line-clamp-2 text-xs leading-relaxed">
                            {r.correction_details}
                          </p>
                          {r.evidence_url && (
                            <a
                              href={r.evidence_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary hover:underline text-[11px] flex items-center gap-1 mt-1 font-medium"
                            >
                              <ExternalLink className="h-3 w-3" /> View Evidence Link
                            </a>
                          )}
                          {r.admin_notes && (
                            <div className="mt-1 text-[11px] text-amber-900 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                              Note: {r.admin_notes}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                              REQUEST_STATUS_CLASSES[r.status]
                            }`}
                          >
                            {r.status.replace(/_/g, " ")}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-muted-foreground text-[11px]">
                          {new Date(r.created_at).toLocaleDateString()}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleOpenEdit(r)}
                              className="h-8 px-2.5 text-xs"
                            >
                              <Edit className="h-3.5 w-3.5 mr-1" /> Review
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeleteTarget(r)}
                              className="h-8 w-8 p-0 text-red-600 hover:bg-red-50"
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

            {/* Mobile Card Layout */}
            <div className="md:hidden space-y-3">
              {requests.map((r) => (
                <div
                  key={r.id}
                  className="bg-white border border-border rounded-xl p-4 space-y-3 shadow-sm"
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <div className="font-bold text-foreground text-base">{r.full_name}</div>
                      <div className="text-muted-foreground text-xs flex items-center gap-1 mt-0.5">
                        <Mail className="h-3 w-3" /> {r.email}
                      </div>
                      {r.phone && (
                        <div className="text-muted-foreground text-xs flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3" /> {r.phone}
                        </div>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                        REQUEST_STATUS_CLASSES[r.status]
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
                          ? "border-amber-200 text-amber-800 bg-amber-50"
                          : "border-teal-200 text-teal-800 bg-teal-50"
                      }`}
                    >
                      {r.certificate_type}
                    </Badge>
                    <span className="text-foreground font-medium capitalize">
                      {r.request_type.replace(/_/g, " ")}
                    </span>
                    {r.membership_number && (
                      <span className="font-mono text-muted-foreground">{r.membership_number}</span>
                    )}
                    {r.conference_code && (
                      <span className="font-mono text-teal-700">{r.conference_code}</span>
                    )}
                  </div>

                  <div className="bg-slate-50 border border-border rounded-lg p-3 text-xs text-slate-700 leading-relaxed">
                    {r.correction_details}
                  </div>

                  {r.evidence_url && (
                    <a
                      href={r.evidence_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary hover:underline text-xs flex items-center gap-1 font-medium"
                    >
                      <ExternalLink className="h-3 w-3" /> View Evidence Attachment
                    </a>
                  )}

                  {r.admin_notes && (
                    <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded p-2">
                      <strong>Admin Note:</strong> {r.admin_notes}
                    </div>
                  )}

                  <div className="pt-2 flex justify-between items-center border-t border-border text-xs">
                    <span className="text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenEdit(r)}
                        className="h-8 text-xs"
                      >
                        <Edit className="h-3 w-3 mr-1" /> Review
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(r)}
                        className="h-8 w-8 p-0 text-red-600 hover:bg-red-50"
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
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle className="text-lg font-bold">
                  Review Request: {selectedRequest.full_name}
                </DialogTitle>
              </DialogHeader>

              <div className="space-y-4 py-2">
                <div className="bg-slate-50 border border-border rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Category:</span>
                    <span className="font-semibold text-foreground capitalize">
                      {selectedRequest.certificate_type}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Type:</span>
                    <span className="font-semibold text-amber-700 capitalize">
                      {selectedRequest.request_type.replace(/_/g, " ")}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Email:</span>
                    <span className="font-semibold text-foreground">{selectedRequest.email}</span>
                  </div>
                  {selectedRequest.phone && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Phone:</span>
                      <span className="font-semibold text-foreground">{selectedRequest.phone}</span>
                    </div>
                  )}
                  {selectedRequest.membership_number && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Membership No:</span>
                      <span className="font-mono text-primary">{selectedRequest.membership_number}</span>
                    </div>
                  )}
                  {selectedRequest.conference_code && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Conference Code:</span>
                      <span className="font-mono text-teal-700">{selectedRequest.conference_code}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Request / Correction Details</Label>
                  <div className="bg-slate-50 border border-border rounded-lg p-3 text-xs text-slate-700 leading-relaxed max-h-36 overflow-y-auto">
                    {selectedRequest.correction_details}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="editStatus" className="text-xs text-muted-foreground font-medium">
                    Update Workflow Status
                  </Label>
                  <Select value={editStatus} onValueChange={setEditStatus}>
                    <SelectTrigger>
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">Pending</SelectItem>
                      <SelectItem value="in_review">In Review</SelectItem>
                      <SelectItem value="resolved">Resolved (Approved / Certificate Issued)</SelectItem>
                      <SelectItem value="rejected">Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adminNotes" className="text-xs text-muted-foreground font-medium">
                    Admin Secretariat Notes
                  </Label>
                  <Textarea
                    id="adminNotes"
                    rows={3}
                    placeholder="Add internal verification notes or resolution details..."
                    value={editAdminNotes}
                    onChange={(e) => setEditAdminNotes(e.target.value)}
                    className="text-xs"
                  />
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => setSelectedRequest(null)}>
                  Cancel
                </Button>
                <Button onClick={handleSaveEdit} disabled={savingEdit}>
                  {savingEdit ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
                  Save Updates
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}

        {/* Delete Confirmation AlertDialog */}
        <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete Certificate Request?</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete the request submitted by{" "}
                <strong>{deleteTarget?.full_name}</strong>? This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleConfirmDelete}
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Delete Request
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </AdminLayout>
  );
}
