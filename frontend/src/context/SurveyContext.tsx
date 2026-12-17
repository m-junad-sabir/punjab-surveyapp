import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';
import { useIsRestoring } from '@tanstack/react-query';
import { api } from '../lib/api';
import {
  revision18FormError,
  revision19FormError,
  revision20FormError,
  revision21FormError,
} from '../lib/formRevision';
import {
  clearSurveyForm,
  getSurveyForm,
  saveSurveyForm,
  getResponse,
  getResponsesForOwner,
  getPendingResponsesForOwner,
  saveResponse,
} from '../lib/db';
import { getDeviceId } from '../lib/deviceId';
import { queryClient, queryKeys } from '../lib/queryCache';
import { scheduleIdle } from '../lib/scheduleIdle';
import { uploadPendingComplaints } from '../lib/complaints';
import type { SurveyForm, OfflineResponse, ReturnedResponsePayload } from '../types';
import { useAuth } from './AuthContext';

/**
 * Expected form version from the backend.
 * The API returns version as an integer (survey_forms.version).
 * Bump this constant whenever questionnaire or reference data changes so
 * browsers discard stale cached forms and re-fetch.
 */
const MINIMUM_FORM_VERSION = 2;
const CURRENT_FORM_CACHE_REVISION = 21;

interface SurveyContextValue {
  form:             SurveyForm | null;
  formLoading:      boolean;
  formError:        string | null;
  fetchForm:        (force?: boolean) => Promise<void>;
  clearCachedForm:  () => Promise<void>;
  responses:        OfflineResponse[];
  pendingCount:     number;
  refreshResponses: () => Promise<void>;
  refreshReturnedResponses: (force?: boolean) => Promise<void>;
  returnedError:    string | null;
  isOnline:         boolean;
}

const SurveyContext = createContext<SurveyContextValue | null>(null);

