import { github, moduleLabels } from './model.mjs';

const headings = { new: 'Nové', improved: 'Vylepšené', fixed: 'Opravy' };

function escapeMarkdown(text) {
  return text.replace(/[\\`*_[\]<>|~]/g, '\\$&');
}

/** Render the human-facing categories shared by CHANGELOG.md and GitHub Releases. */
export function renderNotes({ entries, summary }, level = 3) {
  const sections = [];
  if (summary) sections.push(escapeMarkdown(summary));
  for (const [type, heading] of Object.entries(headings)) {
    const items = entries
      .filter((entry) => entry.type === type)
      .map(({ module, text, pr, issues }) => {
        const links = [
          `[#${pr}](${github}/pull/${pr})`,
          ...issues.map((issue) => `[#${issue}](${github}/issues/${issue})`),
        ];
        return `- ${moduleLabels[module]}: ${escapeMarkdown(text)} (${links.join(', ')})`;
      });
    if (items.length) sections.push(`${'#'.repeat(level)} ${heading}\n\n${items.join('\n')}`);
  }
  const internal = entries.filter((entry) => entry.type === 'internal').length;
  if (internal) {
    sections.push(`<details>\n<summary>Interní změny: ${internal}</summary>\n</details>`);
  }
  return sections.join('\n\n');
}

/** Generate the committed Markdown from the newest versions back to the oldest. */
export function renderChangelog(data) {
  const sections = [
    '# Přehled změn HomeBrain',
    '<!-- Generováno z changelog/releases.json příkazem pnpm changelog:build. -->',
    ['## Nevydáno', renderNotes(data.unreleased)].filter(Boolean).join('\n\n'),
    ...data.releases
      .toReversed()
      .map((release) =>
        [`## ${release.version} · ${release.date}`, renderNotes(release)]
          .filter(Boolean)
          .join('\n\n'),
      ),
  ];
  return `${sections.join('\n\n')}\n`;
}
