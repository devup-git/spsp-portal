import { AdminLayout } from "@/components/AdminLayout";
import { useGetCertificateStats } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FileText, CheckCircle, XCircle, Clock } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";

export default function Dashboard() {
  const { data: stats, isLoading } = useGetCertificateStats();

  return (
    <AdminLayout>
      <div className="space-y-8">
        <div>
          <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground mt-1">SPSP Certificate Portal.</p>
        </div>

        {isLoading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-32 w-full rounded-xl" />
            ))}
          </div>
        ) : stats ? (
          <>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <StatCard title="Total Certificates" value={stats.total} icon={FileText} className="border-l-4 border-l-primary" />
              <StatCard title="Active" value={stats.active} icon={CheckCircle} className="border-l-4 border-l-green-600" />
              <StatCard title="Revoked" value={stats.revoked} icon={XCircle} className="border-l-4 border-l-red-600" />
              <StatCard title="Expired" value={stats.expired} icon={Clock} className="border-l-4 border-l-amber-600" />
            </div>

            <div className="grid gap-8 lg:grid-cols-3">
              <div className="lg:col-span-2 space-y-4">
                <h2 className="text-xl font-bold text-foreground">Recent Certificates</h2>
                <div className="bg-white rounded-xl shadow-sm border border-border overflow-hidden">
                  <div className="divide-y divide-border">
                    {stats.recentCertificates?.length > 0 ? (
                      stats.recentCertificates.map((cert) => (
                        <Link key={cert.id} href={`/admin/certificates/${cert.id}`} className="block hover:bg-gray-50 transition-colors p-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <div className="font-semibold text-foreground">{cert.fullName}</div>
                              <div className="text-sm text-muted-foreground">{cert.membershipNumber} &bull; {cert.membershipCategory}</div>
                            </div>
                            <div className="text-left sm:text-right shrink-0">
                              <Badge variant={cert.status === 'active' ? 'default' : cert.status === 'revoked' ? 'destructive' : 'secondary'}>
                                {cert.status.toUpperCase()}
                              </Badge>
                              <div className="text-xs text-muted-foreground mt-1">
                                Issued: {format(new Date(cert.issueDate), "MMM d, yyyy")}
                              </div>
                            </div>
                          </div>
                        </Link>
                      ))
                    ) : (
                      <div className="p-8 text-center text-muted-foreground">No certificates generated yet.</div>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <div className="space-y-4">
                  <h2 className="text-xl font-bold text-foreground">By Category</h2>
                  <Card className="border-border shadow-sm">
                    <CardContent className="p-0">
                      <div className="divide-y divide-border">
                        {stats.byCategory?.map((cat) => (
                          <div key={cat.category} className="flex justify-between items-center p-4">
                            <span className="font-medium text-sm text-foreground">{cat.category}</span>
                            <Badge variant="secondary" className="bg-primary/10 text-primary">{cat.count}</Badge>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Group Members Under Year and Month (Cohort) */}
                <div className="space-y-4">
                  <h2 className="text-xl font-bold text-foreground">By Induction Cohort</h2>
                  <Card className="border-border shadow-sm">
                    <CardContent className="p-0">
                      <div className="divide-y divide-border max-h-64 overflow-y-auto">
                        {((stats as any).byCohort && (stats as any).byCohort.length > 0) ? (
                          (stats as any).byCohort.map((coh: any) => (
                            <div key={coh.cohort} className="flex justify-between items-center p-4">
                              <div>
                                <span className="font-medium text-sm text-foreground block">{coh.cohort}</span>
                                <span className="text-[11px] text-emerald-700 font-medium">{coh.active} Active</span>
                              </div>
                              <Badge variant="secondary" className="bg-amber-100 text-amber-900 border-amber-200 font-semibold">{coh.total}</Badge>
                            </div>
                          ))
                        ) : (
                          <div className="p-4 text-xs text-muted-foreground text-center">No cohorts recorded yet.</div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="p-8 text-center text-red-500">Failed to load statistics.</div>
        )}
      </div>
    </AdminLayout>
  );
}

function StatCard({ title, value, icon: Icon, className }: { title: string, value: number, icon: any, className?: string }) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold text-foreground">{value}</div>
      </CardContent>
    </Card>
  );
}
