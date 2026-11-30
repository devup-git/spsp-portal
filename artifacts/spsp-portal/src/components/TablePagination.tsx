import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

interface TablePaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (newPage: number) => void;
  onPageSizeChange?: (newPageSize: number) => void;
  pageSizeOptions?: number[];
  variant?: "light" | "dark";
  className?: string;
}

export function TablePagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100, 250],
  variant = "light",
  className = "",
}: TablePaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, total);
  const isDark = variant === "dark";

  // Generate visible page numbers
  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (page > 3) pages.push("...");

      const start = Math.max(2, page - 1);
      const end = Math.min(totalPages - 1, page + 1);

      for (let i = start; i <= end; i++) {
        pages.push(i);
      }

      if (page < totalPages - 2) pages.push("...");
      pages.push(totalPages);
    }
    return pages;
  };

  return (
    <div
      className={`flex flex-col sm:flex-row items-center justify-between gap-4 py-3 px-4 border-t rounded-b-xl text-xs ${
        isDark
          ? "bg-slate-900/60 border-white/5 text-slate-400"
          : "bg-slate-50/80 border-border text-muted-foreground"
      } ${className}`}
    >
      {/* Range Info */}
      <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-start">
        <span>
          Showing{" "}
          <strong className={isDark ? "text-white font-semibold" : "text-foreground font-semibold"}>
            {startItem}
          </strong>{" "}
          to{" "}
          <strong className={isDark ? "text-white font-semibold" : "text-foreground font-semibold"}>
            {endItem}
          </strong>{" "}
          of{" "}
          <strong className={isDark ? "text-amber-400 font-semibold" : "text-primary font-bold"}>
            {total.toLocaleString()}
          </strong>{" "}
          records
        </span>

        {/* Page Size Selector */}
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 ml-2">
            <span className={`hidden md:inline ${isDark ? "text-slate-500" : "text-muted-foreground"}`}>
              Rows:
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={(val) => onPageSizeChange(parseInt(val, 10))}
            >
              <SelectTrigger
                className={
                  isDark
                    ? "h-7 w-[68px] bg-black/40 border-white/10 text-white text-xs"
                    : "h-7 w-[68px] bg-white border-border text-foreground text-xs"
                }
              >
                <SelectValue placeholder={String(pageSize)} />
              </SelectTrigger>
              <SelectContent
                className={
                  isDark
                    ? "bg-slate-900 border-white/10 text-white text-xs"
                    : "text-xs"
                }
              >
                {pageSizeOptions.map((opt) => (
                  <SelectItem key={opt} value={String(opt)}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Pagination Controls */}
      <div className="flex items-center gap-1 w-full sm:w-auto justify-center sm:justify-end overflow-x-auto">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(1)}
          disabled={page <= 1}
          className={`h-8 w-8 p-0 disabled:opacity-30 ${
            isDark
              ? "border-white/10 text-slate-300 hover:text-white hover:bg-white/10"
              : "border-border text-foreground hover:bg-slate-100"
          }`}
          title="First Page"
        >
          <ChevronsLeft className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className={`h-8 w-8 p-0 disabled:opacity-30 ${
            isDark
              ? "border-white/10 text-slate-300 hover:text-white hover:bg-white/10"
              : "border-border text-foreground hover:bg-slate-100"
          }`}
          title="Previous Page"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>

        {/* Page numbers */}
        <div className="flex items-center gap-1 mx-1">
          {getPageNumbers().map((p, idx) =>
            typeof p === "number" ? (
              <Button
                key={idx}
                size="sm"
                variant={p === page ? "default" : "outline"}
                onClick={() => onPageChange(p)}
                className={`h-8 min-w-[32px] px-2 text-xs font-medium ${
                  p === page
                    ? isDark
                      ? "bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold"
                      : "bg-primary hover:bg-primary/90 text-primary-foreground font-bold"
                    : isDark
                    ? "border-white/10 text-slate-300 hover:text-white hover:bg-white/10"
                    : "border-border text-foreground hover:bg-slate-100"
                }`}
              >
                {p}
              </Button>
            ) : (
              <span key={idx} className={isDark ? "px-1 text-slate-600" : "px-1 text-muted-foreground"}>
                {p}
              </span>
            )
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className={`h-8 w-8 p-0 disabled:opacity-30 ${
            isDark
              ? "border-white/10 text-slate-300 hover:text-white hover:bg-white/10"
              : "border-border text-foreground hover:bg-slate-100"
          }`}
          title="Next Page"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(totalPages)}
          disabled={page >= totalPages}
          className={`h-8 w-8 p-0 disabled:opacity-30 ${
            isDark
              ? "border-white/10 text-slate-300 hover:text-white hover:bg-white/10"
              : "border-border text-foreground hover:bg-slate-100"
          }`}
          title="Last Page"
        >
          <ChevronsRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
