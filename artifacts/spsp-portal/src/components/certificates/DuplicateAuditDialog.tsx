import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AlertTriangle } from "lucide-react";

export interface DuplicateAuditData {
  totalDuplicateGroups: number;
  totalAffectedCertificates: number;
  groups: any[];
}

interface DuplicateAuditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  duplicateAudit: DuplicateAuditData | null;
  isResolvingDuplicates: boolean;
  onResolveGroup: (group: any) => void;
  onResolveAllGroups: () => void;
}

export function DuplicateAuditDialog({
  open,
  onOpenChange,
  duplicateAudit,
  isResolvingDuplicates,
  onResolveGroup,
  onResolveAllGroups,
}: DuplicateAuditDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto p-6">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold flex items-center gap-2 text-amber-900">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Flagged Certificates with Multiple Numbers ({duplicateAudit?.totalDuplicateGroups || 0})
          </DialogTitle>
          <DialogDescription>
            The following members possess more than one active certificate in the National Registry database. Use{" "}
            <strong>&quot;Resolve: Keep Latest&quot;</strong> to automatically revoke the older certificate(s) and transmit the latest certificate with the official supersedes apology message.
          </DialogDescription>
        </DialogHeader>

        <div className="py-3 space-y-4">
          {duplicateAudit && duplicateAudit.groups.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
                <span>
                  Total Affected Records: <strong>{duplicateAudit.totalAffectedCertificates}</strong> across{" "}
                  <strong>{duplicateAudit.totalDuplicateGroups}</strong> member name(s).
                </span>
                <Button
                  size="sm"
                  onClick={onResolveAllGroups}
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
                        onClick={() => onResolveGroup(group)}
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
                            <div className="text-[11px] text-slate-500">Issued: {c.issueDate || "N/A"}</div>
                            <div className="text-[11px] font-mono text-slate-400">Code: {c.verificationCode}</div>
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
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