export function SurveyProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const isRestoring = useIsRestoring();
  const [form,         setForm]         = useState<SurveyForm | null>(null);
  const [formLoading,  setFormLoading]  = useState(false);
  const [formError,    setFormError]    = useState<string | null>(null);
  const [responses,    setResponses]    = useState<OfflineResponse[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [returnedError, setReturnedError] = useState<string | null>(null);
  const [isOnline,     setIsOnline]     = useState(navigator.onLine);

  // ── Online/offline tracking ──────────────────────────────────────────────
  useEffect(() => {
    const up   = () => setIsOnline(true);
    const down = () => setIsOnline(false);
    window.addEventListener('online',  up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online',  up);
      window.removeEventListener('offline', down);
    };
  }, []);

  // ── Fetch form from server ───────────────────────────────────────────────
  const fetchForm = useCallback(async (force = false) => {
    setFormLoading(true);
    setFormError(null);
    try {
      const data = await queryClient.fetchQuery({
        queryKey: queryKeys.activeForm(CURRENT_FORM_CACHE_REVISION),
        queryFn: async () => {
          const downloaded = await api.form.getActive();
          if (downloaded.version < MINIMUM_FORM_VERSION) {
            throw new Error(
              `The server survey form is version ${downloaded.version}; run database/migrate_full_questionnaire.sql to load the complete questionnaire.`,
            );
          }
          const photoQuestionCodes = new Set(
            downloaded.sections
              .flatMap((section) => section.questions)
              .filter((question) => question.answer_type === 'PHOTO')
              .map((question) => question.question_code),
          );
          if (!photoQuestionCodes.has('L_PHOTO_INTERVIEW_SESSION') ||
              !photoQuestionCodes.has('L_PHOTO_ENTRANCE_SIGNBOARD')) {
            throw new Error('Photo Evidence is missing from the active form. Run database/migration_05_photo_evidence.sql, then download the form again.');
          }
          const formRevisionError = revision18FormError(downloaded) ??
            revision19FormError(downloaded) ??
            revision20FormError(downloaded) ??
            revision21FormError(downloaded);
          if (formRevisionError) throw new Error(formRevisionError);
          return downloaded;
        },
        staleTime: force ? 0 : Infinity,
      });
      const currentForm = {
        ...data,
        client_cache_revision: CURRENT_FORM_CACHE_REVISION,
      };
      await saveSurveyForm(currentForm);
      setForm(currentForm);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to download the survey form.';
      setFormError(message);
    } finally {
      setFormLoading(false);
    }
  }, []);

  const clearCachedForm = useCallback(async () => {
    await clearSurveyForm();
    queryClient.removeQueries({ queryKey: queryKeys.activeForm(CURRENT_FORM_CACHE_REVISION) });
    setForm(null);
    setFormError('Cached questionnaire cleared. Download it again before creating a survey.');
  }, []);

  // ── Response list ────────────────────────────────────────────────────────
  const refreshResponses = useCallback(async () => {
    if (!user?.user_id) {
      setResponses([]);
      setPendingCount(0);
      return;
    }
    const all     = await getResponsesForOwner(user.user_id);
    const pending = await getPendingResponsesForOwner(user.user_id);
    setResponses(all.sort((a, b) => (b.created_at > a.created_at ? 1 : -1)));
    setPendingCount(pending.length);
  }, [user?.user_id]);

  const refreshReturnedResponses = useCallback(async (force = false) => {
    if (!isAuthenticated || !user?.user_id || !isOnline) return;
    setReturnedError(null);
    try {
      const returned = await queryClient.fetchQuery({
        queryKey: queryKeys.returnedSurveys(user.user_id),
        queryFn: api.surveys.returned,
        staleTime: force ? 0 : Infinity,
      });
      const returnedIds = new Set(returned.map((item) => item.response_id));
      const localResponses = await getResponsesForOwner(user.user_id);
      for (const local of localResponses) {
        if (local.sync_status === 'returned' && !returnedIds.has(local.response_id)) {
          await saveResponse({
            ...local,
            sync_status: 'synced',
            rejection_reason: null,
            rejected_by_name: null,
            rejected_at: null,
            rejection_section_code: null,
          });
        }
      }

      let firstError: string | null = null;
      for (const item of returned) {
        try {
          const local = await getResponse(item.response_id);
          if (local && local.surveyor_id !== user.user_id) continue;
          let payload: ReturnedResponsePayload | OfflineResponse;
          try {
            payload = await queryClient.fetchQuery({
              queryKey: queryKeys.returnedResponse(user.user_id, item.response_id),
              queryFn: () => api.sync.getReturnedResponse(item.response_id),
              staleTime: force ? 0 : Infinity,
            });
          } catch (error) {
            const isLegacyPayload = error instanceof Error &&
              error.message.includes('predates offline recovery data');
            if (!local || !isLegacyPayload) throw error;
            payload = local;
          }
          const localResubmissionPending = local?.rejection_reason &&
            (local.sync_status === 'pending_sync' || local.sync_status === 'failed');
          if (localResubmissionPending) continue;
          await saveResponse({
            ...payload,
            ...(local ?? {}),
            response_id: item.response_id,
            unit_id: item.unit_id,
            surveyor_id: user.user_id,
            device_id: local?.device_id || payload.device_id || getDeviceId(),
            response_code: payload.response_code ?? item.response_code ?? local?.response_code ?? null,
            unit_code: payload.unit_code ?? item.unit_code ?? local?.unit_code ?? null,
            unit_code_pending_reason: local?.unit_code_pending_reason ?? null,
            started_at: local?.started_at || payload.started_at,
            submitted_at: payload.submitted_at ?? local?.submitted_at,
            gps_lat: local?.gps_lat ?? payload.gps_lat ?? undefined,
            gps_lng: local?.gps_lng ?? payload.gps_lng ?? undefined,
            gps_accuracy_m: local?.gps_accuracy_m ?? payload.gps_accuracy_m ?? undefined,
            answers: payload.answers,
            sync_status: 'returned',
            created_at: local?.created_at || payload.started_at,
            revision: item.revision,
            rejection_reason: item.rejection_reason,
            rejected_by_name: item.rejected_by_name,
            rejected_at: item.rejected_at,
            rejection_section_code: item.rejection_section_code,
          });
        } catch (error) {
          firstError ??= error instanceof Error ? error.message : 'Unable to download a returned survey.';
        }
      }
      await refreshResponses();
      setReturnedError(firstError);
    } catch (error) {
      setReturnedError(error instanceof Error ? error.message : 'Unable to load returned surveys.');
    }
  }, [isAuthenticated, isOnline, refreshResponses, user?.user_id]);

  // ── Load the local form immediately, then warm API data during idle time ──
  useEffect(() => {
    let active = true;
    let cancelIdle = () => {};
    void getSurveyForm().then((cached) => {
      if (!active) return;
      if (
        cached &&
        cached.version >= MINIMUM_FORM_VERSION &&
        cached.client_cache_revision === CURRENT_FORM_CACHE_REVISION
      ) {
        setForm(cached);
      } else if (cached) {
        setForm(null);
      }

      const isStale = !cached ||
        cached.version < MINIMUM_FORM_VERSION ||
        cached.client_cache_revision !== CURRENT_FORM_CACHE_REVISION;
      const hasCachedApiForm = Boolean(
        queryClient.getQueryData(queryKeys.activeForm(CURRENT_FORM_CACHE_REVISION)),
      );

      if (isAuthenticated && isOnline && !isRestoring) {
        cancelIdle = scheduleIdle(() => {
          if (!active) return;
          void fetchForm(isStale && !hasCachedApiForm);
          if (user?.user_id) {
            void queryClient.prefetchQuery({
              queryKey: queryKeys.approvedSurveys(user.user_id, 1),
              queryFn: () => api.surveys.mineApproved(1),
              staleTime: Infinity,
            });
            void refreshReturnedResponses();
            void uploadPendingComplaints(user.user_id).catch(() => undefined);
          }
        });
      }
    }).catch((error: unknown) => {
      if (active) {
        setFormError(error instanceof Error ? error.message : 'Unable to load the cached survey form.');
      }
    });
    return () => {
      active = false;
      cancelIdle();
    };
  }, [fetchForm, isAuthenticated, isOnline, isRestoring, refreshReturnedResponses, user?.user_id]);

  useEffect(() => { refreshResponses(); }, [refreshResponses]);

  return (
    <SurveyContext.Provider
      value={{
        form,
        formLoading,
        formError,
        fetchForm,
        clearCachedForm,
        responses,
        pendingCount,
        refreshResponses,
        refreshReturnedResponses,
        returnedError,
        isOnline,
      }}
    >
      {children}
    </SurveyContext.Provider>
  );
}

export function useSurvey() {
  const ctx = useContext(SurveyContext);
  if (!ctx) throw new Error('useSurvey must be inside SurveyProvider');
  return ctx;
}
