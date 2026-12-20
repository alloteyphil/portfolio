import { z } from "zod";
import { env } from "./env";
import { getOctokit } from "./github";
import type { CachedGithubRepo, PortfolioConfig } from "@/types/project";

const CONFIG_PATH = "data/portfolio-config.json";

const sourceVisibilitySchema = z.union([z.literal("public"), z.literal("private")]);

const manualProjectSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  fullName: z.string().min(1),
  description: z.string().default(""),
  homepageUrl: z.string().url(),
  repositoryUrl: z.union([z.string().url(), z.null()]).default(null),
  sourceVisibility: sourceVisibilitySchema.default("private"),
  language: z.union([z.string(), z.null()]).default(null),
  topics: z.array(z.string()).default([]),
  createdAt: z.string().default(() => new Date().toISOString())
});

const cachedGithubRepoSchema = z.object({
  name: z.string(),
  fullName: z.string(),
  description: z.union([z.string(), z.null()]).default(null),
  homepage: z.union([z.string(), z.null()]).default(null),
  htmlUrl: z.string(),
  defaultBranch: z.string().default("main"),
  language: z.union([z.string(), z.null()]).default(null),
  topics: z.array(z.string()).default([]),
  pushedAt: z.string(),
  isPrivate: z.boolean().default(false)
});

const portfolioConfigSchema = z.object({
  manualProjects: z.array(manualProjectSchema).default([]),
  order: z.array(z.string()).default([]),
  cachedGithubRepos: z.array(cachedGithubRepoSchema).default([]),
  cachedAt: z.union([z.string(), z.null()]).default(null)
});

const EMPTY_CONFIG: PortfolioConfig = {
  manualProjects: [],
  order: [],
  cachedGithubRepos: [],
  cachedAt: null
};

function getRepoTarget(): { owner: string; repo: string } {
  const repoSlug = env.PORTFOLIO_CONFIG_REPO ?? env.GITHUB_USERNAME;
  if (!repoSlug) {
    throw new Error("PORTFOLIO_CONFIG_REPO or GITHUB_USERNAME must be set.");
  }

  if (repoSlug.includes("/")) {
    const [owner, repo] = repoSlug.split("/");
    if (!owner || !repo) {
      throw new Error("PORTFOLIO_CONFIG_REPO must be 'owner/repo'.");
    }
    return { owner, repo };
  }

  const repo = env.PORTFOLIO_CONFIG_REPO_NAME ?? "portfolio";
  return { owner: repoSlug, repo };
}

type RemoteFile = { content: string; sha: string };

async function fetchRemoteConfigFile(): Promise<RemoteFile | null> {
  if (!env.GITHUB_TOKEN) return null;

  try {
    const { owner, repo } = getRepoTarget();
    const { data } = await getOctokit().request("GET /repos/{owner}/{repo}/contents/{path}", {
      owner,
      repo,
      path: CONFIG_PATH,
      headers: { accept: "application/vnd.github+json" }
    });

    if (Array.isArray(data) || data.type !== "file" || !("content" in data) || typeof data.content !== "string") {
      return null;
    }

    const decoded = Buffer.from(data.content, "base64").toString("utf-8");
    return { content: decoded, sha: data.sha };
  } catch (error) {
    if (isNotFoundError(error)) return null;
    console.error("Failed to fetch portfolio config from GitHub:", error);
    return null;
  }
}

function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "status" in error &&
      (error as { status?: number }).status === 404
  );
}

/** Returns null when the content is not valid JSON or does not match the schema. */
function parseConfigContent(content: string): PortfolioConfig | null {
  try {
    const json = JSON.parse(content) as unknown;
    const parsed = portfolioConfigSchema.safeParse(json);
    if (!parsed.success) {
      console.error("Invalid portfolio config payload:", parsed.error.issues);
      return null;
    }
    return parsed.data;
  } catch (error) {
    console.error("Unable to parse portfolio config JSON:", error);
    return null;
  }
}

async function readLocalConfigFile(): Promise<PortfolioConfig> {
  try {
    const localConfig = (await import("@/data/portfolio-config.json")) as { default?: unknown } & Record<string, unknown>;
    const value = (localConfig.default ?? localConfig) as unknown;
    const parsed = portfolioConfigSchema.safeParse(value);
    if (!parsed.success) return EMPTY_CONFIG;
    return parsed.data;
  } catch {
    return EMPTY_CONFIG;
  }
}

export async function getPortfolioConfig(): Promise<PortfolioConfig> {
  const remote = await fetchRemoteConfigFile();
  if (remote) {
    return parseConfigContent(remote.content) ?? EMPTY_CONFIG;
  }
  return readLocalConfigFile();
}

/** Serialized for comparison. Ignores the config repo's own push date, which every snapshot commit changes. */
function comparableRepos(repos: CachedGithubRepo[], configRepo: string): string {
  return JSON.stringify(
    repos
      .map((repo) => (repo.fullName.toLowerCase() === configRepo ? { ...repo, pushedAt: "" } : repo))
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
  );
}

/**
 * Persists a fresh GitHub repo snapshot into the portfolio config.
 * Writes only on top of a remote file that was just read and validated, so hand edits are never
 * replaced by a fallback, and skips the commit when no repo changed.
 */
export async function saveCachedGithubRepos(repos: CachedGithubRepo[]): Promise<void> {
  const remote = await fetchRemoteConfigFile();
  const current = remote ? parseConfigContent(remote.content) : null;
  if (!remote || !current) {
    console.warn("Skipping GitHub repo snapshot: the remote portfolio config is unavailable or invalid.");
    return;
  }

  const { owner, repo } = getRepoTarget();
  const configRepo = `${owner}/${repo}`.toLowerCase();
  if (comparableRepos(repos, configRepo) === comparableRepos(current.cachedGithubRepos, configRepo)) return;

  const updated: PortfolioConfig = {
    manualProjects: current.manualProjects,
    order: current.order,
    cachedGithubRepos: repos,
    cachedAt: new Date().toISOString()
  };
  const serialized = `${JSON.stringify(updated, null, 2)}\n`;

  await getOctokit().request("PUT /repos/{owner}/{repo}/contents/{path}", {
    owner,
    repo,
    path: CONFIG_PATH,
    message: "chore: update cached github repo snapshot",
    content: Buffer.from(serialized, "utf-8").toString("base64"),
    sha: remote.sha,
    headers: { accept: "application/vnd.github+json" }
  });
}
