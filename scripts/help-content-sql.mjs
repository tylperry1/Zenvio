import { helpArticles, helpCategories } from "../src/lib/help/content.mjs";

/**
 * Generates the deterministic seed SQL for the Help Center migration.
 *
 * Run: node scripts/help-content-sql.mjs
 * Output is appended to postgres/migrations/112_help_center.sql. Seeding uses
 * ON CONFLICT DO NOTHING so a later deploy never overwrites an admin edit.
 */

const quote = (value) => {
  if (value === null || value === undefined) return "NULL";
  return `'${String(value).replace(/'/g, "''")}'`;
};
const array = (values) =>
  values && values.length
    ? `ARRAY[${values.map((value) => quote(value)).join(",")}]::text[]`
    : `ARRAY[]::text[]`;

const lines = [];
lines.push("-- ── Seed content (generated from src/lib/help/content.mjs) ────────────────");
lines.push("-- Categories are upserted by slug so renames keep their articles attached.");
lines.push("insert into private.support_kb_categories(name,slug,description,icon,sort_order,audience) values");
lines.push(
  helpCategories
    .map(
      (category) =>
        `  (${quote(category.name)},${quote(category.slug)},${quote(category.description)},${quote(category.icon)},${category.sortOrder},'customer')`,
    )
    .join(",\n"),
);
lines.push(
  "on conflict (slug) do update set name=excluded.name, description=excluded.description, icon=excluded.icon, sort_order=excluded.sort_order, updated_at=now();",
);
lines.push("");

const valueRows = helpArticles.map((article) => {
  const updated = article.updatedAt || "2026-12-01";
  return `  (${quote(article.slug)},(select id from private.support_kb_categories where slug=${quote(article.category)}),
    ${quote(article.title)},${quote(article.description)},${array(article.keywords)},
    ${quote(article.body)},'customer',${article.featured ? "true" : "false"},${quote(article.kind || "article")},
    ${article.sortOrder ?? 0},${quote(updated + "T12:00:00Z")}::timestamptz)`;
});

lines.push("insert into private.support_kb_articles");
lines.push(
  "  (slug,category_id,title,description,keywords,body,audience,featured,kind,sort_order,updated_at,status,published,published_at)",
);
lines.push("select");
lines.push("  v.slug,v.category_id,v.title,v.description,v.keywords,v.body,v.audience,v.featured,v.kind,v.sort_order,v.updated_at::timestamptz,");
lines.push("  'published',true,now()");
lines.push("from (values");
lines.push(valueRows.join(",\n"));
lines.push(") as v(slug,category_id,title,description,keywords,body,audience,featured,kind,sort_order,updated_at)");
lines.push("where not exists (select 1 from private.support_kb_articles a where a.slug=v.slug);");
lines.push("");
lines.push("-- First revision for every seeded article, so history starts meaningfully.");
lines.push(
  "insert into private.support_kb_versions(article_id,version,title,body,editor_id)\nselect a.id,1,a.title,a.body,null from private.support_kb_articles a\nwhere not exists (select 1 from private.support_kb_versions v where v.article_id=a.id);",
);
lines.push("");

process.stdout.write(lines.join("\n"));
