// /partner/clients/[id] — one client in the Partner Console (§7.2's row
// actions): the diagnosis as SYB wrote it, the firm's own comment on each
// section (§7.3, kept apart and never touched by a re-run), the proposals
// waiting (with approve_actions), a nudge to connect something (with
// manage_connectors), and the co-branded report (with receive_reports).
// No live mandate: "not found", like any business the partner can't see.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PostForm } from "../../../../components/partner/PostForm";
import { Fold } from "../../../../components/sheet/Fold";
import { PageHead, SheetCard } from "../../../../components/sheet/PageHead";
import { requestLocale } from "../../../../lib/i18n/server";
import { trFor } from "../../../../lib/i18n/server-tr";
import { PartnerAccessError } from "../../../../lib/partners/access";
import { COMMENTARY_SECTIONS, clientView } from "../../../../lib/partners/actions";
import { partnerSession } from "../../../../lib/partners/session";
import "../../../plain.css";

export async function generateMetadata(): Promise<Metadata> {
  return { title: trFor(await requestLocale(), "partner")("meta.title") };
}
export const dynamic = "force-dynamic";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const locale = await requestLocale();
  const tr = trFor(locale, "partner");
  const session = await partnerSession();
  if (!session || !/^[0-9a-f-]{36}$/.test(id)) notFound();
  const view = await clientView({ userId: session.user_id, profileId: id, locale }).catch(
    (e: unknown) => {
      if (e instanceof PartnerAccessError) return null;
      throw e;
    },
  );
  if (!view) notFound();
  const failed = tr("failed", { why: "{why}" });
  const comment = (section: (typeof COMMENTARY_SECTIONS)[number], summary: string) => (
    <Fold key={section} summary={summary} open={Boolean(view.commentary[section])}>
      <PostForm
        endpoint="/api/partner"
        fixed={{ action: "commentary", client: id, section }}
        fields={[
          {
            name: "body",
            label: tr("client.commentary"),
            kind: "textarea",
            initial: view.commentary[section] ?? "",
          },
        ]}
        submit={tr("client.save")}
        done={tr("client.saved")}
        failed={failed}
      />
    </Fold>
  );
  // A section ScaleX wrote is a card of its own; the rest only hold the firm's words.
  const written = {
    findings: view.report?.findings ?? [],
    recommendations: view.report?.recommendations ?? [],
  };
  const shown = (["findings", "recommendations"] as const).filter((s) => written[s].length > 0);
  const others = COMMENTARY_SECTIONS.filter((s) => !(shown as readonly string[]).includes(s));
  return (
    <main className="screen pg">
      <PageHead
        kicker={
          <>
            <span className="ph-here">{tr("kicker")} · </span>
            <span>{view.firm.name}</span>
          </>
        }
        title={view.business ?? tr("unnamed")}
        aside={
          <span className="pg-acts on-desk">
            <Link className="act" href="/partner">
              {tr("client.back")}
            </Link>
            {view.scopes.reports && (
              <Link className="act solid" href={`/partner/clients/${id}/report`}>
                {tr("client.report")}
              </Link>
            )}
          </span>
        }
      >
        <p className="ph-lede">
          {view.report
            ? tr("report.version", {
                version: String(view.report.version),
                grade: view.report.grade,
              })
            : tr("client.noReport")}
        </p>
      </PageHead>
      <div className="pg-stack">
        {view.scopes.approve && view.waiting.length > 0 && (
          <SheetCard title={tr("client.awaiting")}>
            {view.waiting.map((w) => (
              <div key={w.id} className="pg-row partner-ask">
                <div>
                  <p>{w.summary}</p>
                  {w.rules && (
                    <p className="partner-rule">{tr("client.rule", { limits: w.rules })}</p>
                  )}
                </div>
                <PostForm
                  endpoint="/api/partner"
                  fixed={{ action: "approve", client: id, proposal_id: w.id }}
                  submit={tr("client.approve")}
                  failed={failed}
                />
              </div>
            ))}
          </SheetCard>
        )}
        {shown.map((section) => (
          <SheetCard key={section} title={tr(`section.${section}`)}>
            <ul className="pg-lines">
              {written[section].map((x) => (
                <li key={x.title}>
                  <b>{x.title}</b>
                  {"detail" in x && x.detail && <p className="pg-quiet">{x.detail}</p>}
                </li>
              ))}
            </ul>
            {comment(section, tr("client.commentary"))}
          </SheetCard>
        ))}
        <div className="pg-cols">
          <SheetCard title={tr(shown.length > 0 ? "client.comments" : "client.commentary")}>
            {others.map((section) => comment(section, tr(`section.${section}`)))}
          </SheetCard>
          {view.scopes.connectors && (
            <SheetCard title={tr("client.nudge")}>
              <PostForm
                endpoint="/api/partner"
                fixed={{ action: "nudge", client: id }}
                fields={[{ name: "what", label: tr("client.nudgeWhat"), kind: "text" }]}
                submit={tr("client.nudgeSend")}
                done={tr("client.nudged")}
                failed={failed}
              />
            </SheetCard>
          )}
        </div>
      </div>
    </main>
  );
}
