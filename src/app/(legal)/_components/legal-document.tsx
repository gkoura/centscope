import type { Metadata } from "next"
import type { ReactNode } from "react"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"

const operator = process.env.CENTSCOPE_OPERATOR_NAME?.trim()
const email = process.env.CENTSCOPE_PRIVACY_EMAIL?.trim()
const contact =
    email && /^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/.test(email) ? email : null
const draft = !operator || !contact

export function legalMetadata(
    path: "/terms" | "/privacy",
    title: string,
    description: string
): Metadata {
    return {
        title,
        description,
        alternates: { canonical: "https://my-centscope.com" + path },
        robots: draft ? { index: false } : undefined,
    }
}

type Section = {
    id: string
    title: string
    content: ReactNode
}

export function LegalDocument({
    title,
    summary,
    sections,
}: {
    title: string
    summary: ReactNode
    sections: Section[]
}) {
    return (
        <>
            <SiteHeader />
            <main id="main-content" className="site-width py-10 md:py-16">
                <header className="max-w-3xl">
                    <p className="text-sm text-muted-foreground">
                        {draft ? "Draft" : "Last updated"} ·{" "}
                        <time dateTime="2026-12-29">29 December 2026</time>
                    </p>
                    <h1 className="mt-3 text-4xl font-medium tracking-tight sm:text-5xl">
                        {title}
                    </h1>
                    <p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">
                        {summary}
                    </p>
                    {draft && (
                        <p className="mt-5 rounded-xl border bg-muted px-4 py-3 text-sm">
                            This draft is awaiting the operator’s full contact
                            details.
                        </p>
                    )}
                </header>
                <div className="mt-10 grid items-start gap-9 border-t pt-8 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-16">
                    <nav
                        aria-label="On this page"
                        className="grid gap-1 text-sm lg:sticky lg:top-8"
                    >
                        <p className="mb-2 font-semibold">On this page</p>
                        {sections.map((section) => (
                            <a
                                key={section.id}
                                className="py-1 text-muted-foreground hover:text-primary hover:underline"
                                href={"#" + section.id}
                            >
                                {section.title}
                            </a>
                        ))}
                    </nav>
                    <article className="max-w-2xl min-w-0 space-y-10 leading-7 [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4">
                        <address className="border-l-2 border-primary pl-4 text-sm leading-6 not-italic">
                            <p>
                                Operator and data controller ·{" "}
                                {operator || "Details pending"}, Greece
                            </p>
                            {contact && (
                                <a
                                    className="wrap-anywhere"
                                    href={"mailto:" + contact}
                                >
                                    {contact}
                                </a>
                            )}
                        </address>
                        {sections.map((section) => (
                            <section
                                key={section.id}
                                aria-labelledby={section.id}
                                className="space-y-3"
                            >
                                <h2
                                    id={section.id}
                                    className="scroll-mt-8 text-2xl font-medium tracking-tight"
                                >
                                    {section.title}
                                </h2>
                                {section.content}
                            </section>
                        ))}
                    </article>
                </div>
            </main>
            <SiteFooter />
        </>
    )
}
