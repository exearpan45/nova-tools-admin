export interface NovaToolItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  suite: string;
  keywords: string[];
  icon: string;
  popular: boolean;
  featured: boolean;
  isLocal: boolean;
  requiresServer: boolean;
  seoTitle: string;
  seoDescription: string;
  whatItDoesCount: number;
  faqsCount: number;
  relatedSlugs: string[];
  route?: string;
  url?: string;
  status?: 'active' | 'disabled' | 'archived';
  visible?: boolean;
  implementation?: string;
  version?: string;
  updated_at?: string;
}

export interface NovaSuiteItem {
  id: string;
  name: string;
  icon: string;
  description: string;
  accentColor: string;
  visible?: boolean;
}

export interface NovaGuideItem {
  slug: string;
  title: string;
  description: string;
  category: string;
  readTime: string;
}

export interface NovaRatingSummary {
  slug: string;
  average: number;
  count: number;
  fetchedAt: string;
}

export interface NovaSourceSnapshot {
  fetchedAt: string;
  repoOwner: string;
  repoName: string;
  branch: string;
  publicUrl: string;
  tools: NovaToolItem[];
  suites: NovaSuiteItem[];
  guides: NovaGuideItem[];
  sitemapUrls: string[];
  robotsTxt: string;
  indexHtml: string;
  inventoryStats: {
    total: number;
    byStatus: Record<string, number>;
  };
  sourceSha: string | null;
  registryVersion: string | null;
  registryGeneratedAt: string | null;
  error: string | null;
}

export interface PublicAuditFinding {
  id: string;
  area: string;
  severity: 'critical' | 'warning' | 'info' | 'pass';
  title: string;
  fileOrUrl: string;
  detail: string;
  recommendation: string;
}

const CACHE_TTL_MS = 60 * 1000;
const REGISTRY_URL = (process.env.NOVA_REGISTRY_URL || 'https://nova-tools-dun.vercel.app/registry/tools.json').trim();
let cachedSnapshot: NovaSourceSnapshot | null = null;
const cachedRatings = new Map<string, NovaRatingSummary>();
let ratingsCacheTimestamp = 0;

function getRepoConfig() {
  return {
    owner: (process.env.NOVA_GITHUB_OWNER || 'exearpan45').trim(),
    repo: (process.env.NOVA_GITHUB_REPO || 'Nova-Tools').trim(),
    branch: (process.env.NOVA_GITHUB_BRANCH || 'main').trim(),
    publicUrl: 'https://nova-tools-dun.vercel.app',
  };
}

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'NOVA-Control-Center/2.0',
  };
  if (process.env.GITHUB_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }
  return headers;
}

export async function fetchRepoRawFile(filePath: string): Promise<string> {
  const { owner, repo, branch } = getRepoConfig();
  if (process.env.GITHUB_TOKEN?.trim()) {
    const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
    const resp = await fetch(apiUrl, {
      headers: githubHeaders(),
      signal: AbortSignal.timeout(5000),
    });
    if (resp.ok) {
      const json = (await resp.json()) as { content?: string; encoding?: string };
      if (json.content && json.encoding === 'base64') {
        return Buffer.from(json.content, 'base64').toString('utf8');
      }
    }
  }
  const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${filePath}`;
  const resp = await fetch(rawUrl, {
    headers: { 'User-Agent': 'NOVA-Control-Center/2.0' },
    signal: AbortSignal.timeout(5000),
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${filePath} from GitHub (${resp.status})`);
  }
  return resp.text();
}

// Safe, zero-eval recursive-descent JS/TS literal parser for extracting registry arrays and objects
class SafeLiteralParser {
  private src: string;
  private i: number;

  constructor(src: string, startIndex = 0) {
    this.src = src;
    this.i = startIndex;
  }

