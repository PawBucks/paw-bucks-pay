import { useState, useEffect, useCallback, useRef } from"react";
import { useNavigate, useSearchParams } from"react-router-dom";
import { supabase } from"@/integrations/supabase/client";
import { SEO } from"@/components/SEO";
import { seoMeta } from"@/lib/seoMeta";
import { Button } from"@/components/ui/button";
import { Input } from"@/components/ui/input";
import { Label } from"@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from"@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from"@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from"@/components/ui/dialog";
import { toast } from"sonner";
import { Eye, EyeOff, KeyRound, CheckCircle2, Loader2, MailCheck } from "lucide-react";
import logo from"@/assets/logo.png";
import { useAuth } from"@/hooks/useAuth";
import { signUpSchema, signInSchema } from"@/lib/validation";
import { ROUTES } from"@/lib/constants";
import { buildAppUrl } from"@/lib/url";
import {
  clearUserAccessCache,
  resolvePostLoginRoute,
} from"@/lib/userAccessCache";
import { Alert, AlertDescription } from"@/components/ui/alert";
import { BiometricLoginButton } from"@/components/BiometricLoginButton";
import { BiometricEnrollPrompt } from"@/components/BiometricEnrollPrompt";
import { loadScanDraft } from "@/lib/petScan";

const Auth = () => {
 const navigate = useNavigate();
 const [searchParams] = useSearchParams();
 const inviteToken = searchParams.get("invite");
 const redirectUrl = searchParams.get("redirect"); // Support redirect after auth
 const roleParam = searchParams.get("role") as"pet_owner" |"merchant" |"vet" | null;
 const { user } = useAuth();
 const [isLoading, setIsLoading] = useState(false);
  // Guard against duplicate redirects: handleSignIn AND the user-watching
  // useEffect can both fire concurrently after onAuthStateChange. Whichever
  // wins races against the other and a stale profile fetch could send a
  // merchant to /dashboard. Once we kick off a redirect, lock it in.
  const redirectInFlight = useRef(false);
 // Map vet role to merchant for database storage, but track original role for redirect
 const [userType, setUserType] = useState<"pet_owner" |"merchant">(
 roleParam ==="vet" ?"merchant" : (roleParam ||"pet_owner")
 );
 const [signupRole, setSignupRole] = useState<"pet_owner" |"merchant" |"vet" | null>(roleParam);
 const refParam = searchParams.get("ref");
 const [referralCode, setReferralCode] = useState(refParam ||"");
 const [showSignInPassword, setShowSignInPassword] = useState(false);
 const [showSignUpPassword, setShowSignUpPassword] = useState(false);
 const [showConfirmPassword, setShowConfirmPassword] = useState(false);
 const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
 const [resetEmail, setResetEmail] = useState("");
 const [isResetting, setIsResetting] = useState(false);
 const [inviteInfo, setInviteInfo] = useState<{ ownerName: string } | null>(null);
 const [biometricEnroll, setBiometricEnroll] = useState<{ open: boolean; email: string; password: string }>({
 open: false, email:"", password:"",
 });

  // Set once an account exists but its email is not confirmed yet: shows the "check your inbox" step.
  const [awaitingConfirm, setAwaitingConfirm] = useState<{ email: string; password: string; emailSent: boolean } | null>(null);
  const [resending, setResending] = useState(false);

  const handleResendConfirmation = async () => {
    if (!awaitingConfirm) return;
    setResending(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-signup-confirmation", {
        body: { action: "resend", email: awaitingConfirm.email, password: awaitingConfirm.password, redirectUrl: buildAppUrl("/") },
      });
      const payload = data as { success?: boolean; alreadyConfirmed?: boolean; error?: unknown } | null;
      if (payload?.alreadyConfirmed) {
        toast.success("Your email is already confirmed. Please sign in.");
        setAwaitingConfirm(null);
        return;
      }
      if (error || !payload?.success) {
        toast.error(typeof payload?.error === "string" ? payload.error : "We couldn't send the link. Please try again in a few minutes.");
        return;
      }
      setAwaitingConfirm((prev) => (prev ? { ...prev, emailSent: true } : prev));
      toast.success("We sent a new confirmation link. Check your inbox.");
    } catch {
      toast.error("We couldn't send the link. Please try again in a few minutes.");
    } finally {
      setResending(false);
    }
  };

  // Phone OTP verification state
  const [phoneInput, setPhoneInput] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
  const [phoneVerificationToken, setPhoneVerificationToken] = useState<string | null>(null);
  const [otpRequestId, setOtpRequestId] = useState<string | null>(null);

  // Reset OTP state if user edits phone after verifying / sending
  useEffect(() => {
    if (verifiedPhone && verifiedPhone !== phoneInput) {
      setVerifiedPhone(null);
      setPhoneVerificationToken(null);
      setOtpSent(false);
      setOtpCode("");
    }
  }, [phoneInput, verifiedPhone]);

  const handleSendOtp = async () => {
    if (!phoneInput.trim()) {
      toast.error("Enter a phone number first");
      return;
    }
    setSendingOtp(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-phone-otp", {
        body: { phone: phoneInput },
      });
      const payload = data as any;
      // FunctionsHttpError exposes the response body on .context
      let serverMessage: string | undefined = payload?.error;
      if (!serverMessage && error && (error as any).context?.json) {
        try {
          const body = await (error as any).context.json();
          serverMessage = body?.error;
        } catch (_) { /* ignore */ }
      }
      if (error || serverMessage || payload?.success === false) {
        toast.error(serverMessage || error?.message || "Could not send code");
        return;
      }
      setOtpRequestId(payload?.request_id ?? null);
      setOtpSent(true);
      toast.success("Verification code sent to your phone");
    } catch (err: any) {
      toast.error(err?.message || "Could not send code");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!/^\d{6}$/.test(otpCode)) {
      toast.error("Enter the 6-digit code");
      return;
    }
    setVerifyingOtp(true);
    try {
      const { data, error } = await supabase.functions.invoke("verify-phone-otp", {
        body: { phone: phoneInput, code: otpCode, ...(otpRequestId ? { request_id: otpRequestId } : {}) },
      });
      const payload = data as any;
      if (error || payload?.error || !payload?.verification_token) {
        toast.error(payload?.error || error?.message || "Verification failed");
        return;
      }
      setVerifiedPhone(phoneInput);
      setPhoneVerificationToken(payload.verification_token);
      toast.success("Phone number verified");
    } catch (err: any) {
      toast.error(err?.message || "Verification failed");
    } finally {
      setVerifyingOtp(false);
    }
  };

 // Show banned notice if redirected here after a forced sign-out
 useEffect(() => {
 if (searchParams.get("banned") ==="1") {
 toast.error("Your account has been restricted. Contact support for assistance.");
 }
 }, [searchParams]);


 useEffect(() => {
 const loadInviteInfo = async () => {
 if (!inviteToken) return;
 
 try {
 const { data: invite } = await supabase
 .from("shared_account_members")
 .select("owner_id, status")
 .eq("invite_token", inviteToken)
 .eq("status","pending")
 .maybeSingle();

 if (invite) {
 const { data: ownerProfile } = await supabase
 .from("profiles")
 .select("full_name, email")
 .eq("id", invite.owner_id)
 .single();

 setInviteInfo({
 ownerName: ownerProfile?.full_name || ownerProfile?.email ||"A PawBucks member",
 });
 }
 } catch (err) {
 console.warn("Failed to load invite info:", err);
 }
 };

 loadInviteInfo();
 }, [inviteToken]);

 // Helper function to accept invite after authentication
 const acceptInviteIfPresent = useCallback(async (userId: string, userEmail: string) => {
 if (!inviteToken) return;

 try {
 // Find the invitation by token
 const { data: invite, error: findError } = await supabase
 .from("shared_account_members")
 .select("id, member_email, status")
 .eq("invite_token", inviteToken)
 .eq("status","pending")
 .maybeSingle();

 if (findError || !invite) {
 console.warn("Invite not found or already used:", findError);
 return;
 }

 // Accept the invitation - update with user's ID and mark as accepted
 const { error: acceptError } = await supabase
 .from("shared_account_members")
 .update({
 member_id: userId,
 member_email: userEmail.toLowerCase(),
 status:"accepted",
 accepted_at: new Date().toISOString(),
 })
 .eq("id", invite.id);

 if (acceptError) {
 console.error("Failed to accept invitation:", acceptError);
 toast.error("Failed to join the shared account. Please try accepting from your dashboard.");
 } else {
 toast.success("You've joined the shared PawBucks account!", {
 description:"You now have access to the shared wallet.",
 duration: 5000,
 });
 }
 } catch (err) {
 console.error("Error accepting invite:", err);
 }
 }, [inviteToken]);

 // Helper function to redirect user based on their actual stored role/type.
 // The /auth?role=… query controls auth page presentation and signup intent only;
 // it must never override an existing account's resolved persona at sign-in.
 const redirectBasedOnRole = useCallback(async (
    userId: string,
    userTypeOverride?:"pet_owner" |"merchant",
    isVetSignup?: boolean,
 ) => {
    // Single-flight guard — ignore concurrent calls.
    if (redirectInFlight.current) return;
    redirectInFlight.current = true;
    try {
 // If there's a redirect URL specified, use it (e.g., returning to invoice payment)
 if (redirectUrl) {
 navigate(redirectUrl);
 return;
 }

 // If signing up as a vet, redirect to vet onboarding
 if (isVetSignup) {
 navigate("/vet-onboarding");
 return;
 }

 // If we have a user type override (from signup), use it
 if (userTypeOverride) {
 if (userTypeOverride ==="merchant") {
 // Check if they already have a merchant record (returning merchant)
 const { data: merchantData } = await supabase
 .from("merchants")
 .select("id")
 .eq("user_id", userId)
 .maybeSingle();

 if (merchantData) {
 navigate(ROUTES.MERCHANT_DASHBOARD);
 } else {
 // New merchant — send to onboarding first
 navigate("/merchant-onboarding");
 }
 } else {
 // Invited users skip pet profile creation - go straight to dashboard
 if (inviteToken) {
 navigate(ROUTES.DASHBOARD);
 } else {
 // Regular pet owners go to create pet profile as first onboarding step
 navigate("/create-pet-profile");
 }
 }
 return;
 }

      // AUTHORITATIVE persona resolution via the unified access-info RPC.
      // We invalidate the cache first so a freshly signed-in user always
      // gets fresh role/type/capability data — never a stale pet-owner
      // entry from a prior session.
      clearUserAccessCache(userId);
      try {
        const route = await resolvePostLoginRoute(userId);

        // Merchants without a merchants row need to finish onboarding first.
        if (route === ROUTES.MERCHANT_DASHBOARD) {
          const [{ data: merchantData }, { data: vetRow }] = await Promise.all([
            supabase.from("merchants").select("id").eq("user_id", userId).maybeSingle(),
            supabase.from("partner_vets").select("id").eq("user_id", userId).maybeSingle(),
          ]);
          if (vetRow) {
            navigate(ROUTES.MERCHANT_DASHBOARD);
            return;
          }
          if (merchantData) {
            navigate(ROUTES.MERCHANT_DASHBOARD);
            return;
          }
          // No business record yet: honour the signup intent so a veterinary
          // practice never lands in the generic merchant onboarding form.
          const { data: authUser } = await supabase.auth.getUser();
          const intent = (authUser?.user?.user_metadata as Record<string, unknown> | undefined)?.signup_intent;
          navigate(intent === "vet" ?"/vet-onboarding" :"/merchant-onboarding");
          return;
        }

        navigate(route);
      } catch (err) {
        console.error("Post-login route resolution failed:", err);
        // FAIL SAFE: do NOT silently send merchants/admins to /dashboard.
        // Stay on /auth so a refresh re-runs the resolver with a clean cache.
        toast.error("Could not load your account. Please try again.");
      }
    } finally {
      // Release the lock on the next tick so navigation has time to commit.
      setTimeout(() => { redirectInFlight.current = false; }, 0);
    }
  }, [navigate, redirectUrl, inviteToken]);

 // Redirect already-logged-in users
 useEffect(() => {
  if (user) {
   redirectBasedOnRole(user.id, undefined, false);
  }
 }, [user, redirectBasedOnRole, roleParam]);

 const handleSignUp = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 setIsLoading(true);

 const formData = new FormData(e.currentTarget);
 const email = formData.get("email") as string;
 const password = formData.get("password") as string;
 const confirmPassword = formData.get("confirmPassword") as string;
 const fullName = formData.get("fullName") as string;
  const phone = phoneInput;

 try {
 // Check if passwords match
 if (password !== confirmPassword) {
 toast.error("Passwords do not match");
 setIsLoading(false);
 return;
 }

   // Phone OTP verification temporarily disabled.

 // Validate input
 const validatedData = signUpSchema.parse({
 email,
 password,
 fullName,
 phone,
 referralCode: referralCode ||"",
 });

 const redirectUrl = buildAppUrl("/");
 
 // Branded signup: edge function creates the user and sends a Resend-branded
 // confirmation email from noreply@pawbucks.app (bypasses default sender).
 const { data: fnData, error: fnInvokeError } = await supabase.functions.invoke("send-signup-confirmation", {
 body: {
 email: validatedData.email,
 password: validatedData.password,
 fullName: validatedData.fullName,
 userType,
 phone: validatedData.phone,
 referralCode: validatedData.referralCode || undefined,
 signupIntent: signupRole ==="vet" ?"vet" : undefined,
 redirectUrl,
 },
 });

 const fnErrMsg = (fnData as any)?.error || (fnInvokeError as any)?.message;
 if (fnErrMsg) {
 const msg = String(fnErrMsg);
 if (/already|registered|exists/i.test(msg)) {
 toast.error("An account with this email already exists. Please sign in instead.");
 } else if (/rate limit|too many/i.test(msg)) {
 toast.error("Too many attempts. Please wait a few minutes and try again.");
 } else if (/network|fetch/i.test(msg)) {
 toast.error("Network error. Please check your internet connection and try again.");
 } else if (/invalid email/i.test(msg)) {
 toast.error("Please enter a valid email address.");
 } else {
 toast.error(`Sign up failed: ${msg}`);
 }
 console.error("Sign up error:", fnErrMsg);
 return;
 }

 const emailSent = (fnData as any)?.emailSent !== false;
 setAwaitingConfirm({ email: validatedData.email, password: validatedData.password, emailSent });
 if (emailSent) {
 toast.success("Account created! Check your inbox to confirm your email before signing in.");
 } else {
 toast.error("Account created, but we couldn't send the confirmation email. Send it again below.");
 }
 } catch (error: any) {
 if (error.errors) {
 // Zod validation error
 toast.error(error.errors[0]?.message ||"Invalid input");
 } else if (error.message) {
 // Supabase or other error with message
 toast.error(`Error: ${error.message}`);
 } else {
 toast.error("An unexpected error occurred. Please try again.");
 }
 console.error("Sign up error:", error);
 } finally {
 setIsLoading(false);
 }
 };

 const handleSignIn = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 setIsLoading(true);

 const formData = new FormData(e.currentTarget);
 const email = formData.get("email") as string;
 const password = formData.get("password") as string;

 try {
 // Validate input
 const validatedData = signInSchema.parse({
 email,
 password,
 });

  const { data: signInData, error } = await supabase.auth.signInWithPassword({
  email: validatedData.email,
  password: validatedData.password,
  });

  if (error) {
  // Fire-and-forget: do NOT block the user on the auth-log edge function.
  supabase.functions.invoke("log-auth-event", {
  body: {
  event_type:"login",
  email: validatedData.email,
  success: false,
  failure_reason: error.message,
  },
  }).catch((e) => console.warn("log-auth-event failed:", e));
  throw error;
  }

  // Fire-and-forget: success log should never delay the redirect.
  supabase.functions.invoke("log-auth-event", {
  body: {
  event_type:"login",
  email: validatedData.email,
  success: true,
  },
  }).catch((e) => console.warn("log-auth-event failed:", e));

  // Use the user returned directly by signInWithPassword — no extra getSession() roundtrip.
  const loggedInUser = signInData?.user ?? null;

  // Accept invitation in background — don't block the redirect.
  if (loggedInUser && inviteToken) {
  acceptInviteIfPresent(loggedInUser.id, validatedData.email)
  .catch((e) => console.warn("acceptInviteIfPresent failed:", e));
  }

  toast.success("Signed in successfully!");

  // Defer biometric enrollment check — never block redirect on a dynamic import.
  setTimeout(() => {
  import("@/services/biometricAuth").then(async ({ isNativePlatform, isBiometricAvailable: checkBio, isBiometricEnabled: bioEnabled }) => {
  if (!isNativePlatform()) return;
  const { available } = await checkBio();
  if (available && !bioEnabled()) {
  setBiometricEnroll({ open: true, email: validatedData.email, password: validatedData.password });
  }
  }).catch(() => {});
  }, 0);

  if (loggedInUser) {
  // If there's a specific redirect URL, use it (e.g., invoice payment)
  if (redirectUrl) {
  navigate(redirectUrl);
  } else if (inviteToken) {
  // If they joined via invite, go directly to dashboard
  navigate(ROUTES.DASHBOARD);
  } else {
    await redirectBasedOnRole(loggedInUser.id, undefined, false);
  }
  } else {
  navigate(redirectUrl || ROUTES.DASHBOARD);
  }
 } catch (error: any) {
 if (error.errors) {
 // Zod validation error
 toast.error(error.errors[0]?.message ||"Invalid input");
 } else if (error.code === "email_not_confirmed" || /not confirmed/i.test(error.message || "")) {
 // Right password, but the confirmation link was never opened.
 setAwaitingConfirm({ email: email.trim(), password, emailSent: true });
 toast.error("Please confirm your email before signing in.");
 } else {
 toast.error("Failed to sign in. Please check your credentials.");
 }
 console.error("Sign in error:", error);
 } finally {
 setIsLoading(false);
 }
 };

 const handleForgotPassword = async (e: React.FormEvent<HTMLFormElement>) => {
 e.preventDefault();
 
 const trimmedEmail = resetEmail.trim().toLowerCase();
 
 // Validate email format
 const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
 if (!trimmedEmail || !emailRegex.test(trimmedEmail)) {
 toast.error("Please enter a valid email address");
 return;
 }
 
 setIsResetting(true);

 try {
 // Use our custom edge function to send password reset email with proper link
 const redirectUrl = buildAppUrl("/auth/callback?type=recovery");
 
 console.log("Requesting password reset for:", trimmedEmail,"redirectTo:", redirectUrl);
 
 const { data, error } = await supabase.functions.invoke("send-password-reset", {
 body: {
 email: trimmedEmail,
 redirectUrl: redirectUrl,
 },
 });

 if (error) {
 console.error("Password reset API error:", error);
 throw error;
 }

 // Always show success message for security (prevents email enumeration)
 toast.success("If an account exists with this email, you'll receive a password reset link shortly.");
 setForgotPasswordOpen(false);
 setResetEmail("");
 } catch (error: any) {
 console.error("Password reset error:", error);
 // Still show success message to prevent email enumeration attacks
 toast.success("If an account exists with this email, you'll receive a password reset link shortly.");
 setForgotPasswordOpen(false);
 setResetEmail("");
 } finally {
 setIsResetting(false);
 }
 };

 return (
 <>
 <SEO 
 title={seoMeta.auth.title}
 description={seoMeta.auth.description}
 keywords={[...seoMeta.auth.keywords]}
 canonical={seoMeta.auth.canonical}
 />
 <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-background relative">
 <div className="fixed inset-0 bg-[var(--gradient-hero)] pointer-events-none" />
 <div className="absolute left-4 top-0 pt-safe z-20">
 <Button
 variant="ghost"
 onClick={() => navigate("/")}
 className="gap-2 text-muted-foreground"
 >
 <span className="h-4 w-4" aria-hidden="true">🏠</span>
 Back
 </Button>
 </div>
 
 <div className="relative z-10 w-full max-w-md space-y-5">
 <div className="text-center space-y-3">
 <div className="flex justify-center">
 <img 
 src={logo} 
 alt="PawBucks Logo" 
 className="h-20 sm:h-24 w-auto object-contain"
 />
 </div>
 <div>
 <h1 className="text-2xl font-bold text-foreground tracking-tight">Welcome to PawBucks</h1>
 <p className="text-muted-foreground text-sm mt-1">
 The trusted platform for pet owners &amp; businesses
 </p>
 </div>
 <div className="flex flex-col items-center gap-1 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:justify-center sm:gap-x-4">
 <span className="inline-flex items-center gap-1 whitespace-nowrap">
 <span className="w-3 h-3 text-primary" aria-hidden="true">🔒</span>
 <span>
 Payments by{""}
 <a
 href="https://stripe.com"
 target="_blank"
 rel="noopener noreferrer"
 className="underline hover:text-primary"
 >
 Stripe
 </a>
 </span>
 </span>
       <span aria-hidden="true" className="hidden sm:inline text-muted-foreground">•</span>
 <span className="whitespace-nowrap">PawBucks, Inc. · Los Angeles, CA</span>
 </div>
 <div className="flex items-center justify-center gap-x-3 text-xs text-muted-foreground">
 <a href="/about" className="underline hover:text-primary">About</a>
       <span aria-hidden="true" className="text-muted-foreground">•</span>
 <a href="mailto:Legal@PawBucks.app" className="underline hover:text-primary">Contact</a>
 </div>
 </div>

 <Card className="shadow-[var(--shadow-large)] border-border/50">
 <CardContent className="pt-6">
 {/* Show invite banner if accessing via invite link */}
 {inviteInfo && (
 <Alert className="mb-4 bg-warning/10 border-warning/20">
 <span className="h-4 w-4 text-warning" aria-hidden="true">👥</span>
 <AlertDescription className="text-warning">
 <strong>{inviteInfo.ownerName}</strong> has invited you to share their PawBucks account! 
 Sign up or sign in to accept the invitation automatically.
 </AlertDescription>
 </Alert>
 )}
 
 {awaitingConfirm ? (
 <div className="space-y-4 py-2 text-center" role="status">
 <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
 <MailCheck className="h-7 w-7" aria-hidden="true" />
 </div>
 <h2 className="text-xl font-semibold tracking-tight">Confirm your email</h2>
 <p className="text-sm text-muted-foreground">
 {awaitingConfirm.emailSent ? "We sent a confirmation link to" : "We couldn't send the confirmation link to"}{" "}
 <span className="break-all font-medium text-foreground">{awaitingConfirm.email}</span>.
 {awaitingConfirm.emailSent ? " Open it to finish setting up your account." : " Send it again to finish setting up your account."}
 </p>
 {loadScanDraft() && (
 <p className="rounded-2xl border border-primary/20 bg-primary/5 p-3 text-sm">
 Your pet's photo scan is saved on this device. Open the link here and the profile will be filled in for you.
 </p>
 )}
 <p className="text-xs text-muted-foreground">It can take a minute to arrive. Check your spam or promotions folder too.</p>
 <Button type="button" className="w-full" onClick={handleResendConfirmation} disabled={resending}>
 {resending ? "Sending..." : "Send the link again"}
 </Button>
 <Button type="button" variant="ghost" className="w-full" onClick={() => setAwaitingConfirm(null)}>
 Back to sign in
 </Button>
 </div>
 ) : (
 <Tabs defaultValue={inviteToken || refParam || searchParams.get("mode") === "signup" ?"signup" :"signin"} className="w-full">
 <TabsList className="grid w-full grid-cols-2 mb-6">
 <TabsTrigger value="signin" className="text-sm sm:text-base">Sign In</TabsTrigger>
 <TabsTrigger value="signup" className="text-sm sm:text-base">Sign Up</TabsTrigger>
 </TabsList>
 
 <TabsContent value="signin">
 <form onSubmit={handleSignIn} className="space-y-4">
 <div className="space-y-2">
 <Label htmlFor="signin-email">Email Address</Label>
 <Input 
 id="signin-email" 
 name="email" 
 type="email" 
 placeholder="your@email.com"
 autoComplete="email"
 required 
 />
 </div>
 <div className="space-y-2">
 <Label htmlFor="signin-password">Password</Label>
 <div className="relative">
 <Input 
 id="signin-password" 
 name="password" 
 type={showSignInPassword ?"text" :"password"}
 placeholder="Enter your password"
 autoComplete="current-password"
 required 
 className="pr-10"
 />
 <Button
 type="button"
 variant="ghost"
 size="sm"
 className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
 onClick={() => setShowSignInPassword(!showSignInPassword)}
 aria-label={showSignInPassword ?"Hide password" :"Show password"}
 >
 {showSignInPassword ? (
 <EyeOff className="h-4 w-4 text-muted-foreground" />
 ) : (
 <Eye className="h-4 w-4 text-muted-foreground" />
 )}
 </Button>
 </div>
 </div>
 <Button 
 type="submit" 
 className="w-full" 
 disabled={isLoading}
 aria-label="Sign in to your account"
 >
 {isLoading ?"Signing in..." :"Sign In"}
 </Button>

 <BiometricLoginButton
 isLoading={isLoading}
 onCredentialsRetrieved={async (email, password) => {
 setIsLoading(true);
 try {
 const { error } = await supabase.auth.signInWithPassword({ email, password });
 if (error) throw error;
 toast.success("Signed in successfully!");
 const { data: sessionData } = await supabase.auth.getSession();
 const loggedInUser = sessionData?.session?.user;
 if (loggedInUser) {
   await redirectBasedOnRole(loggedInUser.id, undefined, false);
 } else {
 navigate(ROUTES.DASHBOARD);
 }
 } catch {
 toast.error("Biometric login failed. Please sign in manually.");
 } finally {
 setIsLoading(false);
 }
 }}
 />

 
 <Dialog open={forgotPasswordOpen} onOpenChange={setForgotPasswordOpen}>
 <DialogTrigger asChild>
 <Button
 type="button"
 variant="link"
 className="w-full text-sm text-muted-foreground hover:text-primary"
 >
 <KeyRound className="h-4 w-4 mr-2" />
 Forgot Password?
 </Button>
 </DialogTrigger>
 <DialogContent>
 <DialogHeader>
 <DialogTitle>Reset Your Password</DialogTitle>
 <DialogDescription>
 Enter your email address and we'll send you a link to reset your password.
 </DialogDescription>
 </DialogHeader>
 <form onSubmit={handleForgotPassword} className="space-y-4">
 <div className="space-y-2">
 <Label htmlFor="reset-email">Email Address</Label>
 <Input
 id="reset-email"
 type="email"
 placeholder="your@email.com"
 value={resetEmail}
 onChange={(e) => setResetEmail(e.target.value)}
 required
 />
 </div>
 <div className="flex gap-3">
 <Button
 type="button"
 variant="outline"
 onClick={() => setForgotPasswordOpen(false)}
 className="flex-1"
 >
 Cancel
 </Button>
 <Button
 type="submit"
 className="flex-1"
 disabled={isResetting}
 >
 {isResetting ?"Sending..." :"Send Reset Link"}
 </Button>
 </div>
 </form>
 </DialogContent>
 </Dialog>
 </form>
 </TabsContent>

 <TabsContent value="signup">
 <form onSubmit={handleSignUp} className="space-y-4">
 <div className="space-y-2">
 <Label htmlFor="fullName">Full Name</Label>
 <Input 
 id="fullName" 
 name="fullName" 
 placeholder="John Doe"
 autoComplete="name"
 required 
 />
 </div>
 <div className="space-y-2">
 <Label htmlFor="signup-email">Email Address</Label>
 <Input 
 id="signup-email" 
 name="email" 
 type="email" 
 placeholder="your@email.com"
 autoComplete="email"
 required 
 />
 </div>
 <div className="space-y-2">
 <Label htmlFor="phone">Phone Number</Label>
  <Input
    id="phone"
    name="phone"
    type="tel"
    placeholder="(555) 123-4567"
    autoComplete="tel"
    required
    value={phoneInput}
    onChange={(e) => setPhoneInput(e.target.value)}
  />
 </div>
 <div className="space-y-2">
 <Label htmlFor="signup-password">Password</Label>
 <div className="relative">
 <Input 
 id="signup-password" 
 name="password" 
 type={showSignUpPassword ?"text" :"password"}
 placeholder="Create a strong password"
 autoComplete="new-password"
 minLength={6}
 required 
 className="pr-10"
 />
 <Button
 type="button"
 variant="ghost"
 size="sm"
 className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
 onClick={() => setShowSignUpPassword(!showSignUpPassword)}
 aria-label={showSignUpPassword ?"Hide password" :"Show password"}
 >
 {showSignUpPassword ? (
 <EyeOff className="h-4 w-4 text-muted-foreground" />
 ) : (
 <Eye className="h-4 w-4 text-muted-foreground" />
 )}
 </Button>
 </div>
 </div>
 <div className="space-y-2">
 <Label htmlFor="confirm-password">Confirm Password</Label>
 <div className="relative">
 <Input 
 id="confirm-password" 
 name="confirmPassword" 
 type={showConfirmPassword ?"text" :"password"}
 placeholder="Re-enter your password"
 autoComplete="new-password"
 minLength={6}
 required 
 className="pr-10"
 />
 <Button
 type="button"
 variant="ghost"
 size="sm"
 className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
 onClick={() => setShowConfirmPassword(!showConfirmPassword)}
 aria-label={showConfirmPassword ?"Hide password" :"Show password"}
 >
 {showConfirmPassword ? (
 <EyeOff className="h-4 w-4 text-muted-foreground" />
 ) : (
 <Eye className="h-4 w-4 text-muted-foreground" />
 )}
 </Button>
 </div>
 </div>
 {/* Only show account type selection if no role was passed via URL */}
 {!roleParam && (
 <div className="space-y-2">
 <Label>Account Type</Label>
 <div className="grid grid-cols-2 gap-3">
 <Button
 type="button"
 variant={userType ==="pet_owner" ?"default" :"outline"}
 onClick={() => setUserType("pet_owner")}
 className="flex-1"
 aria-pressed={userType ==="pet_owner"}
 >
 Pet Owner
 </Button>
 <Button
 type="button"
 variant={userType ==="merchant" ?"default" :"outline"}
 onClick={() => setUserType("merchant")}
 className="flex-1"
 aria-pressed={userType ==="merchant"}
 >
 Merchant
 </Button>
 </div>
 </div>
 )}
 {/* Show which account type is being created when role is pre-selected */}
 {roleParam && (
 <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
 <p className="text-sm text-center font-medium">
 Creating a <span className="text-primary capitalize">{roleParam ==="pet_owner" ?"Pet Owner" : roleParam ==="vet" ?"Veterinarian" :"Merchant"}</span> account
 </p>
 </div>
 )}
          <div className="space-y-2 animate-fade-in">
            <Label htmlFor="referralCode">Referral Code (Optional)</Label>
            <Input 
              id="referralCode" 
              name="referralCode" 
              placeholder="Enter a referral code"
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
              maxLength={8}
              aria-describedby="referral-help"
            />
            <p id="referral-help" className="text-xs text-muted-foreground">
              {userType === "pet_owner"
                ? "Join with a code and get 10,000 PawBucks added to your wallet."
                : "Joining with a code rewards the member who referred you."}
            </p>
          </div>

 <Button 
 type="submit" 
 className="w-full" 
   disabled={isLoading}
 aria-label="Create your PawBucks account"
 >
 {isLoading ?"Creating account..." :"Create Account"}
 </Button>
 </form>
 </TabsContent>
 </Tabs>
 )}
 
 {/* Footer trust text */}
 <p className="text-xs text-center text-muted-foreground mt-4 pb-2">
 Your data is protected with bank-grade encryption
 </p>
 </CardContent>
 </Card>
 </div>
 </div>

 <BiometricEnrollPrompt
 email={biometricEnroll.email}
 password={biometricEnroll.password}
 open={biometricEnroll.open}
 onClose={() => setBiometricEnroll(prev => ({ ...prev, open: false }))}
 />
 </>
 );
};

export default Auth;