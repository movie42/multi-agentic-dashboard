import type { SyncBranchRequest } from "@/common/gitGraph/schema";
import type { SyncBranchResult } from "@/common/gitGraph/types";
import { dirtyCount, parseWorktreeList, runGit, tryGit } from "./git";

/**
 * Brings a local branch up to its remote branch, as a double click on a remote ref does in GitKraken:
 * fetch, then fast-forward only. A missing local branch is created as a tracking branch and checked out here.
 */
export async function syncBranch(request: SyncBranchRequest): Promise<SyncBranchResult> {
  const cwd = request.worktreePath;
  const slash = request.remoteBranch.indexOf("/");
  const remote = request.remoteBranch.slice(0, slash);
  const branch = request.remoteBranch.slice(slash + 1);
  if (slash <= 0 || !branch) throw new Error(`'${request.remoteBranch}'에서 원격과 브랜치 이름을 못 읽었어요`);
  if ((await tryGit(cwd, ["check-ref-format", "--branch", branch])) === null) throw new Error(`'${branch}'은 브랜치 이름으로 쓸 수 없어요`);

  await runGit(cwd, ["fetch", "--quiet", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]);
  const remoteSha = (await runGit(cwd, ["rev-parse", `refs/remotes/${remote}/${branch}`])).trim();
  const localSha = await tryGit(cwd, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`]);

  if (localSha === null) {
    const dirty = await dirtyCount(cwd);
    if (dirty > 0) throw new Error(`커밋 안 한 변경이 ${dirty}개 있어서 '${branch}'로 전환하지 않았어요. 커밋하거나 stash한 뒤 다시 해 주세요`);
    await runGit(cwd, ["switch", "-c", branch, "--track", `${remote}/${branch}`]);
    return { branch, updated: true, worktreePath: cwd };
  }

  const holder = parseWorktreeList(await runGit(cwd, ["worktree", "list", "--porcelain"]))[branch] ?? null;
  if (localSha === remoteSha) return { branch, updated: false, worktreePath: holder };
  if ((await tryGit(cwd, ["merge-base", "--is-ancestor", localSha, remoteSha])) === null) {
    throw new Error(`로컬 '${branch}'와 ${remote}/${branch}가 갈라져서 fast-forward로 맞출 수 없어요. 직접 rebase하거나 merge해 주세요`);
  }
  if (holder) {
    await runGit(holder, ["merge", "--ff-only", "--quiet", `${remote}/${branch}`]);
  } else {
    await runGit(cwd, ["update-ref", `refs/heads/${branch}`, remoteSha, localSha]);
  }
  return { branch, updated: true, worktreePath: holder };
}