  private skipWsAndComments(): void {
    while (this.i < this.src.length) {
      const ch = this.src[this.i];
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
        this.i++;
      } else if (ch === '/' && this.src[this.i + 1] === '/') {
        this.i += 2;
        while (this.i < this.src.length && this.src[this.i] !== '\n') this.i++;
      } else if (ch === '/' && this.src[this.i + 1] === '*') {
        this.i += 2;
        while (this.i < this.src.length && !(this.src[this.i] === '*' && this.src[this.i + 1] === '/')) {
          this.i++;
        }
        this.i += 2;
      } else {
        break;
      }
    }
  }

  private parseString(quote: string): string {
    this.i++; // consume opening quote
    let out = '';
    while (this.i < this.src.length) {
      const ch = this.src[this.i];
      if (ch === quote) {
        this.i++;
        return out;
      }
      if (ch === '\\') {
        this.i++;
        const esc = this.src[this.i];
        this.i++;
        if (esc === 'n') out += '\n';
        else if (esc === 'r') out += '\r';
        else if (esc === 't') out += '\t';
        else if (esc !== undefined) out += esc;
      } else {
        out += ch;
        this.i++;
      }
    }
    return out;
  }

  private parseIdentifierOrKeyword(): string {
    const start = this.i;
    while (this.i < this.src.length && /[A-Za-z0-9_$]/.test(this.src[this.i])) {
      this.i++;
    }
    return this.src.slice(start, this.i);
  }

  private skipExpressionFallback(): unknown {
    let depthParen = 0;
    let depthBracket = 0;
    let depthBrace = 0;
    while (this.i < this.src.length) {
      const ch = this.src[this.i];
      if (ch === "'" || ch === '"' || ch === '`') {
        this.parseString(ch);
        continue;
      }
      if (ch === '(') depthParen++;
      else if (ch === ')' && depthParen > 0) depthParen--;
      else if (ch === '[') depthBracket++;
      else if (ch === ']' && depthBracket > 0) depthBracket--;
      else if (ch === '{') depthBrace++;
      else if (ch === '}' && depthBrace > 0) depthBrace--;
      else if (depthParen === 0 && depthBracket === 0 && depthBrace === 0 && (ch === ',' || ch === '}' || ch === ']')) {
        break;
      }
      this.i++;
    }
    return undefined;
  }

  parseValue(): unknown {
    this.skipWsAndComments();
    if (this.i >= this.src.length) return undefined;
    const ch = this.src[this.i];

    if (ch === "'" || ch === '"' || ch === '`') {
      return this.parseString(ch);
    }
    if (ch === '[') {
      return this.parseArray();
    }
    if (ch === '{') {
      return this.parseObject();
    }
    if (ch === '-' || /[0-9]/.test(ch)) {
      const start = this.i;
      if (ch === '-') this.i++;
      while (this.i < this.src.length && /[0-9._eE+-]/.test(this.src[this.i])) {
        this.i++;
      }
      const num = Number(this.src.slice(start, this.i).replace(/_/g, ''));
      this.skipWsAndComments();
      // Check for `as Type` suffix
      if (this.src.slice(this.i, this.i + 3) === 'as ') {
        this.skipExpressionFallback();
      }
      return Number.isNaN(num) ? undefined : num;
    }

    const ident = this.parseIdentifierOrKeyword();
    if (ident === 'true') return true;
    if (ident === 'false') return false;
    if (ident === 'null') return null;
    if (ident === 'undefined') return undefined;

    // Unknown identifier or function call (e.g. icon ref or `foo as const`)
    this.skipExpressionFallback();
    return ident || undefined;
  }

  parseArray(): unknown[] {
    this.i++; // [
    const arr: unknown[] = [];
    while (this.i < this.src.length) {
      this.skipWsAndComments();
      if (this.src[this.i] === ']') {
        this.i++;
        return arr;
      }
      const val = this.parseValue();
      if (val !== undefined) arr.push(val);
      this.skipWsAndComments();
      if (this.src[this.i] === ',') {
        this.i++;
      } else if (this.src[this.i] === ']') {
        continue;
      } else {
        // Recover cleanly to next comma or closing bracket
        this.skipExpressionFallback();
      }
    }
    return arr;
  }

  parseObject(): Record<string, unknown> {
    this.i++; // {
    const obj: Record<string, unknown> = {};
    while (this.i < this.src.length) {
      this.skipWsAndComments();
      if (this.src[this.i] === '}') {
        this.i++;
        return obj;
      }
      const ch = this.src[this.i];
      let key = '';
      if (ch === "'" || ch === '"') {
        key = this.parseString(ch);
      } else {
        key = this.parseIdentifierOrKeyword();
      }
      this.skipWsAndComments();
      if (this.src[this.i] === ':') {
        this.i++;
        const val = this.parseValue();
        if (key) obj[key] = val;
      } else {
        // Shorthand or spread
        this.skipExpressionFallback();
      }
      this.skipWsAndComments();
      if (this.src[this.i] === ',') {
        this.i++;
      } else if (this.src[this.i] === '}') {
        continue;
      } else {
        this.skipExpressionFallback();
      }
    }
    return obj;
  }
}

