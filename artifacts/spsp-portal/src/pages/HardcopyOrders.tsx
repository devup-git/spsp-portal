import { useCallback, useEffect, useRef, useState } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  Package,
  Truck,
  CheckCircle,
  Search,
  RefreshCw,
  Clock,
  MapPin,
  Phone,
  Eye,
  Download,
  Archive,
  Trash2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { authFetch } from "@/lib/authFetch";

interface HardcopyOrder {
  id: string;
  certificateId?: string | null;
  verificationCode?: string | null;
  membershipNumber?: string | null;
  recipientName: string;
  category: string;
  deliveryAddress: string;
  city: string;
  state: string;
  phone: string;
  deliveryNotes?: string | null;
  receiptUrl?: string | null;
  fee: number;
  paymentStatus: "paid" | "pending_verification";
  dispatchStatus: "pending" | "processing" | "dispatched" | "delivered";
  courierName?: string | null;
  trackingNumber?: string | null;
  fulfilledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

interface OrderStatsCounts {
  pending: number;
  processing: number;
  dispatched: number;
  delivered: number;
}

interface ReceiptPreviewState {
  order: HardcopyOrder;
  url: string;
  contentType: string;
  filename: string;
}

function normalizeReceiptFetchPath(rawUrl: string): string | null {
  if (rawUrl.startsWith("/api/")) return rawUrl;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.pathname.startsWith("/api/")) {
      return `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Non-URL string
  }
  return null;
}

export default function HardcopyOrders() {
  const { toast } = useToast();
  const [orders, setOrders] = useState<HardcopyOrder[]>([]);
  const [counts, setCounts] = useState<OrderStatsCounts>({
    pending: 0,
    processing: 0,
    dispatched: 0,
    delivered: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [includeDelivered, setIncludeDelivered] = useState(false);
  const [search, setSearch] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Authenticated Receipt Preview Modal
  const [receiptLoadingId, setReceiptLoadingId] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<ReceiptPreviewState | null>(null);
  const activeReceiptUrlRef = useRef<string | null>(null);

  // Dispatch Courier Dialog (replaces window.prompt)
  const [dispatchTarget, setDispatchTarget] = useState<HardcopyOrder | null>(null);
  const [courierInput, setCourierInput] = useState("");
  const [trackingInput, setTrackingInput] = useState("");

  // Fulfill & Archive Confirmation (replaces window.confirm)
  const [fulfillTarget, setFulfillTarget] = useState<HardcopyOrder | null>(null);

  // Permanent Delete Confirmation (replaces window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<HardcopyOrder | null>(null);

  const revokeReceiptUrl = useCallback(() => {
    if (activeReceiptUrlRef.current) {
      URL.revokeObjectURL(activeReceiptUrlRef.current);
      activeReceiptUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeReceiptUrl();
    };
  }, [revokeReceiptUrl]);

  // URL state persistence
  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (includeDelivered) params.set("includeDelivered", "true");
    if (search) params.set("search", search);
    const query = params.toString();
    const newUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }, [statusFilter, includeDelivered, search]);

  // Scroll position persistence
  useEffect(() => {
    let scrollTimer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        try {
          sessionStorage.setItem("spsp_orders_scrollY", String(window.scrollY || 0));
        } catch {}
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (scrollTimer) clearTimeout(scrollTimer);
    };
  }, []);

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const showDelivered = includeDelivered || statusFilter === "delivered";
      const params = new URLSearchParams({
        status: statusFilter,
        search,
        includeDelivered: String(showDelivered),
      });
      const res = await authFetch(`/api/orders/hardcopy?${params.toString()}`);
      const data = await res.json();
      if (res.ok) {
        setOrders(data.orders || []);
        setCounts({
          pending: data.pendingCount ?? 0,
          processing: data.processingCount ?? 0,
          dispatched: data.dispatchedCount ?? 0,
          delivered: data.deliveredCount ?? 0,
        });
        setTimeout(() => {
          try {
            const savedY = sessionStorage.getItem("spsp_orders_scrollY");
            if (savedY) {
              const y = parseFloat(savedY);
              if (!isNaN(y) && y > 0) window.scrollTo({ top: y, behavior: "instant" });
            }
          } catch {}
        }, 80);
      } else {
        toast({ title: data.error || "Failed to load dispatch orders", variant: "destructive" });
      }
    } catch {
      toast({ title: "Failed to load dispatch orders", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, includeDelivered, search, toast]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const applyStatusUpdate = async (
    order: HardcopyOrder,
    newStatus: HardcopyOrder["dispatchStatus"],
    courierName?: string | null,
    trackingNumber?: string | null,
  ) => {
    setUpdatingId(order.id);
    try {
      const res = await authFetch(`/api/orders/hardcopy/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dispatchStatus: newStatus,
          courierName: courierName !== undefined ? courierName : order.courierName,
          trackingNumber: trackingNumber !== undefined ? trackingNumber : order.trackingNumber,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        if (newStatus === "delivered") {
          toast({
            title: "Order Marked Delivered & Archived",
            description: `Order for ${order.recipientName} has been stamped fulfilled and moved to the archive.`,
          });
        } else {
          toast({ title: `Order status updated to ${newStatus}` });
        }
        fetchOrders();
      } else {
        toast({ title: data.error || "Failed to update order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleSelectStatus = (order: HardcopyOrder, newStatus: string) => {
    if (newStatus === "dispatched" && !order.trackingNumber) {
      setCourierInput(order.courierName || "DHL / GIG Logistics / FedEx");
      setTrackingInput(order.trackingNumber || "");
      setDispatchTarget(order);
      return;
    }

    if (newStatus === "delivered") {
      setFulfillTarget(order);
      return;
    }

    applyStatusUpdate(order, newStatus as HardcopyOrder["dispatchStatus"]);
  };

  const handleConfirmDispatch = async () => {
    if (!dispatchTarget) return;
    const target = dispatchTarget;
    setDispatchTarget(null);
    await applyStatusUpdate(
      target,
      "dispatched",
      courierInput.trim() || null,
      trackingInput.trim() || null,
    );
  };

  const handleConfirmFulfill = async () => {
    if (!fulfillTarget) return;
    const target = fulfillTarget;
    setFulfillTarget(null);
    await applyStatusUpdate(target, "delivered");
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setUpdatingId(target.id);
    try {
      const res = await authFetch(`/api/orders/hardcopy/${target.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        toast({
          title: "Order Deleted",
          description: `Order for ${target.recipientName} was removed from records.`,
        });
        fetchOrders();
      } else {
        toast({ title: data.error || "Failed to delete order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleUpdatePaymentStatus = async (order: HardcopyOrder, newPaymentStatus: string) => {
    try {
      const res = await authFetch(`/api/orders/hardcopy/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus: newPaymentStatus }),
      });
      if (res.ok) {
        toast({
          title: `Payment status updated to ${newPaymentStatus === "paid" ? "Paid (Verified)" : "Pending Verification"}`,
        });
        fetchOrders();
      } else {
        toast({ title: "Failed to update payment status", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    }
  };

  const handleOpenReceipt = async (order: HardcopyOrder) => {
    if (!order.receiptUrl) return;
    const apiPath = normalizeReceiptFetchPath(order.receiptUrl);
    if (!apiPath) {
      window.open(order.receiptUrl, "_blank", "noopener,noreferrer");
      return;
    }

    setReceiptLoadingId(order.id);
    try {
      const res = await authFetch(apiPath);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to load receipt file");
      }
      const blob = await res.blob();
      const contentType = res.headers.get("content-type") || blob.type || "image/jpeg";
      const ext = contentType.includes("pdf")
        ? "pdf"
        : contentType.includes("png")
        ? "png"
        : "jpg";
      const safeName = order.recipientName.replace(/[^a-zA-Z0-9_-]+/g, "_");
      const filename = `SPSP_Hardcopy_Receipt_${safeName}.${ext}`;

      revokeReceiptUrl();
      const url = URL.createObjectURL(blob);
      activeReceiptUrlRef.current = url;
      setReceiptPreview({ order, url, contentType, filename });
    } catch (err: any) {
      toast({
        title: "Could not open receipt",
        description: err.message || "Please verify your admin session and try again.",
        variant: "destructive",
      });
    } finally {
      setReceiptLoadingId(null);
    }
  };

  const handleCloseReceipt = () => {
    revokeReceiptUrl();
    setReceiptPreview(null);
  };

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-bold text-foreground">Hard Copy Dispatch Orders</h1>
            <p className="text-muted-foreground mt-1">
              Track framed certificate print requests and nationwide courier deliveries (₦50,000 official fee).
            </p>
          </div>
          <Button variant="outline" onClick={fetchOrders} disabled={isLoading}>
            <RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-amber-600 uppercase tracking-wider">Pending Orders</div>
              <div className="text-2xl font-bold text-foreground mt-1">{counts.pending}</div>
            </div>
            <Clock className="h-8 w-8 text-amber-500/20" />
          </div>
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-blue-600 uppercase tracking-wider">In Print / Processing</div>
              <div className="text-2xl font-bold text-foreground mt-1">{counts.processing}</div>
            </div>
            <Package className="h-8 w-8 text-blue-500/20" />
          </div>
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider">Dispatched / In Transit</div>
              <div className="text-2xl font-bold text-foreground mt-1">{counts.dispatched}</div>
            </div>
            <Truck className="h-8 w-8 text-indigo-500/20" />
          </div>
          <button
            type="button"
            onClick={() => setIncludeDelivered((prev) => !prev)}
            className={`text-left p-5 rounded-xl border shadow-sm flex items-center justify-between transition-colors ${
              includeDelivered || statusFilter === "delivered"
                ? "bg-emerald-50 border-emerald-300"
                : "bg-white border-border hover:bg-slate-50"
            }`}
          >
            <div>
              <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                Archived (Delivered)
              </div>
              <div className="text-2xl font-bold text-foreground mt-1">{counts.delivered}</div>
            </div>
            <Archive className="h-8 w-8 text-emerald-600/30" />
          </button>
        </div>

        {/* Search & Filter */}
        <div className="bg-white rounded-xl shadow-sm border border-border p-4 flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-80">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search recipient name, city, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && fetchOrders()}
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-[190px]">
                <SelectValue placeholder="All Active Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">
                  {includeDelivered ? "All Statuses (Incl. Archived)" : "All Active Orders"}
                </SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="processing">Processing / Print</SelectItem>
                <SelectItem value="dispatched">Dispatched</SelectItem>
                <SelectItem value="delivered">Delivered (Archived)</SelectItem>
              </SelectContent>
            </Select>

