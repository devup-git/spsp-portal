import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CheckCircle2,
  Sparkles,
  RefreshCw,
  Send,
  MessageCircle,
  ExternalLink,
  Eye,
  CheckCheck,
  FileCheck,
  Download,
} from "lucide-react";
import type { GeneratedCertResult } from "@/lib/bulkCertParser";

interface BulkResultsSectionProps {
  succeededCount: number;
  generatedCerts: GeneratedCertResult[];
  isSendingAll: boolean;
  isSendingEmail: Record<string, boolean>;
  previewCert: GeneratedCertResult | null;
  onSetPreviewCert: (cert: GeneratedCertResult | null) => void;
  onSendEmail: (cert: GeneratedCertResult) => void;
  onSendAllEmails: () => void;
  onSendWhatsApp: (cert: GeneratedCertResult) => void;
  onSendAllWhatsApp: () => void;
  onReset: () => void;
}

export function BulkResultsSection({
  succeededCount,
  generatedCerts,
  isSendingAll,
  isSendingEmail,
  previewCert,
  onSetPreviewCert,
  onSendEmail,
  onSendAllEmails,
  onSendWhatsApp,
  onSendAllWhatsApp,
  onReset,
}: BulkResultsSectionProps) {
  return (
    <div className="space-y-8 animate-in fade-in">
      {/* Header Summary Banner */}
      <div className="bg-gradient-to-r from-[#071e50] via-[#0b2b6f] to-[#071e50] text-white rounded-2xl p-8 shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex items-center gap-5 text-left">
          <div className="p-4 bg-emerald-500/20 text-emerald-400 rounded-2xl border border-emerald-500/30">
            <CheckCircle2 className="h-10 w-10" />
          </div>
          <div>
            <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
              <Sparkles className="h-4 w-4" />
              Batch Generation Completed
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
              {succeededCount} Certificates Generated &amp; Ready
            </h2>
            <p className="text-slate-200 text-xs sm:text-sm mt-1">
              You can inspect previews, perform instant edits, or approve and dispatch official credentials to member emails.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-end">
          <Button
            onClick={onSendAllEmails}
            disabled={isSendingAll || generatedCerts.length === 0}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-lg h-11 px-5"
          >
            {isSendingAll ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Sending All Emails...
              </>
            ) : (
              <>
                <Send className="mr-2 h-4 w-4" />
                Send All Batch Emails
              </>
            )}
          </Button>

          <Button
            onClick={onSendAllWhatsApp}
            disabled={generatedCerts.length === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-lg h-11 px-5"
          >
            <MessageCircle className="mr-2 h-4 w-4" />
            Send WhatsApp Broadcast
          </Button>

          <Button
            variant="outline"
            onClick={onReset}
            className="bg-white/10 hover:bg-white/20 text-white border-white/20 h-11"
          >
            Generate Another Batch
          </Button>
        </div>
      </div>

      {/* Generated Certificates List for Review & Dispatch */}
      <div className="bg-white rounded-2xl shadow-sm border border-border overflow-hidden">
        <div className="p-5 border-b border-border bg-slate-50/70 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base text-foreground">Generated Member Certificates</h3>
            <p className="text-xs text-muted-foreground">
              Review rendered certificates, launch full previews, or transmit emails &amp; WhatsApp links individually.
            </p>
          </div>
          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 font-bold">
            {generatedCerts.length} Verified
          </Badge>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-100/70">
              <TableRow>
                <TableHead className="w-12 text-center">#</TableHead>
                <TableHead className="min-w-[190px]">Recipient Full Name</TableHead>
                <TableHead className="min-w-[140px]">Category</TableHead>
                <TableHead className="min-w-[150px]">Membership Number</TableHead>
                <TableHead className="min-w-[130px]">Certificate Date</TableHead>
                <TableHead className="min-w-[180px]">Email Address</TableHead>
                <TableHead className="min-w-[130px]">Public Verification</TableHead>
                <TableHead className="min-w-[290px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {generatedCerts.map((cert, idx) => (
                <TableRow key={cert.id || idx} className="hover:bg-slate-50">
                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="font-bold text-foreground text-sm">{cert.fullName}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className="bg-amber-50 text-amber-900 border-amber-200 text-xs font-semibold whitespace-nowrap"
                    >
                      {cert.membershipCategory}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {cert.membershipNumber}
                  </TableCell>
                  <TableCell className="font-mono text-xs font-semibold text-slate-700 whitespace-nowrap">
                    {cert.issueDate || cert.admissionDate || "N/A"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {cert.email ? (
                      <span className="font-medium text-foreground">{cert.email}</span>
                    ) : (
                      <span className="italic text-slate-400">No email registered</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {cert.verificationUrl ? (
                      <a
                        href={cert.verificationUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs text-blue-600 hover:text-blue-800 underline font-mono flex items-center gap-1 whitespace-nowrap"
                      >
                        Verify Online <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-xs text-slate-400">N/A</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2 shrink-0 whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onSetPreviewCert(cert)}
                        className="h-8 text-xs border-slate-300 shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5 mr-1 text-primary" /> Preview
                      </Button>

                      <Button
                        size="sm"
                        onClick={() => onSendEmail(cert)}
                        disabled={Boolean(cert.id && isSendingEmail[cert.id]) || !cert.email}
                        className={`h-8 text-xs font-semibold shrink-0 ${
                          cert.emailSent
                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300"
                            : "bg-blue-600 text-white hover:bg-blue-700"
                        }`}
                      >
                        {cert.id && isSendingEmail[cert.id] ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                        ) : cert.emailSent ? (
                          <>
                            <CheckCheck className="h-3.5 w-3.5 mr-1" /> Sent
                          </>
                        ) : (
                          <>
                            <Send className="h-3.5 w-3.5 mr-1" /> Send Email
                          </>
                        )}
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onSendWhatsApp(cert)}
                        className="h-8 text-xs font-semibold border-emerald-500 text-emerald-700 hover:bg-emerald-50 shrink-0"
                      >
                        <MessageCircle className="h-3.5 w-3.5 mr-1 text-emerald-600" /> WhatsApp
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Certificate Preview Modal */}
      <Dialog open={!!previewCert} onOpenChange={(open) => !open && onSetPreviewCert(null)}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold font-serif flex items-center gap-2">
              <FileCheck className="h-5 w-5 text-amber-500" />
              Certificate Preview: {previewCert?.fullName}
            </DialogTitle>
            <DialogDescription>
              {previewCert?.membershipCategory} • {previewCert?.membershipNumber} • Issue Date:{" "}
              {previewCert?.issueDate}
            </DialogDescription>
          </DialogHeader>

          <div className="py-4 space-y-4">
            <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-100 flex items-center justify-center min-h-[500px]">
              {previewCert?.pdfUrl ? (
                <iframe
                  src={`${previewCert.pdfUrl}#toolbar=0`}
                  title="Certificate Preview"
                  className="w-full h-[550px] rounded-lg"
                />
              ) : previewCert?.id ? (
                <iframe
                  src={`/api/certificates/${previewCert.id}/download`}
                  title="Certificate Preview"
                  className="w-full h-[550px] rounded-lg"
                />
              ) : (
                <div className="p-8 text-center text-muted-foreground">Preview link generating...</div>
              )}
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div className="text-xs text-muted-foreground">
                Verification Code:{" "}
                <strong className="font-mono text-foreground">{previewCert?.verificationCode}</strong>
              </div>
              <div className="flex items-center gap-2">
                {previewCert?.pdfUrl && (
                  <Button asChild variant="outline" size="sm" className="h-9">
                    <a href={previewCert.pdfUrl} target="_blank" rel="noreferrer" download>
                      <Download className="h-4 w-4 mr-1.5" /> Download PDF
                    </a>
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => previewCert && onSendEmail(previewCert)}
                  disabled={
                    !previewCert?.email || Boolean(previewCert?.id && isSendingEmail[previewCert.id])
                  }
                  className="bg-primary hover:bg-primary/90 text-white font-semibold h-9"
                >
                  <Send className="h-4 w-4 mr-1.5" /> Approve &amp; Transmit Email
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => onSetPreviewCert(null)}>
              Close Preview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
