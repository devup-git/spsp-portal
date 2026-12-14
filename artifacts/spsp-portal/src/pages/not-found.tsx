import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";
import { useAuth } from "@/components/SupabaseAuthProvider";

export default function NotFound() {
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const { isAdmin } = useAuth();

  return (
    <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-background px-4 relative overflow-hidden">
      {/* Subtle Watermark */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.03] bg-no-repeat bg-center bg-contain max-w-xl mx-auto my-24"
        style={{ backgroundImage: `url(${basePath}/logo.jpeg)` }}
      />
      
      <div className="bg-white rounded-2xl w-[440px] max-w-full overflow-hidden border border-border shadow-md p-8 relative z-10 text-center space-y-6">
        <div className="flex flex-col items-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-red-50 text-red-500 mb-4">
            <AlertCircle className="h-8 w-8" />
          </div>
          <h1 
            className="text-2xl font-bold text-foreground"
            style={{ fontFamily: "'Cinzel', serif" }}
          >
            Page Not Found
          </h1>
          <p className="text-muted-foreground text-sm mt-2">
            The page you are looking for does not exist or has been moved.
          </p>
        </div>

        {isAdmin ? (
          <Button asChild className="w-full h-11 bg-primary hover:bg-primary/95 text-white font-semibold rounded-md shadow-sm">
            <Link href="/">Go to Home</Link>
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">
            Please verify the standalone link provided by the SPSP National Secretariat.
          </p>
        )}
      </div>
    </div>
  );
}