            <Button
              variant={includeDelivered ? "default" : "outline"}
              size="sm"
              onClick={() => setIncludeDelivered((prev) => !prev)}
            >
              <Archive className="mr-1.5 h-3.5 w-3.5" />
              {includeDelivered ? "Showing Archived" : `Show Archived (${counts.delivered})`}
            </Button>

            <Button variant="secondary" onClick={fetchOrders}>Filter</Button>
          </div>
        </div>

        {/* Orders Table */}
        <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/70">
                  <TableHead className="font-semibold">Recipient &amp; Category</TableHead>
                  <TableHead className="font-semibold">Delivery Destination</TableHead>
                  <TableHead className="font-semibold">Contact</TableHead>
                  <TableHead className="font-semibold">Payment Receipt</TableHead>
                  <TableHead className="font-semibold">Fee &amp; Payment</TableHead>
                  <TableHead className="font-semibold">Dispatch Status</TableHead>
                  <TableHead className="font-semibold">Courier / Tracking</TableHead>
                  <TableHead className="text-right font-semibold">Update Dispatch</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      Loading orders...
                    </TableCell>
                  </TableRow>
                ) : orders.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="h-32 text-center text-muted-foreground">
                      No hard copy orders match the current view.
                    </TableCell>
                  </TableRow>
                ) : (
                  orders.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="font-medium">
                        <div className="font-bold text-foreground">{order.recipientName}</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <Badge variant="outline" className="text-[10px]">{order.category}</Badge>
                          {order.membershipNumber && (
                            <span className="font-mono text-xs text-red-600 font-semibold">{order.membershipNumber}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                          {order.deliveryAddress}
                        </div>
                        <div className="text-muted-foreground pl-4">{order.city}, {order.state}</div>
                        {order.deliveryNotes && (
                          <div className="text-[11px] text-amber-700 italic pl-4 mt-0.5">Note: {order.deliveryNotes}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs font-mono">
                        <div className="flex items-center gap-1">
                          <Phone className="h-3 w-3 text-muted-foreground" />
                          {order.phone}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {order.receiptUrl ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleOpenReceipt(order)}
                            disabled={receiptLoadingId === order.id}
                            className="h-8 text-xs font-semibold bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100 hover:text-emerald-950"
                          >
                            {receiptLoadingId === order.id ? (
                              <RefreshCw className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                            )}
                            View Receipt
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">No receipt attached</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold text-emerald-700 text-sm">
                          ₦{order.fee.toLocaleString()}
                        </div>
                        <div className="mt-1">
                          <Select
                            value={order.paymentStatus || "pending_verification"}
                            onValueChange={(val) => handleUpdatePaymentStatus(order, val)}
                          >
                            <SelectTrigger className={`h-6 text-[11px] w-36 font-semibold ${order.paymentStatus === "paid" ? "border-emerald-500 text-emerald-800 bg-emerald-50" : "border-amber-400 text-amber-900 bg-amber-50"}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pending_verification">Pending Verification</SelectItem>
                              <SelectItem value="paid">Paid (Verified)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            order.dispatchStatus === "delivered"
                              ? "default"
                              : order.dispatchStatus === "dispatched"
                              ? "secondary"
                              : "outline"
                          }
                          className={
                            order.dispatchStatus === "delivered"
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 border-emerald-200"
                              : order.dispatchStatus === "dispatched"
                              ? "bg-blue-100 text-blue-800 hover:bg-blue-100 border-blue-200"
                              : order.dispatchStatus === "processing"
                              ? "bg-purple-100 text-purple-800 hover:bg-purple-100 border-purple-200"
                              : "bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200"
                          }
                        >
                          {order.dispatchStatus.toUpperCase()}
                        </Badge>
                        {order.fulfilledAt && (
                          <div className="text-[11px] text-muted-foreground mt-1">
                            Archived: {new Date(order.fulfilledAt).toLocaleDateString()}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {order.trackingNumber ? (
                          <div>
                            <div className="font-medium text-foreground">{order.courierName || "Courier"}</div>
                            <div className="font-mono text-muted-foreground">{order.trackingNumber}</div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground italic">Not assigned</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Select
                            value={order.dispatchStatus}
                            onValueChange={(val) => handleSelectStatus(order, val)}
                            disabled={updatingId === order.id}
                          >
                            <SelectTrigger className="h-8 text-xs w-36">
                              <SelectValue placeholder="Change status" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="pending">Pending</SelectItem>
                              <SelectItem value="processing">Processing</SelectItem>
                              <SelectItem value="dispatched">Dispatched</SelectItem>
                              <SelectItem value="delivered" className="text-emerald-700 font-semibold">
                                Delivered (Archive)
                              </SelectItem>
                            </SelectContent>
                          </Select>

                          {order.dispatchStatus === "dispatched" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 text-xs font-semibold border-emerald-500 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-900 shrink-0"
                              title="Mark as delivered and move to archive"
                              disabled={updatingId === order.id}
                              onClick={() => setFulfillTarget(order)}
                            >
                              <CheckCircle className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                              Fulfill
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                            title="Delete order permanently"
                            disabled={updatingId === order.id}
                            onClick={() => setDeleteTarget(order)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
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

      {/* Authenticated Receipt Preview Dialog */}
      <Dialog open={Boolean(receiptPreview)} onOpenChange={(open) => !open && handleCloseReceipt()}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Payment Receipt — {receiptPreview?.order.recipientName}</DialogTitle>
            <DialogDescription>
              {receiptPreview?.order.category} • ₦{receiptPreview?.order.fee.toLocaleString()}
              {receiptPreview?.order.membershipNumber ? ` • ${receiptPreview.order.membershipNumber}` : ""}
            </DialogDescription>
          </DialogHeader>

          {receiptPreview && (
            <div className="space-y-4">
              <div className="border border-border rounded-lg bg-slate-50 overflow-hidden flex items-center justify-center min-h-[340px] max-h-[65vh]">
                {receiptPreview.contentType.includes("pdf") ? (
                  <iframe
                    src={receiptPreview.url}
                    title={`Receipt for ${receiptPreview.order.recipientName}`}
                    className="w-full h-[60vh] border-0"
                  />
                ) : (
                  <img
                    src={receiptPreview.url}
                    alt={`Receipt for ${receiptPreview.order.recipientName}`}
                    className="max-w-full max-h-[60vh] object-contain"
                  />
                )}
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a href={receiptPreview.url} download={receiptPreview.filename}>
                    <Download className="mr-1.5 h-3.5 w-3.5" />
                    Download Receipt
                  </a>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dispatch Courier Details Dialog */}
      <Dialog open={Boolean(dispatchTarget)} onOpenChange={(open) => !open && setDispatchTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark Order Dispatched</DialogTitle>
            <DialogDescription>
              Record courier and tracking details for <strong>{dispatchTarget?.recipientName}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="dispatch-courier">Courier / Dispatch Service Name</Label>
              <Input
                id="dispatch-courier"
                value={courierInput}
                onChange={(e) => setCourierInput(e.target.value)}
                placeholder="DHL / GIG Logistics / FedEx"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dispatch-tracking">Courier Tracking / Waybill Number</Label>
              <Input
                id="dispatch-tracking"
                value={trackingInput}
                onChange={(e) => setTrackingInput(e.target.value)}
                placeholder="Enter waybill or tracking code"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDispatchTarget(null)}>
              Cancel
            </Button>
            <Button onClick={handleConfirmDispatch}>Save &amp; Mark Dispatched</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fulfill & Archive Confirmation AlertDialog */}
      <AlertDialog open={Boolean(fulfillTarget)} onOpenChange={(open) => !open && setFulfillTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mark Delivered &amp; Archive Order?</AlertDialogTitle>
            <AlertDialogDescription>
              Mark the hard copy order for <strong>{fulfillTarget?.recipientName}</strong> as delivered? The record will be stamped with a fulfillment timestamp and hidden from the default active dispatch queue.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmFulfill} className="bg-emerald-700 hover:bg-emerald-800 text-white">
              Mark Delivered &amp; Archive
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Permanent Delete Confirmation AlertDialog */}
      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Permanently Delete Order?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove the hard copy order for{" "}
              <strong>{deleteTarget?.recipientName}</strong> from dispatch history. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDelete} className="bg-red-600 hover:bg-red-700 text-white">
              Delete Permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
}
