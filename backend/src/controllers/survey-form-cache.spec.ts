import { ifNoneMatchMatches, surveyFormEtag } from './survey-form-cache';

describe('survey form cache validators', () => {
  const etag = surveyFormEtag({ version: 3, sections: [] });

  it('creates a stable validator and changes it when the form changes', () => {
    expect(surveyFormEtag({ version: 3, sections: [] })).toBe(etag);
    expect(surveyFormEtag({ version: 4, sections: [] })).not.toBe(etag);
  });

  it('matches wildcard, weak, and comma-separated If-None-Match values', () => {
    expect(ifNoneMatchMatches('*', etag)).toBe(true);
    expect(ifNoneMatchMatches(`W/${etag}`, etag)).toBe(true);
    expect(ifNoneMatchMatches(`"other", ${etag}`, etag)).toBe(true);
    expect(ifNoneMatchMatches('"other"', etag)).toBe(false);
  });
});
