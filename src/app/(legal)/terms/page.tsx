import Link from "next/link"
import { LegalDocument, legalMetadata } from "../_components/legal-document"

const title = "Terms of Service"
export const metadata = legalMetadata(
    "/terms",
    title,
    "Terms for managing personal financial records, sharing accounts and checking balances in CentScope."
)

export default function TermsPage() {
    return (
        <LegalDocument
            title={title}
            summary="CentScope helps you keep personal financial records. These terms cover your use of my-centscope.com and the app installed from it."
            sections={[
                {
                    id: "service",
                    title: "Using CentScope",
                    content: (
                        <>
                            <p>
                                By creating an account, you agree to these
                                terms. You can use CentScope for personal
                                budgeting, recording transactions and comparing
                                wallet balances. Please read the{" "}
                                <Link href="/privacy">Privacy Policy</Link> to
                                understand how the app handles your information.
                            </p>
                            <p>
                                CentScope records the amounts you enter.
                                Recording a payment or transfer changes your
                                records only. Your bank handles the movement of
                                money. CentScope provides no investment, tax or
                                legal advice.
                            </p>
                        </>
                    ),
                },
                {
                    id: "access",
                    title: "Your account and security",
                    content: (
                        <>
                            <p>
                                Use an email address you control, keep your
                                sign-in details private and protect any device
                                where you use CentScope. Sign out on shared
                                devices. You can review and revoke sessions in{" "}
                                <Link href="/settings/security">Settings</Link>.
                            </p>
                            <p>
                                Use only information you have permission to
                                enter or import. Keep bank passwords, card
                                security codes and one-time codes out of
                                transaction notes and uploaded files. You may
                                not access another person’s data without
                                permission, bypass access controls or disrupt
                                the service.
                            </p>
                        </>
                    ),
                },
                {
                    id: "sharing",
                    title: "Sharing a financial account",
                    content: (
                        <>
                            <p>
                                Check the email address before sending an
                                invitation. A collaborator can see the shared
                                account’s history, change records and export
                                information. Their changes can affect balances
                                and budgets for everyone who shares the account.
                            </p>
                            <p>
                                Owners can remove access. Copies someone has
                                already downloaded remain with them. Each
                                person’s saved wallet checks are private to that
                                person.
                            </p>
                        </>
                    ),
                },
                {
                    id: "accuracy",
                    title: "Balances and corrections",
                    content: (
                        <>
                            <p>
                                Compare the app with your bank’s available
                                balance or the cash you count. CentScope counts
                                only posted transactions. Your bank may already
                                deduct pending card payments. “Last checked”
                                records when the amounts matched. Your balance
                                can change later.
                            </p>
                            <p>
                                Review imports, recurring entries and shared
                                edits for errors or duplicates. Confirm
                                important amounts against original statements
                                before relying on them. You can check wallet
                                balances manually.
                            </p>
                            <p>
                                Only the operator can connect their own bank
                                accounts. CentScope requests read-only access to
                                account details and balances through Enable
                                Banking. The operator must authorize access
                                separately and can disconnect in Settings.
                                Linked wallets automatically compare the bank’s
                                available balance with posted transactions. The
                                bank reading can be up to 15 minutes old. Access
                                continues across sign-ins until it expires or is
                                revoked. The{" "}
                                <Link href="/privacy#banking">
                                    Privacy Policy
                                </Link>{" "}
                                explains how this works.
                            </p>
                        </>
                    ),
                },
                {
                    id: "availability",
                    title: "Availability and responsibility",
                    content: (
                        <>
                            <p>
                                Maintenance, connection problems and service
                                changes can interrupt access or leave a saved
                                view out of date. Keep copies of records you
                                need. You can export transactions as CSV files
                                from Transactions.
                            </p>
                            <p>
                                These terms preserve all rights and remedies
                                that apply under mandatory law, including
                                consumer protections. They do not limit
                                liability where the law prohibits doing so.
                            </p>
                        </>
                    ),
                },
                {
                    id: "closing",
                    title: "Closing your account",
                    content: (
                        <p>
                            You can request account deletion in{" "}
                            <Link href="/settings/security">Settings</Link> and
                            confirm it by email. Shared records may need review
                            first. The{" "}
                            <Link href="/privacy#retention">
                                retention section
                            </Link>{" "}
                            explains what happens to your data. Access may be
                            restricted where necessary to protect accounts or
                            prevent misuse.
                        </p>
                    ),
                },
                {
                    id: "changes",
                    title: "Changes and questions",
                    content: (
                        <p>
                            The operator will post revisions here and update the
                            date above. For questions about these terms or to
                            report unauthorized access, use the operator’s
                            contact details at the top of this page.
                        </p>
                    ),
                },
            ]}
        />
    )
}
