import { useState, useEffect } from"react";
import { useNavigate } from"react-router-dom";
import { useAuth } from"@/hooks/useAuth";
import { supabase } from"@/integrations/supabase/client";
import { Button } from"@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from"@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from"@/components/ui/tabs";
import { Input } from"@/components/ui/input";
import { Label } from"@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from"@/components/ui/select";
import { Badge } from"@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from"@/components/ui/dialog";
import { Bell, CheckCircle, Clock, Mail, MessageSquare, Plus, Send, Settings, Users, XCircle } from "lucide-react";
import { toast } from"sonner";
import { MerchantWorkspaceLayout, WorkspacePageHeader } from "@/components/merchant/workspace/MerchantWorkspaceLayout";
import {
  CAMPAIGN_DAYS,
  CAMPAIGN_DISCOUNTS,
  CAMPAIGN_SERVICES,
  CAMPAIGN_TEMPLATES,
  renderCampaign,
  type CampaignOption,
  type CampaignTemplateId,
} from "../../supabase/functions/_shared/campaign-templates";

interface Campaign {
 id: string;
 title: string;
 message: string;
 channel: string;
 recipient_type: string;
 recipient_count: number;
 sent_count: number;
 failed_count: number;
 status: string;
 sent_at: string | null;
 created_at: string;
}

interface Recipient {
  userId?: string;
  contactId?: string;
 name: string;
 phone?: string;
 email?: string;
  source?: "customer" | "subscriber" | "imported";
}

interface TwilioSettings {
 twilio_account_sid: string;
 twilio_auth_token: string;
 twilio_phone_number: string;
}

