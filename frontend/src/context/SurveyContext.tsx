import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';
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
  fetchForm:        () => Promise<void>;
  clearCachedForm:  () => Promise<void>;
  responses:        OfflineResponse[];
  pendingCount:     number;
  refreshResponses: () => Promise<void>;
  refreshReturnedResponses: () => Promise<void>;
  returnedError:    string | null;
  isOnline:         boolean;
}

const SurveyContext = createContext<SurveyContextValue | null>(null);

export function SurveyProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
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
  const fetchForm = useCallback(async () => {
    setFormLoading(true);
    setFormError(null);
    try {
      const data = await api.form.getActive();
      if (data.version < MINIMUM_FORM_VERSION) {
        throw new Error(
          `The server survey form is version ${data.version}; run database/migrate_full_questionnaire.sql to load the complete questionnaire.`,
        );
      }
      const photoQuestionCodes = new Set(
        data.sections
          .flatMap((section) => section.questions)
          .filter((question) => question.answer_type === 'PHOTO')
          .map((question) => question.question_code),
      );
      if (!photoQuestionCodes.has('L_PHOTO_INTERVIEW_SESSION') ||
          !photoQuestionCodes.has('L_PHOTO_ENTRANCE_SIGNBOARD')) {
        throw new Error('Photo Evidence is missing from the active form. Run database/migration_05_photo_evidence.sql, then download the form again.');
      }
      const revisionError = revision18FormError(data);
      if (revisionError) throw new Error(revisionError);
      const sectionHRevisionError = revision19FormError(data);
      if (sectionHRevisionError) throw new Error(sectionHRevisionError);
      const sectionIJRevisionError = revision20FormError(data);
      if (sectionIJRevisionError) throw new Error(sectionIJRevisionError);
      const sectionKRevisionError = revision21FormError(data);
      if (sectionKRevisionError) throw new Error(sectionKRevisionError);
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
    setForm(null);
    setFormError('Cached questionnaire cleared. Download it again before creating a survey.');
  }, []);

  // ── On mount: load cache, then silently refresh if online or stale ───────
  useEffect(() => {
    getSurveyForm().then((cached) => {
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

      if (isAuthenticated && (navigator.onLine || isStale)) {
        fetchForm().catch(() => {
          // Offline and no/stale cache — form stays null; Dashboard shows warning
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated]);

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

  const refreshReturnedResponses = useCallback(async () => {
    if (!isAuthenticated || !user?.user_id || !isOnline) return;
    setReturnedError(null);
    try {
      const returned = await api.surveys.returned();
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
            payload = await api.sync.getReturnedResponse(item.response_id);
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

  useEffect(() => {
    void refreshReturnedResponses();
  }, [refreshReturnedResponses]);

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
