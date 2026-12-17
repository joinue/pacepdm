import { User } from "@/components/icons";
import type { HelpCategory } from "../types";

export const yourAccount: HelpCategory = {
  slug: "your-account",
  title: "Your account",
  blurb: "Your name and picture, light or dark, what you are notified about, and how you sign in.",
  icon: User,
  articles: [
    {
      slug: "profile",
      title: "Your profile and theme",
      summary:
        "Change the name and picture people see beside your work, and switch between light and dark.",
      keywords: [
        "name",
        "display name",
        "avatar",
        "profile picture",
        "photo",
        "dark mode",
        "light mode",
        "theme",
        "match system",
        "email address",
        "role",
      ],
      body: [
        {
          type: "p",
          text: 'Click "Settings" at the bottom of the sidebar, or open your avatar menu at the top right and choose "Profile". The page has two cards: "Profile Picture" and "Account Details".',
        },
        { type: "h2", text: "Your name" },
        {
          type: "steps",
          items: [
            'Under "Account Details", edit the "Name" box.',
            'Click "Save". You see "Name updated".',
          ],
        },
        {
          type: "p",
          text: "Your name is shown wherever you appear: approvals, comments and the audit log. It can be up to 120 characters.",
        },
        {
          type: "p",
          text: "The same card shows your email, your role and the workspace. You cannot change those here. An admin changes your role (see [Users and roles](/help/workspace-admin/users-and-roles)).",
        },
        { type: "h2", text: "Your picture" },
        {
          type: "steps",
          items: [
            'Under "Profile Picture", click "Upload picture" ("Change picture" if you already have one).',
            "Pick a PNG, JPEG, WebP or GIF of up to 10 MB. It is cropped to a square.",
          ],
        },
        {
          type: "p",
          text: 'The picture shows at once and is replaced by the saved copy when the upload finishes. If the server refuses it, your old picture comes back and the reason is shown, for example "That file could not be read as an image. Try a PNG or a JPEG." Click "Remove" to go back to your initials.',
        },
        { type: "h2", text: "Light and dark" },
        {
          type: "p",
          text: 'The theme switches are in the avatar menu itself. "Dark mode" turns the dark theme on or off. "Match system" follows your computer\'s setting instead. Turning "Dark mode" on or off picks a fixed theme, so it also turns "Match system" off. The choice is kept in your browser, so another computer starts from its own setting.',
        },
      ],
      related: ["your-account/notifications", "your-account/signing-in"],
    },
    {
      slug: "notifications",
      title: "Notifications and email",
      summary:
        "Choose which notifications raise a badge in the app and which are emailed, and turn off email from the email itself.",
      keywords: [
        "email",
        "unsubscribe",
        "stop emails",
        "badge",
        "bell",
        "mute",
        "approvals",
        "mentions",
        "reminders",
        "pause",
        "away",
        "out of office",
        "cover",
      ],
      body: [
        {
          type: "p",
          text: 'Click "Settings" at the bottom of the sidebar and pick the "Notifications" tab, or choose "Notifications" from your avatar menu. The "Notifications" card has a row for each kind of notification, with an "In app" and an "Email" tick box. Change the ticks and click "Save preferences".',
        },
        { type: "h2", text: "The kinds" },
        {
          type: "list",
          items: [
            "Approvals: you are asked to approve, or a request you made is decided.",
            "ECOs: an ECO you are involved in changes state, or one is implemented.",
            "Mentions: someone @mentions you in a comment.",
            "File lifecycle: a file you own changes state, or a file is released or made obsolete.",
            "Checkouts: an admin checks in or cancels a checkout you hold.",
            "Updates, Lead times, Issues and Project board, for the parts of the app your workspace uses.",
            "System notices: low-priority announcements from the workspace. Only this one is off by email until you turn it on.",
          ],
        },
        {
          type: "p",
          text: "Rows for a part of the app your workspace has switched off are not shown, because nothing of that kind can arrive.",
        },
        {
          type: "note",
          text: 'Unticking "In app" stops the badge. The notification is still written, already marked read, so it is kept on the Notifications page. If your workspace has turned email off, the card says so and the "Email" boxes cannot be ticked.',
        },
        { type: "h2", text: "Turning email off from an email" },
        {
          type: "p",
          text: 'Every notification email ends with a link such as "Stop approvals emails". It opens a page that asks "Stop approvals emails?" without needing you to sign in. Click "Stop approvals emails" to turn off that kind, or "Stop all notification emails" to turn off every kind. Either way the notifications still appear in the app, and you can tick them back on in your notification settings.',
        },
        { type: "h2", text: "Pausing project board reminders" },
        {
          type: "p",
          text: 'If you can see the project board, the same page has "Project Board Reminders". Set "Pause until" and click "Pause reminders" to stop the weekly reminder for the projects you lead. Pick someone under "Cover (optional)" to send the reminders to them instead. A pause lasts at most 60 days, and deadlines do not move. "Resume now" ends it early.',
        },
      ],
      related: ["your-account/profile", "changes-and-approvals/approve-or-reject"],
    },
    {
      slug: "signing-in",
      title: "Signing in and your password",
      summary:
        "Change your password, reset a forgotten one, sign in through your company's single sign-on, and sign out.",
      keywords: [
        "password",
        "forgot password",
        "reset password",
        "change password",
        "SSO",
        "single sign-on",
        "login",
        "log in",
        "sign out",
        "log out",
        "confirm email",
        "confirmation link",
        "security",
      ],
      body: [
        { type: "h2", text: "Change your password" },
        {
          type: "steps",
          items: [
            'Click "Settings" at the bottom of the sidebar and pick the "Security" tab, or choose "Security" from your avatar menu.',
            'Fill in "Current Password", "New Password" and "Confirm New Password". A password needs at least 8 characters.',
            'Click "Update Password".',
          ],
        },
        {
          type: "p",
          text: 'You stay signed in where you are, and your other devices are signed out. The message reads "Password changed. Your other devices have been signed out." If the current password is wrong you see "Your current password is not right. Your password was not changed." After several wrong tries the message is "Too many attempts. Wait a minute, then try again."',
        },
        { type: "h2", text: "Forgotten password" },
        {
          type: "steps",
          items: [
            'On the sign-in page, click "Forgot password?".',
            'Enter your email and click "Send reset link". The page says a link is on its way if an account uses that address; it does not say whether one does. "Send it again" sends another, and "Use a different email" goes back to the form.',
            'Open the link in the email. You can open it on a different device from the one you asked on. Choose a "New password", type it again under "Confirm new password" and click "Save password". If the link has expired the page says so before you type anything, with a button to send a new one.',
          ],
        },
        { type: "h2", text: "Signing in through your company" },
        {
          type: "p",
          text: 'If your workspace uses single sign-on for your email domain, type your email and click "Sign in" or "Sign in with SSO", or just press Enter: you are not asked for a password. Either way you are sent to your company\'s sign-in page. "Single sign-on is not set up for this email\'s domain. Sign in with your password." means your email\'s domain is not set up for it. People who sign in this way have no PACE password: the Security page says "You sign in through your company, so your password is managed there, not in PACE." See [Single sign-on](/help/workspace-admin/single-sign-on) for the admin side.',
        },
        { type: "h2", text: "Other problems" },
        {
          type: "list",
          items: [
            '"Your email address has not been confirmed yet." Click "Send a new confirmation link" under the message.',
            '"That email and password don\'t match." Check both, or click "Reset your password" under the message. After several wrong tries the message is "Too many attempts. Wait a minute, then try again."',
            'You stay signed in on a device until you sign out there, so there is no "Remember me" box.',
            "An invitation link that has expired cannot be reused. Ask the person who invited you to resend it.",
            'To sign out, open your avatar menu and choose "Sign out".',
          ],
        },
      ],
      related: ["your-account/profile", "getting-started/invite-your-team"],
    },
  ],
};
