import Link from "next/link"
import { MetricsPreference } from "@/components/site/site-metrics"
import { LegalDocument, legalMetadata } from "../_components/legal-document"

const title = "Privacy Policy"
export const metadata = legalMetadata(
    "/privacy",
    title,
    "How CentScope uses and stores your financial records, who can see them and how to manage your privacy choices."
)

export default function PrivacyPage() {
    return (
        <LegalDocument
            title={title}
            summary="You choose which financial records to enter and which accounts to share. This policy explains what CentScope stores, why it needs the information and how you can manage it."
            sections={[
                {
                    id: "data",
                    title: "What you provide",
                    content: (
                        <>
                            <p>
                                <strong>Sign-in.</strong> CentScope needs your
                                name, verified email and a sign-in method to
                                provide an account. Password sign-in stores a
                                password hash. If you choose Google, Google
                                supplies your profile details and account
                                identifier. CentScope stores the account link
                                and encrypted sign-in tokens.
                            </p>
                            <p>
                                <strong>Financial records.</strong> You choose
                                what to record, including wallet names,
                                currencies, balances, transactions, notes,
                                categories, budgets and recurring payments. When
                                you import a CSV file, your browser previews it
                                and sends its contents to the server for
                                validation and import.
                            </p>
                            <p>
                                <strong>Wallet checks.</strong> You can enter a
                                bank balance or cash count manually. Your draft
                                stays in the active tab. When you finish, the
                                server verifies the amount and stores the latest
                                successful match, currency and time for you and
                                that wallet. Your saved checks are private, even
                                for shared wallets.
                            </p>
                        </>
                    ),
                },
                {
                    id: "banking",
                    title: "Private bank connections",
                    content: (
                        <>
                            <p>
                                Only the operator’s designated account can
                                connect to supported banks in Greece. With the
                                operator’s permission, CentScope requests
                                account details and balances through Enable
                                Banking for up to 90 days to compare a wallet
                                with the bank’s available balance. CentScope
                                does not request transaction history or initiate
                                payments.
                            </p>
                            <p>
                                The CentScope server receives account details,
                                which may include IBANs. CentScope encrypts the
                                session and account identifiers, currencies and
                                masked labels in the database. Bank name,
                                connection status and expiry are stored
                                separately. Access survives sign-out and
                                restarts. Expired credentials cannot be used and
                                are cleared the next time CentScope checks the
                                connection.
                            </p>
                            <p>
                                Linking a wallet saves a private account
                                reference that can match the same bank account
                                when you reconnect. Overview and expanded
                                transaction wallets automatically compare linked
                                balances. CentScope encrypts the latest
                                available and booked balances and the time of
                                the reading with the connection. Readings are
                                reused for up to 15 minutes and replaced on the
                                next successful refresh. Unlinking removes the
                                reference. Disconnecting or deleting your
                                profile removes the connection and links. Only
                                the latest successful match, currency and time
                                are saved as a private wallet check in the
                                database.
                            </p>
                            <p>
                                Use Disconnect for the selected bank in Settings
                                to end the provider session. Signing out or
                                restarting the app does not withdraw bank
                                consent. Review remaining permissions with your
                                bank or{" "}
                                <a href="https://enablebanking.com/data-sharing-consents/">
                                    Enable Banking
                                </a>
                                . Their own privacy notices apply to their
                                processing. Disconnecting leaves the saved
                                wallet check in place.
                            </p>
                        </>
                    ),
                },
                {
                    id: "purposes",
                    title: "Why we use your data",
                    content: (
                        <>
                            <p>
                                <strong>Providing the service.</strong> We
                                process account and financial information to
                                perform our{" "}
                                <Link href="/terms">agreement with you</Link>.
                                This includes signing you in, verifying your
                                email, calculating balances, sharing accounts
                                you select and providing exports.
                            </p>
                            <p>
                                <strong>Security and reliability.</strong> Our
                                legitimate interests are protecting accounts,
                                preventing abuse and keeping records accurate.
                                We use session identifiers, IP addresses,
                                browser details and service logs for these
                                purposes. We keep a history of financial changes
                                to investigate errors and avoid duplicate
                                entries.
                            </p>
                            <p>
                                <strong>Privacy requests.</strong> When you
                                exercise your data protection rights, we use
                                your email address and the information in your
                                message to verify your identity as needed and
                                respond to your request in line with our legal
                                obligations. Please leave bank credentials and
                                card numbers out of your message.
                            </p>
                            <p>
                                We use optional site metrics with your consent.
                                CentScope does not sell personal data, serve
                                targeted ads or make automated decisions about
                                credit or eligibility.
                            </p>
                        </>
                    ),
                },
                {
                    id: "sharing",
                    title: "Invitations and shared accounts",
                    content: (
                        <>
                            <p>
                                If someone invites you, they provide your email
                                address. We use it to deliver and verify the
                                invitation, based on our legitimate interest in
                                letting people share a financial account
                                securely. You can ignore an invitation. The link
                                expires after seven days.
                            </p>
                            <p>
                                Once you accept, the owner can see your
                                membership and email. Members can see shared
                                financial records, including details added by
                                others. Collaborators can edit records and
                                export them. Your personal check history stays
                                private. Removing access cannot recall
                                downloaded copies.
                            </p>
                        </>
                    ),
                },
                {
                    id: "providers",
                    title: "Service providers and transfers",
                    content: (
                        <>
                            <ul className="list-disc space-y-2 pl-5">
                                <li>
                                    Vercel hosts the app and processes web
                                    requests and operational logs. For the
                                    operator’s connected accounts, Vercel also
                                    runs the server code that processes bank
                                    responses.
                                </li>
                                <li>
                                    Neon hosts the database containing accounts
                                    and financial records.
                                </li>
                                <li>
                                    Resend processes email addresses, message
                                    contents and delivery information for
                                    account emails, invitations and messages
                                    sent to our privacy inbox.
                                </li>
                                <li>
                                    Google handles sign-in if you choose it,
                                    under{" "}
                                    <a href="https://policies.google.com/privacy">
                                        Google’s privacy policy
                                    </a>
                                    .
                                </li>
                            </ul>
                            <p>
                                These providers may process information outside
                                the European Economic Area, including in the
                                United States. The safeguards depend on the
                                provider and destination. They may include an EU
                                adequacy decision or European Commission
                                standard contractual clauses. You can ask the
                                operator for details and a copy of the
                                applicable safeguards.
                            </p>
                        </>
                    ),
                },
                {
                    id: "storage",
                    title: "Cookies and device storage",
                    content: (
                        <>
                            <p>
                                CentScope uses cookies for sign-in and to keep
                                your financial views in sync. Your browser can
                                remember display preferences, store your email
                                temporarily during account recovery or
                                verification, and save public app files for
                                offline use.
                            </p>
                            <p>
                                On accounts you own, the browser can also save
                                financial data in IndexedDB to reopen your
                                workspace faster. The app restores only records
                                less than 24 hours old. Signing out clears the
                                workspace cache. You can remove remaining local
                                information by clearing site data for
                                my-centscope.com. This also signs you out and
                                resets preferences.
                            </p>
                        </>
                    ),
                },
                {
                    id: "metrics",
                    title: "Optional site metrics",
                    content: (
                        <>
                            <p>
                                With your permission, Vercel Web Analytics and
                                Speed Insights measure visits and loading
                                performance on the home, terms and privacy
                                pages. These services process the page path,
                                browser and device information, approximate
                                location and performance measurements. Read
                                about{" "}
                                <a href="https://vercel.com/docs/analytics/privacy-policy">
                                    Web Analytics
                                </a>{" "}
                                and{" "}
                                <a href="https://vercel.com/docs/speed-insights/privacy-policy">
                                    Speed Insights
                                </a>
                                .
                            </p>
                            <p>
                                Metrics are off by default. You can change your
                                choice here at any time. Your choice applies to
                                this browser until you change it or clear site
                                data. Withdrawing consent stops future reporting
                                and leaves earlier lawful processing unaffected.
                            </p>
                            <MetricsPreference />
                        </>
                    ),
                },
                {
                    id: "retention",
                    title: "Retention and deletion",
                    content: (
                        <>
                            <p>
                                We keep your account and saved records while you
                                use the service. Deleting a transaction removes
                                it from your ledger. An audit entry including
                                the person, time and transaction details can
                                remain for the life of the account to preserve
                                its history. Each completed wallet check
                                replaces your previous match for that wallet.
                            </p>
                            <p>
                                Request deletion in{" "}
                                <Link href="/settings/security">Settings</Link>{" "}
                                and confirm by email. Deletion removes your
                                profile and associated records from the active
                                database. Memberships or shared transaction
                                history can block deletion. Contact the operator
                                for help resolving those records or exercising
                                your rights.
                            </p>
                            <p>
                                Security and delivery logs are kept for
                                troubleshooting, abuse prevention and
                                investigation. Backups and provider logs can
                                remain until the relevant provider’s retention
                                cycle ends. Files you downloaded remain under
                                your control.
                            </p>
                        </>
                    ),
                },
                {
                    id: "rights",
                    title: "Your rights and contact",
                    content: (
                        <>
                            <p>
                                You can edit your profile and manage sessions in
                                Settings, and export transactions from
                                Transactions. Contact the operator above to
                                request access, correction, erasure, restriction
                                or a portable copy of your data. We may need to
                                verify your identity.
                            </p>
                            <p>
                                <strong>
                                    You can object to processing based on
                                    legitimate interests for reasons relating to
                                    your situation.
                                </strong>{" "}
                                You can also withdraw consent to{" "}
                                <a href="#metrics">optional metrics</a>. These
                                rights apply subject to the conditions in data
                                protection law.
                            </p>
                            <p>
                                You can lodge a complaint with your local data
                                protection authority or the{" "}
                                <a href="https://www.dpa.gr/en/individuals/complaint-to-the-hellenic-dpa/">
                                    Hellenic Data Protection Authority
                                </a>{" "}
                                in Greece.
                            </p>
                            <p>
                                We will publish changes to this policy here and
                                update the date above.
                            </p>
                        </>
                    ),
                },
            ]}
        />
    )
}
