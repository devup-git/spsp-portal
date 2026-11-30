import { Link, useLocation } from "wouter";
import { useClerk, useUser } from "@/components/SupabaseAuthProvider";
import { LayoutDashboard, FileText, PlusCircle, LogOut, Globe, Upload, UserCheck, UserPlus, Package, GraduationCap, ClipboardList } from "lucide-react";
import { cn } from "@/lib/utils";

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

export const NAV_ITEMS = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/certificates", label: "Certificates", icon: FileText },
  { href: "/admin/certificates/new", label: "Generate New", icon: PlusCircle },
  { href: "/admin/certificates/bulk", label: "Bulk Generate", icon: Upload },
  { href: "/admin/applications", label: "Applications", icon: UserPlus },
  { href: "/admin/inductees", label: "Inductee Approvals", icon: UserCheck },
  { href: "/admin/orders", label: "Hardcopy Orders", icon: Package },
  { href: "/admin/conference/participants", label: "Conference Roster", icon: GraduationCap },
  { href: "/admin/conference/new", label: "Conference Registration", icon: PlusCircle },
  { href: "/admin/requests", label: "Requests & Corrections", icon: ClipboardList },
];

export function NavLinks({ className, onItemClick }: { className?: string; onItemClick?: () => void }) {
  const [location] = useLocation();
  return (
    <nav className={cn("space-y-1", className)}>
      {NAV_ITEMS.map((item) => {
        const isActive = location === item.href || (item.href !== "/admin/dashboard" && location.startsWith(item.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onItemClick}
            className={cn(
              "flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors",
              isActive 
                ? "bg-primary-foreground/10 text-accent font-semibold" 
                : "text-primary-foreground/80 hover:bg-primary-foreground/5 hover:text-primary-foreground"
            )}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function Sidebar() {
  const { signOut } = useClerk();
  const { user } = useUser();

  return (
    <div className="hidden lg:flex flex-col w-64 bg-primary text-primary-foreground shrink-0 border-r border-sidebar-border h-screen sticky top-0">
      <div className="p-6 flex items-center gap-3">
        <img src={`${basePath}/logo.jpeg`} alt="SPSP Logo" className="h-8 w-8 bg-white rounded p-1 object-contain" />
        <div className="font-bold tracking-tight leading-none">
          <div className="text-lg">SPSP</div>
          <div className="text-[10px] text-primary-foreground/80 uppercase tracking-wider">Admin Portal</div>
        </div>
      </div>
      
      <div className="flex-1 px-4 py-4">
        <NavLinks />
      </div>

      <div className="p-4 border-t border-primary-foreground/10">
        <div className="flex items-center gap-3 px-3 py-2 mb-2">
          <div className="h-8 w-8 rounded-full bg-primary-foreground/10 flex items-center justify-center text-accent font-bold text-xs uppercase shrink-0">
            {user?.firstName?.charAt(0)}{user?.lastName?.charAt(0)}
          </div>
          <div className="flex-col overflow-hidden hidden sm:flex">
            <span className="text-sm font-medium truncate">{user?.fullName}</span>
            <span className="text-xs text-primary-foreground/60 truncate">{user?.primaryEmailAddress?.emailAddress}</span>
          </div>
        </div>
        <Link
          href="/"
          className="flex items-center gap-3 px-3 py-2 w-full rounded-md text-sm font-medium text-primary-foreground/80 hover:bg-primary-foreground/5 hover:text-primary-foreground transition-colors"
        >
          <Globe className="h-4 w-4" />
          View Public Site
        </Link>
        <button
          onClick={() => signOut({ redirectUrl: basePath || "/" })}
          className="flex items-center gap-3 px-3 py-2 w-full rounded-md text-sm font-medium text-primary-foreground/80 hover:bg-primary-foreground/5 hover:text-primary-foreground transition-colors"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
}