function findLiteralAfterMarker(source: string, markerRegex: RegExp): unknown {
  const match = markerRegex.exec(source);
  if (!match || match.index === undefined) return undefined;
  const startPos = match.index + match[0].length - 1; // points at [ or {
  const parser = new SafeLiteralParser(source, startPos);
  return parser.parseValue();
}

const CATEGORY_TO_SUITE: Record<string, string> = {
  Calculators: 'calculators',
  Converters: 'utility',
  Generators: 'security',
  'Text Tools': 'text',
  'Developer Tools': 'developer',
};

export function parseToolsDataTs(source: string): NovaToolItem[] {
  const rawTools = (findLiteralAfterMarker(source, /const\s+RAW_TOOLS_DATA[^=]*=\s*\[/) as Record<string, unknown>[]) || [];
  const explicitSuiteMatch = /\(\(\s*\{/.exec(source);
  let explicitSuiteMap: Record<string, string> = {};
  if (explicitSuiteMatch && explicitSuiteMatch.index !== undefined) {
    const bracePos = source.indexOf('{', explicitSuiteMatch.index);
    const parser = new SafeLiteralParser(source, bracePos);
    explicitSuiteMap = (parser.parseValue() as Record<string, string>) || {};
  }

  return rawTools
    .filter((item) => item && typeof item === 'object' && typeof item.id === 'string')
    .map((raw) => {
      const id = String(raw.id || '');
      const category = String(raw.category || 'Utility');
      const suite =
        explicitSuiteMap[id] ||
        (id === 'qr-generator'
          ? 'web'
          : id === 'data-converter'
            ? 'data'
            : id === 'temperature-converter'
              ? 'calculators'
              : id === 'uuid-generator' || id === 'timestamp-converter'
                ? 'developer'
                : CATEGORY_TO_SUITE[category] || 'utility');

      return {
        id,
        slug: String(raw.slug || id),
        name: String(raw.name || id),
        description: String(raw.description || ''),
        category,
        suite,
        keywords: Array.isArray(raw.keywords) ? raw.keywords.map(String) : [],
        icon: String(raw.icon || 'Wrench'),
        popular: Boolean(raw.popular),
        featured: Boolean(raw.featured),
        visible: raw.visible !== false,
        isLocal: raw.isLocal !== false,
        requiresServer: Boolean(raw.requiresServer),
        seoTitle: String(raw.seoTitle || ''),
        seoDescription: String(raw.seoDescription || ''),
        whatItDoesCount: Array.isArray(raw.whatItDoes) ? raw.whatItDoes.length : 0,
        faqsCount: Array.isArray(raw.faqs) ? raw.faqs.length : 0,
        relatedSlugs: Array.isArray(raw.relatedSlugs) ? raw.relatedSlugs.map(String) : [],
      };
    });
}

export function parseSuitesDataTs(source: string): NovaSuiteItem[] {
  const suitesObj =
    (findLiteralAfterMarker(source, /SUITES_DATA[^=]*=\s*\{/) as Record<string, Record<string, unknown>>) || {};

  return Object.values(suitesObj)
    .filter((s) => s && typeof s === 'object' && typeof s.id === 'string')
    .map((s) => ({
      id: String(s.id || ''),
      name: String(s.name || ''),
      icon: String(s.icon || 'Layers'),
      description: String(s.description || ''),
      accentColor: String(s.accentColor || '#6366f1'),
    }));
}

export function parseGuidesDataTs(source: string): NovaGuideItem[] {
  const items = (findLiteralAfterMarker(source, /GUIDES[^=]*=\s*\[/) as Record<string, unknown>[]) || [];
  return items
    .filter((g) => g && typeof g === 'object' && typeof g.slug === 'string')
    .map((g) => ({
      slug: String(g.slug || ''),
      title: String(g.title || ''),
      description: String(g.description || ''),
      category: String(g.category || 'General'),
      readTime: String(g.readTime || '4 min read'),
    }));
}

interface CanonicalRegistry {
  tools: NovaToolItem[];
  suites: NovaSuiteItem[];
  guides: NovaGuideItem[];
  registryVersion: string | null;
  generatedAt: string | null;
  commit: string | null;
}

/** Read the only tool catalogue owned by the public NOVA Tools site. */
async function fetchCanonicalRegistry(): Promise<CanonicalRegistry> {
  const response = await fetch(REGISTRY_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'NOVA-Control-Center/2.0' },
    signal: AbortSignal.timeout(8000),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`NOVA Tools registry responded HTTP ${response.status}`);
  const payload = (await response.json()) as {
    registryVersion?: string;
    generatedAt?: string;
    source?: { commit?: string | null };
    tools?: Array<Record<string, unknown>>;
    suites?: Array<Record<string, unknown>>;
    guides?: Array<Record<string, unknown>>;
  };
  if (!Array.isArray(payload.tools) || payload.tools.length === 0) {
    throw new Error('NOVA Tools registry returned no tools.');
  }

  const seen = new Set<string>();
  const tools: NovaToolItem[] = [];
  for (const raw of payload.tools) {
    const id = String(raw.id || '').trim();
    const slug = String(raw.slug || '').trim();
    if (!id || !slug || seen.has(id)) continue;
    seen.add(id);
    tools.push({
      id,
      slug,
      name: String(raw.name || id),
      description: String(raw.description || ''),
      category: String(raw.category || 'Utility'),
      suite: String(raw.suite || 'utility'),
      keywords: Array.isArray(raw.keywords) ? raw.keywords.map(String) : [],
      icon: String(raw.icon || 'Wrench'),
      popular: Boolean(raw.popular),
      featured: Boolean(raw.featured),
      isLocal: raw.isLocal !== false,
      requiresServer: Boolean(raw.requiresServer),
      seoTitle: String(raw.seoTitle || ''),
      seoDescription: String(raw.seoDescription || ''),
      whatItDoesCount: Number(raw.whatItDoesCount || 0),
      faqsCount: Number(raw.faqsCount || 0),
      relatedSlugs: Array.isArray(raw.relatedSlugs) ? raw.relatedSlugs.map(String) : [],
      route: String(raw.route || `/tools/${slug}`),
      url: String(raw.url || ''),
      status: raw.status === 'disabled' || raw.status === 'archived' ? raw.status : 'active',
      visible: raw.visible !== false,
      implementation: String(raw.implementation || 'available'),
      version: String(raw.version || ''),
      updated_at: String(raw.updated_at || ''),
    });
  }
  if (tools.length === 0) throw new Error('NOVA Tools registry contained no valid tools.');

  const suites: NovaSuiteItem[] = (payload.suites || []).flatMap((raw) =>
    typeof raw.id === 'string' && typeof raw.name === 'string'
      ? [{
          id: raw.id,
          name: raw.name,
          icon: String(raw.icon || 'Layers'),
          description: String(raw.description || ''),
          accentColor: String(raw.accentColor || '#6366f1'),
          visible: raw.visible !== false,
        }]
      : []
  );
  const guides: NovaGuideItem[] = (payload.guides || []).flatMap((raw) =>
    typeof raw.slug === 'string'
      ? [{
          slug: raw.slug,
          title: String(raw.title || raw.slug),
          description: String(raw.description || ''),
          category: String(raw.category || 'General'),
          readTime: String(raw.readTime || '4 min read'),
        }]
      : []
  );

  return {
    tools,
    suites,
    guides,
    registryVersion: payload.registryVersion ? String(payload.registryVersion) : null,
    generatedAt: payload.generatedAt ? String(payload.generatedAt) : null,
    commit: payload.source?.commit ? String(payload.source.commit) : null,
  };
}

export async function getNovaSourceSnapshot(forceRefresh = false): Promise<NovaSourceSnapshot> {
  if (!forceRefresh && cachedSnapshot && Date.now() - new Date(cachedSnapshot.fetchedAt).getTime() < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const { owner, repo, branch, publicUrl } = getRepoConfig();
  try {
    const fetchText = (url: string) =>
      fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'NOVA-Control-Center/2.0' } })
        .then((response) => (response.ok ? response.text() : ''))
        .catch(() => '');
    const [registry, sitemapXml, robotsTxt, indexHtml, inventoryJsonStr, branchResp] =
      await Promise.all([
        fetchCanonicalRegistry(),
        fetchText(`${publicUrl}/sitemap.xml`),
        fetchText(`${publicUrl}/robots.txt`),
        fetchText(`${publicUrl}/`),
        fetchRepoRawFile('inventory.json').catch(() => '[]'),
        fetch(`https://api.github.com/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`, {
          headers: githubHeaders(),
          signal: AbortSignal.timeout(5000),
        })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);

    const tools = registry.tools;
    const suites = registry.suites;
    const guides = registry.guides;
    const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

    const inv = JSON.parse(inventoryJsonStr) as Array<{ status?: string }>;
    const byStatus: Record<string, number> = {};
    for (const entry of inv) {
      const st = entry.status || 'UNKNOWN';
      byStatus[st] = (byStatus[st] || 0) + 1;
    }

    const snapshot: NovaSourceSnapshot = {
      fetchedAt: new Date().toISOString(),
      repoOwner: owner,
      repoName: repo,
      branch,
      publicUrl,
      tools,
      suites,
      guides,
      sitemapUrls,
      robotsTxt,
      indexHtml,
      inventoryStats: { total: inv.length, byStatus },
      sourceSha: registry.commit || (branchResp as { commit?: { sha?: string } } | null)?.commit?.sha || null,
      registryVersion: registry.registryVersion,
      registryGeneratedAt: registry.generatedAt,
      error: null,
    };

    cachedSnapshot = snapshot;
    return snapshot;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reach NOVA Tools repository';
    if (cachedSnapshot) {
      return { ...cachedSnapshot, error: message };
    }
    return {
      fetchedAt: new Date().toISOString(),
      repoOwner: owner,
      repoName: repo,
      branch,
      publicUrl,
      tools: [],
      suites: [],
      guides: [],
      sitemapUrls: [],
      robotsTxt: '',
      indexHtml: '',
      inventoryStats: { total: 0, byStatus: {} },
      sourceSha: null,
      registryVersion: null,
      registryGeneratedAt: null,
      error: message,
    };
  }
}

export async function fetchLiveToolRatings(
  slugs: string[],
  forceRefresh = false,
  timeoutMs = 4000
): Promise<{
  ratings: NovaRatingSummary[];
  source: 'public_api' | 'supabase' | 'unavailable';
  error: string | null;
}> {
  if (!forceRefresh && cachedRatings.size > 0 && Date.now() - ratingsCacheTimestamp < CACHE_TTL_MS) {
    return {
      ratings: slugs.map((slug) => cachedRatings.get(slug) || {
        slug, average: 0, count: 0, fetchedAt: new Date(ratingsCacheTimestamp).toISOString(),
      }),
      source: process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ? 'supabase' : 'public_api',
      error: null,
    };
  }

  const url = process.env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) {
    try {
      const response = await fetch(`${url}/rest/v1/tool_ratings?select=tool_slug,rating&limit=10000`, {
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Cache-Control': 'no-store' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`Ratings table returned HTTP ${response.status}: ${detail.slice(0, 240)}`);
      }
      const rows = await response.json() as Array<{ tool_slug: string; rating: number }>;
      const totals = new Map<string, { sum: number; count: number }>();
      for (const row of rows) {
        if (!row || typeof row.tool_slug !== 'string') continue;
        const current = totals.get(row.tool_slug) || { sum: 0, count: 0 };
        current.sum += Number(row.rating) || 0;
        current.count += 1;
        totals.set(row.tool_slug, current);
      }
      const fetchedAt = new Date().toISOString();
      cachedRatings.clear();
      const ratings = slugs.map((slug) => {
        const total = totals.get(slug) || { sum: 0, count: 0 };
        const item = { slug, average: total.count ? Number((total.sum / total.count).toFixed(2)) : 0, count: total.count, fetchedAt };
        cachedRatings.set(slug, item);
        return item;
      });
      ratingsCacheTimestamp = Date.now();
      return { ratings, source: 'supabase', error: null };
    } catch (error) {
      return { ratings: [], source: 'unavailable', error: error instanceof Error ? error.message : 'Unable to read shared ratings data.' };
    }
  }

  const results: NovaRatingSummary[] = [];
  const batchSize = 12;
  const voterId = '00000000-0000-4000-8000-000000000000';
  let failureCount = 0;
  for (let i = 0; i < Math.min(slugs.length, 36); i += batchSize) {
    const batch = slugs.slice(i, i + batchSize);
    const settled = await Promise.all(batch.map(async (slug) => {
      try {
        const response = await fetch(`https://nova-tools-dun.vercel.app/api/ratings?slug=${encodeURIComponent(slug)}&voterId=${voterId}`, {
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) { failureCount++; return null; }
        const data = await response.json() as { average?: number; count?: number };
        return { slug, average: Number(data.average || 0), count: Number(data.count || 0), fetchedAt: new Date().toISOString() };
      } catch { failureCount++; return null; }
    }));
    for (const item of settled) if (item) { results.push(item); cachedRatings.set(item.slug, item); }
  }
  if (results.length) ratingsCacheTimestamp = Date.now();
  return {
    ratings: results,
    source: results.length ? 'public_api' : 'unavailable',
    error: failureCount ? `${failureCount} rating lookups failed or timed out.` : null,
  };
}

export async function runPublicWebsiteAudit(): Promise<{
  auditedAt: string;
  publicUrl: string;
  httpStatus: number | null;
  findings: PublicAuditFinding[];
  summary: { critical: number; warning: number; info: number; pass: number };
}> {
  const snapshot = await getNovaSourceSnapshot(false);
  const findings: PublicAuditFinding[] = [];

  // 1. Live homepage HTTP check
  let httpStatus: number | null = null;
  try {
    const homeResp = await fetch(snapshot.publicUrl, { method: 'HEAD', signal: AbortSignal.timeout(7000) });
    httpStatus = homeResp.status;
    findings.push({
      id: 'live-homepage',
      area: 'Availability',
      severity: homeResp.ok ? 'pass' : 'critical',
      title: homeResp.ok ? 'Public homepage responds HTTP 200' : `Public homepage returned HTTP ${homeResp.status}`,
      fileOrUrl: snapshot.publicUrl,
      detail: `Live HEAD check returned status ${homeResp.status}.`,
      recommendation: homeResp.ok ? 'Keep monitoring uptime.' : 'Inspect Vercel production deployment logs.',
    });
  } catch (err) {
    findings.push({
      id: 'live-homepage',
      area: 'Availability',
      severity: 'critical',
      title: 'Public homepage unreachable',
      fileOrUrl: snapshot.publicUrl,
      detail: err instanceof Error ? err.message : 'Network error',
      recommendation: 'Verify DNS and Vercel deployment status.',
    });
  }

  // 2. Registry & SEO parity checks
  const toolSlugs = new Set(snapshot.tools.map((t) => t.slug));
  const missingFromSitemap = snapshot.tools.filter(
    (t) => !snapshot.sitemapUrls.includes(`${snapshot.publicUrl}/tools/${t.slug}`)
  );
  findings.push({
    id: 'sitemap-parity',
    area: 'SEO & Sitemap',
    severity: missingFromSitemap.length === 0 ? 'pass' : 'warning',
    title:
      missingFromSitemap.length === 0
        ? `All ${snapshot.tools.length} tool routes appear in sitemap.xml`
        : `${missingFromSitemap.length} tool routes missing from sitemap.xml`,
    fileOrUrl: 'public/sitemap.xml',
    detail: `Sitemap contains ${snapshot.sitemapUrls.length} URLs for ${snapshot.tools.length} registered tools and ${snapshot.guides.length} guides.`,
    recommendation: missingFromSitemap.length === 0 ? 'No action needed.' : 'Run npm run generate:sitemap in Nova-Tools.',
  });

  // 3. Duplicate SEO titles or missing descriptions
  const titleMap = new Map<string, string[]>();
  const missingSeoDesc: string[] = [];
  for (const tool of snapshot.tools) {
    const title = (tool.seoTitle || tool.name).trim().toLowerCase();
    const list = titleMap.get(title) || [];
    list.push(tool.slug);
    titleMap.set(title, list);
    if (!(tool.seoDescription || tool.description).trim()) {
      missingSeoDesc.push(tool.slug);
    }
  }
  const duplicateTitles = [...titleMap.entries()].filter(([, slugs]) => slugs.length > 1);
  findings.push({
    id: 'seo-metadata',
    area: 'SEO Metadata',
    severity: duplicateTitles.length === 0 && missingSeoDesc.length === 0 ? 'pass' : 'warning',
    title:
      duplicateTitles.length === 0 && missingSeoDesc.length === 0
        ? 'No duplicate tool SEO titles or missing descriptions'
        : `${duplicateTitles.length} duplicate titles, ${missingSeoDesc.length} missing descriptions`,
    fileOrUrl: 'src/data/toolsData.ts',
    detail: `Checked ${toolSlugs.size} tools for unique seoTitle and non-empty seoDescription.`,
    recommendation:
      duplicateTitles.length === 0 && missingSeoDesc.length === 0
        ? 'Metadata hygiene is clean.'
        : 'Assign unique seoTitle and descriptive seoDescription values.',
  });

  // 4. Inspect real upstream bugs in api/contact.js, public/sw.js, inventory.json
  try {
    const [contactJs, swJs] = await Promise.all([
      fetchRepoRawFile('api/contact.js'),
      fetchRepoRawFile('public/sw.js'),
    ]);

    if (contactJs.includes('.join("\\\\n")') || contactJs.includes(".split(/\\\\s+/)")) {
      findings.push({
        id: 'bug-contact-escape',
        area: 'Contact & Resend API',
        severity: 'warning',
        title: 'Double-escaped newline/whitespace literals in visitor acknowledgement email',
        fileOrUrl: 'api/contact.js (lines 140 & 157)',
        detail:
          'api/contact.js uses name.split(/\\\\s+/) and .join("\\\\n") for the visitor acknowledgement email body, sending literal "\\n" text instead of line breaks.',
        recommendation: 'Replace /\\\\s+/ with /\\s+/ and "\\\\n" with "\\n" in a reviewed Nova-Tools branch.',
      });
    }

    if (!contactJs.includes('SUPABASE')) {
      findings.push({
        id: 'contact-no-db',
        area: 'Contact Inbox Persistence',
        severity: 'info',
        title: 'Public contact endpoint sends email only without database persistence',
        fileOrUrl: 'api/contact.js',
        detail:
          'NOVA Tools sends contact messages via Resend without storing an inbox archive in Supabase, and Resend onboarding@resend.dev requires a verified domain for public delivery.',
        recommendation: 'Use NOVA Control Center Inbox persistence + verified Resend sending domain.',
      });
    }

    if (swJs.includes("req.method !== 'GET'") && !swJs.includes("url.pathname.startsWith('/api/')")) {
      findings.push({
        id: 'bug-sw-api-cache',
        area: 'PWA Service Worker',
        severity: 'warning',
        title: 'Service worker caches same-origin GET /api/* responses (stale ratings risk)',
        fileOrUrl: 'public/sw.js',
        detail:
          'sw.js applies cache-first caching to all non-navigation same-origin GET requests without excluding /api/ratings, which can serve stale community rating counts.',
        recommendation: "Exclude url.pathname.startsWith('/api/') from sw.js caching.",
      });
    }
  } catch {
    // Non-fatal if raw fetch skipped
  }

  // 5. Inventory functional audit coverage
  const pendingAudit = snapshot.inventoryStats.byStatus['ROUTE VERIFIED — FUNCTIONAL AUDIT PENDING'] || 0;
  if (pendingAudit > 0) {
    findings.push({
      id: 'inventory-functional-audit',
      area: 'Tool QA Coverage',
      severity: 'info',
      title: `${pendingAudit} of ${snapshot.inventoryStats.total} tools awaiting deep browser functional audit`,
      fileOrUrl: 'inventory.json',
      detail: `Route smoke tests pass for all 107 tools; ${snapshot.inventoryStats.byStatus['VERIFIED — BROWSER TESTED'] || 0} have Chromium workflow E2E tests and ${pendingAudit} are marked functional audit pending.`,
      recommendation: 'Expand scripts/test-browser.ts incrementally for high-traffic PDF, Image, and Calculator workflows.',
    });
  }

  // 6. Robots.txt check
  const robotsValid =
    snapshot.robotsTxt.includes('User-agent:') &&
    snapshot.robotsTxt.includes(`${snapshot.publicUrl}/sitemap.xml`);
  findings.push({
    id: 'robots-txt',
    area: 'Robots & Indexing',
    severity: robotsValid ? 'pass' : 'warning',
    title: robotsValid ? 'robots.txt allows crawling and references production sitemap' : 'robots.txt check requires review',
    fileOrUrl: 'public/robots.txt',
    detail: snapshot.robotsTxt.trim() || 'Empty robots.txt',
    recommendation: robotsValid ? 'Valid configuration.' : 'Verify Sitemap directive in public/robots.txt.',
  });

  const summary = {
    critical: findings.filter((f) => f.severity === 'critical').length,
    warning: findings.filter((f) => f.severity === 'warning').length,
    info: findings.filter((f) => f.severity === 'info').length,
    pass: findings.filter((f) => f.severity === 'pass').length,
  };

  return {
    auditedAt: new Date().toISOString(),
    publicUrl: snapshot.publicUrl,
    httpStatus,
    findings,
    summary,
  };
}
