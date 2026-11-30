import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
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
import { RefreshCw, Sparkles, CheckCircle2, AlertTriangle, Loader2 } from "lucide-react";

interface RegenProgress {
  total: number;
  current: number;
  succeeded: number;
  failed: number;
  statusText: string;
}

interface RegenResult {
  succeeded: number;
  failed: number;
  failures: Array<{ id: string; fullName: string; error: string }>;
}

interface BulkRegenerateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCount: number;
  regenScope: "selected" | "category";
  onRegenScopeChange: (scope: "selected" | "category") => void;
  regenCategory: string;
  onRegenCategoryChange: (cat: string) => void;
  isRegenerating: boolean;
  regenProgress: RegenProgress;
  regenResult: RegenResult | null;
  onExecute: () => void;
  onDone: () => void;
}

export function BulkRegenerateDialog({
  open,
  onOpenChange,
  selectedCount,
  regenScope,
  onRegenScopeChange,
  regenCategory,
  onRegenCategoryChange,
  isRegenerating,
  regenProgress,
  regenResult,
  onExecute,
  onDone,
}: BulkRegenerateDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!isRegenerating) onOpenChange(nextOpen);
      }}
    >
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
              <Label className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                Regeneration Target
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onRegenScopeChange("selected")}
                  disabled={selectedCount === 0}
                  className={`p-3 rounded-lg border text-left transition-all ${
                    regenScope === "selected"
                      ? "border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-600/20 text-indigo-950 font-medium"
                      : selectedCount === 0
                      ? "border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed"
                      : "border-slate-200 hover:border-slate-300 text-slate-700"
                  }`}
                >
                  <div className="font-semibold text-sm">Selected Records</div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {selectedCount > 0 ? `${selectedCount} certificate(s) checked` : "No items selected"}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onRegenScopeChange("category")}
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
                <Select value={regenCategory} onValueChange={onRegenCategoryChange}>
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
              <div>
                Completed: <span className="font-semibold text-slate-900">{regenProgress.current}</span> /{" "}
                {regenProgress.total}
              </div>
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
                    <div key={i} className="truncate">
                      • {f.fullName}: {f.error}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          {!isRegenerating && !regenResult && (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                onClick={onExecute}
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
              onClick={onDone}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white"
            >
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
