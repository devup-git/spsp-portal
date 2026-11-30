import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { supabase } from "../lib/supabaseClient";
import { User, Session } from "@supabase/supabase-js";

interface SupabaseAuthContextType {
  user: User | null;
  session: Session | null;
  isLoaded: boolean;
  userId: string | null;
  isAdmin: boolean;
  isAdminLoaded: boolean;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextType | undefined>(undefined);

export function SupabaseAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isAdminLoaded, setIsAdminLoaded] = useState(false);
  const authCheckSeqRef = useRef(0);

  useEffect(() => {
    let mounted = true;

    const resolveAdminRole = async (activeSession: Session | null) => {
      const seq = ++authCheckSeqRef.current;

      if (!activeSession?.access_token) {
        if (mounted && seq === authCheckSeqRef.current) {
          setIsAdmin(false);
          setIsAdminLoaded(true);
        }
        return;
      }

      if (mounted) {
        setIsAdminLoaded(false);
      }

      try {
        const apiBase = import.meta.env.VITE_API_URL
          ? String(import.meta.env.VITE_API_URL).replace(/\/+$/, "")
          : "";
        const res = await fetch(`${apiBase}/api/auth/me`, {
          headers: {
            Authorization: `Bearer ${activeSession.access_token}`,
          },
        });
        if (!mounted || seq !== authCheckSeqRef.current) return;
        if (res.ok) {
          const data = await res.json();
          setIsAdmin(Boolean(data?.isAdmin));
        } else {
          setIsAdmin(false);
        }
      } catch (err) {
        if (mounted && seq === authCheckSeqRef.current) {
          console.warn("Failed to verify admin status:", err);
          setIsAdmin(false);
        }
      } finally {
        if (mounted && seq === authCheckSeqRef.current) {
          setIsAdminLoaded(true);
        }
      }
    };

    // Check real Supabase session
    supabase.auth.getSession()
      .then(({ data }) => {
        if (!mounted) return;
        const activeSession = data?.session ?? null;
        setSession(activeSession);
        setUser(activeSession?.user ?? null);
        setIsLoaded(true);
        resolveAdminRole(activeSession);
      })
      .catch((err) => {
        console.warn("Supabase getSession error:", err?.message || err);
        if (!mounted) return;
        setIsLoaded(true);
        setIsAdmin(false);
        setIsAdminLoaded(true);
      });

    // Listen for real Supabase auth changes
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
        if (!mounted) return;
        setSession(newSession ?? null);
        setUser(newSession?.user ?? null);
        setIsLoaded(true);
        resolveAdminRole(newSession ?? null);
      });
      subscription = data.subscription;
    } catch (err) {
      console.warn("Supabase onAuthStateChange error:", err);
    }

    return () => {
      mounted = false;
      subscription?.unsubscribe();
    };
  }, []);

  const userId = user?.id ?? null;

  return (
    <SupabaseAuthContext.Provider value={{ user, session, isLoaded, userId, isAdmin, isAdminLoaded }}>
      {children}
    </SupabaseAuthContext.Provider>
  );
}

export function useSupabase() {
  return supabase;
}

export function useAuth() {
  const context = useContext(SupabaseAuthContext);
  if (!context) {
    throw new Error("useAuth must be used within a SupabaseAuthProvider");
  }
  return {
    userId: context.userId,
    isLoaded: context.isLoaded,
    isAdmin: context.isAdmin,
    isAdminLoaded: context.isAdminLoaded,
  };
}

export function useUser() {
  const context = useContext(SupabaseAuthContext);
  if (!context) {
    throw new Error("useUser must be used within a SupabaseAuthProvider");
  }

  const rawUser = context.user;
  if (!rawUser) {
    return {
      user: null,
      isLoaded: context.isLoaded,
      isSignedIn: false,
      isAdmin: false,
      isAdminLoaded: context.isAdminLoaded,
    };
  }

  // Parse fullName and first/last names
  const email = rawUser.email || "";
  const fullName = rawUser.user_metadata?.full_name || email.split("@")[0] || "Admin";
  const nameParts = fullName.split(" ");
  const firstName = nameParts[0] || "";
  const lastName = nameParts.slice(1).join(" ") || "";

  return {
    isLoaded: context.isLoaded,
    isSignedIn: true,
    isAdmin: context.isAdmin,
    isAdminLoaded: context.isAdminLoaded,
    user: {
      fullName,
      primaryEmailAddress: { emailAddress: email },
      email,
      firstName,
      lastName,
    },
  };
}

export function useClerk() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return {
    signOut: async (options?: { redirectUrl?: string }) => {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.warn("Sign out:", err);
      }
      if (options?.redirectUrl) {
        window.location.href = options.redirectUrl;
      } else {
        window.location.href = base || "/";
      }
    },
  };
}
