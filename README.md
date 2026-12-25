# CentScope

Make sense of every cent.

CentScope is a personal finance tracking app built with Next.js and shadcn/ui.

## Adding components

To add components to your app, run the following command:

```bash
npx shadcn@latest add button
```

This will place the ui components in the `components` directory.

## Using components

To use the components in your app, import them as follows:

```tsx
import { Button } from "@/components/ui/button"
```

## Tests

Unit tests live in [`tests/unit`](tests/unit). See the [testing guide](tests/README.md) for coverage, conventions, and commands to run when needed.

### Bulk transaction actions

In Transactions, choose **Select transactions**, tick individual rows or **Select shown**, then open **Bulk actions**. Mark entries Posted/Pending, change their category, move them to another wallet in the same currency, or delete them. Selection applies to the current page and filters, up to 2,000 rows; opening balances remain editable through their wallet. Category changes require all selected entries to be expenses or all income. Wallet moves support expenses/income in one currency; edit transfer endpoints individually.

Recurring entries offer **Only selected occurrences**, **This and future occurrences**, and **All occurrences including past**. Future starts at the earliest selected original scheduled slot in each series. Broader scopes can affect entries outside the visible filters, up to 10,000 transactions. Category/wallet changes also update the template; status changes affect saved copies only, and generated copies remain Pending. Broader deletion stops the series, while individual deletion preserves its exclusion slot.

Every action requires a fresh preview of the affected counts and exact Posted balance changes. Posting Pending FX transfers additionally requires actual sent/received amounts for each transfer. Changes commit together, reject stale previews, retain audits, and support identical retries after an interrupted response. Deletion is permanent and removes both transfer legs together.

### Spread expenses by subcategory

In **Categories**, expand an expense category and edit a subcategory. Set **Default spread** to the payment month or January of the payment year. Choose **6** or **12** months, or enter any duration from 2 to 120 months. Select **Off** to stop applying the default. These settings are shared by the account.

New expenses pick up the default when you choose the subcategory or a matching name suggestion. Under **Extras**, change the schedule or uncheck **Spread over time** for one expense. For a trip booked in advance, keep the payment date and choose January of the travel year as the start month. Changing a default leaves saved transactions and existing repeat schedules alone.

Open a transaction to see its spread period and monthly cost. If the payment repeats, the same card shows the frequency and dates. A range such as €83.33–€83.34 means the first months receive the extra cents.

### Duplicate a transaction

Open a transaction’s details and choose **Duplicate**. Keep the original date or choose **Today**, **Yesterday**, or a calendar date, then choose **Review copy**, adjust any details, then **Create copy**. Expenses, income and transfers keep their amounts, wallets, category, status and notes where applicable. Each copy is a new standalone transaction with Repeat off. A spread expense keeps its month count and starts spreading in the selected month. The original transaction and series stay unchanged; balances change only when you save a Posted copy.

### Recurring transactions

Enable **Repeat** on an expense or income, or edit an existing transaction to start a series. Future copies are created **upfront as Pending**; they never post automatically. The original transaction keeps the date/status you select. Mark each Pending payment Posted when it happens. Dates alone do not affect balances.

Schedules with an end date or occurrence count prepare every scheduled copy (up to 10,000 slots). Open-ended schedules maintain a rolling 12-month window, starting from the first date if it is in the future. Opening the account, transaction list, analysis, or recurring page replenishes that window. No cron job, secret, or background scheduler is needed.

Creation is incremental and retry-safe. The first batch is saved with the original transaction; the page automatically prepares the remaining copies and shows progress. Closing the page stops further requests. Reopening it resumes from the saved cursor. If automatic generation fails, choose **Retry** to resume. Skipped/deleted copies are never recreated.

The editor supports **Only this occurrence**, **This and future occurrences**, and **All occurrences (including past)**. Series edits preserve existing dates, overwrite shared details, and require confirmation because amounts, wallets and Posted/Pending status can change balances. Cadence changes apply only to dates that have not been prepared yet; edit an individual occurrence to change its saved date. Stopping or pausing holds further creation and leaves existing transactions intact. **Skip next** removes the next saved Pending copy, with an audit and retained exclusion slot.


### Wallet transfers

Use **Transfer** in transaction history or on a wallet card. Choose source and destination wallets within the current account. Same-currency transfers use one amount; cross-currency transfers require the exact amount sent and received. Fees are separate expenses. Transfers affect wallet balances, not income or spending, and appear once in history with both endpoints.

Pending FX transfers ask you to confirm actual amounts before posting. Posting/unposting affects both wallets together; dates never change status. Edit preserves each leg’s currency. Repeat prepares future two-sided Pending copies using the existing fixed ending or rolling 12-month window, with Only / This and future / All scopes. Deletion previews both wallet effects, and deleting a wallet removes whole linked transfers while keeping unrelated transactions in the other wallets.

