import type { SurveyForm } from "../src/types";

const API_ROOT = (
  import.meta.env.VITE_SELF_REGISTER_API_BASE_URL || "/guest/v1"
).replace(/\/+$/, "");
const ACCESS_TOKEN_KEY = "self_register_access_token";
const REFRESH_TOKEN_KEY = "self_register_refresh_token";

export interface GuestTokenPair {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

export type RegistrationResult =
  | { message: string; challenge_id: string }
  | { message: string; demo_mode: true; tokens: GuestTokenPair };

export interface SurveySnapshot {
  status: "not_started" | "draft" | "submitted";
  form: SurveyForm;
  submission_id?: string;
  idempotency_key?: string;
  answers?: Array<{ question_id: number; answer_value: unknown }>;
}

function storeTokens(tokens: GuestTokenPair): void {
  sessionStorage.setItem(ACCESS_TOKEN_KEY, tokens.access_token);
  sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token);
}

export function clearGuestSession(): void {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
}

async function refreshTokens(): Promise<boolean> {
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  if (!refreshToken) return false;
  const response = await fetch(`${API_ROOT}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  if (!response.ok) {
    clearGuestSession();
    return false;
  }
  storeTokens((await response.json()) as GuestTokenPair);
  return true;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  authenticated = true,
): Promise<T> {
  const send = () => {
    const headers = new Headers(init.headers);
    headers.set("Content-Type", "application/json");
    const token = authenticated
      ? sessionStorage.getItem(ACCESS_TOKEN_KEY)
      : null;
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${API_ROOT}${path}`, { ...init, headers });
  };

  let response = await send();
  if (authenticated && response.status === 401 && (await refreshTokens())) {
    response = await send();
  }
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try {
      const body = await response.json();
      const detail = body.message;
      message = Array.isArray(detail) ? detail.join(" ") : detail || message;
    } catch {
      // Keep the generic HTTP message when the response is not JSON.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export const selfRegisterApi = {
  async register(email: string, phone: string): Promise<RegistrationResult> {
    const result = await request<RegistrationResult>(
      "/register",
      {
        method: "POST",
        body: JSON.stringify({ email, phone }),
      },
      false,
    );
    if ("tokens" in result) storeTokens(result.tokens);
    return result;
  },

  async verifyOtp(challengeId: string, code: string) {
    const tokens = await request<GuestTokenPair>(
      "/verify-otp",
      {
        method: "POST",
        body: JSON.stringify({ challenge_id: challengeId, code }),
      },
      false,
    );
    storeTokens(tokens);
  },

  getSurvey() {
    return request<SurveySnapshot>("/survey");
  },

  startSurvey() {
    return request<{
      submission_id: string;
      idempotency_key: string;
      status: string;
    }>("/survey/start", { method: "POST", body: "{}" });
  },

  saveAnswers(
    submissionId: string,
    answers: Array<{ question_id: number; answer_value: unknown }>,
  ) {
    return request<{ saved: number }>("/survey/answers", {
      method: "PUT",
      body: JSON.stringify({ submission_id: submissionId, answers }),
    });
  },

  submitSurvey(submissionId: string, idempotencyKey: string) {
    return request<{ status: "submitted" }>("/survey/submit", {
      method: "POST",
      body: JSON.stringify({
        submission_id: submissionId,
        idempotency_key: idempotencyKey,
      }),
    });
  },

  async logout() {
    try {
      await request<{ message: string }>("/auth/logout", {
        method: "POST",
        body: "{}",
      });
    } finally {
      clearGuestSession();
    }
  },
};
