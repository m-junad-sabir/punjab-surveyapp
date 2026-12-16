import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServer } from 'vite';

const responses = [{
  response_id: 'draft-1',
  form_id: 1,
  device_id: 'device-1',
  started_at: '2026-12-15T00:00:00.000Z',
  answers: [{ question_id: 1, answer_value: { name: 'Draft Factory' } }],
  sync_status: 'draft',
  created_at: '2026-12-15T00:00:00.000Z',
}];

const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, watch: { ignored: ['**'] } },
  plugins: [{
    name: 'home-page-test-contexts',
    enforce: 'pre',
    resolveId(source) {
      if (source === '../context/SurveyContext') return '\0test-home-survey-context';
      if (source === '../context/AuthContext') return '\0test-home-auth-context';
    },
    load(id) {
      if (id === '\0test-home-survey-context') {
        return `export function useSurvey() {
          return {
            form: null, fetchForm: () => {}, formLoading: false, formError: null,
            isOnline: false, pendingCount: 0, responses: ${JSON.stringify(responses)},
          };
        }`;
      }
      if (id === '\0test-home-auth-context') {
        return 'export function useAuth() { return { user: { user_id: "surveyor-1", role_name: "Surveyor", full_name: "Test User" }, hasPermission: () => false }; }';
      }
    },
  }],
});
after(() => server.close());
const { default: DashboardPage } = await server.ssrLoadModule('/src/pages/DashboardPage.tsx');

test('Home shows Saved count without listing local drafts', () => {
  const router = createMemoryRouter([{ path: '/', element: React.createElement(DashboardPage) }]);
  const tree = React.createElement(
    QueryClientProvider,
    { client: new QueryClient() },
    React.createElement(RouterProvider, { router }),
  );
  const html = renderToStaticMarkup(tree);

  assert.match(html, /My Approved Surveys/);
  assert.match(html, /Saved<\/div>/);
  assert.doesNotMatch(html, /Recent Surveys|Draft Factory/);
});
