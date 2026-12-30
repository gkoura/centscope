# Authentication: first slice

Email/password registration, email verification, sign-in, sign-out, password recovery,
and a server-protected dashboard are implemented. Google/linking
and optional 2FA are the next separate steps.

## Local configuration

Keep these values in `.env.local`, never in source control:

```dotenv
BETTER_AUTH_URL=http://localhost:3000
BETTER_AUTH_SECRET=<a cryptographically random secret of at least 32 characters>
DATABASE_URL_POOLED=<existing PostgreSQL pooled connection string>
DATABASE_URL_UNPOOLED=<existing PostgreSQL direct connection string>
RESEND_API_KEY=<your Resend sending API key>
AUTH_EMAIL_FROM=CentScope <auth@your-verified-domain.example>
```

The application uses CentScope as the sender display name while preserving the
mailbox configured in `AUTH_EMAIL_FROM`, including existing configurations with
an older display name. Do not change a working sender address for the rebrand.

Use a sender on a domain verified in Resend. For initial development, Resend's
`onboarding@resend.dev` test sender can send only to the Resend account owner's
email. Set the same variables for each deployment environment, using its actual
HTTPS origin and a production sender. Restart the dev server after changing env.

The existing auth migration creates `user`, `account`, `session`, and
`verification`; this slice adds no database models or migrations. Do not push the
entire draft domain schema just to enable authentication.

## Public terms and privacy contact

