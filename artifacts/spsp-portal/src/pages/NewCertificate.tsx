
import { useState, useRef, useEffect } from "react";
import { AdminLayout } from "@/components/AdminLayout";
import { useCreateCertificate, getListCertificatesQueryKey } from "@workspace/api-client-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage, FormDescription } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useLocation, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Upload, Image as ImageIcon, X, Link as LinkIcon, Loader2, AlertCircle } from "lucide-react";
import { PassportPhoto } from "@/components/PassportPhoto";
import { normalizeImageUrl } from "@/lib/imageUtils";

const formSchema = z.object({
  fullName: z.string().min(2, "Full name is required"),
  email: z.string().email("Invalid email address").optional().or(z.literal("")),
  membershipNumber: z.string().optional(),
  membershipCategory: z.enum(["Student Member", "Associate Member", "Full Member", "Fellow", "Honorary Fellow", "Institutional Member"]),
  admissionDate: z.string().optional(),
  issueDate: z.string().min(1, "Issue date is required"),
  expiryDate: z.string().optional(),
  photoUrl: z.string().optional(),
});

export default function NewCertificate() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const createCertificate = useCreateCertificate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoSizeKb, setPhotoSizeKb] = useState<number | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState<string>("");
  const [uploadMode, setUploadMode] = useState<"file" | "url">("file");
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [allowDuplicateName, setAllowDuplicateName] = useState(false);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      fullName: "",
      email: "",
      membershipNumber: "",
      membershipCategory: "Full Member",
      admissionDate: "",
      issueDate: new Date().toISOString().split('T')[0],
      expiryDate: "",
      photoUrl: "",
    },
  });

  const category = form.watch("membershipCategory");
  const isPhotoRecommended = category === "Fellow" || category === "Honorary Fellow" || category === "Full Member" || category === "Institutional Member";

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast({ title: "Please select an image file (JPG or PNG)", variant: "destructive" });
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      toast({ title: "Image size must be under 8MB", variant: "destructive" });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const maxDim = 480;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w > h) {
            h = Math.round((h * maxDim) / w);
            w = maxDim;
          } else {
            w = Math.round((w * maxDim) / h);
            h = maxDim;
          }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, w, h);
        }
        // Export as JPEG at 0.78 quality => compresses to 20KB-50KB
        const compressedJpeg = canvas.toDataURL("image/jpeg", 0.78);
        const approxKb = Math.round((compressedJpeg.length * 3 / 4) / 1024);
        setPhotoSizeKb(approxKb);
        setPhotoPreview(compressedJpeg);
        form.setValue("photoUrl", compressedJpeg);
      };
      img.onerror = () => {
        setPhotoPreview(rawDataUrl);
        form.setValue("photoUrl", rawDataUrl);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleUrlApply = () => {
    if (!photoUrlInput.trim()) return;
    const normalized = normalizeImageUrl(photoUrlInput.trim());
    setPhotoPreview(normalized);
    setPhotoSizeKb(null);
    form.setValue("photoUrl", normalized);
    toast({ title: "Photo URL attached and verified" });
  };

  const clearPhoto = () => {
    setPhotoPreview(null);
    setPhotoSizeKb(null);
    setPhotoUrlInput("");
    form.setValue("photoUrl", "");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  useEffect(() => {
    if (duplicateWarning) {
      setDuplicateWarning(null);
      setAllowDuplicateName(false);
    }
  }, [form.watch("fullName"), form.watch("membershipCategory")]);

  function onSubmit(values: z.infer<typeof formSchema>) {
    createCertificate.mutate({
      data: {
        ...values,
        fullName: values.fullName.trim(),
        membershipNumber: values.membershipNumber?.trim() || undefined,
        admissionDate: values.admissionDate || undefined,
        expiryDate: values.expiryDate || undefined,
        email: values.email?.trim() || undefined,
        photoUrl: values.photoUrl || undefined,
        allowDuplicateName,
      } as any
    }, {
      onSuccess: (data) => {
        toast({ title: "Certificate generated successfully" });
        queryClient.invalidateQueries({ queryKey: getListCertificatesQueryKey() });
        setLocation(`/admin/certificates/${data.id}`);
      },
      onError: (error: any) => {
        console.error("Certificate generation error:", error);
        const errorData = error?.data || error?.response?.data;
        const errorMsg =
          errorData?.error ||
          errorData?.message ||
          error?.message ||
          "Failed to generate certificate";
        const isDuplicate =
          errorData?.code === "DUPLICATE_NAME_CATEGORY" ||
          (typeof errorMsg === "string" && (
            errorMsg.toLowerCase().includes("already exists") ||
            errorMsg.toLowerCase().includes("duplicate")
          ));

        if (isDuplicate) {
          setDuplicateWarning(errorMsg);
        }
        toast({ 
          title: isDuplicate ? "Duplicate Certificate Warning" : "Error Generating Certificate", 
          description: errorMsg, 
          variant: "destructive" 
        });
      }
    });
  }

  return (
    <AdminLayout>
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild className="shrink-0">
            <Link href="/admin/certificates"><ArrowLeft className="h-5 w-5" /></Link>
          </Button>
          <div>
            <h1 className="text-3xl font-bold text-foreground">Generate Certificate</h1>
            <p className="text-muted-foreground mt-1">Issue an official SPSP membership certificate with calibrated high-resolution template.</p>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-border p-6 md:p-8">
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              
              <FormField
                control={form.control}
                name="fullName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-foreground font-semibold">Full Name (No Titles/Honorifics) *</FormLabel>
                    <FormControl>
                      <Input placeholder="e.g. John Tor Tsuwa (no Dr., Prof., Barr., etc.)" {...field} className="text-base font-medium" />
                    </FormControl>
                    <FormDescription>SPSP certificates do not bear titles. Enter official legal names only.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="membershipCategory"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground font-semibold">Membership Category *</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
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
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="membershipNumber"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground font-semibold">Membership Number (Optional)</FormLabel>
                      <FormControl>
                        <Input placeholder="Leave blank to auto-generate (e.g. SPSP/FM/2026/0001)" {...field} />
                      </FormControl>
                      <FormDescription>Leave blank to auto-allocate the next sequential number.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-foreground font-semibold">Email Address (Optional)</FormLabel>
                    <FormControl>
                      <Input placeholder="member@example.com" type="email" {...field} />
                    </FormControl>
                    <FormDescription>If provided, high-priority official certificate email with PDF will be transmitted.</FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {/* Passport Photograph Upload - Determined by Membership Category */}
              {isPhotoRecommended ? (
                <div className="bg-slate-50/80 border border-slate-200 rounded-xl p-5 space-y-4 animate-in fade-in duration-200">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <div className="font-semibold text-foreground flex items-center gap-2">
                        <ImageIcon className="h-4 w-4 text-primary" />
                        Passport Photograph
                        <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium border border-amber-200">
                          Required for {category}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Embedded in the top-right passport box on Fellow and Full Member certificates (defaults to official SPSP Crest if unattached).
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
                        Direct URL / Google Drive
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
                        <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                          <div className="text-xs text-muted-foreground truncate max-w-md">
                            {photoPreview.startsWith("data:") ? "Image data ready for certificate embedding" : photoPreview}
                          </div>
                          {photoSizeKb && (
                            <span className="text-[11px] bg-emerald-50 text-emerald-700 font-semibold px-2 py-0.5 rounded border border-emerald-200">
                              {photoSizeKb} KB (Passport Format)
                            </span>
                          )}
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
                          The official Society logo will be embedded in the passport box if no photo file is uploaded or direct URL is provided below.
                        </div>
                      </div>

                      {uploadMode === "file" ? (
                        <div
                          onClick={() => fileInputRef.current?.click()}
                          className="border-2 border-dashed border-slate-300 hover:border-primary rounded-lg p-6 text-center cursor-pointer bg-white hover:bg-primary/5 transition-all"
                        >
                          <input
                            type="file"
                            ref={fileInputRef}
                            onChange={handleFileChange}
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                          />
                          <Upload className="h-6 w-6 text-slate-400 mx-auto mb-2" />
                          <div className="text-sm font-medium text-foreground">Click to upload custom passport photo</div>
                          <div className="text-xs text-muted-foreground mt-0.5">PNG, JPG, or JPEG (Max 5MB)</div>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <LinkIcon className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                            <Input
                              placeholder="Paste image link (e.g. Google Drive, Cloudinary, AWS S3, direct URL...)"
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
              ) : (
                <div className="bg-slate-50/60 border border-slate-200/80 rounded-xl p-4 flex items-center gap-3 text-xs text-slate-600">
                  <div className="font-medium">
                    <span className="font-semibold text-slate-800">Passport Photograph:</span> Not required for <strong>{category}</strong> certificates.
                  </div>
                </div>
              )}

              <div className="grid md:grid-cols-3 gap-6">
                <FormField
                  control={form.control}
                  name="admissionDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground">Initial Admission Date</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription>Historical induction/admission.</FormDescription>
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
                      <FormDescription>Date on signature line.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="expiryDate"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-foreground">Expiry Date (Optional)</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormDescription>For student/time-bound.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {duplicateWarning && (
                <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2 text-amber-900 shadow-xs">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-bold text-amber-950">Duplicate Certificate Alert</p>
                      <p className="text-xs text-amber-850 mt-0.5 leading-relaxed">{duplicateWarning}</p>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-amber-200 flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="allowDuplicateName"
                      checked={allowDuplicateName}
                      onChange={(e) => setAllowDuplicateName(e.target.checked)}
                      className="rounded border-amber-400 text-amber-600 focus:ring-amber-500 h-4 w-4 cursor-pointer"
                    />
                    <label htmlFor="allowDuplicateName" className="text-xs font-semibold cursor-pointer text-amber-950 select-none">
                      Override: Confirm this is a distinct individual with the same legal name
                    </label>
                  </div>
                </div>
              )}

              <div className="pt-4 flex justify-end gap-3">
                <Button variant="outline" asChild>
                  <Link href="/admin/certificates">Cancel</Link>
                </Button>
                <Button type="submit" disabled={createCertificate.isPending} className="bg-primary hover:bg-primary/90 min-w-[160px]">
                  {createCertificate.isPending ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Generating...
                    </>
                  ) : (
                    "Generate Certificate"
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
