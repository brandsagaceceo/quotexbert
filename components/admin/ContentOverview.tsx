import React from "react";

interface OverviewPost {
  id: string;
  title: string;
  status: string;
}

interface OverviewArticle {
  id: string;
  title: string;
  status: string;
  scheduledFor: string | null;
  autoScheduleAuthorized: boolean | null;
}

export function ContentOverview({
  posts,
  articles,
  error,
}: {
  posts: OverviewPost[];
  articles: OverviewArticle[] | null;
  error: string | null;
}) {
  const groups = [
    {
      label: "Awaiting review",
      posts: posts.filter((post) => post.status === "pending"),
      articles: (articles || []).filter((article) => article.status === "draft"),
    },
    {
      label: "Schedule review",
      posts: [],
      articles: (articles || []).filter(
        (article) => article.status === "approved" && article.autoScheduleAuthorized !== true,
      ),
    },
    {
      label: "Scheduled",
      posts: posts.filter((post) => post.status === "scheduled"),
      articles: (articles || []).filter(
        (article) => article.status === "approved" && article.autoScheduleAuthorized === true,
      ),
    },
    {
      label: "Published",
      posts: posts.filter((post) => post.status === "published"),
      articles: (articles || []).filter((article) => article.status === "published"),
    },
  ];

  return (
    <section className="mb-8 rounded-3xl border border-rose-100 bg-white p-5 shadow-sm sm:p-7">
      <h2 className="text-xl font-black text-[#260611]">Content overview</h2>
      <p className="mt-1 text-sm text-slate-600">
        Recent Feed posts and SEO articles. Publication still requires existing approvals, flags and a scheduler.
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!articles && !error && <p role="status" className="mt-2 text-sm text-slate-600">Loading SEO articles…</p>}
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {groups.map((group) => (
          <div key={group.label} className="rounded-xl bg-slate-50 p-4">
            <h3 className="font-bold text-slate-900">{group.label}</h3>
            <ul className="mt-2 space-y-1 text-sm text-slate-700">
              {group.posts.slice(0, 5).map((post) => (
                <li key={post.id}>Feed: {post.title}</li>
              ))}
              {group.articles.slice(0, 5).map((article) => (
                <li key={article.id}>
                  Blog: {article.title}
                  {article.status === "approved" && article.autoScheduleAuthorized === null && " (authorization unavailable)"}
                </li>
              ))}
              {!group.posts.length && !group.articles.length && articles && <li>No recent items.</li>}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Showing up to five recent Feed posts and five recent articles in each group. Manage Feed items below and articles in{" "}
        <a className="underline" href="/admin/blog/seo">SEO Blog Studio</a>.
      </p>
    </section>
  );
}
