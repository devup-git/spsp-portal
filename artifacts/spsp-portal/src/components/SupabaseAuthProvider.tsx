import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { supabase } from "../lib/supabaseClient";
import { User, Session } from "@supabase/supabase-js";

interface SupabaseAuthContextType {
  user: User | null;
  session: Session | null;
  isLoaded: boolean;
  userId: string | null;
}

const SupabaseAuthContext = createContext<SupabaseAuthContextType | undefined>(undefined);

export function SupabaseAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    // Check real Supabase session
    supabase.auth.getSession()
      .then(({ data }) => {
        if (data?.session) {
          setSession(data.session);
          setUser(data.session.user);
        }
        setIsLoaded(true);
      })
      .catch((err) => {
        console.warn("Supabase getSession error:", err?.message || err);
        setIsLoaded(true);
      });

    // Listen for real Supabase auth changes
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const { data } = supabase.auth.onAuthStateChange((_event, newSession) => {
        if (newSession) {
          setSession(newSession);
          setUser(newSession.user);
        } else {
          setSession(null);
          setUser(null);
        }
        setIsLoaded(true);
      });
      subscription = data.subscription;
    } catch (err) {
      console.warn("Supabase onAuthStateChange error:", err);
    }

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  const userId = user?.id ?? null;

  return (
    <SupabaseAuthContext.Provider value={{ user, session, isLoaded, userId }}>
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
  };
}

export function useUser() {
  const context = useContext(SupabaseAuthContext);
  if (!context) {
    throw new Error("useUser must be used within a SupabaseAuthProvider");
  }

  const rawUser = context.user;
  if (!rawUser) {
    return { user: null, isLoaded: context.isLoaded, isSignedIn: false };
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
