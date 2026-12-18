import { execFileSync } from 'node:child_process';
import { repository } from './model.mjs';

/** Read commit metadata from Git without invoking a shell or accessing the network. */
export function git(args, cwd = process.cwd()) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

/** Resolve one Git revision before passing it to a range query. */
export function commitSha(ref, cwd) {
  return git(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], cwd);
}

/** Identify PRs by their squash subject, including their cherry-picks on release branches. */
export function rangePullRequests(from, to, cwd) {
  const end = commitSha(to, cwd);
  const range = from ? `${commitSha(from, cwd)}..${end}` : end;
  const output = git(['log', '--reverse', '--format=%s%x00%B%x00', range, '--'], cwd);
  const records = output.split('\0');
  const prs = new Map();
  for (let index = 0; index + 1 < records.length; index += 2) {
    const subject = records[index].trim();
    const match = /\(#([1-9]\d*)\)$/.exec(subject);
    if (!match) continue;
    const pr = Number(match[1]);
    const item = prs.get(pr) ?? { pr, subject, messages: [] };
    item.messages.push(records[index + 1].trim());
    prs.set(pr, item);
  }
  return [...prs.values()];
}

/** Read public GitHub metadata via gh, optionally gathering every result page. */
export function githubApi(path, paginate = false) {
  const args = [
    'api',
    ...(paginate ? ['--paginate', '--slurp'] : []),
    `repos/${repository}/${path}`,
  ];
  const result = JSON.parse(
    execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }),
  );
  return paginate ? result.flat() : result;
}
