import { ReactNode, useState } from "react";
import { useAuth, useUser, useClerk } from "@/components/SupabaseAuthProvider";
import { Redirect, Link } from "wouter";
import { Sidebar, NavLinks } from "./Sidebar";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Menu, LogOut, Globe } from "lucide-react";

export function AdminLayout({ children }: { children: ReactNode }) {
  const { isLoaded, userId, isAdmin, isAdminLoaded } = useAuth();
  const { user } = useUser();
  const { signOut } = useClerk();
  const [open, setOpen] = useState(false);

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  if (!isLoaded || (userId && !isAdminLoaded)) {
    return <div className="min-h-screen flex items-center justify-center"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;
  }

  if (!userId) return <Redirect to="/sign-in" />;

  if (!isAdmin) {
    return <Redirect to="/conference/register" />;
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto">
        <header className="h-16 border-b border-border bg-white flex items-center justify-between gap-3 px-4 sm:px-6 shrink-0 lg:hidden sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sheet open={open} onOpenChange={setOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Open navigation menu">
                  <Menu className="h-5 w-5 text-foreground" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 bg-primary text-primary-foreground p-0 flex flex-col h-full border-r border-sidebar-border">
                <div className="p-6 flex items-center gap-3 border-b border-primary-foreground/10 shrink-0">
                  <img src={`${basePath}/logo.jpeg`} alt="SPSP Logo" className="h-8 w-8 bg-white rounded p-1 object-contain" />
                  <div className="font-bold tracking-tight leading-none text-left">
                    <div className="text-lg">SPSP</div>
                    <div className="text-[10px] text-primary-foreground/80 uppercase tracking-wider">Admin Portal</div>
                  </div>
                </div>
                
                <div className="flex-1 px-4 py-4 overflow-y-auto">
                  <NavLinks onItemClick={() => setOpen(false)} />
                </div>

                <div className="p-4 border-t border-primary-foreground/10 shrink-0 bg-primary/95">
                  <div className="flex items-center gap-3 px-3 py-2 mb-2">
                    <div className="h-8 w-8 rounded-full bg-primary-foreground/10 flex items-center justify-center text-accent font-bold text-xs uppercase shrink-0">
                      {user?.firstName?.charAt(0)}{user?.lastName?.charAt(0)}
                    </div>
                    <div className="flex flex-col overflow-hidden text-left">
                      <span className="text-sm font-medium truncate">{user?.fullName}</span>
                      <span className="text-xs text-primary-foreground/60 truncate">{user?.primaryEmailAddress?.emailAddress}</span>
                    </div>
                  </div>
                  <Link
                    href="/"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 px-3 py-2.5 min-h-[44px] w-full rounded-md text-sm font-medium text-primary-foreground/80 hover:bg-primary-foreground/5 hover:text-primary-foreground transition-colors text-left"
                  >
                    <Globe className="h-4 w-4" />
                    View Public Site
                  </Link>
                  <button
                    onClick={() => {
                      setOpen(false);
                      signOut({ redirectUrl: basePath || "/" });
                    }}
                    className="flex items-center gap-3 px-3 py-2.5 min-h-[44px] w-full rounded-md text-sm font-medium text-primary-foreground/80 hover:bg-primary-foreground/5 hover:text-primary-foreground transition-colors text-left"
                  >
                    <LogOut className="h-4 w-4" />
                    Sign Out
                  </button>
                </div>
              </SheetContent>
            </Sheet>
            <div className="font-bold text-primary text-base sm:text-lg truncate">SPSP Admin</div>
          </div>
          <div className="text-xs sm:text-sm font-medium text-muted-foreground truncate max-w-[140px] sm:max-w-[220px]">{user?.fullName}</div>
        </header>
        <main className="flex-1 p-4 sm:p-6 md:p-8 max-w-7xl mx-auto w-full min-w-0 relative">
          {/* Subtle Watermark */}
          <div 
            className="absolute inset-0 pointer-events-none opacity-[0.02] bg-no-repeat bg-center bg-contain max-w-3xl mx-auto my-24"
            style={{ backgroundImage: `url(${basePath}/logo.jpeg)` }}
          />
          <div className="relative z-10">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
