import { useEffect, useRef, lazy, Suspense } from "react";
import { Switch, Route, useLocation, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ErrorBoundary } from "@/components/ErrorBoundary";

const Home = lazy(() => import("@/pages/Home"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Certificates = lazy(() => import("@/pages/Certificates"));
const NewCertificate = lazy(() => import("@/pages/NewCertificate"));
const EditCertificate = lazy(() => import("@/pages/EditCertificate"));
const BulkGenerate = lazy(() => import("@/pages/BulkGenerate"));
const CertificateDetail = lazy(() => import("@/pages/CertificateDetail"));
const VerifyCertificate = lazy(() => import("@/pages/VerifyCertificate"));
const Inductees = lazy(() => import("@/pages/Inductees"));
const MembershipApplications = lazy(() => import("@/pages/MembershipApplications"));
const InducteeRegister = lazy(() => import("@/pages/InducteeRegister"));
const MembershipApply = lazy(() => import("@/pages/MembershipApply"));
const MembershipApplicationConfirmDate = lazy(() => import("@/pages/MembershipApplicationConfirmDate"));
const HardcopyOrders = lazy(() => import("@/pages/HardcopyOrders"));
const SignInPage = lazy(() => import("@/pages/SignIn"));
const ConferenceParticipants = lazy(() => import("@/pages/ConferenceParticipants"));
const ConferenceNewCertificate = lazy(() => import("@/pages/ConferenceNewCertificate"));
const ConferenceBulkRegister = lazy(() => import("@/pages/ConferenceBulkRegister"));
const ConferenceCertDownload = lazy(() => import("@/pages/ConferenceCertDownload"));
const ConferenceVerify = lazy(() => import("@/pages/ConferenceVerify"));
const CertificateSupport = lazy(() => import("@/pages/CertificateSupport"));
const CertificateRequests = lazy(() => import("@/pages/CertificateRequests"));
const NotFound = lazy(() => import("@/pages/not-found"));

import { Redirect } from "wouter";
import { SupabaseAuthProvider, useAuth, useUser } from "@/components/SupabaseAuthProvider";
import { supabase } from "@/lib/supabaseClient";
import { setAuthTokenGetter } from "@workspace/api-client-react";

// Register Supabase Token Getter for Orval API client
setAuthTokenGetter(async () => {
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
});

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

function HomeRedirect() {
  const { userId, isLoaded, isAdmin, isAdminLoaded } = useAuth();
  if (isLoaded && userId && isAdminLoaded && !isAdmin) {
    return <Redirect to="/conference/register" />;
  }
  return <Home />;
}

function SupabaseQueryClientCacheInvalidator() {
  const { userId } = useAuth();
  const queryClient = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (
      prevUserIdRef.current !== undefined &&
      prevUserIdRef.current !== userId
    ) {
      queryClient.clear();
    }
    prevUserIdRef.current = userId;
  }, [userId, queryClient]);

  return null;
}

const queryClient = new QueryClient();

function SupabaseProviderWithRoutes() {
  return (
    <SupabaseAuthProvider>
      <QueryClientProvider client={queryClient}>
        <SupabaseQueryClientCacheInvalidator />
        <TooltipProvider>
          <Suspense fallback={
            <div className="min-h-[100dvh] flex items-center justify-center bg-slate-950 text-white">
              <div className="animate-spin h-8 w-8 border-4 border-amber-400 border-t-transparent rounded-full" />
            </div>
          }>
            <Switch>
              <Route path="/" component={HomeRedirect} />
              <Route path="/sign-in/*?" component={SignInPage} />
              <Route path="/admin/dashboard" component={Dashboard} />
              <Route path="/admin/certificates" component={Certificates} />
              <Route path="/admin/certificates/new" component={NewCertificate} />
              <Route path="/admin/certificates/bulk" component={BulkGenerate} />
              <Route path="/admin/certificates/:id/edit" component={EditCertificate} />
              <Route path="/admin/certificates/:id" component={CertificateDetail} />
              <Route path="/admin/applications" component={MembershipApplications} />
              <Route path="/admin/inductees" component={Inductees} />
              <Route path="/admin/orders" component={HardcopyOrders} />
              <Route path="/inductees/register" component={InducteeRegister} />
              <Route path="/join" component={MembershipApply} />
              <Route path="/join/confirm/:token" component={MembershipApplicationConfirmDate} />
              <Route path="/applications/confirm/:token" component={MembershipApplicationConfirmDate} />
              <Route path="/apply" component={MembershipApply} />
              <Route path="/membership/apply" component={MembershipApply} />
              <Route path="/verify" component={VerifyCertificate} />
              <Route path="/verify/*?" component={VerifyCertificate} />
              <Route path="/verification/*?" component={VerifyCertificate} />
              <Route path="/member" component={VerifyCertificate} />
              <Route path="/member/*?" component={VerifyCertificate} />
              <Route path="/admin/conference/participants" component={ConferenceParticipants} />
              <Route path="/admin/conference/new" component={ConferenceNewCertificate} />
              <Route path="/admin/conference/register" component={ConferenceNewCertificate} />
              <Route path="/admin/conference/bulk" component={ConferenceBulkRegister} />
              <Route path="/conference/register" component={ConferenceNewCertificate} />
              <Route path="/conference/new" component={ConferenceNewCertificate} />
              <Route path="/conference/download/:token" component={ConferenceCertDownload} />
              <Route path="/conference/verify" component={ConferenceVerify} />
              <Route path="/conference/verify/:code" component={ConferenceVerify} />
              <Route path="/conference/verify/*?" component={ConferenceVerify} />
              <Route path="/support" component={CertificateSupport} />
              <Route path="/corrections" component={CertificateSupport} />
              <Route path="/claim" component={CertificateSupport} />
              <Route path="/admin/requests" component={CertificateRequests} />
              <Route component={NotFound} />
            </Switch>
          </Suspense>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </SupabaseAuthProvider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <WouterRouter base={basePath}>
        <SupabaseProviderWithRoutes />
      </WouterRouter>
    </ErrorBoundary>
  );
}

export default App;
