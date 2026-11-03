import { useState, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { 
  Package, 
  Truck, 
  CheckCircle, 
  Search, 
  RefreshCw, 
  Clock, 
  MapPin, 
  Phone, 
  ExternalLink,
  Edit2,
  FileText,
  Trash2
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Link } from "wouter";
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
  createdAt: string;
  updatedAt: string;
}

export default function HardcopyOrders() {
  const { toast } = useToast();
  const [orders, setOrders] = useState<HardcopyOrder[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // URL state persistence
  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (search) params.set("search", search);
    const query = params.toString();
    const newUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    window.history.replaceState(null, "", newUrl);
  }, [statusFilter, search]);

  // Scroll position persistence
  useEffect(() => {
    let scrollTimer: any;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        try {
          sessionStorage.setItem("spsp_orders_scrollY", String(window.scrollY || 0));
        } catch {}
      }, 150);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimer);
    };
  }, []);

  const fetchOrders = async () => {
    setIsLoading(true);
    try {
      const res = await authFetch(`/api/orders/hardcopy?status=${statusFilter}&search=${encodeURIComponent(search)}`);
      const data = await res.json();
      if (res.ok) {
        setOrders(data.orders || []);
        setTimeout(() => {
          try {
            const savedY = sessionStorage.getItem("spsp_orders_scrollY");
            if (savedY) {
              const y = parseFloat(savedY);
              if (!isNaN(y) && y > 0) window.scrollTo({ top: y, behavior: "instant" });
            }
          } catch {}
        }, 80);
      }
    } catch {
      toast({ title: "Failed to load dispatch orders", variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [statusFilter]);

  const handleUpdateStatus = async (order: HardcopyOrder, newStatus: string) => {
    let courierName = order.courierName;
    let trackingNumber = order.trackingNumber;

    if (newStatus === "dispatched" && !trackingNumber) {
      courierName = prompt("Enter Courier / Dispatch Service Name:", courierName || "DHL / GIG Logistics / Fedex") || "";
      trackingNumber = prompt("Enter Courier Tracking / Waybill Number:", "") || "";
    }

    if (newStatus === "delivered") {
      const confirmed = window.confirm(
        `Mark hard copy order for "${order.recipientName}" as Fulfilled & Delivered?\n\nHard copy orders are automatically deleted from the dispatch queue once fulfilled.`
      );
      if (!confirmed) return;
    }

    setUpdatingId(order.id);
    try {
      const res = await authFetch(`/api/orders/hardcopy/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dispatchStatus: newStatus,
          courierName: courierName || null,
          trackingNumber: trackingNumber || null,
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.deleted || newStatus === "delivered") {
          toast({ 
            title: "Order Fulfilled & Deleted", 
            description: `Order for ${order.recipientName} has been delivered and removed from active records.` 
          });
          setOrders(prev => prev.filter(o => o.id !== order.id));
        } else {
          toast({ title: `Order status updated to ${newStatus}` });
          fetchOrders();
        }
      } else {
        toast({ title: data.error || "Failed to update order", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDeleteOrder = async (order: HardcopyOrder) => {
    const confirmed = window.confirm(
      `Permanently delete the hard copy order for "${order.recipientName}"?`
    );
    if (!confirmed) return;

    setUpdatingId(order.id);
    try {
      const res = await authFetch(`/api/orders/hardcopy/${order.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (res.ok) {
        toast({ 
          title: "Order Deleted", 
          description: `Order for ${order.recipientName} was removed from records.` 
        });
        setOrders(prev => prev.filter(o => o.id !== order.id));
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
        body: JSON.stringify({ paymentStatus: newPaymentStatus })
      });
      if (res.ok) {
        toast({ title: `Payment status updated to ${newPaymentStatus === "paid" ? "Paid (Verified)" : "Pending Verification"}` });
        fetchOrders();
      } else {
        toast({ title: "Failed to update payment status", variant: "destructive" });
      }
    } catch {
      toast({ title: "Network error", variant: "destructive" });
    }
  };

  const pendingCount = orders.filter(o => o.dispatchStatus === "pending").length;
  const processingCount = orders.filter(o => o.dispatchStatus === "processing").length;
  const dispatchedCount = orders.filter(o => o.dispatchStatus === "dispatched").length;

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
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-amber-600 uppercase tracking-wider">Pending Orders</div>
              <div className="text-2xl font-bold text-foreground mt-1">{pendingCount}</div>
            </div>
            <Clock className="h-8 w-8 text-amber-500/20" />
          </div>
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-blue-600 uppercase tracking-wider">In Print / Processing</div>
              <div className="text-2xl font-bold text-foreground mt-1">{processingCount}</div>
            </div>
            <Package className="h-8 w-8 text-blue-500/20" />
          </div>
          <div className="bg-white p-5 rounded-xl border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-emerald-600 uppercase tracking-wider">Dispatched / In Transit</div>
              <div className="text-2xl font-bold text-foreground mt-1">{dispatchedCount}</div>
            </div>
            <Truck className="h-8 w-8 text-emerald-500/20" />
          </div>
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

          <div className="flex items-center gap-3 w-full md:w-auto">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full md:w-[170px]">
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="processing">Processing / Print</SelectItem>
                <SelectItem value="dispatched">Dispatched</SelectItem>
                <SelectItem value="delivered">Delivered</SelectItem>
              </SelectContent>
            </Select>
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
                      No hard copy orders recorded.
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
                          <a
                            href={order.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-300 hover:bg-emerald-100 hover:text-emerald-950 transition-colors shadow-sm"
                          >
                            <FileText className="h-3.5 w-3.5 text-emerald-600" />
                            View Receipt
                            <ExternalLink className="h-3 w-3 opacity-60" />
                          </a>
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
                            onValueChange={(val) => handleUpdateStatus(order, val)}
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
                                Delivered (Fulfill &amp; Delete)
                              </SelectItem>
                            </SelectContent>
                          </Select>

                          {order.dispatchStatus === "dispatched" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-8 px-2.5 text-xs font-semibold border-emerald-500 text-emerald-700 hover:bg-emerald-50 hover:text-emerald-900 shrink-0"
                              title="Mark as delivered/fulfilled and delete from queue"
                              disabled={updatingId === order.id}
                              onClick={() => handleUpdateStatus(order, "delivered")}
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
                            onClick={() => handleDeleteOrder(order)}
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
    </AdminLayout>
  );
}
