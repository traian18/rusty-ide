import React from "react";
import { BookOpen, Brain, Clock, Database, Drama, FolderTree, Globe, Hash, ListTree, Plug, type LucideIcon } from "lucide-react";
import type { McpServerConfig } from "../../model";
import type { McpTabKey } from "../../service/specializedTypes";
import { AtlassianIcon, GitHubIcon } from "./icons";
import { BRAND_MARKS, type BrandSlug } from "./brandMarks";
import styles from "./SpecializedMcp.module.css";

type IconComponent = React.FC<{ size?: number; className?: string }>;

/** A server Rusty recognises: its name, its mark, and the dedicated tab when it has one. */
export interface KnownIntegration {
  label: string;
  Icon: IconComponent;
  tab?: McpTabKey;
}

function brand(slug: BrandSlug): IconComponent {
  const mark = BRAND_MARKS[slug];
  const BrandIcon: IconComponent = ({ size = 16, className }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d={mark.path} />
    </svg>
  );
  BrandIcon.displayName = `${mark.title}Mark`;
  return BrandIcon;
}

function glyph(Icon: LucideIcon): IconComponent {
  return ({ size = 16, className }) => <Icon size={size} className={className} aria-hidden="true" />;
}

/** First match wins, so the more specific words come first (GitHub before Git). Each word is matched
 * whole against the server's id, display name, URL and command. */
const KNOWN: { words: string[]; integration: KnownIntegration }[] = [
  { words: ["github", "githubcopilot"], integration: { label: "GitHub", Icon: GitHubIcon, tab: "github" } },
  { words: ["atlassian", "jira", "confluence"], integration: { label: "Atlassian", Icon: AtlassianIcon, tab: "atlassian" } },
  { words: ["gitlab"], integration: { label: "GitLab", Icon: brand("gitlab") } },
  { words: ["linear"], integration: { label: "Linear", Icon: brand("linear") } },
  { words: ["notion"], integration: { label: "Notion", Icon: brand("notion") } },
  { words: ["sentry"], integration: { label: "Sentry", Icon: brand("sentry") } },
  { words: ["figma"], integration: { label: "Figma", Icon: brand("figma") } },
  { words: ["slack"], integration: { label: "Slack", Icon: glyph(Hash) } },
  { words: ["discord"], integration: { label: "Discord", Icon: brand("discord") } },
  { words: ["stripe"], integration: { label: "Stripe", Icon: brand("stripe") } },
  { words: ["cloudflare"], integration: { label: "Cloudflare", Icon: brand("cloudflare") } },
  { words: ["vercel"], integration: { label: "Vercel", Icon: brand("vercel") } },
  { words: ["supabase"], integration: { label: "Supabase", Icon: brand("supabase") } },
  { words: ["postgres", "postgresql", "pg"], integration: { label: "PostgreSQL", Icon: brand("postgresql") } },
  { words: ["mongo", "mongodb"], integration: { label: "MongoDB", Icon: brand("mongodb") } },
  { words: ["redis"], integration: { label: "Redis", Icon: brand("redis") } },
  { words: ["sqlite"], integration: { label: "SQLite", Icon: glyph(Database) } },
  { words: ["docker"], integration: { label: "Docker", Icon: brand("docker") } },
  { words: ["kubernetes", "k8s"], integration: { label: "Kubernetes", Icon: brand("kubernetes") } },
  { words: ["grafana"], integration: { label: "Grafana", Icon: brand("grafana") } },
  { words: ["datadog"], integration: { label: "Datadog", Icon: brand("datadog") } },
  { words: ["gdrive", "googledrive", "google-drive"], integration: { label: "Google Drive", Icon: brand("googledrive") } },
  { words: ["obsidian"], integration: { label: "Obsidian", Icon: brand("obsidian") } },
  { words: ["brave", "brave-search"], integration: { label: "Brave Search", Icon: brand("brave") } },
  { words: ["puppeteer"], integration: { label: "Puppeteer", Icon: brand("puppeteer") } },
  { words: ["playwright"], integration: { label: "Playwright", Icon: glyph(Drama) } },
  { words: ["context7"], integration: { label: "Context7", Icon: glyph(BookOpen) } },
  { words: ["git"], integration: { label: "Git", Icon: brand("git") } },
  { words: ["filesystem"], integration: { label: "Filesystem", Icon: glyph(FolderTree) } },
  { words: ["memory"], integration: { label: "Memory", Icon: glyph(Brain) } },
  { words: ["fetch"], integration: { label: "Fetch", Icon: glyph(Globe) } },
  { words: ["sequential-thinking", "sequentialthinking"], integration: { label: "Sequential thinking", Icon: glyph(ListTree) } },
  { words: ["time"], integration: { label: "Time", Icon: glyph(Clock) } },
];

const PlugMark = glyph(Plug);

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = KNOWN.map(({ words, integration }) => ({
  pattern: new RegExp(`(^|[^a-z0-9])(${words.map(escape).join("|")})($|[^a-z0-9])`),
  integration,
}));

/** Only what identifies a server; other screens pass their own, looser server shapes. */
type ServerLike = Pick<McpServerConfig, "name"> & { displayName?: string; transport?: { type?: string; url?: string; command?: string; args?: string[] } };

/** The known integration a server is, from its id, name, URL or command; undefined for anything else. */
export function knownIntegration(server: ServerLike): KnownIntegration | undefined {
  const transport = server.transport ?? {};
  const text = [server.name, server.displayName, transport.url, transport.command, ...(transport.args ?? [])]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return MATCHERS.find(({ pattern }) => pattern.test(text))?.integration;
}

/** A server's mark in a small tile: the brand or a fitting glyph for a known server, a plug otherwise. */
export function ServerMark({ server, size = "md" }: { server: ServerLike; size?: "sm" | "md" }) {
  const known = knownIntegration(server);
  const Icon = known?.Icon ?? PlugMark;
  return (
    <span className={`${styles.serverMark} ${size === "sm" ? styles.serverMarkSm : ""} ${known ? "" : styles.serverMarkUnknown}`} title={known?.label}>
      <Icon size={size === "sm" ? 12 : 16} />
    </span>
  );
}

/** A server's bare icon, for chips and menus that have no room for the tile. */
export function ServerIcon({ server, size = 13 }: { server: ServerLike; size?: number }) {
  const Icon = knownIntegration(server)?.Icon ?? PlugMark;
  return <Icon size={size} />;
}
