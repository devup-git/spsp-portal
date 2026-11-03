import { useState, useEffect, useMemo } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { 
  useListCertificates, 
  getListCertificatesQueryKey,
  useRevokeCertificate,
  useDeleteCertificate,
  getGetCertificateStatsQueryKey,
  useBulkRevokeCertificates,
  useBulkDeleteCertificates
} from "@workspace/api-client-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { Link } from "wouter";
import { 
  Search, 
  Eye, 
  Plus, 
  MoreHorizontal, 
  Download, 
  Edit, 
  Trash2, 
  FileSpreadsheet, 
  ShieldAlert, 
  RefreshCw,
  Image as ImageIcon,
  CheckSquare,
  Square,
  AlertTriangle,
  Send,
  Mail,
  MessageCircle,
  CheckCircle2,
  Loader2,
  Sparkles
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { authFetch } from "@/lib/authFetch";
import { PassportPhoto } from "@/components/PassportPhoto";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { TablePagination } from "@/components/TablePagination";
import * as XLSX from "xlsx";

function getInitialCertificateParams() {
  if (typeof window === "undefined") {
    return { page: 1, search: "", status: "all", category: "all", cohort: "all", sortBy: "recent" };
  }
  const params = new URLSearchParams(window.location.search);
  return {
    page: parseInt(params.get("page") || "1", 10) || 1,
    search: params.get("search") || "",
    status: params.get("status") || "all",
    category: params.get("category") || "all",
    cohort: params.get("cohort") || "all",
    sortBy: params.get("sortBy") || "recent",
  };
}

export default function Certificates() {
  const initialParams = getInitialCertificateParams();
  const [search, setSearch] = useState(initialParams.search);
  const [status, setStatus] = useState<string>(initialParams.status);
  const [category, setCategory] = useState<string>(initialParams.category);
  const [cohort, setCohort] = useState<string>(initialParams.cohort);
  const [sortBy, setSortBy] = useState<string>(initialParams.sortBy);
  const [page, setPage] = useState(initialParams.page);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // URL state persistence
  useEffect(() => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (search) params.set("search", search);
    if (status !== "all") params.set("status", status);
    if (category !== "all") params.set("category", category);
    if (cohort !== "all") params.set("cohort", cohort);
    if (sortBy !== "recent") params.set("sortBy", sortBy);

    const queryString = params.toString();
    const newUrl = queryString ? `${window.location.pathname}?${queryString}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }, [page, search, status, category, cohort, sortBy]);

  // Handle browser back / forward navigation
  useEffect(() => {
    const onPopState = () => {
      const p = getInitialCertificateParams();
      setPage(p.page);
      setSearch(p.search);
      setStatus(p.status);
      setCategory(p.category);
      setCohort(p.cohort);
      setSortBy(p.sortBy);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Save scroll position
  useEffect(() => {
    let scrollTimer: any;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        try {
          sessionStorage.setItem("spsp_certificates_scrollY", String(window.scrollY || 0));
        } catch {}
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimer);
    };
  }, []);

  // Cohort list for filter dropdown
  const [cohorts, setCohorts] = useState<Array<{ name: string; total: number; active: number }>>([]);
  useEffect(() => {
    authFetch("/api/certificates/cohorts")
      .then(res => res.json())
      .then(d => {
        if (d?.cohorts) setCohorts(d.cohorts);
      })
      .catch(() => {});
  }, []);

  // Duplicate audit for multiple certificates detection
  const [duplicateAudit, setDuplicateAudit] = useState<{
    totalDuplicateGroups: number;
    totalAffectedCertificates: number;
    groups: any[];
  } | null>(null);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [isResolvingDuplicates, setIsResolvingDuplicates] = useState(false);

  const fetchDuplicateAudit = () => {
    authFetch("/api/certificates/find-duplicates")
      .then(res => res.json())
      .then(d => {
        if (d && typeof d.totalDuplicateGroups === "number") {
          setDuplicateAudit(d);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchDuplicateAudit();
  }, []);

  // Fast lookup mapping normalized member names to duplicate count
  const duplicateNameMap = useMemo(() => {
    const map = new Map<string, number>();
    if (duplicateAudit?.groups) {
      for (const g of duplicateAudit.groups) {
        map.set(g.normalizedName, g.count);
      }
    }
    return map;
  }, [duplicateAudit]);

  const { data, isLoading, refetch, isFetching } = useListCertificates({
    search: search || undefined,
    status: status !== "all" ? (status as any) : undefined,
    category: category !== "all" ? category : undefined,
    sortBy: sortBy,
    page,
    limit: 25,
    ...(cohort !== "all" ? { cohort } : {}),
  } as any);

  // Auto-restore scroll position after data renders
  useEffect(() => {
    if (data?.certificates && !isLoading) {
      setTimeout(() => {
        try {
          const savedY = sessionStorage.getItem("spsp_certificates_scrollY");
          if (savedY) {
            const y = parseFloat(savedY);
            if (!isNaN(y) && y > 0) {
              window.scrollTo({ top: y, behavior: "instant" });
            }
          }
        } catch {}
      }, 70);
    }
  }, [data?.certificates, isLoading]);

  const { toast } = useToast();
  const queryClient = useQueryClient();
  const revokeCert = useRevokeCertificate();
  const deleteCert = useDeleteCertificate();
  const bulkRevoke = useBulkRevokeCertificates();
  const bulkDelete = useBulkDeleteCertificates();

  // Bulk Regeneration States
  const [isRegenModalOpen, setIsRegenModalOpen] = useState(false);
  const [regenScope, setRegenScope] = useState<"selected" | "category">("selected");
  const [regenCategory, setRegenCategory] = useState<string>("all");
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [regenProgress, setRegenProgress] = useState({
    total: 0,
    current: 0,
    succeeded: 0,
    failed: 0,
    statusText: "",
  });
  const [regenResult, setRegenResult] = useState<{
    succeeded: number;
    failed: number;
    failures: Array<{ id: string; fullName: string; error: string }>;
  } | null>(null);

  const handleOpenRegenModal = (scope: "selected" | "category" = "selected") => {
    setRegenScope(scope);
    setRegenResult(null);
    setRegenProgress({ total: 0, current: 0, succeeded: 0, failed: 0, statusText: "" });
    setIsRegenModalOpen(true);
  };

  const handleExecuteBulkRegenerate = async () => {
    setIsRegenerating(true);
    setRegenResult(null);

    let targetIds: string[] = [];

    if (regenScope === "selected") {
      targetIds = Array.from(selectedIds);
    } else {
      setRegenProgress({
        total: 0,
        current: 0,
        succeeded: 0,
        failed: 0,
        statusText: "Fetching certificate roster for selected category...",
      });
      try {
        const queryUrl = regenCategory === "all"
          ? `/api/certificates?limit=1000&status=active`
          : `/api/certificates?limit=1000&status=active&category=${encodeURIComponent(regenCategory)}`;
        const fetchRes = await authFetch(queryUrl);
        const fetchData = await fetchRes.json();
        targetIds = (fetchData.certificates || []).map((c: any) => c.id);
      } catch (err: any) {
        toast({ title: "Failed to load certificates list", description: err.message, variant: "destructive" });
        setIsRegenerating(false);
        return;
      }
    }

    if (targetIds.length === 0) {
      toast({ title: "No certificates found to regenerate", variant: "destructive" });
      setIsRegenerating(false);
      return;
    }

    const total = targetIds.length;
    setRegenProgress({
      total,
      current: 0,
      succeeded: 0,
      failed: 0,
      statusText: `Starting regeneration of ${total} certificate${total > 1 ? "s" : ""}...`,
    });

    let succeeded = 0;
    let failed = 0;
    const allFailures: Array<{ id: string; fullName: string; error: string }> = [];
    const BATCH_SIZE = 5;

    for (let i = 0; i < total; i += BATCH_SIZE) {
      const batchIds = targetIds.slice(i, i + BATCH_SIZE);
      const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(total / BATCH_SIZE);

      setRegenProgress(prev => ({
        ...prev,
        current: i,
        statusText: `Processing batch ${batchNumber} of ${totalBatches} (${i}/${total})...`,
      }));

      try {
        const res = await authFetch(`/api/certificates/bulk-regenerate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: batchIds }),
        });

        const resData = await res.json();

        if (res.ok) {
          succeeded += resData.succeededCount || 0;
          failed += resData.failedCount || 0;
          if (Array.isArray(resData.failures)) {
            allFailures.push(...resData.failures);
          }
        } else {
          failed += batchIds.length;
          allFailures.push({
            id: batchIds[0],
            fullName: `Batch ${batchNumber}`,
            error: resData.error || "Batch request failed",
          });
        }
      } catch (err: any) {
        failed += batchIds.length;
        allFailures.push({
          id: batchIds[0],
          fullName: `Batch ${batchNumber}`,
          error: err.message || "Network error during batch regeneration",
        });
      }

      setRegenProgress(prev => ({
        ...prev,
        current: Math.min(i + batchIds.length, total),
        succeeded,
        failed,
      }));
    }

    setIsRegenerating(false);
    setRegenResult({
      succeeded,
      failed,
      failures: allFailures,
    });

    queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });

    if (succeeded > 0) {
      toast({
        title: "Bulk Regeneration Complete",
        description: `Successfully regenerated ${succeeded} certificate PDFs with the latest templates.`,
      });
    }
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleStatusChange = (value: string) => {
    setStatus(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleCategoryChange = (value: string) => {
    setCategory(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleSortChange = (value: string) => {
    setSortBy(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleCohortChange = (value: string) => {
    setCohort(value);
    setPage(1);
    setSelectedIds(new Set());
  };

  const handleResolveGroup = async (group: any) => {
    const revokeIds = group.certificates
      .filter((c: any) => c.id !== group.recommendedKeepId)
      .map((c: any) => c.id);

    try {
      const res = await authFetch("/api/certificates/resolve-duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resolutions: [{ keepId: group.recommendedKeepId, revokeIds }],
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: "Duplicates resolved successfully",
          description: `Revoked ${data.revokedCount} older certificate(s) and re-sent latest certificate with supersedes notice.`,
        });
        fetchDuplicateAudit();
        refetch();
      } else {
        toast({ title: "Failed to resolve duplicates", description: data.error, variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Error resolving duplicates", description: err.message, variant: "destructive" });
    }
  };

  const handleResolveAllGroups = async () => {
    if (!duplicateAudit || duplicateAudit.groups.length === 0) return;
    setIsResolvingDuplicates(true);

    const resolutions = duplicateAudit.groups.map(group => ({
      keepId: group.recommendedKeepId,
      revokeIds: group.certificates.filter((c: any) => c.id !== group.recommendedKeepId).map((c: any) => c.id),
    }));

    try {
      const res = await authFetch("/api/certificates/resolve-duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolutions }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({
          title: "All duplicates resolved successfully",
          description: `Revoked ${data.revokedCount} older certificates. Transmitted ${data.resendCount} updated certificates.`,
        });
        setIsDuplicateModalOpen(false);
        fetchDuplicateAudit();
        refetch();
      } else {
        toast({ title: "Failed to resolve all duplicates", description: data.error, variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Error resolving duplicates", description: err.message, variant: "destructive" });
    } finally {
      setIsResolvingDuplicates(false);
    }
  };

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
    setSelectedIds(new Set());
  };

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const pageIds = data?.certificates?.map(c => c.id) || [];
  const allSelectedOnPage = pageIds.length > 0 && pageIds.every(id => selectedIds.has(id));
  
  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (allSelectedOnPage) {
      pageIds.forEach(id => next.delete(id));
    } else {
      pageIds.forEach(id => next.add(id));
    }
    setSelectedIds(next);
  };

  const handleBulkRevoke = () => {
    const count = selectedIds.size;
    if (count === 0) return;

    if (confirm(`Are you sure you want to revoke ${count} selected certificates? Their online verification status will become invalid.`)) {
      bulkRevoke.mutate({ data: { ids: Array.from(selectedIds) } }, {
        onSuccess: (res) => {
          toast({ title: `Successfully revoked ${res.succeededCount} certificates.` });
          setSelectedIds(new Set());
          queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
        },
        onError: (err: any) => {
          toast({ title: err?.message || "Failed to bulk revoke", variant: "destructive" });
        }
      });
    }
  };

  const handleBulkDelete = () => {
    const count = selectedIds.size;
    if (count === 0) return;

    if (confirm(`CAUTION: Are you sure you want to PERMANENTLY DELETE ${count} selected certificates? This will completely erase them and purge any stored PDF files. This action cannot be undone.`)) {
      bulkDelete.mutate({ data: { ids: Array.from(selectedIds) } }, {
        onSuccess: (res) => {
          toast({ title: `Permanently deleted ${res.succeededCount} certificates.` });
          setSelectedIds(new Set());
          queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
        },
        onError: (err: any) => {
          toast({ title: err?.message || "Failed to bulk delete", variant: "destructive" });
        }
      });
    }
  };

  const handleExportSelected = () => {
    const selectedCerts = data?.certificates?.filter(c => selectedIds.has(c.id)) || [];
    const exportData = (selectedCerts.length > 0 ? selectedCerts : (data?.certificates || [])).map(c => ({
      "Full Name": c.fullName,
      "Membership Number": c.membershipNumber,
      "Category": c.membershipCategory,
      "Status": c.status,
      "Issue Date": c.issueDate,
      "Initial Admission Date": c.admissionDate || "",
      "Verification Code": c.verificationCode,
      "Public Verification URL": c.verificationUrl,
      "Email Address": c.email || "",
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "SPSP_Certificates");
    XLSX.writeFile(wb, `SPSP_Certificates_Export_${format(new Date(), "yyyy-MM-dd")}.xlsx`);
    toast({ title: `Exported ${exportData.length} records to Excel` });
  };

  const handleDownload = async (cert: any) => {
    if (cert.pdfUrl) {
      window.open(cert.pdfUrl, '_blank');
      return;
    }
    toast({ title: "Generating PDF download link..." });
    try {
      const res = await fetch(`/api/certificates/${cert.id}/download`);
      const resData = await res.json();
      if (resData?.url) {
        window.open(resData.url, '_blank');
      } else {
        toast({ title: "Failed to generate download URL", variant: "destructive" });
      }
    } catch {
      toast({ title: "Error downloading certificate", variant: "destructive" });
    }
  };

  const handleRegenerateSingle = async (cert: any) => {
    toast({ title: `Regenerating PDF for ${cert.fullName}...` });
    try {
      const res = await fetch(`/api/certificates/${cert.id}/regenerate`, { method: "POST" });
      if (res.ok) {
        toast({ title: "PDF regenerated with latest template!" });
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
      } else {
        toast({ title: "Failed to regenerate", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    }
  };

  const handleRevokeSingle = (cert: any) => {
    if (confirm(`Revoke certificate for ${cert.fullName} (${cert.membershipNumber})?`)) {
      revokeCert.mutate({ id: cert.id }, {
        onSuccess: () => {
          toast({ title: "Certificate revoked successfully" });
          queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
        },
        onError: () => {
          toast({ title: "Failed to revoke certificate", variant: "destructive" });
        }
      });
    }
  };

  const handleDeleteSingle = (cert: any) => {
    if (confirm(`Permanently delete certificate for ${cert.fullName} (${cert.membershipNumber})? Action cannot be undone.`)) {
      deleteCert.mutate({ id: cert.id }, {
        onSuccess: () => {
          toast({ title: "Certificate deleted permanently" });
          queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetCertificateStatsQueryKey() });
        },
        onError: (err: any) => {
          toast({ title: err?.message || "Failed to delete", variant: "destructive" });
        }
      });
    }
  };

  const handleSendEmailSingle = async (cert: any) => {
    if (!cert.email) {
      toast({ title: "No email address registered for this certificate. Open certificate details to add one.", variant: "destructive" });
      return;
    }
    toast({ title: `Dispatching certificate email to ${cert.email}...` });
    try {
      const res = await authFetch(`/api/certificates/${cert.id}/email`, {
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
      toast({ title: "Network error sending email", variant: "destructive" });
    }
  };

  const handleBulkSendEmails = async () => {
    const count = selectedIds.size;
    if (count === 0) return;
    toast({ title: `Initiating direct email dispatch for ${count} selected certificates...` });
    try {
      const res = await authFetch(`/api/certificates/bulk-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ids: Array.from(selectedIds),
          force: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast({ title: data.message || `Dispatched emails to ${data.withEmail} members.` });
      } else {
        toast({ title: data.error || "Bulk email dispatch error", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error sending bulk emails", variant: "destructive" });
    }
  };

  const handleSendWhatsAppSingle = (cert: any) => {
    const verifyUrl = cert.verificationUrl || `${window.location.origin}/verify/${cert.verificationCode}`;
    const message = `🏛️ *SOCIETY FOR PEACE STUDIES AND PRACTICE (SPSP)*\n\nDear ${cert.fullName},\n\nCongratulations on your official certification with SPSP!\n\n• Full Name: *${cert.fullName}*\n• Category: *${cert.membershipCategory}*\n• Membership Number: *${cert.membershipNumber}*\n• Verification & Download Link: ${verifyUrl}\n\n*National Secretariat*\nSociety for Peace Studies and Practice (SPSP)`;

    navigator.clipboard.writeText(message);
    toast({ title: `Opening direct WhatsApp transmission for ${cert.fullName}...` });

    const cleanDigits = (cert.phone || "").replace(/[^0-9]/g, "");
    const normalizedPhone = cleanDigits.startsWith("0") ? `234${cleanDigits.slice(1)}` : cleanDigits;
    const waUrl = normalizedPhone 
      ? `https://api.whatsapp.com/send?phone=${normalizedPhone}&text=${encodeURIComponent(message)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
    window.open(waUrl, "_blank");
  };

  const handleBulkWhatsApp = () => {
    const selectedCerts = (data?.certificates || []).filter((c: any) => selectedIds.has(c.id));
    if (selectedCerts.length === 0) return;

    const rosterText = selectedCerts.map((c: any, i: number) => {
      const vUrl = c.verificationUrl || `${window.location.origin}/verify/${c.verificationCode}`;
      return `${i + 1}. *${c.fullName}* (${c.membershipCategory})\n   Number: ${c.membershipNumber}\n   Download Link: ${vUrl}`;
    }).join("\n\n");

    const header = `*SPSP Verified Digital Certificates Batch (${selectedCerts.length} Members)*\n\n${rosterText}\n\nSociety for Peace Studies and Practice (SPSP)`;
    navigator.clipboard.writeText(header);
    toast({ title: `WhatsApp broadcast distribution list for ${selectedCerts.length} members copied to clipboard!` });

    const waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(header)}`;
    window.open(waUrl, "_blank");
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Certificates Registry</h1>
            <p className="text-muted-foreground mt-1">Manage, search, edit membership numbers, and bulk process official credentials.</p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <Button
              variant="outline"
              onClick={() => handleOpenRegenModal(selectedIds.size > 0 ? "selected" : "category")}
              className="border-indigo-200 text-indigo-700 hover:bg-indigo-50 hover:text-indigo-800 font-medium"
            >
              <RefreshCw className="mr-2 h-4 w-4 text-indigo-600" />
              Bulk Regenerate
            </Button>
            <Button variant="outline" onClick={handleExportSelected} className="border-slate-300">
              <FileSpreadsheet className="mr-2 h-4 w-4 text-emerald-600" />
              Export Excel
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                fetchDuplicateAudit();
                setIsDuplicateModalOpen(true);
              }}
              className={
                duplicateAudit && duplicateAudit.totalDuplicateGroups > 0
                  ? "border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 font-semibold text-xs shadow-xs"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-xs"
              }
            >
              <AlertTriangle className={`mr-1.5 h-4 w-4 ${duplicateAudit && duplicateAudit.totalDuplicateGroups > 0 ? "text-amber-600" : "text-slate-400"}`} />
              Duplicate Audit {duplicateAudit ? `(${duplicateAudit.totalDuplicateGroups})` : ""}
            </Button>
            <Button asChild className="bg-primary hover:bg-primary/90">
              <Link href="/admin/certificates/new">
                <Plus className="mr-2 h-4 w-4" />
                Generate New
              </Link>
            </Button>
          </div>
        </div>

        {/* Flagged Duplicates Alert Banner */}
        {duplicateAudit && duplicateAudit.totalDuplicateGroups > 0 && (
          <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs animate-in fade-in duration-200">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-2 bg-amber-100 rounded-lg text-amber-700 shrink-0 mt-0.5 sm:mt-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h4 className="font-semibold text-amber-900 text-sm flex items-center gap-2 flex-wrap">
                  <span>{duplicateAudit.totalDuplicateGroups} Member{duplicateAudit.totalDuplicateGroups > 1 ? "s have" : " has"} Multiple Active Certificates ({duplicateAudit.totalAffectedCertificates} records)</span>
                  <Badge className="bg-amber-200 text-amber-900 border-amber-400 text-[10px] hover:bg-amber-200 font-bold">Action Required</Badge>
                </h4>
                <p className="text-xs text-amber-800/90 mt-1">
                  Duplicate membership numbers detected for the same person (e.g. <strong>{duplicateAudit.groups[0]?.certificates[0]?.fullName}</strong> has {duplicateAudit.groups[0]?.count} active certificates). Review to revoke older duplicates and transmit the verified replacement.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const targetName = duplicateAudit.groups[0]?.certificates[0]?.fullName || "";
                  setSearch(targetName);
                  setPage(1);
                  toast({ title: `Filtered registry for duplicate member: ${targetName}` });
                }}
                className="text-xs h-8 border-amber-300 text-amber-900 hover:bg-amber-100 bg-white"
              >
                Filter in Registry
              </Button>
              <Button
                size="sm"
                onClick={() => setIsDuplicateModalOpen(true)}
                className="text-xs h-8 bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              >
                Review & Resolve
              </Button>
            </div>
          </div>
        )}

        {/* Filters & Search */}
        <div className="bg-white rounded-xl shadow-sm border border-border p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
          <div className="relative w-full lg:w-80">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search member name, cert number..."
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9"
            />
          </div>

          <div className="flex items-center gap-2.5 flex-wrap w-full lg:w-auto">
            <Select value={category} onValueChange={handleCategoryChange}>
              <SelectTrigger className="w-full sm:w-[170px] text-xs h-9">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                <SelectItem value="Full Member">Full Member</SelectItem>
                <SelectItem value="Fellow">Fellow</SelectItem>
                <SelectItem value="Associate Member">Associate Member</SelectItem>
                <SelectItem value="Student Member">Student Member</SelectItem>
                <SelectItem value="Honorary Fellow">Honorary Fellow</SelectItem>
                <SelectItem value="Institutional Member">Institutional Member</SelectItem>
              </SelectContent>
            </Select>

            <Select value={cohort} onValueChange={handleCohortChange}>
              <SelectTrigger className="w-full sm:w-[190px] text-xs h-9">
                <SelectValue placeholder="All Cohorts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Cohorts</SelectItem>
                {cohorts.map((c) => (
                  <SelectItem key={c.name} value={c.name}>
                    {c.name} ({c.total})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={status} onValueChange={handleStatusChange}>
              <SelectTrigger className="w-full sm:w-[140px] text-xs h-9">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="revoked">Revoked</SelectItem>
                <SelectItem value="expired">Expired</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sortBy} onValueChange={handleSortChange}>
              <SelectTrigger className="w-full sm:w-[210px] text-xs h-9 font-medium">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Recently Generated / Updated</SelectItem>
                <SelectItem value="issue_date">Issue Date</SelectItem>
                <SelectItem value="full_name">Member Name (A-Z)</SelectItem>
                <SelectItem value="membership_number">Membership Number</SelectItem>
              </SelectContent>
            </Select>

            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                refetch();
                toast({ title: "Certificate registry refreshed" });
              }}
              title="Refresh certificate registry"
              className="h-9 w-9 shrink-0 text-slate-600 hover:text-foreground"
            >
              <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin text-primary" : ""}`} />
            </Button>
          </div>
        </div>

        {/* Bulk Actions Floating Bar */}
        {selectedIds.size > 0 && (
          <div className="bg-slate-900 text-white rounded-xl px-5 py-3.5 flex items-center justify-between shadow-lg animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="flex items-center gap-3 text-sm font-semibold">
              <CheckSquare className="h-5 w-5 text-amber-400" />
              <span>{selectedIds.size} certificate{selectedIds.size > 1 ? "s" : ""} selected</span>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <Button
                size="sm"
                onClick={() => handleOpenRegenModal("selected")}
                className="text-xs h-8 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold shadow-sm"
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Bulk Regenerate ({selectedIds.size})
              </Button>
              <Button size="sm" onClick={handleBulkSendEmails} className="text-xs h-8 bg-blue-600 hover:bg-blue-700 text-white font-semibold">
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Send Emails ({selectedIds.size})
              </Button>
              <Button size="sm" onClick={handleBulkWhatsApp} className="text-xs h-8 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                <MessageCircle className="mr-1.5 h-3.5 w-3.5" />
                Send WhatsApp Links ({selectedIds.size})
              </Button>
              <Button size="sm" variant="secondary" onClick={handleExportSelected} className="text-xs h-8">
                <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                Export Selected
              </Button>
              <Button size="sm" variant="destructive" onClick={handleBulkRevoke} disabled={bulkRevoke.isPending} className="text-xs h-8 bg-amber-600 hover:bg-amber-700">
                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                Bulk Revoke
              </Button>
              <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDelete.isPending} className="text-xs h-8">
                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                Bulk Delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())} className="text-xs h-8 text-slate-300 hover:text-white hover:bg-slate-800">
                Deselect
              </Button>
            </div>
          </div>
        )}

        {/* Certificates Table (Dual View: Desktop Table + Mobile Cards) */}
        <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/70 hover:bg-slate-50/70">
                  <TableHead className="w-12 text-center">
                    <Checkbox
                      checked={allSelectedOnPage}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all on page"
                    />
                  </TableHead>
                  <TableHead className="font-semibold">Recipient / Member</TableHead>
                  <TableHead className="font-semibold">Membership Number</TableHead>
                  <TableHead className="font-semibold">Category</TableHead>
                  <TableHead className="font-semibold">Issue Date</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="text-right font-semibold">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-4" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-28" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-20" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-16" /></TableCell>
                      <TableCell><Skeleton className="h-8 w-20 ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : data?.certificates?.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-32 text-center text-muted-foreground">
                      No certificates found matching your criteria.
                    </TableCell>
                  </TableRow>
                ) : (
                  data?.certificates?.map((cert) => {
                    const isSelected = selectedIds.has(cert.id);
                    return (
                      <TableRow key={cert.id} className={isSelected ? "bg-amber-50/50" : ""}>
                        <TableCell className="text-center">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(cert.id)}
                            aria-label={`Select ${cert.fullName}`}
                          />
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          <div className="flex items-center gap-3">
                            <PassportPhoto
                              src={(cert as any).photoUrl}
                              alt={cert.fullName}
                              className="h-9 w-9 rounded-full object-cover border border-slate-300 shadow-sm shrink-0"
                              fallbackInitials={cert.fullName.charAt(0)}
                            />
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Link href={`/admin/certificates/${cert.id}`} className="hover:underline hover:text-primary font-semibold text-slate-900">
                                  {cert.fullName}
                                </Link>
                                {(() => {
                                  const norm = cert.fullName ? cert.fullName.trim().toLowerCase().replace(/\s+/g, " ") : "";
                                  const dupCount = duplicateNameMap.get(norm) || 0;
                                  if (dupCount > 1) {
                                    return (
                                      <button
                                        type="button"
                                        onClick={() => setIsDuplicateModalOpen(true)}
                                        className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded px-1.5 py-0.5 cursor-pointer transition-colors shadow-xs"
                                        title="Click to review and resolve duplicate certificates for this member"
                                      >
                                        <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                                        <span>Duplicate ({dupCount} active)</span>
                                      </button>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                              {cert.email ? (
                                <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                                  <span>{cert.email}</span>
                                  <span className="text-slate-300">•</span>
                                  {(cert as any).emailSent ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-medium bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5">
                                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600 shrink-0" /> Email: Dispatched
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-normal bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5">
                                      <Mail className="h-2.5 w-2.5 text-slate-400 shrink-0" /> Email: Not Dispatched
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div className="text-[11px] text-slate-400 italic">No email registered</div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-sm font-semibold text-red-600">
                          {cert.membershipNumber}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-xs font-medium">
                            {cert.membershipCategory}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          <div className="font-medium text-foreground">
                            {cert.issueDate ? format(new Date(cert.issueDate), "MMM d, yyyy") : "-"}
                          </div>
                          {(cert as any).cohort && (
                            <Badge variant="outline" className="text-[10px] text-amber-800 bg-amber-50/70 border-amber-200 mt-1 max-w-[180px] truncate block">
                              {(cert as any).cohort}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge 
                            variant={cert.status === 'active' ? 'default' : cert.status === 'revoked' ? 'destructive' : 'secondary'}
                            className={`text-xs w-fit ${cert.status === 'active' ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200" : ""}`}
                          >
                            {cert.status.toUpperCase()}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button variant="ghost" size="icon" asChild title="View Details">
                              <Link href={`/admin/certificates/${cert.id}`}>
                                <Eye className="h-4 w-4" />
                              </Link>
                            </Button>
                            <Button variant="ghost" size="icon" asChild title="Edit certificate">
                              <Link href={`/admin/certificates/${cert.id}/edit`}>
                                <Edit className="h-4 w-4 text-slate-600" />
                              </Link>
                            </Button>
                            <Button variant="ghost" size="icon" onClick={() => handleDownload(cert)} title="Download PDF">
                              <Download className="h-4 w-4 text-primary" />
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => handleSendEmailSingle(cert)}>
                                  <Send className="mr-2 h-4 w-4 text-blue-600" />
                                  Send Email to Member
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleSendWhatsAppSingle(cert)}>
                                  <MessageCircle className="mr-2 h-4 w-4 text-emerald-600" />
                                  Send WhatsApp Link
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleRegenerateSingle(cert)}>
                                  <RefreshCw className="mr-2 h-4 w-4" />
                                  Regenerate PDF
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild>
                                  <Link href={`/admin/certificates/${cert.id}/edit`}>
                                    <Edit className="mr-2 h-4 w-4" />
                                    Edit Number/Category
                                  </Link>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                {cert.status === "active" && (
                                  <DropdownMenuItem onClick={() => handleRevokeSingle(cert)} className="text-amber-700">
                                    <ShieldAlert className="mr-2 h-4 w-4" />
                                    Revoke Certificate
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem onClick={() => handleDeleteSingle(cert)} className="text-destructive">
                                  <Trash2 className="mr-2 h-4 w-4" />
                                  Delete Permanently
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card View (Visible only on mobile screens < 768px) */}
          <div className="md:hidden divide-y divide-slate-100">
            {isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="p-4 space-y-3 bg-white">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="space-y-1.5 flex-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-3 w-24" />
                    </div>
                  </div>
                  <Skeleton className="h-8 w-full rounded" />
                </div>
              ))
            ) : data?.certificates?.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground text-sm">
                No certificates found matching your criteria.
              </div>
            ) : (
              data?.certificates?.map((cert) => {
                const isSelected = selectedIds.has(cert.id);
                const norm = cert.fullName ? cert.fullName.trim().toLowerCase().replace(/\s+/g, " ") : "";
                const dupCount = duplicateNameMap.get(norm) || 0;

                return (
                  <div
                    key={cert.id}
                    className={`p-4 space-y-3.5 transition-colors ${isSelected ? "bg-amber-50/60" : "bg-white"}`}
                  >
                    {/* Header Row: Checkbox, Photo, Name, and Status */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="pt-1">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => toggleSelect(cert.id)}
                            aria-label={`Select ${cert.fullName}`}
                          />
                        </div>
                        <PassportPhoto
                          src={(cert as any).photoUrl}
                          alt={cert.fullName}
                          className="h-10 w-10 rounded-full object-cover border border-slate-300 shadow-sm shrink-0 mt-0.5"
                          fallbackInitials={cert.fullName.charAt(0)}
                        />
                        <div className="min-w-0">
                          <Link
                            href={`/admin/certificates/${cert.id}`}
                            className="font-bold text-slate-900 text-sm hover:underline hover:text-primary block truncate"
                          >
                            {cert.fullName}
                          </Link>
                          <div className="font-mono text-xs font-semibold text-red-600 mt-0.5">
                            {cert.membershipNumber}
                          </div>
                        </div>
                      </div>

                      <Badge
                        variant={cert.status === "active" ? "default" : cert.status === "revoked" ? "destructive" : "secondary"}
                        className={`text-[10px] shrink-0 font-semibold px-2 py-0.5 ${
                          cert.status === "active" ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border border-emerald-200" : ""
                        }`}
                      >
                        {cert.status.toUpperCase()}
                      </Badge>
                    </div>

                    {/* Metadata Badges & Info */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                      <Badge variant="outline" className="text-[11px] font-medium bg-slate-50">
                        {cert.membershipCategory}
                      </Badge>
                      {cert.issueDate && (
                        <span className="text-slate-500 text-[11px]">
                          Issued: {format(new Date(cert.issueDate), "MMM d, yyyy")}
                        </span>
                      )}
                      {(cert as any).cohort && (
                        <Badge variant="outline" className="text-[10px] text-amber-800 bg-amber-50/70 border-amber-200 truncate max-w-[200px]">
                          {(cert as any).cohort}
                        </Badge>
                      )}
                      {dupCount > 1 && (
                        <button
                          type="button"
                          onClick={() => setIsDuplicateModalOpen(true)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5"
                        >
                          <AlertTriangle className="h-3 w-3 text-amber-600 shrink-0" />
                          <span>Duplicate ({dupCount})</span>
                        </button>
                      )}
                    </div>

                    {/* Email / Delivery Status */}
                    {cert.email ? (
                      <div className="text-xs text-muted-foreground flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                        <span className="truncate max-w-[190px]">{cert.email}</span>
                        {(cert as any).emailSent ? (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-medium bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 shrink-0">
                            <CheckCircle2 className="h-2.5 w-2.5 text-emerald-600" /> Dispatched
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-normal bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 shrink-0">
                            <Mail className="h-2.5 w-2.5 text-slate-400" /> Pending
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic pt-1 border-t border-slate-100">
                        No email registered
                      </div>
                    )}

                    {/* Touch Actions Bar */}
                    <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-slate-100">
                      <div className="flex items-center gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2.5 text-xs text-primary border-primary/20 hover:bg-primary/5"
                          onClick={() => handleDownload(cert)}
                        >
                          <Download className="h-3.5 w-3.5 mr-1" />
                          PDF
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-blue-600 hover:bg-blue-50"
                          onClick={() => handleSendEmailSingle(cert)}
                          title="Send Email"
                        >
                          <Send className="h-3.5 w-3.5 mr-1" />
                          Email
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-xs text-emerald-600 hover:bg-emerald-50"
                          onClick={() => handleSendWhatsAppSingle(cert)}
                          title="WhatsApp"
                        >
                          <MessageCircle className="h-3.5 w-3.5 mr-1" />
                          Chat
                        </Button>
                      </div>

                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-slate-600" asChild title="Edit certificate">
                          <Link href={`/admin/certificates/${cert.id}/edit`}>
                            <Edit className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-8 w-8">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link href={`/admin/certificates/${cert.id}`}>
                                <Eye className="mr-2 h-4 w-4" />
                                View Details
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleRegenerateSingle(cert)}>
                              <RefreshCw className="mr-2 h-4 w-4" />
                              Regenerate PDF
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {cert.status === "active" && (
                              <DropdownMenuItem onClick={() => handleRevokeSingle(cert)} className="text-amber-700">
                                <ShieldAlert className="mr-2 h-4 w-4" />
                                Revoke Certificate
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={() => handleDeleteSingle(cert)} className="text-destructive">
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete Permanently
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {data && data.total > 0 && (
            <TablePagination
              page={page}
              pageSize={25}
              total={data.total}
              onPageChange={handlePageChange}
            />
          )}
        </div>
      </div>

      {/* Bulk Regeneration Dialog */}
      <Dialog open={isRegenModalOpen} onOpenChange={(open) => { if (!isRegenerating) setIsRegenModalOpen(open); }}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl">
              <RefreshCw className={`h-5 w-5 text-indigo-600 ${isRegenerating ? "animate-spin" : ""}`} />
              Bulk Regenerate Certificates
            </DialogTitle>
            <DialogDescription>
              Re-render and upload official high-resolution vector PDFs with calibrated templates, typography, and QR verification codes.
            </DialogDescription>
          </DialogHeader>

          {!isRegenerating && !regenResult && (
            <div className="space-y-4 py-3">
              <div className="space-y-2">
                <Label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">Regeneration Target</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRegenScope("selected")}
                    disabled={selectedIds.size === 0}
                    className={`p-3 rounded-lg border text-left transition-all ${
                      regenScope === "selected"
                        ? "border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600/20 text-indigo-950 font-medium"
                        : selectedIds.size === 0
                        ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
                        : "border-slate-200 hover:border-slate-300 text-slate-700"
                    }`}
                  >
                    <div className="font-semibold text-sm">Selected Records</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {selectedIds.size > 0 ? `${selectedIds.size} certificate(s) checked` : "No items selected"}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setRegenScope("category")}
                    className={`p-3 rounded-lg border text-left transition-all ${
                      regenScope === "category"
                        ? "border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600/20 text-indigo-950 font-medium"
                        : "border-slate-200 hover:border-slate-300 text-slate-700"
                    }`}
                  >
                    <div className="font-semibold text-sm">By Category</div>
                    <div className="text-xs text-slate-500 mt-0.5">Regenerate category roster</div>
                  </button>
                </div>
              </div>

              {regenScope === "category" && (
                <div className="space-y-1.5 animate-in fade-in duration-200">
                  <Label className="text-xs font-semibold text-slate-700">Select Membership Category</Label>
                  <Select value={regenCategory} onValueChange={setRegenCategory}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Membership Categories</SelectItem>
                      <SelectItem value="Full Member">Full Member</SelectItem>
                      <SelectItem value="Fellow">Fellow</SelectItem>
                      <SelectItem value="Associate Member">Associate Member</SelectItem>
                      <SelectItem value="Student Member">Student Member</SelectItem>
                      <SelectItem value="Honorary Fellow">Honorary Fellow</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="rounded-lg bg-indigo-50/60 border border-indigo-100 p-3.5 text-xs text-indigo-900 space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-indigo-700">
                  <Sparkles className="h-3.5 w-3.5" />
                  Automated Cloud Synchronization
                </div>
                <p className="text-slate-600 leading-relaxed">
                  Fresh vector PDFs will be generated and synchronized directly with cloud storage. Any existing physical links, member downloads, and QR verification codes remain valid and will serve the updated layout immediately.
                </p>
              </div>
            </div>
          )}

          {isRegenerating && (
            <div className="space-y-4 py-6">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-slate-700">{regenProgress.statusText}</span>
                <span className="font-semibold text-indigo-600">
                  {regenProgress.total > 0
                    ? `${Math.round((regenProgress.current / regenProgress.total) * 100)}%`
                    : "0%"}
                </span>
              </div>
              <Progress
                value={regenProgress.total > 0 ? (regenProgress.current / regenProgress.total) * 100 : 0}
                className="h-2.5 bg-indigo-100"
              />
              <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                <div>Completed: <span className="font-semibold text-slate-900">{regenProgress.current}</span> / {regenProgress.total}</div>
                <div className="flex items-center gap-3">
                  <span className="text-emerald-600 font-medium">✓ {regenProgress.succeeded} ok</span>
                  {regenProgress.failed > 0 && (
                    <span className="text-rose-600 font-medium">✕ {regenProgress.failed} failed</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {regenResult && (
            <div className="space-y-4 py-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-center">
                <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto mb-2" />
                <div className="text-base font-bold text-emerald-950">Bulk Regeneration Completed</div>
                <p className="text-xs text-emerald-800 mt-1">
                  Successfully updated <span className="font-bold">{regenResult.succeeded}</span> certificate PDFs.
                </p>
              </div>

              {regenResult.failed > 0 && (
                <div className="rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800 space-y-1">
                  <div className="font-bold flex items-center gap-1 text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {regenResult.failed} Certificate(s) Failed
                  </div>
                  <div className="max-h-24 overflow-y-auto space-y-0.5">
                    {regenResult.failures.map((f, i) => (
                      <div key={i} className="truncate">• {f.fullName}: {f.error}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            {!isRegenerating && !regenResult && (
              <>
                <Button variant="outline" onClick={() => setIsRegenModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  onClick={handleExecuteBulkRegenerate}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white gap-1.5"
                >
                  <RefreshCw className="h-4 w-4" />
                  Start Regeneration
                </Button>
              </>
            )}
            {isRegenerating && (
              <Button disabled className="w-full bg-indigo-600 text-white">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Regenerating PDFs in background...
              </Button>
            )}
            {regenResult && (
              <Button
                onClick={() => {
                  setIsRegenModalOpen(false);
                  setRegenResult(null);
                  setSelectedIds(new Set());
                }}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white"
              >
                Done
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Duplicate Audit & Resolution Dialog */}
      <Dialog open={isDuplicateModalOpen} onOpenChange={setIsDuplicateModalOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2 text-amber-900">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              Flagged Certificates with Multiple Numbers ({duplicateAudit?.totalDuplicateGroups || 0})
            </DialogTitle>
            <DialogDescription>
              The following members possess more than one active certificate in the National Registry database. Use <strong>"Resolve: Keep Latest"</strong> to automatically revoke the older certificate(s) and transmit the latest certificate with the official supersedes apology message.
            </DialogDescription>
          </DialogHeader>

          <div className="py-3 space-y-4">
            {duplicateAudit && duplicateAudit.groups.length > 0 ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                  <span>Total Affected Records: <strong>{duplicateAudit.totalAffectedCertificates}</strong> across <strong>{duplicateAudit.totalDuplicateGroups}</strong> member name(s).</span>
                  <Button
                    size="sm"
                    onClick={handleResolveAllGroups}
                    disabled={isResolvingDuplicates}
                    className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs h-8"
                  >
                    {isResolvingDuplicates ? "Resolving..." : "Resolve All Duplicates"}
                  </Button>
                </div>

                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-white">
                  {duplicateAudit.groups.map((group, idx) => (
                    <div key={idx} className="p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="font-bold text-sm text-slate-900 capitalize">
                          {group.certificates[0]?.fullName || group.normalizedName}
                          <Badge variant="outline" className="ml-2 text-xs">
                            {group.count} certificates
                          </Badge>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => handleResolveGroup(group)}
                          className="h-8 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white"
                        >
                          Resolve: Keep Latest
                        </Button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                        {group.certificates.map((c: any) => {
                          const isRecommended = c.id === group.recommendedKeepId;
                          return (
                            <div
                              key={c.id}
                              className={`p-3 rounded-lg border text-xs space-y-1 ${
                                isRecommended
                                  ? "border-emerald-300 bg-emerald-50/50"
                                  : "border-slate-200 bg-slate-50"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-bold">{c.membershipNumber}</span>
                                {isRecommended && (
                                  <Badge className="bg-emerald-600 text-white text-[10px] py-0">Keep Latest</Badge>
                                )}
                              </div>
                              <div className="text-muted-foreground">{c.membershipCategory}</div>
                              <div className="text-[11px] text-slate-500">
                                Issued: {c.issueDate || "N/A"}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400">
                                Code: {c.verificationCode}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-muted-foreground text-sm">
                No active duplicate certificate groups detected. Registry is consistent.
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDuplicateModalOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
