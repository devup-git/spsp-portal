import { useState } from "react";
import { useLocation } from "wouter";
import { supabase } from "@/lib/supabaseClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Lock, Mail, AlertCircle } from "lucide-react";

export default function SignIn() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [email, setEmail] = useState("admin@spsp.org.ng");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setErrorMsg(error.message);
        toast({
          variant: "destructive",
          title: "Sign In Failed",
          description: error.message,
        });
      } else {
        toast({
          title: "Welcome Back",
          description: "Successfully signed in to SPSP Admin Portal.",
        });
        setLocation("/admin/dashboard");
      }
    } catch (err: any) {
      console.warn("Sign in attempt error:", err);
      setErrorMsg("Could not connect to authentication service. Please check your credentials and network connection.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background px-4 relative overflow-hidden">
      {/* Subtle Watermark */}
      <div 
        className="absolute inset-0 pointer-events-none opacity-[0.03] bg-no-repeat bg-center bg-contain max-w-xl mx-auto my-24"
        style={{ backgroundImage: `url(${basePath}/logo.jpeg)` }}
      />
      <div className="bg-white rounded-2xl w-[440px] max-w-full overflow-hidden border border-border shadow-md p-8 relative z-10">
        <div className="flex flex-col items-center mb-6">
          <img
            src={`${basePath}/logo.jpeg`}
            alt="SPSP Logo"
            className="h-16 w-auto mb-4 bg-white rounded p-1 object-contain border border-border"
          />
          <h2
            className="text-2xl font-bold text-foreground text-center"
            style={{ fontFamily: "'Cinzel', serif" }}
          >
            SPSP Admin Portal
          </h2>
          <p className="text-muted-foreground text-sm mt-1 text-center">
            Sign in to manage and verify membership credentials
          </p>
        </div>

        {errorMsg && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-lg text-sm mb-6 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">Email Address</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                placeholder="admin@spsp.org.ng"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pl-10 h-11"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="pl-10 h-11"
              />
            </div>
          </div>

          <Button
            type="submit"
            className="w-full h-11 bg-primary hover:bg-primary/95 text-white font-semibold rounded-md shadow-sm transition-colors mt-6"
            disabled={isLoading}
            style={{ fontFamily: "'Cinzel', serif", letterSpacing: "0.05em" }}
          >
            {isLoading ? "Signing In..." : "Sign In with Password"}
          </Button>
        </form>
      </div>
    </div>
  );
}
