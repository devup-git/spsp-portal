import React from "react";
import { Award, ShieldCheck, Sparkles } from "lucide-react";

export function SlidingTopBanner() {
  const marqueeText = "Society for Peace Studies and Practice Official National Member Verification Portal";
  
  return (
    <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 text-slate-950 py-1.5 px-0 overflow-hidden relative border-b border-amber-600/40 shadow-inner select-none z-50">
      <div className="flex whitespace-nowrap overflow-hidden">
        <div className="animate-marquee-infinite flex items-center gap-8 text-xs font-bold tracking-wide uppercase">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-slate-950 fill-amber-300" />
                <span>{marqueeText}</span>
              </span>
              <span className="text-slate-950/70">•</span>
              <span className="text-slate-950/80 font-serif italic normal-case font-bold">"Peace to Humanity"</span>
              <span className="text-slate-950/70">•</span>
              <span className="inline-flex items-center gap-1 text-[11px] bg-slate-950 text-amber-400 px-2 py-0.5 rounded-full font-mono font-semibold">
                <Sparkles className="h-3 w-3" /> Accredited National Registry
              </span>
              <span className="text-slate-950/70">•</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
