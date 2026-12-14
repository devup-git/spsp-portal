import { useState } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/components/SupabaseAuthProvider";
import {
  Menu,
  ShieldCheck,
  UserPlus,
  Award,
  ClipboardList,
  LogIn,
  ArrowLeft,
  GraduationCap,
} from "lucide-react";

interface PublicHeaderProps {
  variant?: "dark" | "navy";
  mode?: "home" | "standalone";
  brandTitle?: string;
  subtitle?: string;
  isSignedIn?: boolean;
  backHref?: string;
  backLabel?: string;
  maxWidthClass?: string;
}

export function PublicHeader({
  variant = "dark",
  mode = "standalone",
  brandTitle = "Society for Peace Studies and Practice",
  subtitle = "Peace to Humanity",
  isSignedIn = false,
  backHref,
  backLabel,
  maxWidthClass = "max-w-7xl",
}: PublicHeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { isAdmin } = useAuth();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const isHomeMode = mode === "home";
  const showHomeNavigation = isHomeMode && !isAdmin;
  const showStandalonePublicHeader = !isHomeMode && !isAdmin;

  const isNavy = variant === "navy";
  const headerClasses = isNavy
    ? "bg-[#071e50] text-white border-b border-blue-900 shadow-sm sticky top-0 z-50"
    : "bg-slate-900/90 backdrop-blur-md border-b border-slate-800/80 text-white sticky top-0 z-50";

  const drawerBgClasses = isNavy
    ? "bg-[#071e50] text-white border-blue-900"
    : "bg-slate-950 text-slate-100 border-slate-800";

  const brandContent = (
    <>
      <div className="relative shrink-0">
        <img
          src={`${basePath}/logo.jpeg`}
          alt="SPSP Logo"
          className="h-10 w-10 sm:h-11 sm:w-11 object-contain bg-white rounded-lg p-1 shadow-md group-hover:scale-105 transition-transform"
        />
      </div>
      <div className="min-w-0">
        <div className="font-extrabold text-white text-sm sm:text-base lg:text-lg tracking-tight leading-tight font-serif truncate">
          {brandTitle}
        </div>
        <div className="text-amber-400 text-[11px] sm:text-xs font-medium italic mt-0.5 truncate font-serif">
          {subtitle}
        </div>
      </div>
    </>
  );

  return (
    <header className={headerClasses}>
      <div className={`container mx-auto px-4 sm:px-6 lg:px-8 ${maxWidthClass} min-h-[4.5rem] py-2.5 flex items-center justify-between gap-3`}>
        {isAdmin || isHomeMode ? (
          <Link href="/" className="flex items-center gap-3 group min-w-0 flex-1 md:flex-initial">
            {brandContent}
          </Link>
        ) : (
          <div className="flex items-center gap-3 group min-w-0 flex-1 md:flex-initial">
            {brandContent}
          </div>
        )}

        {/* Desktop Navigation — Restricted on public site; Admin Login always available so admins can sign in */}
        <nav className="hidden md:flex items-center gap-2 lg:gap-2.5 shrink-0">
          {isAdmin && backHref && backLabel && (
            <Button
              asChild
              variant="ghost"
              className="text-slate-200 hover:text-white hover:bg-white/10 text-xs"
            >
              <Link href={backHref}>
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
                {backLabel}
              </Link>
            </Button>
          )}
          {!showStandalonePublicHeader && (
            <>
              <Button
                asChild
                variant="outline"
                className="border-emerald-500/40 bg-transparent text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200 text-xs font-semibold"
              >
                <Link href="/join">Join SPSP</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="border-amber-500/30 bg-transparent text-amber-300 hover:bg-amber-500/10 hover:text-amber-200 text-xs"
              >
                <Link href="/support">Corrections &amp; Claims</Link>
              </Button>
            </>
          )}
          {isAdmin && (
            <>
              <Button
                asChild
                variant="outline"
                className="hidden lg:inline-flex border-white/20 bg-transparent text-slate-200 hover:bg-white/10 hover:text-white text-xs"
              >
                <Link href="/inductees/register">Inductee Registration</Link>
              </Button>
              <Button
                asChild
                variant="outline"
                className="hidden lg:inline-flex border-white/20 bg-transparent text-slate-200 hover:bg-white/10 hover:text-white text-xs"
              >
                <Link href="/conference/verify">Conference Verify</Link>
              </Button>
            </>
          )}
          <Button
            asChild
            className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-md"
          >
            <Link href="/admin/dashboard">
              <LogIn className="mr-1.5 h-3.5 w-3.5" />
              {isSignedIn || isAdmin ? "Admin Portal" : "Admin Login"}
            </Link>
          </Button>
        </nav>

        {/* Mobile Actions & Drawer */}
        {showStandalonePublicHeader ? (
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <Button
              asChild
              size="sm"
              className="h-10 px-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs rounded-lg shadow-sm"
            >
              <Link href="/admin/dashboard">
                <LogIn className="mr-1.5 h-3.5 w-3.5" />
                {isSignedIn || isAdmin ? "Admin" : "Admin Login"}
              </Link>
            </Button>
          </div>
        ) : (
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <Button
              asChild
              size="sm"
              className="h-10 px-3 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-lg"
            >
              <Link href="/join">Join SPSP</Link>
            </Button>
            <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-11 w-11 border-white/20 bg-white/5 text-white hover:bg-white/15 shrink-0"
                  aria-label="Open navigation menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className={`w-[85vw] max-w-[340px] flex flex-col p-0 ${drawerBgClasses}`}>
                <SheetHeader className="p-5 border-b border-white/10 text-left">
                  <div className="flex items-center gap-3">
                    <img
                      src={`${basePath}/logo.jpeg`}
                      alt="SPSP"
                      className="h-10 w-10 bg-white rounded-lg p-1 object-contain shrink-0"
                    />
                    <div className="min-w-0">
                      <SheetTitle className="text-white text-base font-serif truncate">
                        SPSP Registry Portal
                      </SheetTitle>
                      <p className="text-xs text-amber-400 truncate">{subtitle}</p>
                    </div>
                  </div>
                </SheetHeader>

                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {isAdmin && backHref && backLabel && (
                    <Button
                      asChild
                      variant="ghost"
                      className="w-full min-h-[44px] justify-start text-slate-200 hover:text-white hover:bg-white/10 text-sm"
                      onClick={() => setDrawerOpen(false)}
                    >
                      <Link href={backHref}>
                        <ArrowLeft className="mr-3 h-4 w-4 text-amber-400" />
                        {backLabel}
                      </Link>
                    </Button>
                  )}

                  <Button
                    asChild
                    variant="ghost"
                    className="w-full min-h-[44px] justify-start text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/15 text-sm font-semibold"
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Link href="/join">
                      <UserPlus className="mr-3 h-4 w-4 text-emerald-400" />
                      Join SPSP (Prospective Members)
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="ghost"
                    className="w-full min-h-[44px] justify-start text-amber-300 hover:text-amber-200 hover:bg-amber-500/15 text-sm font-medium"
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Link href="/support">
                      <ClipboardList className="mr-3 h-4 w-4 text-amber-400" />
                      Corrections &amp; Support Desk
                    </Link>
                  </Button>

                  {(isAdmin || !showHomeNavigation) && isAdmin && (
                    <>
                      <Button
                        asChild
                        variant="ghost"
                        className="w-full min-h-[44px] justify-start text-slate-100 hover:text-white hover:bg-white/10 text-sm font-medium"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <Link href="/verify">
                          <ShieldCheck className="mr-3 h-4 w-4 text-amber-400" />
                          Verify Membership Certificate
                        </Link>
                      </Button>

                      <Button
                        asChild
                        variant="ghost"
                        className="w-full min-h-[44px] justify-start text-slate-100 hover:text-white hover:bg-white/10 text-sm font-medium"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <Link href="/inductees/register">
                          <Award className="mr-3 h-4 w-4 text-sky-400" />
                          Inductee Registration Form
                        </Link>
                      </Button>

                      <Button
                        asChild
                        variant="ghost"
                        className="w-full min-h-[44px] justify-start text-slate-100 hover:text-white hover:bg-white/10 text-sm font-medium"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <Link href="/conference/verify">
                          <GraduationCap className="mr-3 h-4 w-4 text-teal-400" />
                          Conference Verification
                        </Link>
                      </Button>
                    </>
                  )}
                </div>

                <div className="p-4 border-t border-white/10">
                  <Button
                    asChild
                    className="w-full min-h-[44px] bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-sm"
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Link href="/admin/dashboard">
                      <LogIn className="mr-2 h-4 w-4" />
                      {isSignedIn || isAdmin ? "Open Admin Portal" : "Secretariat Admin Login"}
                    </Link>
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        )}
      </div>
    </header>
  );
}
