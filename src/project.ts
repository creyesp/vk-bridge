import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, dirname, relative, isAbsolute } from "node:path";

export type GitFn = (args: string[], cwd: string) => string | null;

export const realGit: GitFn = (args, cwd) => {
  try {
    return execFileSync("git", args, { cwd, timeout: 500, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    return null;
  }
};

/** Nombre del proyecto de una carpeta en el tablero: el repo principal, relativo a ~/Projects (o a VK_BRIDGE_PROJECTS_ROOT). */
export function resolveProjectName(cwd: string, opts: { projectsRoot?: string; git?: GitFn } = {}): string {
  const projectsRoot = opts.projectsRoot ?? process.env.VK_BRIDGE_PROJECTS_ROOT ?? `${homedir()}/Projects`;
  const git = opts.git ?? realGit;
  const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], cwd);
  // Sin git, el nombre de la carpeta dice más que «Sin repo».
  if (!common) return basename(cwd) || "Sin repo";
  const repoRoot = basename(common) === ".git" ? dirname(common) : common;
  const rel = relative(projectsRoot, repoRoot);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) return rel;
  return basename(repoRoot);
}
