# Password reset requests

After a failed password sign-in, Forgot password opens an email request form. It works without SMTP. Requests do not look up accounts or change credentials. Admin notifications link to an admin-only inbox and omit addresses from previews. Submissions are unverified: establish account ownership before using the existing administrator reset action. Repeated requests coalesce for one day; requests expire after 30 days and the scheduled daily maintenance sweep physically deletes expired addresses even if no further requests arrive. Global and per-client limits apply, including private addresses.

New password, passkey and external-provider accounts require a valid email address. Existing accounts can still sign in without one. Android source opens the shared web form; this change does not distribute an APK.