CentScope links to [Terms of Service](https://my-centscope.com/terms) and
[Privacy Policy](https://my-centscope.com/privacy) from the sign-up screen,
account emails, the site footer and Security settings.

1. Create a mailbox or forwarding alias you monitor. Send a test message from
   an outside address and check that you can reply. A verified sender in
   Resend alone does not establish an inbox.
2. Before publishing, check the notices against the actual hosting, database,
   authentication, email and analytics settings. Verify the purposes and legal
   bases, retention periods, processing locations and transfer safeguards.
   Update the revision date when you change the text.
3. Set `CENTSCOPE_OPERATOR_NAME` to the operator’s full name or registered
   business name and `CENTSCOPE_PRIVACY_EMAIL` to the tested address in the
   build environment. Both values are public. Use only details you are ready
   to disclose, even in previews.
4. Rebuild and deploy. Open both links signed out and check the contact and
   email link. A missing name or missing or malformed email keeps the pages
   labelled Draft with a `noindex` directive. Anyone with the URL can still
   read a draft.

The notices describe manual checks and the operator-only bank integration.
Use the monitored inbox for the provider’s data protection contact. Review
the notices again before expanding access or changing data retention.

## Banking access

Only the verified CentScope user whose ID matches the server-side
`ENABLE_BANKING_PRODUCTION_OWNER_ID` can see or use bank connections in preview,
sandbox and live modes. Use the user's ID from the target database.
The ID is the same across devices signed into that account. The same email
in a separate database may have a different ID. No configured ID means
manual balance checks for everyone. Owning a wallet or sharing a financial
account never grants bank access.

## Local bank UI preview

Run `npm run dev` with `BETTER_AUTH_URL=http://localhost:3000` and sign in as
the configured owner. [Connected banks](http://localhost:3000/settings/security#connected-banks)
starts with Aegean Bank and Olive Bank, three sample EUR accounts and
a third bank under **Add bank**. View balances, reconnect or disconnect,
then try a bank wallet in Overview or Transactions. The server keeps preview
connections and wallet links in memory until restart. This preview makes no
provider requests and cannot save checks from sample balances. Manual checks
and other app changes still use the configured database.

Use `BANK_PREVIEW=0 npm run dev` for the provider sandbox. The preview does
not apply to local HTTPS, production builds or Vercel.

## Enable Banking sandbox

Run `pnpm banking:check` from the project root to verify the sandbox
application. The command uses these settings from `.env.local`.

```dotenv
ENABLE_BANKING_PRODUCTION_OWNER_ID=<verified CentScope user ID>
ENABLE_BANKING_APP_ID=<sandbox application UUID>
ENABLE_BANKING_PRIVATE_KEY_PATH=/absolute/path/to/sandbox-key.pem
ENABLE_BANKING_REDIRECT_URL=http://localhost:3000/api/banking/callback
```

Keep the private key outside the repository and restrict it to your user
account with `chmod 600`. Relative paths resolve from the project root.
Keep these variables server-side. The callback URL must match the one in
the Enable Banking control panel exactly, including any trailing slash.

The command signs a five-minute RS256 token locally and calls
[`GET /application`](https://enablebanking.com/docs/api/reference/#get-application).
It checks the application ID, sandbox environment, active status and callback
registration before querying the directory for personal account information
providers in Greece. It exits unsuccessfully if Mock ASPSP is unavailable.
The check does not need a running web server. It verifies registration only
and does not open a consent flow, call the callback or access bank accounts.

### Connect a synthetic account

1. Add synthetic accounts in the Enable Banking control panel under
   [Mock ASPSP](https://enablebanking.com/cp/mock-aspsp). Keep real data out
   of this environment.
2. With `BETTER_AUTH_URL=http://localhost:3000` and the callback above, run
   `BANK_PREVIEW=0 pnpm dev`, sign in with a verified email, then open
   [Settings](http://localhost:3000/settings/security#mock-bank).
3. Choose **Connect bank** and approve the test account in the same
   browser within ten minutes. Choose one day or up to 90 days of read-only
   balance access, subject to the bank’s limit. Settings shows the authorized accounts and expiry
   in Athens time. No wallet balances or check timestamps change.
4. Choose **Disconnect mock bank** to revoke the session through Enable
   Banking and remove its links.

### Storage and renewal

Apply migrations through `20261229110000_multiple_bank_connections` before connecting.
The upgrade keeps existing Revolut links, encrypted grants and expiry dates.
Restart local servers after regenerating the Prisma client.
The sandbox is local only. Both modes store consent privately per
verified user, environment and institution. A single-use callback is bound to the initiating
sign-in. Grants survive subsequent sign-ins and server restarts. Reauthorize
once after upgrading from the old in-memory prototype.

The server encrypts grants with A256GCM through jose. HKDF derives separate
keys per user, application, institution and purpose from `BANK_CONNECTION_SECRET` (at least 32 random bytes). Local development can fall back to `BETTER_AUTH_SECRET`. Keep the chosen
secret stable across restarts. Disconnect before changing that secret or the
application ID, since old grants cannot be decrypted with a new key.

In Overview, choose **Link account** on a bank wallet and select the matching
account. You can also use **Manage wallets → Link bank** or **Manage link**
on the wallet card. Linked wallets automatically show the available balance minus
CentScope’s posted balance. A positive amount means the bank has more.
Expand the comparison to see the account, switch it, unlink it or enter an
amount manually. Expanding **Wallets & details** in Transactions shows just
the difference. An automatic comparison never records a successful manual check.
Use the pencil for cash and **Save match** to record a verified manual match.

The latest bank reading is encrypted with the private connection per account.
Overview, the expanded wallet list and Settings reuse it for at most 15 minutes,
including across reloads. Refresh checks the current link and ledger without
forcing another provider call during that window. The displayed time is the
bank read time. Changes to posted transactions update the difference immediately.
Only the available amount (ITAV) in the wallet currency can be compared.
Booked balances are for reference in Settings. Pending holds can cause differences.

Links are private even on shared accounts. Renewal clears old readings and
restores links only for unique matching provider identities and currencies.
An expired grant stops working immediately and its encrypted data is cleared
on next access.

## Local banks in Greece

Only the designated verified CentScope user can start or use this connection.
Local live banking uses HTTPS on port 3443. Keep the sandbox settings separate. Never add a PEM file to Git or a deployment bundle.

1. Configure these server variables in `.env.local` using your verified user ID.

   ```dotenv
   ENABLE_BANKING_PRODUCTION_OWNER_ID=<verified CentScope user ID>
   ENABLE_BANKING_PRODUCTION_APP_ID=<production application UUID>
   ENABLE_BANKING_PRODUCTION_PRIVATE_KEY_PATH=<path to production PEM>
   ENABLE_BANKING_PRODUCTION_REDIRECT_URL=https://localhost:3443/api/banking/revolut/callback
   ```

2. Check that the production application is active. If needed, use
   [Activate by linking accounts](https://enablebanking.com/docs/api/linked-accounts/)
   in the Enable Banking control panel. Link each personal account you want to
   access, including those at additional banks. Keep the existing application,
   private key and registered callback. The legacy `revolut` URL handles all live
   banks. Each authorization is bound to the bank, login and one-time state.
   Linking limits the accounts the restricted application can use. The app
   still needs its own authorization.
3. With a trusted localhost certificate at `certificates/localhost.pem` and
   matching key at `certificates/localhost-key.pem`, run `pnpm dev:https`.
   This command sets the Better Auth origin for this process. Do not continue
   past a certificate warning. For Google sign-in, register the additional
   OAuth callback `https://localhost:3443/api/auth/callback/google`.
4. Sign in at [HTTPS Settings](https://localhost:3443/settings/security#connected-banks).
   Choose **Add bank**, select the institution and click **Connect bank**. Review the requested accounts and scope and
   approve only the expected read-only access. Return in the same browser
   within ten minutes. Choose one day or up to 90 days. The provider can
   shorten the request. Settings shows the actual expiry in Athens time.
   The app checks the institution and scope. It never requests payments or transaction history.
5. Use **View balances** in Settings or **Link bank** on an Overview wallet
   card. Linked wallets automatically compare the available amount with the
   posted ledger using the 15-minute refresh policy above.
6. Use the selected bank’s **Reconnect** button to renew access or **Disconnect** to
   end the Enable Banking session and remove its wallet links. If the session is lost, review permissions
   with the bank or [Enable Banking](https://enablebanking.com/data-sharing-consents/).
   Restarting alone does not revoke consent.

The selector discovers Greek personal AIS institutions on demand. Banks
requiring additional device headers are omitted by the local client. Each bank
can have one current grant per user, with multiple authorized accounts.
A wallet has one private link per environment. Changing the link replaces the
previous bank account. An expired or disconnected bank never triggers an
automatic switch to another. Only ITAV in the wallet currency is used. If a
bank returns only booked data, use manual entry.

To verify two connections, keep Revolut connected, add Alpha Bank, then
view both balances independently. Check the difference on each linked
wallet from Overview without saving a match. Test disconnection and switching
against disposable accounts to avoid disturbing real links.

## Owner-only banking on Vercel

1. Confirm the production Neon database is separate from development. Review
   pending migrations in the production environment with `pnpm db:status`.
   After approval, apply reviewed migrations with `pnpm db:deploy` and verify
   the status. The build generates the Prisma client but does not migrate data.
2. First deploy without banking credentials. Confirm sign-in works and
   [Terms](https://my-centscope.com/terms) and
   [Privacy](https://my-centscope.com/privacy) load publicly with the correct
   operator and email. Verify `BETTER_AUTH_URL=https://my-centscope.com`.
3. Register a separate Production application for the hosted instance in the
   [Enable Banking control panel](https://enablebanking.com/cp/). Use the exact
   redirect URL below. Keep the localhost application intact. Under restricted
   access, link each personal account to this application first. Store the new
   private key securely outside the repository. Never send it in chat.
4. In the production database, look up the verified operator's ID. Use a
   parameterized query or the Neon table editor to filter by the exact email.
   Do not assume the development ID matches.

   ```sql
   SELECT id FROM "user" WHERE email = $1 AND "emailVerified" = true;
   ```

5. In Vercel → centscope → Settings → Environment Variables, scope all five
   entries to **Production only**. Never use a NEXT_PUBLIC prefix.

   | Variable | Value |
   | --- | --- |
   | `ENABLE_BANKING_PRODUCTION_OWNER_ID` | Verified CentScope user ID in the production database |
   | `ENABLE_BANKING_PRODUCTION_APP_ID` | UUID of the hosted Enable Banking application |
   | `ENABLE_BANKING_PRODUCTION_REDIRECT_URL` | `https://my-centscope.com/api/banking/callback` |
   | `ENABLE_BANKING_PRODUCTION_PRIVATE_KEY` | **Secret** containing the full multiline PEM including header and footer |
   | `BANK_CONNECTION_SECRET` | **Secret** generated once from 32 random bytes, e.g. `openssl rand -hex 32`. Back it up securely. |

   Never set a local key path on Vercel or copy sandbox settings. Keep
   Vercel system variables enabled. The server requires `VERCEL=1`,
   `VERCEL_ENV=production`, a production target when specified, and the exact
   HTTPS hostname. Previews, aliases and unconfigured environments stay manual.
   Keep the encryption secret separate from Better Auth. Never log authorization
   codes, state, signing keys, account numbers or raw provider responses. Review
   hosting and log drain settings for query strings on callback requests.
6. Redeploy Production after saving the configuration. Open
   [Connected banks](https://my-centscope.com/settings/security#connected-banks)
   as the designated owner. Authorize one bank, check its available balance,
   then link the matching wallet in Overview. Repeat for other banks. Do not
   copy development grants into production. Verify a separate user sees manual
   entry only. To disable new access, remove the owner setting and redeploy.
   Disconnect first if you also intend to revoke existing grants. Removing an
   environment variable alone does not revoke consent at the bank.

## Try the flow

1. Run `pnpm dev`, then open `/auth/sign-up`.
2. Register with your own email and a password of 15–128 characters. Password
   managers, paste, and passphrases are supported; no composition rules apply.
3. The UI opens `/auth/verify-email`. No authenticated session is issued yet.
4. Open the emailed verification link within one hour. Verification does not
   automatically sign you in; sign in with your password afterward.
5. `/dashboard` shows your name and email. Its server guard checks both the
   session and email verification before rendering user content.
6. Click **Sign out**. The server session is revoked, client query data is
   cleared, and navigating directly to `/dashboard` requires sign-in again.

Invalid verification links use Better Auth's error handling. A resend control
is available on the verification screen after its cooldown. Unverified password
sign-in also triggers another verification email.

Email sending runs through Better Auth's background-task handler using Next.js
`after`, so it survives the response lifecycle on supported deployments.
Delivery/configuration failures appear in server logs; a successful registration
response alone does not prove email delivery. Verification URLs, recipient
addresses, and provider response bodies are not logged by the sender.

## Boundaries before production

- Better Auth's origin/CSRF checks, password hashing, session cookies, and
  production rate limiting retain their secure defaults. Distributed rate-limit
  storage remains a required production hardening step: the default in-memory
  counter is not shared across Vercel instances.
- Cookie session caching is not enabled; protected pages consult Better Auth's
  server session API. Future actions and API endpoints must enforce their own
  session and resource permissions at their data access boundary.
- Password recovery is available from the sign-in screen. Reset links expire after 30 minutes, are single-use, and revoke all existing sessions after a successful reset. Users sign in again using the new password. Unknown emails receive the same generic success response.
- The copied organization/admin/OAuth-provider components do not enable any
  server plugins. Financial-account and budget roles remain separate server-side
  authorization work.

References: [Better Auth Next.js integration](https://better-auth.com/docs/integrations/next),
[Better Auth UI Next.js integration](https://better-auth-ui.com/docs/shadcn/integrations/nextjs),
[Resend sending API](https://resend.com/docs/api-reference/emails/send-email).

## Google sign-in and linking

Create a **Web application** OAuth client in Google Cloud's Google Auth Platform.
Configure the consent screen/audience; when in testing, add your Google account
as a test user. Set the authorized redirect URI exactly to:

```text
http://localhost:3000/api/auth/callback/google
```

Add the credentials to `.env.local` and restart the dev server:

```dotenv
GOOGLE_CLIENT_ID=<web client ID>
GOOGLE_CLIENT_SECRET=<web client secret>
```

Both values are required before Google buttons appear. Never expose the client
secret through a NEXT_PUBLIC variable. For production, add the actual HTTPS
callback URI and configure the consent audience appropriately.

Test Google from sign-in or sign-up. An existing verified CentScope user with a
matching verified Google email should keep the same identity and financial data.
An unverified local registration must verify its email before automatic linking.
From the dashboard, **Manage sign-in methods** opens `/settings/security` for
explicit linking/unlinking. This first version requires matching emails for
explicit linking too. The final sign-in method cannot be removed. Google-only
users can use password recovery to add a password.

OAuth tokens are encrypted at rest. No additional Google API scopes are requested.
Google consent/callback and account linking must still be verified with real
OAuth credentials; compilation checks do not verify the external flow.

## Account deletion

Settings → Account settings → Danger zone offers permanent account deletion.
The confirmation dialog requests an email; it does not delete data immediately.
The single-use link expires after 30 minutes and requires a session for the same
user. This supports both Google-only and password accounts. Configure
`BETTER_AUTH_URL` to the deployed HTTPS origin and the existing Resend sender.

After Better Auth validates the token, `deleteAccountData` removes recurring
occurrences/rules, transactions (including ledger/spread rows), the user's audit
snapshots, wallet allocations, child/root categories, financial accounts, wallets,
verification records, and the user in one Serializable transaction. Deleting the
user cascades to provider accounts and sessions. Better Auth then clears the
session cookie. A foreign financial reference fails the deletion and rolls the
whole cleanup back; no sharing/ownership transfer is implemented. The current
budget and membership models are unshipped drafts and are not queried here.
No schema changes or migrations are required.

Audit retention during ordinary transaction deletion is unchanged. Full identity
erasure intentionally removes that user's audit snapshots as well.

## Settings: profile, passwords and sessions

`/settings/security` groups profile and read-only verified email under Account,
with password management, Google linking, and active sessions under Security.
Each server-rendered private section authenticates beneath its own Suspense
boundary; the public headings remain prerendered. Account deletion stays at the
bottom in its danger zone.

Profile changes save explicitly and preserve unsaved edits during session
refresh. Password accounts require the current password, enforce the existing
15–128-character policy, and revoke other sessions after a successful change.
Google-only users receive a reset link to set a password; the last sign-in method
cannot be unlinked. Session rows show browser/OS, the current device, sign-in time,
and session refresh time (not precise last activity). Other sessions can be
revoked individually or together; signing out everywhere clears the browser's
workspace cache before navigating to sign-in. Email changes, avatars, passkeys,
and two-factor setup are outside this first settings slice. No migration needed.
