import { FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GuestQuestionInput } from "../src/pages/SurveyPage";
import type { SurveyForm, SurveyQuestion } from "../src/types";
import { clearHiddenAnswers, isQuestionVisible } from "../src/lib/surveyVisibility";
import { clearGuestSession, selfRegisterApi, SurveySnapshot } from "./api";

type Stage = "register" | "verify" | "loading" | "survey";

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

function isQuestionComplete(question: SurveyQuestion, value: unknown): boolean {
  if (question.answer_type === "PHOTO" || !question.is_required) return true;

  const fields = question.fields ?? [];
  if (fields.length > 0) {
    const requiredFields = fields.filter((field) => field.required);
    if (question.repeatable) {
      const rows = Array.isArray(value) ? value : [];
      if (rows.length === 0) return false;
      return rows.every((row) =>
        requiredFields.every((field) =>
          hasValue((row as Record<string, unknown> | null)?.[field.key]),
        ),
      );
    }
    if (requiredFields.length > 0) {
      const record =
        value && typeof value === "object"
          ? (value as Record<string, unknown>)
          : {};
      return requiredFields.every((field) => hasValue(record[field.key]));
    }
  }
  return hasValue(value);
}

function selectedId(value: unknown): number | null {
  const raw =
    value && typeof value === "object"
      ? (value as Record<string, unknown>).option_id
      : value;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function setOfAnswers(
  form: SurveyForm,
  answers: Record<number, unknown>,
): Array<{ question_id: number; answer_value: unknown }> {
  const questions = form.sections.flatMap((section) => section.questions);
  return Object.entries(answers)
    .map(([questionId, answer_value]) => ({
      question_id: Number(questionId),
      answer_value,
    }))
    .filter((answer) => {
      const question = questions.find(
        (candidate) => candidate.question_id === answer.question_id,
      );
      return question
        ? isQuestionVisible(question, questions, answers)
        : false;
    });
}

function SelfRegisterScreen({ children }: { children: ReactNode }) {
  return (
    <main className="self-register-entry">
      <header className="self-register-brand">
        <div className="self-register-logo-panel">
          <img
            src="/logos/punjab-industries.png"
            alt="Government of Punjab Industries"
          />
          <span aria-hidden="true" />
          <img src="/logos/nespak.jpeg" alt="NESPAK" />
        </div>
        <div className="self-register-brand-title">Punjab Industrial Survey</div>
        <div className="self-register-brand-subtitle">Field Data Collection System</div>
      </header>
      <section className="self-register-card">
        {children}
        <div className="self-register-copyright">
          Punjab Industries Dept. © {new Date().getFullYear()}
        </div>
      </section>
    </main>
  );
}

export default function SelfRegisterApp() {
  const [stage, setStage] = useState<Stage>(() =>
    sessionStorage.getItem("self_register_refresh_token") ? "loading" : "register",
  );
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [otp, setOtp] = useState("");
  const [form, setForm] = useState<SurveyForm | null>(null);
  const [surveyStatus, setSurveyStatus] =
    useState<SurveySnapshot["status"]>("not_started");
  const [submissionId, setSubmissionId] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [answers, setAnswers] = useState<Record<number, unknown>>({});
  const [sectionIndex, setSectionIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  const allQuestions = useMemo(
    () => form?.sections.flatMap((section) => section.questions) ?? [],
    [form],
  );

  const loadSurvey = useCallback(async () => {
    setStage("loading");
    setError("");
    try {
      const snapshot = await selfRegisterApi.getSurvey();
      setForm(snapshot.form);
      setSurveyStatus(snapshot.status);
      setSubmissionId(snapshot.submission_id ?? "");
      setIdempotencyKey(snapshot.idempotency_key ?? "");
      setAnswers(
        Object.fromEntries(
          (snapshot.answers ?? []).map((answer) => [
            answer.question_id,
            answer.answer_value,
          ]),
        ),
      );
      setStage("survey");
    } catch (reason) {
      clearGuestSession();
      setError(reason instanceof Error ? reason.message : "Unable to load survey.");
      setStage("register");
    }
  }, []);

  useEffect(() => {
    if (stage === "loading") void loadSurvey();
  }, [stage, loadSurvey]);

  useEffect(() => {
    if (
      stage !== "survey" ||
      surveyStatus !== "draft" ||
      !submissionId ||
      !form
    ) {
      return;
    }
    const snapshot = setOfAnswers(form, answers);
    const timer = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(async () => {
        await selfRegisterApi.saveAnswers(submissionId, snapshot);
        setNotice("Draft saved");
      }).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Draft save failed.");
      });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [answers, form, stage, submissionId, surveyStatus]);

  const handleRegister = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await selfRegisterApi.register(email.trim(), phone.trim());
      if ("tokens" in result) {
        setNotice(result.message);
        await loadSurvey();
        return;
      }
      setChallengeId(result.challenge_id);
      setNotice(result.message);
      setStage("verify");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to register.");
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await selfRegisterApi.verifyOtp(challengeId, otp.trim());
      await loadSurvey();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Code verification failed.");
    } finally {
      setBusy(false);
    }
  };

  const startSurvey = async () => {
    setBusy(true);
    setError("");
    try {
      const draft = await selfRegisterApi.startSurvey();
      setSubmissionId(draft.submission_id);
      setIdempotencyKey(draft.idempotency_key);
      setSurveyStatus("draft");
      setAnswers({});
      setSectionIndex(0);
      setNotice("Survey started. Your answers are saved automatically.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to start survey.");
    } finally {
      setBusy(false);
    }
  };

  const updateAnswer = (questionId: number, value: unknown) => {
    setAnswers((current) => {
      const next = { ...current, [questionId]: value };
      return clearHiddenAnswers(allQuestions, next);
    });
    setNotice("Unsaved changes");
  };

  const validateSection = (): boolean => {
    if (!form) return false;
    const section = form.sections[sectionIndex];
    const missing = section.questions.find(
      (question) =>
        isQuestionVisible(question, allQuestions, answers) &&
        !isQuestionComplete(question, answers[question.question_id]),
    );
    if (!missing) {
      setError("");
      return true;
    }
    setError(`Complete the required fields for: ${missing.question_text}`);
    return false;
  };

  const submitSurvey = async () => {
    if (!form || !submissionId || !idempotencyKey) return;
    const incomplete = form.sections.findIndex((section) =>
      section.questions.some(
        (question) =>
          isQuestionVisible(question, allQuestions, answers) &&
          !isQuestionComplete(question, answers[question.question_id]),
      ),
    );
    if (incomplete >= 0) {
      setSectionIndex(incomplete);
      setError("Complete the required questions before submitting.");
      return;
    }
    if (!window.confirm("Submit this survey now? It can only be submitted once.")) {
      return;
    }

    setBusy(true);
    setError("");
    try {
      await saveQueue.current;
      await selfRegisterApi.saveAnswers(
        submissionId,
        setOfAnswers(form, answers),
      );
      await selfRegisterApi.submitSurvey(submissionId, idempotencyKey);
      setSurveyStatus("submitted");
      setNotice("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to submit survey.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await selfRegisterApi.logout().catch(() => undefined);
    setForm(null);
    setSubmissionId("");
    setIdempotencyKey("");
    setAnswers({});
    setStage("register");
  };

  if (stage === "loading") {
    return (
      <SelfRegisterScreen>
        <p className="self-register-message">Loading your survey…</p>
      </SelfRegisterScreen>
    );
  }

  if (stage === "register") {
    return (
      <SelfRegisterScreen>
        <h1>Member survey access</h1>
        <p>Enter your email and phone number to continue to the survey.</p>
        {error && <div className="self-register-error" role="alert">{error}</div>}
        <form onSubmit={handleRegister}>
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Phone number (international format)
            <input
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="+923001234567"
              pattern="[+][1-9][0-9]{1,14}"
              title="Use international format, e.g. +923001234567"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </label>
          <button type="submit" disabled={busy}>
            {busy ? "Continuing…" : "Continue"}
          </button>
        </form>
        <small>Use your email and phone in international format.</small>
      </SelfRegisterScreen>
    );
  }

  if (stage === "verify") {
    return (
      <SelfRegisterScreen>
        <h1>Verify your email</h1>
        <p>{notice || "Enter the six-digit code sent to your email address."}</p>
        {error && <div className="self-register-error" role="alert">{error}</div>}
        <form onSubmit={handleVerify}>
          <label>
            Six-digit code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))}
              required
            />
          </label>
          <button type="submit" disabled={busy || otp.length !== 6}>
            {busy ? "Checking…" : "Verify and open survey"}
          </button>
        </form>
        <button className="self-register-link" onClick={() => setStage("register")}>
          Use a different email
        </button>
      </SelfRegisterScreen>
    );
  }

  if (!form) {
    return (
      <SelfRegisterScreen>
        <h1>Survey unavailable</h1>
        <p>{error || "No active survey is available right now."}</p>
        <button onClick={loadSurvey}>Retry</button>
        <button className="self-register-link" onClick={logout}>Sign out</button>
      </SelfRegisterScreen>
    );
  }

  if (surveyStatus === "submitted") {
    return (
      <SelfRegisterScreen>
        <div className="self-register-check" aria-hidden="true">✓</div>
        <h1>Thank you</h1>
        <p>Your survey has been submitted. This survey can only be submitted once.</p>
        <button className="self-register-link" onClick={logout}>Sign out</button>
      </SelfRegisterScreen>
    );
  }

  if (surveyStatus === "not_started") {
    return (
      <SelfRegisterScreen>
        <h1>{form.title}</h1>
        <p>Start your survey when you are ready. You can save a draft and return before submitting.</p>
        {error && <div className="self-register-error" role="alert">{error}</div>}
        <button onClick={startSurvey} disabled={busy}>
          {busy ? "Starting…" : "Start survey"}
        </button>
        <button className="self-register-link" onClick={logout}>Sign out</button>
      </SelfRegisterScreen>
    );
  }

  const section = form.sections[sectionIndex];
  const unitQuestion = allQuestions.find((question) => question.question_code === "A_UNIT_TYPE");
  const generationQuestion = allQuestions.find((question) => question.question_code === "H_ENERGY_GENERATION");
  const industryTypeId = unitQuestion ? selectedId(answers[unitQuestion.question_id]) : null;
  const generationRows = generationQuestion && Array.isArray(answers[generationQuestion.question_id])
    ? answers[generationQuestion.question_id] as unknown[]
    : [];

  return (
    <main className="self-register-survey">
      <header className="self-register-survey-header">
        <div>
          <div className="self-register-mark">Punjab Industries · Member Survey</div>
          <h1>{form.title}</h1>
          <p>{notice}</p>
        </div>
        <button className="self-register-link" onClick={logout}>Sign out</button>
      </header>

      <nav className="self-register-section-nav" aria-label="Survey sections">
        {form.sections.map((item, index) => (
          <button
            key={item.section_id}
            className={index === sectionIndex ? "active" : ""}
            aria-current={index === sectionIndex ? "step" : undefined}
            onClick={() => {
              if (index > sectionIndex && !validateSection()) return;
              setSectionIndex(index);
              setError("");
            }}
          >
            {item.section_code}
          </button>
        ))}
      </nav>

      <section className="self-register-section">
        <h2>Section {section.section_code}: {section.title}</h2>
        <p>Section {sectionIndex + 1} of {form.sections.length}</p>
        {error && <div className="self-register-error" role="alert">{error}</div>}
        {section.questions
          .filter((question) => isQuestionVisible(question, allQuestions, answers))
          .map((question) => (
            <article key={question.question_id} className="question-card">
              {question.is_required && <div className="question-meta"><span className="question-mandatory">Required</span></div>}
              <h3>{question.question_text}</h3>
              <GuestQuestionInput
                question={question}
                value={answers[question.question_id]}
                onChange={(value) => updateAnswer(question.question_id, value)}
                references={form.references ?? {}}
                industryTypeId={industryTypeId}
                energyGenerationRows={generationRows}
              />
            </article>
          ))}
      </section>

      <footer className="self-register-survey-footer">
        <button
          className="secondary"
          disabled={sectionIndex === 0}
          onClick={() => {
            setSectionIndex((index) => Math.max(0, index - 1));
            setError("");
          }}
        >
          Previous
        </button>
        <span>{sectionIndex + 1}/{form.sections.length} · {notice}</span>
        {sectionIndex < form.sections.length - 1 ? (
          <button
            onClick={() => {
              if (!validateSection()) return;
              setSectionIndex((index) => Math.min(form.sections.length - 1, index + 1));
            }}
          >
            Next
          </button>
        ) : (
          <button onClick={submitSurvey} disabled={busy}>
            {busy ? "Submitting…" : "Submit once"}
          </button>
        )}
      </footer>
    </main>
  );
}