export default function MerchantCampaigns() {
 const { user } = useAuth();
 const navigate = useNavigate();
 const [merchantId, setMerchantId] = useState<string | null>(null);
 const [campaigns, setCampaigns] = useState<Campaign[]>([]);
 const [loading, setLoading] = useState(true);
 const [sending, setSending] = useState(false);
 const [showCreate, setShowCreate] = useState(false);
 const [showSettings, setShowSettings] = useState(false);
 const [recipients, setRecipients] = useState<Recipient[]>([]);
 const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [excludedCount, setExcludedCount] = useState(0);

 // Form state
  const [businessName, setBusinessName] = useState("");
  const [templateId, setTemplateId] = useState<CampaignTemplateId>("openings");
  const [service, setService] = useState("grooming");
  const [discount, setDiscount] = useState(10);
  const [days, setDays] = useState(7);
 const [channel, setChannel] = useState<"push" |"email" |"sms">("push");
  const templateOptions: readonly CampaignOption[] = CAMPAIGN_TEMPLATES[templateId].options;
  const campaignOptions = { service, discount, days };
  const preview = renderCampaign(templateId, campaignOptions);

 // Twilio settings
 const [twilioSid, setTwilioSid] = useState("");
 const [twilioToken, setTwilioToken] = useState("");
 const [twilioPhone, setTwilioPhone] = useState("");
 const [hasTwilio, setHasTwilio] = useState(false);
 const [savingTwilio, setSavingTwilio] = useState(false);

 useEffect(() => {
 if (user) loadMerchant();
 }, [user]);

 async function loadMerchant() {
 const { data: merchant } = await supabase
 .from("merchants")
 .select("id, business_name")
 .eq("user_id", user!.id)
 .maybeSingle();

 if (!merchant) {
 // Check vet
 const { data: vet } = await supabase
 .from("partner_vets")
 .select("id")
 .eq("user_id", user!.id)
 .maybeSingle();
 
 if (vet) {
 const { data: vetMerchant } = await supabase
 .from("merchants")
 .select("id")
 .eq("user_id", user!.id)
 .maybeSingle();
 if (vetMerchant) setMerchantId(vetMerchant.id);
 }
 } else {
 setMerchantId(merchant.id);
 setBusinessName(merchant.business_name);
 }
 }

 useEffect(() => {
 if (merchantId) {
 loadCampaigns();
 loadTwilioSettings();
 }
 }, [merchantId]);

 async function loadCampaigns() {
 setLoading(true);
 const { data } = await supabase
 .from("merchant_campaigns")
 .select("*")
 .eq("merchant_id", merchantId!)
 .order("created_at", { ascending: false });
 setCampaigns((data as Campaign[]) || []);
 setLoading(false);
 }

 async function loadTwilioSettings() {
 const { data } = await supabase
 .from("merchant_twilio_settings_safe" as any)
 .select("*")
 .eq("merchant_id", merchantId!)
 .maybeSingle();
 if (data) {
 setHasTwilio(true);
 setTwilioSid((data as any).twilio_account_sid ||"");
 setTwilioToken(""); // Don't show token
 setTwilioPhone((data as any).twilio_phone_number ||"");
 }
 }

 async function loadRecipients() {
 if (!merchantId) return;
 setLoadingRecipients(true);
 try {
 // Audience is built server-side: merchant customers, subscribers and
 // uploaded/invoiced clients, minus anyone on do-not-contact.
 const { data, error } = await supabase.functions.invoke("merchant-campaign-audience");
 if (error) throw error;
 if (data?.success) {
 setRecipients((data.recipients as Recipient[]) || []);
 setExcludedCount(data.counts?.excluded ?? 0);
 } else {
 setRecipients([]);
 toast.error(data?.error ||"Could not load your customer list");
 }
 } catch (err: any) {
 setRecipients([]);
 toast.error(err.message ||"Could not load your customer list");
 } finally {
 setLoadingRecipients(false);
 }
 }

 useEffect(() => {
 if (showCreate && merchantId) loadRecipients();
 }, [showCreate, merchantId]);

 async function handleSend() {
 const filteredRecipients = recipients.filter((r) => {
 if (channel ==="sms") return !!r.phone;
 if (channel ==="email") return !!r.email;
 return !!r.userId;
 });

 if (filteredRecipients.length === 0) {
 toast.error(`No recipients with ${channel ==="sms" ?"phone numbers" : channel ==="email" ?"email addresses" :"PawBucks accounts"} found`);
 return;
 }

 if (channel ==="sms" && !hasTwilio) {
 toast.error("Please configure your Twilio settings first");
 setShowSettings(true);
 return;
 }

 setSending(true);
 try {
 const { data, error } = await supabase.functions.invoke("merchant-send-campaign", {
 body: { templateId, options: campaignOptions, channel, recipients: filteredRecipients },
 });

 if (error) throw error;

 if (data?.success) {
 toast.success(`Campaign sent! ${data.sent} delivered, ${data.failed} failed`);
 setShowCreate(false);
 loadCampaigns();
 } else {
 toast.error(data?.error ||"Failed to send campaign");
 }
 } catch (err: any) {
 toast.error(err.message ||"Failed to send campaign");
 } finally {
 setSending(false);
 }
 }

 async function handleSaveTwilio() {
 if (!twilioSid.trim() || !twilioPhone.trim()) {
 toast.error("Please fill in all Twilio fields");
 return;
 }

 setSavingTwilio(true);
 try {
      if (!hasTwilio && !twilioToken.trim()) {
        toast.error("Auth token is required for initial setup");
        setSavingTwilio(false);
        return;
      }

      // Credentials are written server-side only; the client never reads them back.
      const { data, error } = await supabase.functions.invoke("merchant-save-twilio-settings", {
        body: {
          twilio_account_sid: twilioSid.trim(),
          twilio_phone_number: twilioPhone.trim(),
          ...(twilioToken.trim() ? { twilio_auth_token: twilioToken.trim() } : {}),
        },
      });
      if (error) throw error;
      if (!data?.success) {
        toast.error(data?.error || "Failed to save settings");
        setSavingTwilio(false);
        return;
      }

      toast.success("Twilio settings saved");
      setHasTwilio(true);
      setTwilioToken("");
      setShowSettings(false);
 } catch (err: any) {
 toast.error(err.message ||"Failed to save settings");
 } finally {
 setSavingTwilio(false);
 }
 }

 const getStatusBadge = (status: string) => {
 switch (status) {
 case"sent": return <Badge className="bg-success/10 text-success border-success/30"><CheckCircle className="w-3 h-3 mr-1" />Sent</Badge>;
 case"partial": return <Badge className="bg-warning/10 text-warning border-warning/30"><Clock className="w-3 h-3 mr-1" aria-hidden="true" />Partial</Badge>;
 case"failed": return <Badge className="bg-destructive/10 text-destructive border-destructive/30"><XCircle className="w-3 h-3 mr-1" />Failed</Badge>;
 case"sending": return <Badge className="bg-info/10 text-info border-info/30"><Send className="w-3 h-3 mr-1" />Sending</Badge>;
 default: return <Badge variant="outline">{status}</Badge>;
 }
 };

 const getChannelIcon = (ch: string) => {
 switch (ch) {
 case"push": return <Bell className="w-4 h-4" aria-hidden="true" />;
 case"email": return <Mail className="w-4 h-4" aria-hidden="true" />;
 case"sms": return <MessageSquare className="w-4 h-4" aria-hidden="true" />;
 default: return null;
 }
 };

 return (
 <MerchantWorkspaceLayout>
   <WorkspacePageHeader
     section="Marketing"
     title="Campaigns"
     subtitle="Reach your customers via push, email & text"
     actions={
       <>
         <Button variant="outline" size="sm" onClick={() => setShowSettings(true)}>
           <Settings className="w-4 h-4 mr-1" />SMS Settings
         </Button>
         <Button size="sm" onClick={() => setShowCreate(true)}>
           <Plus className="w-4 h-4 mr-1" />New Campaign
         </Button>
       </>
     }
   />
   <div className="p-4 md:p-6 max-w-7xl lg:max-w-7xl mx-auto w-full space-y-6">

 {/* Campaign History */}
 <div className="space-y-4">
 <h2 className="text-lg font-semibold">Campaign History</h2>
 {loading ? (
 <div className="text-center py-8 text-muted-foreground">Loading campaigns...</div>
 ) : campaigns.length === 0 ? (
 <Card>
 <CardContent className="py-12 text-center">
 <Send className="w-12 h-12 mx-auto mb-3 text-muted-foreground/40" />
 <p className="text-muted-foreground">No campaigns yet</p>
 <p className="text-sm text-muted-foreground mt-1">Create your first campaign to engage your customers</p>
 <Button className="mt-4" onClick={() => setShowCreate(true)}>
 <Plus className="w-4 h-4 mr-1" />Create Campaign
 </Button>
 </CardContent>
 </Card>
 ) : (
 <div className="space-y-3">
 {campaigns.map((c) => (
 <Card key={c.id}>
 <CardContent className="p-4">
 <div className="flex items-start justify-between gap-3">
 <div className="flex items-start gap-3 flex-1 min-w-0">
 <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0 mt-0.5">
 {getChannelIcon(c.channel)}
 </div>
 <div className="min-w-0">
 <div className="flex items-center gap-2 flex-wrap">
 <h3 className="font-medium truncate">{c.title}</h3>
 {getStatusBadge(c.status)}
 </div>
 <p className="text-sm text-muted-foreground line-clamp-1 mt-0.5">{c.message}</p>
 <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground">
 <span className="flex items-center gap-1">
 <Users className="w-3 h-3" aria-hidden="true" />{c.recipient_count} recipients
 </span>
 <span className="text-success">{c.sent_count} sent</span>
 {c.failed_count > 0 && <span className="text-destructive">{c.failed_count} failed</span>}
 <span>{new Date(c.created_at).toLocaleDateString()}</span>
 </div>
 </div>
 </div>
 </div>
 </CardContent>
 </Card>
 ))}
 </div>
 )}
 </div>

 {/* Create Campaign Dialog */}
 <Dialog open={showCreate} onOpenChange={setShowCreate}>
 <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
 <DialogHeader>
 <DialogTitle>New Campaign</DialogTitle>
 </DialogHeader>
 <div className="space-y-4 mt-2">
 <div>
 <Label>Channel</Label>
 <div className="grid grid-cols-3 gap-2 mt-1">
 {[
 { value:"push" as const, icon: Bell, label:"Push" },
 { value:"email" as const, icon: Mail, label:"Email" },
 { value:"sms" as const, icon: MessageSquare, label:"SMS" },
 ].map((ch) => (
 <Button
 key={ch.value}
 variant={channel === ch.value ?"default" :"outline"}
 className="flex-col h-auto py-3"
 onClick={() => setChannel(ch.value)}
 >
 <ch.icon className="w-5 h-5 mb-1" />
 <span className="text-xs">{ch.label}</span>
 </Button>
 ))}
 </div>
 {channel ==="sms" && !hasTwilio && (
 <p className="text-xs text-warning mt-1">
 Configure your Twilio account in SMS Settings first
 </p>
 )}
 </div>

            <div>
              <Label htmlFor="template">Message</Label>
              <Select value={templateId} onValueChange={(v) => setTemplateId(v as CampaignTemplateId)}>
                <SelectTrigger id="template" className="mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(CAMPAIGN_TEMPLATES).map(([id, t]) => (
                    <SelectItem key={id} value={id}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {templateOptions.includes("service") && (
              <div>
                <Label htmlFor="service">Service</Label>
                <Select value={service} onValueChange={setService}>
                  <SelectTrigger id="service" className="mt-1 capitalize"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(CAMPAIGN_SERVICES).map(([id, label]) => (
                      <SelectItem key={id} value={id} className="capitalize">{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {templateOptions.includes("discount") && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="discount">Discount</Label>
                  <Select value={String(discount)} onValueChange={(v) => setDiscount(Number(v))}>
                    <SelectTrigger id="discount" className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CAMPAIGN_DISCOUNTS.map((d) => <SelectItem key={d} value={String(d)}>{d}% off</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="days">Valid for</Label>
                  <Select value={String(days)} onValueChange={(v) => setDays(Number(v))}>
                    <SelectTrigger id="days" className="mt-1"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {CAMPAIGN_DAYS.map((d) => <SelectItem key={d} value={String(d)}>{d} days</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {preview && (
              <div className="rounded-lg border p-3" aria-live="polite">
                <p className="text-xs text-muted-foreground mb-1">Preview</p>
                {channel !== "sms" && (
                  <p className="text-sm font-medium break-words">{businessName}: {preview.title}</p>
                )}
                <p className="text-sm break-words">
                  {channel === "sms" ? `${businessName}: ` : ""}{preview.message}
                </p>
              </div>
            )}

 <div className="bg-muted rounded-lg p-3">
 <div className="flex items-center gap-2 text-sm font-medium mb-1">
 <Users className="w-4 h-4" aria-hidden="true" />
 Recipients
 </div>
 {loadingRecipients ? (
 <p className="text-xs text-muted-foreground">Loading customers...</p>
 ) : (
 <div className="text-xs text-muted-foreground space-y-0.5">
 <p>{recipients.length} total customers &amp; clients</p>
 <p>
 {recipients.filter((r) => r.source ==="imported").length} uploaded clients ·{""}
 {recipients.filter((r) => r.source !=="imported").length} platform customers
 </p>
 {channel ==="push" && (
 <p>{recipients.filter((r) => r.userId).length} with PawBucks accounts</p>
 )}
 {channel ==="sms" && (
 <p>{recipients.filter((r) => r.phone).length} with phone numbers</p>
 )}
 {channel ==="email" && (
 <p>{recipients.filter((r) => r.email).length} with email addresses</p>
 )}
 {excludedCount > 0 && (
 <p>{excludedCount} excluded (do not contact)</p>
 )}
 </div>
 )}
 </div>

 <Button
 className="w-full"
 onClick={handleSend}
 disabled={sending || !preview}
 >
 {sending ?"Sending..." :"Send Campaign"}
 </Button>
 </div>
 </DialogContent>
 </Dialog>

 {/* Twilio Settings Dialog */}
 <Dialog open={showSettings} onOpenChange={setShowSettings}>
 <DialogContent className="max-w-md">
 <DialogHeader>
 <DialogTitle>SMS Settings (Twilio)</DialogTitle>
 </DialogHeader>
 <div className="space-y-4 mt-2">
 <p className="text-sm text-muted-foreground">
 Connect your own Twilio account to send SMS campaigns to your customers.
 Get credentials from{""}
 <a href="https://console.twilio.com" target="_blank" rel="noopener" className="text-primary underline">
 console.twilio.com
 </a>
 </p>
 <div>
 <Label htmlFor="sid">Account SID</Label>
 <Input
 id="sid"
 value={twilioSid}
 onChange={(e) => setTwilioSid(e.target.value)}
 placeholder="AC..."
 />
 </div>
 <div>
 <Label htmlFor="token">Auth Token {hasTwilio &&"(leave blank to keep existing)"}</Label>
 <Input
 id="token"
 type="password"
 value={twilioToken}
 onChange={(e) => setTwilioToken(e.target.value)}
 placeholder="••••••••••"
 />
 </div>
 <div>
 <Label htmlFor="phone">Twilio Phone Number</Label>
 <Input
 id="phone"
 value={twilioPhone}
 onChange={(e) => setTwilioPhone(e.target.value)}
 placeholder="+1234567890"
 />
 </div>
 <Button className="w-full" onClick={handleSaveTwilio} disabled={savingTwilio}>
 {savingTwilio ?"Saving..." : hasTwilio ?"Update Settings" :"Save Settings"}
 </Button>
 </div>
 </DialogContent>
 </Dialog>
   </div>
 </MerchantWorkspaceLayout>
 );
}
