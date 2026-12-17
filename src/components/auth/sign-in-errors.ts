/**
 * What a failed password sign-in tells the person. Supabase's own messages
 * ("Invalid login credentials") are accurate and say nothing about what to do.
 */
export interface SignInProblem {
  message: string;
  /** Offer "Send a new confirmation link". */
  unconfirmed?: boolean;
  /** Offer "Reset your password". */
  offerReset?: boolean;
}

export function explainSignInError(error: { code?: string; message: string }): SignInProblem {
  const { code = "", message } = error;
  if (code === "email_not_confirmed" || /not confirmed/i.test(message)) {
    return { message: "Your email address has not been confirmed yet.", unconfirmed: true };
  }
  if (code === "invalid_credentials" || /invalid login credentials/i.test(message)) {
    return {
      message: "That email and password don't match. Check them and try again.",
      offerReset: true,
    };
  }
  if (/rate.?limit|too many/i.test(code + " " + message)) {
    return { message: "Too many attempts. Wait a minute, then try again." };
  }
  if (code === "user_banned") {
    return { message: "This account has been turned off. Ask your workspace admin." };
  }
  return { message };
}
