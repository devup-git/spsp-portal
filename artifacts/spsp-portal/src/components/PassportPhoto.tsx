import React, { useState, useEffect } from "react";
import { normalizeImageUrl, getAlternateImageUrl } from "@/lib/imageUtils";
import { User } from "lucide-react";

interface PassportPhotoProps {
  src?: string | null;
  alt: string;
  className?: string;
  containerClassName?: string;
  fallbackInitials?: string;
  useCrestFallback?: boolean;
  badgeIcon?: React.ReactNode;
}

export function PassportPhoto({
  src,
  alt,
  className = "h-10 w-10 rounded-full object-cover border border-slate-300 shadow-sm shrink-0 bg-slate-100",
  containerClassName = "",
  fallbackInitials,
  useCrestFallback = false,
  badgeIcon,
}: PassportPhotoProps) {
  const [currentSrc, setCurrentSrc] = useState<string>("");
  const [triedAlt, setTriedAlt] = useState<boolean>(false);
  const [failed, setFailed] = useState<boolean>(false);

  const basePath = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

  useEffect(() => {
    if (!src || !src.trim()) {
      setCurrentSrc("");
      setFailed(true);
      setTriedAlt(false);
      return;
    }

    const normalized = normalizeImageUrl(src);
    setCurrentSrc(normalized);
    setFailed(false);
    setTriedAlt(false);
  }, [src]);

  const handleError = () => {
    if (!triedAlt && currentSrc) {
      const altUrl = getAlternateImageUrl(src);
      if (altUrl && altUrl !== currentSrc) {
        setTriedAlt(true);
        setCurrentSrc(altUrl);
        return;
      }
    }
    setFailed(true);
  };

  const renderFallback = () => {
    if (useCrestFallback) {
      return (
        <div className={`flex items-center justify-center bg-white p-1 rounded-lg border border-amber-300 shadow-sm shrink-0 ${className}`}>
          <img
            src={`${basePath}/spsp_crest.png`}
            alt="Official SPSP Crest"
            className="h-full w-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
      );
    }

    if (fallbackInitials) {
      return (
        <div className={`bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs uppercase shrink-0 border border-slate-200 ${className}`}>
          {fallbackInitials.slice(0, 2)}
        </div>
      );
    }

    return (
      <div className={`bg-slate-100 text-slate-400 flex items-center justify-center shrink-0 border border-slate-200 ${className}`}>
        <User className="h-1/2 w-1/2" />
      </div>
    );
  };

  return (
    <div className={`relative inline-block shrink-0 ${containerClassName}`}>
      {!failed && currentSrc ? (
        <img
          src={currentSrc}
          alt={alt}
          onError={handleError}
          referrerPolicy="no-referrer"
          crossOrigin="anonymous"
          className={className}
        />
      ) : (
        renderFallback()
      )}
      {badgeIcon && <div className="absolute -bottom-1 -right-1 z-10">{badgeIcon}</div>}
    </div>
  );
}
