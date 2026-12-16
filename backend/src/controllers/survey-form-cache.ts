import { createHash } from 'crypto';

export function surveyFormEtag(form: unknown): string {
  const serialized = JSON.stringify(form);
  return `"${createHash('sha256').update(serialized).digest('hex')}"`;
}

export function ifNoneMatchMatches(
  header: string | string[] | undefined,
  etag: string,
): boolean {
  const values = Array.isArray(header) ? header : [header ?? ''];
  const candidateTags = values.flatMap((value) => value.split(','));
  const normalizedEtag = etag.replace(/^W\//, '');

  return candidateTags.some((candidate) => {
    const trimmed = candidate.trim();
    return trimmed === '*' || trimmed.replace(/^W\//, '') === normalizedEtag;
  });
}