Transfers are limited to wallets in the same financial account. Record money sent from Personal to Home as a categorized expense in Personal and income in Home; these are separate transactions.

### CSV export

In Transactions, open **Transaction tools → Export CSV** to choose an independent export period. The dialog starts at this month, regardless of the period shown on the transactions page. Choose This month, Last month, This year, All time, or a custom range; jump directly using the calendar’s month/year dropdowns, select the start/end days, or type YYYY-MM-DD dates. Both dates are included. Search, wallet(s), category, type and status filters still apply, across all pages. A range with no matching transactions produces a header-only file. Custom export requests require explicit valid start/end dates and reject missing, impossible or reversed ranges rather than substituting another period. All time shows the account’s earliest and latest transaction dates (including Pending/future transactions); the server downloads all matching records at request time, so changes after the preview are included. Empty accounts can download a header-only CSV.

The CSV uses UTF-8 with a BOM, CRLF rows, ISO dates and exact decimal amounts. Its first nine columns follow the import template; additional columns include currency, transfer destination/amount/currency, spread settings, series ID and transaction ID. Expenses use positive payment amounts; opening balances keep their sign. Transfers appear once, always source → destination, even when filtering by the receiving wallet. Posted and Pending are preserved. Export reports do not recreate recurring schedules or spread settings through import, and the importer still does not support transfers/opening balances or this report’s extra columns. Use the sample import template when preparing a re-import. Text cells that could run as spreadsheet formulas receive a leading apostrophe.

Date calendars throughout the app start on Monday and use direct month/year dropdowns alongside the day grid. Expense, income and transfer date fields offer Today and Yesterday shortcuts before the calendar button, using the existing UTC transaction-date convention. Shortcuts preserve the disabled date controls when editing a broader recurring scope. Month-only reporting and expense-spread fields use month/year selectors and retain their YYYY-MM values. Transfer and recurring end-date forms use the shared picker, preserving disabled series dates and recurring minimum-date validation.

Today and Yesterday highlight whenever the selected date matches, including when chosen from the calendar. Wallet inputs use compact name-only choices with the same selection highlight as the transaction wallet filters. They remain on one line on mobile; extra wallets scroll horizontally without a visible scrollbar. Arrow keys select wallets and bring the active choice into view. Transfer source/destination inputs use the same control, preserving currency restrictions when editing.

### All-time reporting

Transactions and Analytics offer **All time** in their period tabs and period-selection dialogs. It includes the full account history without date bounds; transaction search, wallet, category, type and status filters are preserved. Period arrows are disabled in All time, and navigation between Transactions, Analytics and Overview retains the selection. The new-transaction date stays today. Monthly trends has its own All time option, spanning the first payment/allocation month through the last; totals remain exact and the monthly average uses the entire span, including zero months. Existing rolling/year chart ranges remain available.

## Progressive Web App

CentScope is installable from a supported browser on a stable HTTPS origin. Open
**Settings → Install CentScope** for an install button when available, or browser
instructions. The installed app uses the same server, authentication and database
as the website. Verify Google sign-in and email verification/reset links on each
target device after deployment.

The service worker registers only in production (`pnpm build` then `pnpm start`).
It precaches only the public offline document and four icons. Financial API
responses, authenticated HTML, RSC requests, exports and mutations are never
stored by the worker. If a full navigation cannot reach the server, a public
screen offers **Try again** at the original URL. This release needs a connection
to open the workspace and save changes; it does not queue financial writes or
provide offline sign-in. Existing workspace IndexedDB persistence remains separate.

Worker updates wait for the user to choose **Update and reload**, or until all
app tabs are closed. Other open tabs are not automatically reloaded. Finish and
save forms before applying an update. Bump `CACHE_NAME` in `public/sw.js` whenever
its offline document or icons change. Keep the `/sw.js` no-cache response headers.

Verification before release:

- Run `pnpm test:unit`, `pnpm typecheck`, and `pnpm build`.
- In a production browser, inspect `/manifest.webmanifest`, icons, and worker registration.
- Load once online, disconnect, then reload: the offline screen should appear;
  reconnect and choose **Try again** to return to the original route.
- Inspect Cache Storage: only `/offline.html` and `/icons/…` belong in the
  `centscope-public-*` cache. Check APIs and exports remain network-only.
- Test worker updates with two tabs and an unsaved form: no tab should reload
  until its user requests it. Check old public caches are removed.
- Test installed mode on physical iPhone and Android devices: installation,
  sign-in/Google redirects, email links, keyboard, safe areas, import/export and
  session expiry/logout. Desktop emulation cannot verify these device behaviors.
