import { useEffect, useState, useRef } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { 
  useGetCertificate, 
  useUpdateCertificate, 
  getGetCertificateQueryKey, 
  getListCertificatesQueryKey 
} from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useLocation, useParams, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Image as ImageIcon, Upload, X, Link as LinkIcon, RefreshCw } from "lucide-react";
import { PassportPhoto } from "@/components/PassportPhoto";
import { normalizeImageUrl } from "@/lib/imageUtils";
import { authFetch } from "@/lib/authFetch";

const formSchema = z.object({
  fullName: z.string().min(2, "Full name is required"),
  membershipNumber: z.string().min(1, "Membership number is required"),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  membershipCategory: z.enum(["Student Member", "Associate Member", "Full Member", "Fellow", "Honorary Fellow", "Institutional Member"]),
  admissionDate: z.string().optional(),
  issueDate: z.string().min(1, "Issue date is required"),
  expiryDate: z.string().optional(),
  photoUrl: z.string().optional(),
});

export default function EditCertificate() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: cert, isLoading } = useGetCertificate(id || "", {
    query: { enabled: !!id, queryKey: getGetCertificateQueryKey(id || "") }
  });

  const updateCertificate = useUpdateCertificate();
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState<string>("");
  const [uploadMode, setUploadMode] = useState<"file" | "url">("file");
  const [sendUpdatedEmail, setSendUpdatedEmail] = useState<boolean>(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      fullName: "",
      membershipNumber: "",
      email: "",
      membershipCategory: "Full Member",
      admissionDate: "",
      issueDate: "",
      expiryDate: "",
      photoUrl: "",
    },
  });

  useEffect(() => {
    if (cert) {
      form.reset({
        fullName: cert.fullName,
        membershipNumber: cert.membershipNumber,
        email: cert.email || "",
        membershipCategory: cert.membershipCategory as any,
        admissionDate: cert.admissionDate || "",
        issueDate: cert.issueDate,
        expiryDate: cert.expiryDate || "",
        photoUrl: (cert as any).photoUrl || "",
      });
      if ((cert as any).photoUrl) {
        const normalized = normalizeImageUrl((cert as any).photoUrl);
        setPhotoPreview(normalized);
      }
    }
  }, [cert, form]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({ title: "Please select an image file (JPEG or PNG)", variant: "destructive" });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setPhotoPreview(result);
      form.setValue("photoUrl", result);
    };
    reader.readAsDataURL(file);
  };

  const handleUrlApply = () => {
    if (!photoUrlInput.trim()) return;
    const normalized = normalizeImageUrl(photoUrlInput.trim());
    setPhotoPreview(normalized);
    form.setValue("photoUrl", normalized);
    toast({ title: "Photo URL attached and verified" });
  };

  const clearPhoto = () => {
    setPhotoPreview(null);
    setPhotoUrlInput("");
    form.setValue("photoUrl", "");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  function onSubmit(values: z.infer<typeof formSchema>) {
    if (!id) return;
    
    updateCertificate.mutate({
      id,
      data: {
        fullName: values.fullName,
        membershipNumber: values.membershipNumber,
        email: values.email || null,
        membershipCategory: values.membershipCategory,
        admissionDate: values.admissionDate || undefined,
        issueDate: values.issueDate,
        expiryDate: values.expiryDate || undefined,
        photoUrl: values.photoUrl || null,
      } as any
    }, {
      onSuccess: async () => {
        if (sendUpdatedEmail && values.email) {
          try {
            await authFetch(`/api/certificates/${id}/email`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                email: values.email,
                force: true,
                isUpdated: true,
              })
            });
            toast({ title: "Certificate updated & revised email with Secretariat Notice sent!" });
          } catch {
            toast({ title: "Certificate updated, but email transmission failed", variant: "destructive" });
          }
        } else {
          toast({ title: "Certificate updated & PDF regenerated successfully (no email sent)" });
        }
        queryClient.invalidateQueries({ queryKey: getGetCertificateQueryKey(id) });
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
        setLocation(`/admin/certificates/${id}`);
      },
      onError: (error: any) => {
        console.error("Certificate update error:", error);
        const errorData = error?.data || error?.response?.data;
        const errorMsg =
          errorData?.error ||
          errorData?.message ||
          error?.message ||
          "Failed to update certificate";
        toast({ 
          title: "Error Updating Certificate", 
          description: errorMsg, 
          variant: "destructive" 
        });
      }
    });
  }

  if (isLoading) {
    return (
      <AdminLayout>
        <div className="flex items-center justify-center min-h-[400px]">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AdminLayout>
    );
  }

  if (!cert) {
    return (
      <AdminLayout>
        <div className="p-8 text-center text-muted-foreground">Certificate not found.</div>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild className="shrink-0">
            <Link href={`/admin/certificates/${id}`}><ArrowLeft className="h-5 w-5" /></Link>
          </Button>
          <div>
            <h1 className="text-3xl font-bold text-foreground">Edit Certificate</h1>
            <p className="text-muted-foreground mt-1">
              Modify details, reassign membership number, or update category. Certificate PDF will be automatically regenerated.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-border p-6 md:p-8">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              
              <div className="grid md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="membershipNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground font-semibold">Membership Number *</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. SPSP/F/2010/002" {...field} className="font-mono font-medium text-red-600" />
                      </FormControl>
                      <FormDescription>Editable for membership verification and re-assignment.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="membershipCategory"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground font-semibold">Category *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a category" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="Fellow">Fellow (FSPSP)</SelectItem>
                          <SelectItem value="Honorary Fellow">Honorary Fellow (HF)</SelectItem>
                          <SelectItem value="Full Member">Full Member (FM)</SelectItem>
                          <SelectItem value="Associate Member">Associate Member (AM)</SelectItem>
                          <SelectItem value="Student Member">Student Member (SM)</SelectItem>
                          <SelectItem value="Institutional Member">Institutional Member (IM)</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormDescription>Select new category to switch certificate template.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="fullName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-foreground font-semibold">Full Name (No Titles/Honorifics) *</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. Jane Doe (no Dr., Prof., Barr., etc.)" {...field} className="text-base font-medium" />
                    </FormControl>
                    <FormDescription>SPSP standard: Certificates do not bear titles/honorifics. Enter official legal names only.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-foreground font-semibold">Email Address (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="member@example.com" type="email" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Passport Photograph Section */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-foreground flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 text-primary" />
                      Passport Photograph (Fellow & Full Member)
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Embedded in the top-right passport box beneath CAC number.
                    </p>
                  </div>
                  <div className="flex bg-slate-200/80 p-0.5 rounded-lg text-xs font-medium">
                    <button
                      type="button"
                      onClick={() => setUploadMode("file")}
                      className={`px-3 py-1 rounded-md transition-all ${uploadMode === "file" ? "bg-white shadow text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      Upload File
                    </button>
                    <button
                      type="button"
                      onClick={() => setUploadMode("url")}
                      className={`px-3 py-1 rounded-md transition-all ${uploadMode === "url" ? "bg-white shadow text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      Google Drive / URL
                    </button>
                  </div>
                </div>

                {photoPreview ? (
                  <div className="flex items-center gap-4 bg-white p-3 rounded-lg border border-slate-200">
                    <PassportPhoto
                      src={photoPreview}
                      alt="Passport preview"
                      className="h-20 w-16 object-cover rounded border border-slate-300 shadow-sm bg-slate-100"
                      useCrestFallback={false}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-foreground">Passport Photo Attached</div>
                      <div className="text-xs text-muted-foreground truncate max-w-md">
                        {photoPreview.startsWith("data:") ? "Image data embedded in certificate" : photoPreview}
                      </div>
                    </div>
                    <Button type="button" variant="ghost" size="icon" onClick={clearPhoto} className="text-destructive hover:bg-destructive/10">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Default SPSP Logo indicator */}
                    <div className="flex items-center gap-3 p-3 bg-amber-50/80 border border-amber-200/90 rounded-lg text-xs text-amber-950">
                      <img
                        src={`${basePath}/spsp_crest.png`}
                        alt="Default SPSP Logo"
                        className="h-10 w-10 object-contain shrink-0 rounded-lg border border-amber-300 bg-white p-0.5 shadow-sm"
                      />
                      <div className="leading-snug">
                        <span className="font-bold text-amber-900 block">Default SPSP Logo Active</span>
                        The official Society logo will be embedded in the passport box if no photo file is uploaded or direct URL is attached below.
                      </div>
                    </div>

                    {uploadMode === "file" ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="border-2 border-dashed border-slate-300 hover:border-primary rounded-lg p-5 text-center cursor-pointer bg-white hover:bg-primary/5 transition-all"
                      >
                        <input
                          type="file"
                          ref={fileInputRef}
                          onChange={handleFileChange}
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                        />
                        <Upload className="h-5 w-5 text-slate-400 mx-auto mb-1.5" />
                        <div className="text-xs font-medium text-foreground">Click to upload new passport photo</div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <LinkIcon className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                          <Input
                            placeholder="Paste Google Drive link or image URL (https://drive.google.com/...)"
                            value={photoUrlInput}
                            onChange={(e) => setPhotoUrlInput(e.target.value)}
                            className="pl-9 bg-white"
                          />
                        </div>
                        <Button type="button" variant="secondary" onClick={handleUrlApply}>
                          Attach URL
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid md:grid-cols-3 gap-6">
                <FormField
                  control={form.control}
                  name="admissionDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground">Admission Date</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription>Historical induction date.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                
                <FormField
                  control={form.control}
                  name="issueDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground">Issue Date *</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription>Printed signature date.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="expiryDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground">Expiry Date</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription>Optional validity end.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {form.watch("email") && (
                <div className="rounded-lg bg-amber-50/80 border border-amber-200 p-4 space-y-2">
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="sendEmailOnUpdate"
                      checked={sendUpdatedEmail}
                      onChange={(e) => setSendUpdatedEmail(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    <label htmlFor="sendEmailOnUpdate" className="text-sm font-semibold text-amber-900 cursor-pointer">
                      Transmit updated certificate email with Official Secretariat Notice (Title Removal Policy) to member ({form.watch("email")})
                      <p className="text-xs text-amber-800 font-normal mt-1 leading-relaxed">
                        Default is OFF. Leave unchecked if you only want to silently edit the certificate and regenerate the PDF without emailing the member. If checked, an email containing the official Secretariat directive on title removal will be transmitted.
                      </p>
                    </label>
                  </div>
                </div>
              )}

              <div className="pt-4 flex justify-between gap-4">
                <Button variant="outline" type="button" asChild>
                  <Link href={`/admin/certificates/${id}`}>Cancel</Link>
                </Button>
                <Button type="submit" disabled={updateCertificate.isPending} className="bg-primary hover:bg-primary/90 min-w-[170px]">
                  {updateCertificate.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving & Regenerating...
                    </>
                  ) : (
                    "Save & Regenerate PDF"
                  )}
                </Button>
              </div>
            </form>
          </Form>
        </div>
      </div>
    </AdminLayout>
  );
}
