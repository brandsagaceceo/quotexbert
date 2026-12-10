import React from "react";

interface OverviewPost {
  id: string;
  title: string;
  status: string;
  scheduledFor: string | null;
}

interface OverviewArticle {
  id: string;
  title: string;
  status: string;
  scheduledFor: string | null;
  autoScheduleAuthorized: boolean | null;
}

interface OverviewBundle {
  id: string;
  status: string;
  shareTitle: string | null;
  product: { name: string } | null;
  post: { id: string } | null;
}

function scheduledTime(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function ScheduleTime({ value }: { value: string | null }) {
  const time = scheduledTime(value);
  if (!time) return <> (scheduled time unavailable)</>;
  return <> — <time dateTime={time}>{time.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}</time></>;
}

export function ContentOverview({
  posts,
  articles,
  bundles,
  error,
}: {
  posts: OverviewPost[];
  articles: OverviewArticle[] | null;
  bundles: OverviewBundle[];
  error: string | null;
}) {
  const groups = [
    {
      label: "Awaiting review",
      posts: posts.filter((post) => post.status === "pending"),
      articles: (articles || []).filter((article) => article.status === "draft"),
      bundles: bundles.filter((bundle) => bundle.status === "pending_review" && !bundle.post),
    },
    {
      label: "Schedule review",
      posts: posts.filter((post) => post.status === "scheduled" && !scheduledTime(post.scheduledFor)),
      articles: (articles || []).filter(
        (article) => article.status === "approved" &&
          (article.autoScheduleAuthorized !== true || !scheduledTime(article.scheduledFor)),
      ),
      bundles: [],
    },
    {
      label: "Scheduled",
      posts: posts.filter((post) => post.status === "scheduled" && scheduledTime(post.scheduledFor)),
      articles: (articles || []).filter(
        (article) => article.status === "approved" && article.autoScheduleAuthorized === true &&
          scheduledTime(article.scheduledFor),
      ),
      bundles: [],
    },
    {
      label: "Published",
      posts: posts.filter((post) => post.status === "published"),
      articles: (articles || []).filter((article) => article.status === "published"),
      bundles: [],
    },
  ];

  return (
    <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
      <h2 className="text-xl font-black text-[#260611]">Content overview</h2>
      <p className="mt-1 text-sm text-slate-600">
        Recent curated drafts, Feed posts and SEO articles. Publication still requires existing approvals, flags and a scheduler.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!articles && !error && <p role="status" className="mt-2 text-sm text-slate-600">Loading SEO articles…</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((group) => (
          <div key={group.label} className="rounded-xl bg-slate-50 p-4">
            <h3 className="font-bold text-slate-900">{group.label}</h3>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">
              {group.posts.slice(0, 5).map((post) => (
                <li key={post.id}>
                  Feed: {post.title}
                  {post.status === "scheduled" && <ScheduleTime value={post.scheduledFor} />}
                </li>
              ))}
              {group.articles.slice(0, 5).map((article) => (
                <li key={article.id}>
                  Blog: {article.title}
                  {article.status === "approved" && article.autoScheduleAuthorized === null && " (authorization unavailable)"}
                  {article.status === "approved" &&
                    (article.autoScheduleAuthorized === true || !scheduledTime(article.scheduledFor)) && (
                    <ScheduleTime value={article.scheduledFor} />
                  )}
                </li>
              ))}
              {group.bundles.slice(0, 5).map((bundle) => (
                <li key={bundle.id}>
                  <a className="underline" href="#content-bundles">Curated draft: {bundle.shareTitle || bundle.product?.name || "Untitled draft"}</a>
                </li>
              ))}
              {!group.posts.length && !group.articles.length && !group.bundles.length && articles && <li>No recent items.</li>}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Showing up to five recent items of each kind per group. Manage curated drafts and Feed items below and articles in{" "}
        <a className="underline" href="/admin/blog/seo">SEO Blog Studio</a>.
      </p>
    </section>
  );
}
