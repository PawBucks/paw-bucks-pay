/**
 * Titles, descriptions and crawler-readable HTML for the pet-care area pages and breed guides.
 * Used by the pages and by the build plugin, so: no browser code and no "@/" imports.
 */
import { AREAS, COUNTIES, SERVICES, areaPath, fullAreaName, nearbyAreas, neighborhoodsOf, parentOf, publicAddress, serviceCounts, serviceOf, type Area, type AreaPlace, type AreaPro } from "./areas";
import { BREEDS, COAT_LABEL, breedGuide, breedPath, similarBreeds, type Breed } from "./breeds";
import { CAT_BREEDS, CAT_DATASET, catBreedGuide, catBreedPath, catCoatLabel, catName, similarCatBreeds, type CatBreed } from "./catBreeds";

export const SITE = "https://pawbucks.app";
export type PageMeta = { title: string; description: string; canonical: string };
type Crumb = { name: string; url: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const place = (n: number) => plural(n, "dog-friendly place", "dog-friendly places");

/** One factual sentence built from what is really listed. */
export function areaSummary(area: Area, pros: AreaPro[], places: AreaPlace[]): string {
  const counts = serviceCounts(pros).filter((s) => s.key !== "other").sort((a, b) => b.count - a.count);
  if (!pros.length) return `Find pet care and dog-friendly places in ${area.name}.`;
  return `PawBucks lists ${plural(pros.length, "pet business", "pet businesses")} in ${area.name}${counts.length ? `, including ${list(counts.slice(0, 3).map((s) => plural(s.count, s.one, s.many)))}` : ""}${places.length ? `, plus ${place(places.length)}` : ""}.`;
}
export function areaMeta(area: Area, pros?: AreaPro[]): PageMeta {
  const top = pros ? serviceCounts(pros).filter((s) => s.key !== "other").sort((a, b) => b.count - a.count).slice(0, 2).map((s) => plural(s.count, s.one, s.many)) : [];
  const where = fullAreaName(area);
  const n = pros?.length ?? 0;
  return {
    title: `Dog Groomers, Vets & Pet Care in ${area.name}`,
    description: n > 0
      ? `Compare ${plural(n, "pet business", "pet businesses")} in ${where}${top.length ? `, including ${list(top)}` : ""}. See contact details and dog-friendly places.`
      : `Find groomers, vets, dog walkers, boarding, trainers and dog-friendly places in ${where}. Browse without an account.`,
    canonical: areaPath(area),
  };
}
export const areaHubMeta: PageMeta = { title: "Pet Care by City in Southern California", description: "Browse groomers, vets, dog walkers, boarding, trainers and dog-friendly places by city and neighborhood across Southern California. No account needed.", canonical: "/pet-care" };
export const breedHubMeta: PageMeta = { title: "Dog Breed Grooming & Care Guides", description: `Coat care, grooming time and cost, exercise and training notes for ${BREEDS.length} dog breeds, with links to local groomers, walkers and trainers.`, canonical: "/breeds" };
export function breedMeta(b: Breed): PageMeta {
  const { rec } = breedGuide(b);
  return { title: `${b.name} Grooming Cost & Care Guide`, description: `${b.name} coat care at home, how long a full groom takes and why to plan on about $${rec.priceUsd}, plus exercise notes and local pet pros.`, canonical: breedPath(b) };
}
export const catHubMeta: PageMeta = { title: "Cat Breed Grooming & Care Guides", description: `Coat care, brushing, shedding and grooming cost for ${CAT_BREEDS.length} kinds of cat, with links to local groomers, vets and sitters.`, canonical: "/cat-breeds" };
export function catBreedMeta(b: CatBreed): PageMeta {
  const { rec } = catBreedGuide(b);
  return { title: `${catName(b).replace(/cat$/, "Cat")} Grooming Cost & Care`, description: `How to care for a ${catName(b)}'s coat, why to plan on about $${rec.bathUsd} for a bath and brush, plus local groomers, vets and sitters.`.replace(/for a (?=[AEIO])/, "for an "), canonical: catBreedPath(b) };
}
/** Same rule as the SEO component, so the built page and the running page agree. */
export const pageTitle = (t: string) => (/pawbucks/i.test(t) || t.length > 50 ? t : `${t} | PawBucks`);

export function areaCrumbs(area: Area): Crumb[] {
  const p = parentOf(area);
  return [{ name: "Home", url: "/" }, { name: "Pet care", url: "/pet-care" }, ...(p ? [{ name: p.name, url: areaPath(p) }] : []), { name: area.name, url: areaPath(area) }];
}
export const breedCrumbs = (b: Breed): Crumb[] => [{ name: "Home", url: "/" }, { name: "Dog breeds", url: "/breeds" }, { name: b.name, url: breedPath(b) }];
export const catBreedCrumbs = (b: CatBreed): Crumb[] => [{ name: "Home", url: "/" }, { name: "Cat breeds", url: "/cat-breeds" }, { name: b.name, url: catBreedPath(b) }];
export const areaJsonLd = (area: Area, pros: AreaPro[]) => ({
  "@context": "https://schema.org", "@type": "ItemList", name: `Pet care in ${fullAreaName(area)}`, numberOfItems: pros.length,
  itemListElement: pros.filter((p) => p.href).map((p, i) => ({ "@type": "ListItem", position: i + 1, name: p.name, url: `${SITE}${p.href}` })),
});

/** Every page this module describes, for the sitemap. */
export const localSeoPaths = () => ["/pet-care", ...AREAS.map(areaPath), "/breeds", ...BREEDS.map(breedPath), "/cat-breeds", ...CAT_BREEDS.map(catBreedPath)];

// ---- HTML ----
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (href: string, text: string) => `<a href="${esc(href)}">${esc(text)}</a>`;
const ul = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const crumbs = (c: Crumb[]) => `<p>${c.map((x, i) => (i === c.length - 1 ? esc(x.name) : link(x.url, x.name))).join(" / ")}</p>`;

const formatPhone = (p?: string | null) => (p ?? "").replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

export function areaHtml(area: Area, pros: AreaPro[], places: AreaPlace[]): string {
  const hoods = neighborhoodsOf(area);
  const groups = SERVICES.map((s) => ({ s, items: pros.filter((p) => serviceOf(p.category) === s.key) })).filter((g) => g.items.length);
  return [
    crumbs(areaCrumbs(area)),
    `<h1>Pet care in ${esc(fullAreaName(area))}</h1>`,
    `<p>${esc(areaSummary(area, pros, places))}</p>`,
    ...groups.map((g) => `<h2>${esc(g.s.label)} in ${esc(area.name)}</h2>${ul(g.items.map((p) => [p.href ? link(p.href, p.name) : esc(p.name), esc(publicAddress(p)), esc(formatPhone(p.phone))].filter(Boolean).join(" · ")))}`),
    places.length ? `<h2>Dog-friendly places in ${esc(area.name)}</h2>${ul(places.map((p) => `<strong>${esc(p.name)}</strong>${p.description ? `: ${esc(p.description)}` : ""}`))}` : "",
    hoods.length ? `<h2>${esc(area.name)} neighborhoods</h2>${ul(hoods.map((h) => link(areaPath(h), h.name)))}` : "",
    `<h2>Pet care nearby</h2>${ul(nearbyAreas(area).map((n) => link(areaPath(n), fullAreaName(n))))}`,
    `<p>${link("/breeds", "Dog breed guides")} · ${link("/cat-breeds", "Cat breed guides")} · ${link("/directory", "Pet Pro directory")}</p>`,
  ].join("\n");
}
export const areaHubHtml = () => [
  `<h1>Pet care by city</h1><p>${esc(areaHubMeta.description)}</p>`,
  ...COUNTIES.map((c) => `<h2>${esc(c)}</h2>${ul(AREAS.filter((a) => a.county === c && !a.parent).map((a) => { const h = neighborhoodsOf(a); return link(areaPath(a), a.name) + (h.length ? ul(h.map((n) => link(areaPath(n), n.name))) : ""); }))}`),
].join("\n");
export const breedHubHtml = () => `<h1>Dog breed guides</h1><p>${esc(breedHubMeta.description)}</p>${ul(BREEDS.map((b) => `${link(breedPath(b), b.name)}: ${esc(b.size)}, ${esc(COAT_LABEL[b.coat].toLowerCase())}`))}`;
type GuideParts = { glance: [string, string][]; sections: { title: string; paragraphs: string[]; sources: { label: string; url: string }[] }[]; questions: string[] };
const guideHtml = (trail: Crumb[], heading: string, g: GuideParts, similar: string[], figures = "") => [
  crumbs(trail),
  `<h1>${esc(heading)}</h1>`,
  ul(g.glance.map(([k, v]) => `<strong>${esc(k)}</strong>: ${esc(v)}`)),
  figures,
  ...g.sections.map((s) => `<h2>${esc(s.title)}</h2>${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}${s.sources.length ? `<p>Source: ${s.sources.map((x) => link(x.url, x.label)).join(", ")}</p>` : ""}`),
  `<h2>Questions to ask a groomer</h2>${ul(g.questions.map(esc))}`,
  `<h2>Find local pet care</h2>${ul(AREAS.filter((a) => !a.parent).map((a) => link(areaPath(a), a.name)))}`,
  `<h2>Similar coats</h2>${ul(similar)}`,
].join("\n");
export const breedHtml = (b: Breed) => guideHtml(breedCrumbs(b), `${b.name} grooming and care`, breedGuide(b), similarBreeds(b).map((x) => link(breedPath(x), x.name)));
export const catHubHtml = () => `<h1>Cat breed guides</h1><p>${esc(catHubMeta.description)}</p>${ul(CAT_BREEDS.map((b) => `${link(catBreedPath(b), b.name)}: ${esc(b.size)}, ${esc(catCoatLabel(b).toLowerCase())} coat`))}`;
export const catBreedHtml = (b: CatBreed) => guideHtml(catBreedCrumbs(b), `${catName(b)} grooming and care`, catBreedGuide(b), similarCatBreeds(b).map((x) => link(catBreedPath(x), x.name)), `<p>Breed figures: ${[b.activity ? CAT_DATASET : undefined, b.source].filter((x) => !!x).map((x) => link(x!.url, x!.label)).join(", ")}</p>`);

export type LocalPage = { meta: PageMeta; html: string; crumbs?: { name: string; url: string }[]; jsonLd?: object };

/**
 * City, neighborhood and breed pages. Their content goes inside #root, where the app replaces it,
 * and the homepage's own fallback text is removed so each page describes only itself.
 */
export function renderLocalPage(base: string, page: LocalPage): string {
  const title = esc(pageTitle(page.meta.title));
  const description = esc(page.meta.description);
  const url = SITE + page.meta.canonical;
  let html = base
    .replace(/<noscript>\s*<div[\s\S]*?<\/noscript>/, '')
    .replace(/<div id="prerender-content"[\s\S]*?<\/div>/, '')
    .replace(/<title>[^<]*<\/title>/, () => `<title>${title}</title>`);
  const setTag = (pattern: RegExp, tag: string) => {
    html = pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `${tag}\n</head>`);
  };
  setTag(/<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}" />`);
  for (const [attr, name, value] of [
    ['name', 'title', title], ['name', 'description', description],
    ['property', 'og:title', title], ['property', 'og:description', description], ['property', 'og:url', url],
    ['name', 'twitter:title', title], ['name', 'twitter:description', description],
  ]) setTag(new RegExp(`<meta ${attr}="${name}"[^>]*>`), `<meta ${attr}="${name}" content="${value}" />`);
  const script = (type: string, data: object) => `<script type="application/ld+json" data-type="${type}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
  const structured = [
    page.crumbs && script('breadcrumb-jsonld', { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: page.crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: SITE + c.url })) }),
    page.jsonLd && script('custom-jsonld', page.jsonLd),
  ].filter(Boolean).join('\n');
  html = html.replace('</head>', () => `${structured}\n</head>`);
  return html.replace('<div id="root"></div>', () => `<div id="root"><main style="max-width:56rem;margin:0 auto;padding:2rem 1rem;font-family:'DM Sans',system-ui,sans-serif;line-height:1.6">${page.html}</main></div>`);
}
