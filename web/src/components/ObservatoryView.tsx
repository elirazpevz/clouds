import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { trackEvent } from "../lib/analytics";
import {
  completeObservatoryLevel,
  fetchEndlessQuestion,
  fetchObservatoryState,
  startObservatoryLevel,
  submitEndlessAnswer,
  type TokenGetter,
} from "../lib/api";
import type {
  EndlessQuestion,
  LevelCompleteResponse,
  ObservatoryLevel,
  ObservatoryOption,
  ObservatorySession,
  ObservatoryState,
} from "../lib/types";
import { CloudDiagram } from "./CloudDiagram";
import { PatternSwatch } from "./PatternSwatch";

interface Props {
  getToken: TokenGetter;
  onToast: (message: string, error?: boolean) => void;
}

type ObservatorySubView = "map" | "briefing" | "level-play" | "level-complete" | "endless";
type EndlessChoiceMode = "4" | "all";

interface AnswerFeedback {
  selectedValue: string;
  correct: boolean;
  answerName: string;
  explanation: string;
}

function RealmSkyArt({ realmIndex }: { realmIndex: number }) {
  return (
    <svg
      className="obs-sky-art"
      viewBox="0 0 1000 280"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`obsHalo-${realmIndex}`} cx={realmIndex % 2 === 0 ? "82%" : "18%"} cy="26%" r="48%">
          <stop offset="0%" stopColor="rgba(255, 248, 228, 0.72)" />
          <stop offset="42%" stopColor="rgba(255, 222, 198, 0.28)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
        </radialGradient>
        <linearGradient id={`obsBeam-${realmIndex}`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="rgba(255, 250, 232, 0.34)" />
          <stop offset="100%" stopColor="rgba(255, 250, 232, 0)" />
        </linearGradient>
      </defs>

      <rect width="1000" height="280" fill={`url(#obsHalo-${realmIndex})`} />

      {realmIndex === 0 && (
        <g opacity="0.65">
          <polygon points="780,0 870,0 710,280 570,280" fill={`url(#obsBeam-${realmIndex})`} />
          <polygon points="885,0 950,0 865,280 770,280" fill={`url(#obsBeam-${realmIndex})`} />
        </g>
      )}

      {realmIndex === 2 && (
        <g opacity="0.65">
          <circle cx="150" cy="54" r="14" fill="rgba(244, 214, 235, 0.7)" />
          <circle cx="182" cy="70" r="8" fill="rgba(255, 240, 246, 0.7)" />
          <circle cx="848" cy="48" r="12" fill="rgba(232, 220, 248, 0.72)" />
          <circle cx="818" cy="64" r="6" fill="rgba(252, 232, 216, 0.7)" />
        </g>
      )}

      {realmIndex === 3 && (
        <g fill="rgba(255, 244, 214, 0.72)">
          <circle cx="120" cy="44" r="2.2" />
          <circle cx="290" cy="30" r="1.5" />
          <circle cx="520" cy="38" r="2" />
          <circle cx="710" cy="26" r="1.6" />
          <circle cx="888" cy="48" r="2.4" />
        </g>
      )}

      {/* Back billowing cloud bank */}
      <path
        d="M-30,248 C20,192 92,190 144,214 C190,156 292,150 356,198 C416,162 496,170 546,204 C612,148 726,146 786,198 C846,164 934,172 1030,224 L1030,295 L-30,295 Z"
        fill="rgba(255, 250, 248, 0.42)"
      />
      {/* Front sunlit pastel cloud ridge */}
      <path
        d="M-20,268 C48,218 128,224 190,246 C262,198 360,206 426,242 C494,212 586,216 648,246 C726,194 834,200 906,242 C956,222 996,228 1030,246 L1030,295 L-20,295 Z"
        fill="rgba(255, 252, 250, 0.62)"
      />
    </svg>
  );
}

function SummitCloudBackdrop() {
  return (
    <svg
      className="obs-summit-art"
      viewBox="0 0 900 260"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="obsSummitSun" cx="76%" cy="32%" r="48%">
          <stop offset="0%" stopColor="rgba(255, 248, 224, 0.85)" />
          <stop offset="45%" stopColor="rgba(248, 212, 200, 0.36)" />
          <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
        </radialGradient>
      </defs>
      <rect width="900" height="260" fill="url(#obsSummitSun)" />
      <circle cx="688" cy="82" r="56" fill="none" stroke="rgba(255, 250, 232, 0.55)" strokeWidth="2" />
      <path
        d="M-20,236 C56,162 152,164 218,200 C292,134 402,138 470,192 C540,148 648,144 720,192 C784,148 852,160 924,204 L924,280 L-20,280 Z"
        fill="rgba(255, 250, 246, 0.38)"
      />
      <path
        d="M-20,252 C74,206 164,214 238,236 C332,190 436,196 512,232 C606,184 722,190 806,230 C852,216 888,220 924,236 L924,280 L-20,280 Z"
        fill="rgba(255, 252, 248, 0.55)"
      />
    </svg>
  );
}

function ChapterTrailSvg({ levels }: { levels: ObservatoryLevel[] }) {
  const isTwo = levels.length === 2;

  const hFullPath = isTwo
    ? "M -20 156 C 85 156, 135 224, 250 224 C 425 224, 575 96, 750 96 C 875 96, 935 164, 1020 164"
    : "M -20 140 C 55 140, 80 232, 167 232 C 295 232, 355 88, 500 88 C 645 88, 705 230, 833 230 C 915 230, 950 132, 1020 132";

  const vViewBox = isTwo ? "0 0 320 290" : "0 0 320 430";
  const vFullPath = isTwo
    ? "M 160 -10 C 160 30, 88 45, 88 86 C 88 152, 232 146, 232 212 C 232 252, 160 270, 160 300"
    : "M 160 -10 C 160 26, 86 42, 86 80 C 86 146, 234 150, 234 218 C 234 286, 86 290, 86 356 C 86 392, 160 406, 160 440";

  return (
    <>
      <svg className="obs-trail-svg obs-trail-svg-h" viewBox="0 0 1000 320" preserveAspectRatio="none" aria-hidden="true">
        <path d={hFullPath} className="obs-trail-rim" vectorEffect="non-scaling-stroke" />
        <path d={hFullPath} className="obs-trail-glow" vectorEffect="non-scaling-stroke" />
        <path d={hFullPath} className="obs-trail-dash" vectorEffect="non-scaling-stroke" />
      </svg>
      <svg className="obs-trail-svg obs-trail-svg-v" viewBox={vViewBox} preserveAspectRatio="none" aria-hidden="true">
        <path d={vFullPath} className="obs-trail-rim" vectorEffect="non-scaling-stroke" />
        <path d={vFullPath} className="obs-trail-glow" vectorEffect="non-scaling-stroke" />
        <path d={vFullPath} className="obs-trail-dash" vectorEffect="non-scaling-stroke" />
      </svg>
    </>
  );
}

function MedallionStars({ earned, total = 3 }: { earned: number; total?: number }) {
  return (
    <span className="obs-node-arc" aria-label={`${earned} of ${total} stars`}>
      {Array.from({ length: total }, (_, idx) => (
        <span
          key={idx}
          className={`obs-arc-star obs-arc-star-${idx} ${idx < earned ? "earned" : ""}`}
          aria-hidden="true"
        >
          ✦
        </span>
      ))}
    </span>
  );
}

function LockIcon() {
  return (
    <span className="obs-node-lock" aria-hidden="true">
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4.5" y="9" width="11" height="8" rx="2.2" />
        <path d="M7 9V6.8a3 3 0 0 1 6 0V9" />
      </svg>
    </span>
  );
}

function StarRow({ earned, total = 3 }: { earned: number; total?: number }) {
  return (
    <span className="obs-stars" aria-label={`${earned} of ${total} stars`}>
      {Array.from({ length: total }, (_, idx) => (
        <span key={idx} className={`obs-star ${idx < earned ? "earned" : ""}`} aria-hidden="true">
          ✦
        </span>
      ))}
    </span>
  );
}

export function ObservatoryView({ getToken, onToast }: Props) {
  const [state, setState] = useState<ObservatoryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [subView, setSubView] = useState<ObservatorySubView>("map");
  const [busy, setBusy] = useState(false);

  // Level session state
  const [session, setSession] = useState<ObservatorySession | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [studyRefOpen, setStudyRefOpen] = useState(false);
  const [feedback, setFeedback] = useState<AnswerFeedback | null>(null);
  const [results, setResults] = useState<{ cloud_id: number; correct: boolean }[]>([]);
  const [completion, setCompletion] = useState<LevelCompleteResponse | null>(null);
  const [roundScore, setRoundScore] = useState(0);

  // Endless mode state
  const [endlessQ, setEndlessQ] = useState<EndlessQuestion | null>(null);
  const [endlessMode, setEndlessMode] = useState<EndlessChoiceMode>("4");
  const [endlessFeedback, setEndlessFeedback] = useState<AnswerFeedback | null>(null);
  const recentEndlessIdsRef = useRef<string[]>([]);

  const loadState = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchObservatoryState(getToken);
      setState(next);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not load Observatory", true);
    } finally {
      setLoading(false);
    }
  }, [getToken, onToast]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const flatLevels = useMemo(
    () => (state ? state.chapters.flatMap((c) => c.levels) : []),
    [state]
  );

  const nextRecommendedLevel = useMemo<ObservatoryLevel | null>(() => {
    if (!flatLevels.length) return null;
    return (
      flatLevels.find((l) => l.unlocked && !l.completed) ??
      flatLevels[0] ??
      null
    );
  }, [flatLevels]);

  const openLevel = async (levelId: string) => {
    setBusy(true);
    try {
      const nextSession = await startObservatoryLevel(getToken, levelId);
      setSession(nextSession);
      trackEvent("observatory-level-open", {
        level_order: nextSession.level.order,
        cloud_name: nextSession.level.cloud_name,
        mode: nextSession.level.mode,
      });
      setQIndex(0);
      setResults([]);
      setFeedback(null);
      setStudyRefOpen(false);
      setCompletion(null);
      setRoundScore(0);
      setSubView("briefing");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not open level", true);
    } finally {
      setBusy(false);
    }
  };

  const handleAnswerLevel = (opt: ObservatoryOption) => {
    if (!session || feedback) return;
    const question = session.questions[qIndex];
    if (!question) return;

    const correct =
      question.mode === "binary"
        ? (opt.value === "yes") === Boolean(question.answer_is_yes)
        : Number(opt.value) === question.answer_cloud_id;

    setResults((prev) => [...prev, { cloud_id: question.answer_cloud_id, correct }]);
    setFeedback({
      selectedValue: opt.value,
      correct,
      answerName: question.answer_cloud_name,
      explanation: question.explanation,
    });
  };

  const handleAdvanceLevel = async () => {
    if (!session || !feedback) return;

    if (qIndex + 1 < session.questions.length) {
      setQIndex((i) => i + 1);
      setFeedback(null);
      setStudyRefOpen(false);
      return;
    }

    // Complete round
    const score = results.filter((r) => r.correct).length;
    setRoundScore(score);
    setBusy(true);
    try {
      const res = await completeObservatoryLevel(getToken, session.level.id, {
        score,
        total: session.questions.length,
        results,
      });
      setCompletion(res);
      setState(res.state);
      setSubView("level-complete");
      trackEvent("observatory-level-complete", {
        level_order: session.level.order,
        cloud_name: session.level.cloud_name,
        score,
        total: session.questions.length,
        stars: res.stars,
        passed: res.passed,
      });
      if (res.unlocked_endless) {
        onToast("Open Sky Sanctuary unlocked! Every cloud genus is yours to explore.");
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not save progress", true);
    } finally {
      setBusy(false);
    }
  };

  const loadNextEndless = useCallback(async () => {
    setBusy(true);
    setEndlessFeedback(null);
    try {
      const q = await fetchEndlessQuestion(getToken, recentEndlessIdsRef.current);
      setEndlessQ(q);
      recentEndlessIdsRef.current = [q.card_id, ...recentEndlessIdsRef.current].slice(0, 12);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not load sky", true);
    } finally {
      setBusy(false);
    }
  }, [getToken, onToast]);

  const enterEndless = async () => {
    trackEvent("observatory-endless-enter");
    setSubView("endless");
    await loadNextEndless();
  };

  const handleAnswerEndless = async (opt: ObservatoryOption) => {
    if (!endlessQ || endlessFeedback) return;
    const correct = Number(opt.value) === endlessQ.answer_cloud_id;

    setEndlessFeedback({
      selectedValue: opt.value,
      correct,
      answerName: endlessQ.answer_cloud_name,
      explanation: endlessQ.explanation,
    });

    try {
      const res = await submitEndlessAnswer(getToken, {
        cloud_id: endlessQ.answer_cloud_id,
        correct,
      });
      setState(res.state);
      trackEvent("observatory-endless-answer", {
        cloud_name: endlessQ.answer_cloud_name,
        correct,
        difficulty: endlessMode,
        streak: res.state.endless.streak,
      });
    } catch {
      // Keep calm UX even if telemetry save fails transiently
    }
  };

  if (loading && !state) {
    return (
      <main className="obs-root">
        <div className="obs-loading-card">
          <span className="status-spinner" aria-hidden="true" />
          <span>Opening the Observatory…</span>
        </div>
      </main>
    );
  }

  if (!state) {
    return (
      <main className="obs-root">
        <div className="empty-state">
          <h2>The Observatory is resting</h2>
          <p>We couldn't load your cloud journey right now.</p>
          <button type="button" className="btn-gold" onClick={loadState}>Try Again</button>
        </div>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Sub-view: Level Field Briefing
  // -------------------------------------------------------------------------
  if (subView === "briefing" && session) {
    const lv = session.level;
    return (
      <main className="obs-root">
        <button type="button" className="obs-back-link" onClick={() => setSubView("map")}>
          ← Back to Journey
        </button>

        <section className="obs-briefing-card">
          <div className="obs-briefing-top">
            <span className="auth-badge">✦ Level {lv.order} &middot; {lv.altitude_band} Sky</span>
            <span className="obs-elevation-pill">{lv.altitude_range}</span>
          </div>

          <div className="obs-briefing-head">
            <PatternSwatch classId={lv.focus_cloud_id} className="obs-briefing-swatch" size={96} />
            <div>
              <h2>{lv.cloud_name}</h2>
              <p className="obs-latin">“{lv.latin}”</p>
            </div>
          </div>

          <CloudDiagram cloudId={lv.focus_cloud_id} />

          <div className="obs-guide-grid">
            <article className="obs-guide-card">
              <div className="obs-guide-eyebrow">
                <span className="gold-flourish" aria-hidden="true">✦</span>
                <strong>Latin Name Explained</strong>
              </div>
              <p>{lv.latin_explanation}</p>
            </article>

            <article className="obs-guide-card">
              <div className="obs-guide-eyebrow">
                <span className="gold-flourish" aria-hidden="true">✦</span>
                <strong>What It Looks Like</strong>
              </div>
              <p>{lv.visual_description}</p>
              {lv.visual_cues?.length > 0 && (
                <div className="obs-cues-row">
                  {lv.visual_cues.map((cue) => (
                    <span key={cue} className="obs-cue-pill">{cue}</span>
                  ))}
                </div>
              )}
            </article>

            <article className="obs-guide-card">
              <div className="obs-guide-eyebrow">
                <span className="gold-flourish" aria-hidden="true">✦</span>
                <strong>How &amp; Where It Forms</strong>
              </div>
              <p>{lv.formation}</p>
            </article>

            <article className="obs-guide-card">
              <div className="obs-guide-eyebrow">
                <span className="gold-flourish" aria-hidden="true">✦</span>
                <strong>What It Reveals About Weather</strong>
              </div>
              <p>{lv.weather_signal}</p>
              <p className="obs-guide-tip"><em>Sky note:</em> {lv.sky_tip}</p>
            </article>
          </div>

          <p className="obs-gentle-note">
            Take your time — {lv.question_count} skies ahead, no timer. Spot at least {lv.pass_score} to unlock the next horizon.
          </p>

          <div className="obs-briefing-actions">
            <button
              type="button"
              className="btn-gold"
              onClick={() => {
                trackEvent("observatory-study-start", {
                  level_order: lv.order,
                  cloud_name: lv.cloud_name,
                });
                setSubView("level-play");
              }}
            >
              Begin Study →
            </button>
          </div>
        </section>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Sub-view: Active Level Question Stage
  // -------------------------------------------------------------------------
  if (subView === "level-play" && session) {
    const question = session.questions[qIndex];
    const isLast = qIndex + 1 >= session.questions.length;

    return (
      <main className="obs-root">
        <div className="obs-play-topbar">
          <button type="button" className="obs-back-link" onClick={() => setSubView("map")}>
            ← Journey
          </button>
          <div className="obs-progress-meta">
            <span className="obs-level-chip">Level {session.level.order} &middot; {session.level.cloud_name}</span>
            <div className="obs-progress-dots" aria-label={`Question ${qIndex + 1} of ${session.questions.length}`}>
              {session.questions.map((_, i) => {
                const res = results[i];
                const cls = res ? (res.correct ? "correct" : "missed") : i === qIndex ? "current" : "";
                return <span key={i} className={`obs-dot ${cls}`} />;
              })}
            </div>
            <span className="obs-counter">{qIndex + 1} / {session.questions.length}</span>
          </div>
        </div>

        <section className="obs-stage-card">
          <div className="obs-photo-frame">
            <img src={question.image_url} alt="Sky photograph to identify" />
          </div>

          <div className="obs-question-panel">
            <h2 className="obs-prompt">{question.prompt}</h2>

            {!feedback && (
              <div className="obs-hint-row">
                <div className="obs-helper-actions">
                  <button
                    type="button"
                    className={`obs-hint-btn ${studyRefOpen ? "active" : ""}`}
                    onClick={() => {
                      setStudyRefOpen((v) => {
                        const next = !v;
                        trackEvent("observatory-study-guide-toggle", {
                          cloud_name: session.level.cloud_name,
                          open: next,
                        });
                        return next;
                      });
                    }}
                  >
                    {studyRefOpen ? `Hide ${session.level.cloud_name} Sketch` : `✦ Study Guide`}
                  </button>
                </div>

                {studyRefOpen && (
                  <div className="obs-study-ref-panel">
                    <CloudDiagram cloudId={session.level.focus_cloud_id} compact />
                    {session.level.visual_cues?.length > 0 && (
                      <div className="obs-cues-row">
                        {session.level.visual_cues.map((cue) => (
                          <span key={cue} className="obs-cue-pill">{cue}</span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className={`obs-options-grid ${question.mode === "binary" ? "binary" : "multi"}`}>
              {question.options.map((opt) => {
                const isSelected = feedback?.selectedValue === opt.value;
                const isRightOption =
                  question.mode === "binary"
                    ? (opt.value === "yes") === Boolean(question.answer_is_yes)
                    : Number(opt.value) === question.answer_cloud_id;

                let stateClass = "";
                if (feedback) {
                  if (isRightOption) stateClass = "is-correct";
                  else if (isSelected && !feedback.correct) stateClass = "is-gentle-miss";
                  else stateClass = "is-muted";
                }

                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`obs-option-btn ${stateClass}`}
                    disabled={Boolean(feedback)}
                    onClick={() => handleAnswerLevel(opt)}
                  >
                    {opt.cloud_id && (
                      <PatternSwatch classId={opt.cloud_id} className="obs-option-swatch" size={28} />
                    )}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <div className={`obs-feedback-card ${feedback.correct ? "correct" : "gentle"}`} role="status">
                <div className="obs-feedback-head">
                  <span className="gold-flourish">✦</span>
                  <strong>
                    {feedback.correct
                      ? `Beautiful eye — this is ${feedback.answerName}.`
                      : `A gentle close call — this sky holds ${feedback.answerName}.`}
                  </strong>
                </div>
                <p>{feedback.explanation}</p>
                <div className="obs-feedback-actions">
                  <button
                    type="button"
                    className="btn-gold"
                    onClick={handleAdvanceLevel}
                    disabled={busy}
                  >
                    {busy ? "Saving…" : isLast ? "See Your Stars →" : "Next Sky →"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Sub-view: Level Complete Celebration
  // -------------------------------------------------------------------------
  if (subView === "level-complete" && session && completion) {
    const nextLevel = completion.newly_unlocked_level_id
      ? flatLevels.find((l) => l.id === completion.newly_unlocked_level_id) ?? null
      : flatLevels.find((l) => l.order === session.level.order + 1 && l.unlocked) ?? null;

    return (
      <main className="obs-root">
        <section className="obs-complete-card">
          <span className="auth-badge">
            {completion.passed ? "✦ Horizon Discovered" : "✦ Keep Observing"}
          </span>

          <div className="obs-complete-stars">
            <StarRow earned={completion.stars} total={3} />
          </div>

          <h2>
            {completion.passed
              ? `${session.level.cloud_name} Complete`
              : `Almost there with ${session.level.cloud_name}`}
          </h2>

          <p className="obs-complete-score">
            You spotted <strong>{roundScore} of {session.questions.length}</strong> skies.
          </p>
          <p className="obs-complete-note">
            {completion.unlocked_endless
              ? "Every horizon is now yours! The Open Sky Sanctuary is open for relaxed endless cloud-spotting."
              : completion.passed
              ? "Wonderful observation. Your eye for sky textures and light is growing stronger."
              : `Spot at least ${session.level.pass_score} skies to unlock the next chapter — take another serene stroll whenever you're ready.`}
          </p>

          <div className="obs-complete-actions">
            {completion.unlocked_endless ? (
              <button type="button" className="btn-gold" onClick={enterEndless}>
                Enter Open Sky Sanctuary ✦
              </button>
            ) : nextLevel && completion.passed ? (
              <button type="button" className="btn-gold" onClick={() => openLevel(nextLevel.id)}>
                Next Level: {nextLevel.cloud_name} →
              </button>
            ) : (
              <button type="button" className="btn-gold" onClick={() => openLevel(session.level.id)}>
                Replay {session.level.cloud_name}
              </button>
            )}

            <button type="button" className="btn-soft-pill" onClick={() => openLevel(session.level.id)}>
              Replay Level
            </button>
            <button type="button" className="btn-soft-pill" onClick={() => setSubView("map")}>
              Back to Journey
            </button>
          </div>
        </section>
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Sub-view: Endless Open Sky Sanctuary
  // -------------------------------------------------------------------------
  if (subView === "endless") {
    const options = endlessQ
      ? endlessMode === "4"
        ? endlessQ.options_4
        : endlessQ.options_all
      : [];

    return (
      <main className="obs-root">
        <div className="obs-play-topbar">
          <button type="button" className="obs-back-link" onClick={() => setSubView("map")}>
            ← Journey
          </button>

          <div className="obs-endless-stats">
            <span className="stat-pill">✦ Streak: {state.endless.streak}</span>
            <span className="stat-pill">Best: {state.endless.best_streak}</span>
            <span className="stat-pill">Accuracy: {state.endless.accuracy_pct}%</span>
          </div>
        </div>

        <div className="obs-endless-toolbar">
          <div className="obs-mode-intro">
            <h2>Open Sky Sanctuary</h2>
            <p>Unwind with random real-world skies from all eleven cloud families.</p>
          </div>
          <div className="section-switch" role="group" aria-label="Choice difficulty">
            <button
              type="button"
              className={`section-switch-btn ${endlessMode === "4" ? "active" : ""}`}
              onClick={() => setEndlessMode("4")}
            >
              4 Choices
            </button>
            <button
              type="button"
              className={`section-switch-btn ${endlessMode === "all" ? "active" : ""}`}
              onClick={() => setEndlessMode("all")}
            >
              All 11 Clouds
            </button>
          </div>
        </div>

        {!endlessQ ? (
          <div className="obs-loading-card">
            <span className="status-spinner" aria-hidden="true" />
            <span>Gathering a sky for you…</span>
          </div>
        ) : (
          <section className="obs-stage-card">
            <div className="obs-photo-frame">
              <img src={endlessQ.image_url} alt="Random sky photograph to identify" />
            </div>

            <div className="obs-question-panel">
              <h2 className="obs-prompt">{endlessQ.prompt}</h2>

              <div className={`obs-options-grid ${endlessMode === "all" ? "all-grid" : "multi"}`}>
                {options.map((opt) => {
                  const isSelected = endlessFeedback?.selectedValue === opt.value;
                  const isRight = Number(opt.value) === endlessQ.answer_cloud_id;
                  let stateClass = "";
                  if (endlessFeedback) {
                    if (isRight) stateClass = "is-correct";
                    else if (isSelected && !endlessFeedback.correct) stateClass = "is-gentle-miss";
                    else stateClass = "is-muted";
                  }
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={`obs-option-btn ${stateClass}`}
                      disabled={Boolean(endlessFeedback)}
                      onClick={() => handleAnswerEndless(opt)}
                    >
                      {opt.cloud_id && (
                        <PatternSwatch classId={opt.cloud_id} className="obs-option-swatch" size={26} />
                      )}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {endlessFeedback && (
                <div className={`obs-feedback-card ${endlessFeedback.correct ? "correct" : "gentle"}`} role="status">
                  <div className="obs-feedback-head">
                    <span className="gold-flourish">✦</span>
                    <strong>
                      {endlessFeedback.correct
                        ? `Lovely eye — this is ${endlessFeedback.answerName}.`
                        : `This quiet sky is ${endlessFeedback.answerName}.`}
                    </strong>
                  </div>
                  <p>{endlessFeedback.explanation}</p>
                  <div className="obs-feedback-actions">
                    <button
                      type="button"
                      className="btn-gold"
                      onClick={loadNextEndless}
                      disabled={busy}
                    >
                      {busy ? "Loading…" : "Next Random Sky →"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    );
  }

  // -------------------------------------------------------------------------
  // Sub-view: Journey Map (default)
  // -------------------------------------------------------------------------
  const progressPct = state.total_levels > 0 ? Math.round((state.completed_levels / state.total_levels) * 100) : 0;

  const summitSection = (
    <section
      data-testid="observatory-summit"
      className={`obs-summit-card ${state.endless_unlocked ? "is-unlocked is-top" : "is-locked"}`}
    >
      <SummitCloudBackdrop />
      <div className="obs-summit-content">
        <div className="obs-summit-copy">
          <span className="auth-badge">
            {state.endless_unlocked ? "✦ Summit Unlocked" : "✦ Final Summit"}
          </span>
          <h2>Open Sky Sanctuary</h2>
          <p>
            {state.endless_unlocked
              ? "All 11 cloud families are mastered. Drift through endless random skies with your choice of 4 options or the full 11-cloud catalog."
              : `Complete all ${state.total_levels} journey levels (${state.completed_levels} / ${state.total_levels} done) to unlock endless random cloud guessing.`}
          </p>
          {state.endless_unlocked && (
            <div className="obs-endless-stats">
              <span className="stat-pill">✦ {state.total_stars} / {state.max_stars} Stars</span>
              <span className="stat-pill">Streak: {state.endless.streak}</span>
              <span className="stat-pill">Best: {state.endless.best_streak}</span>
              <span className="stat-pill">Accuracy: {state.endless.accuracy_pct}%</span>
            </div>
          )}
        </div>
        {state.endless_unlocked ? (
          <button type="button" className="btn-gold obs-summit-cta" onClick={enterEndless}>
            Enter Open Sky Sanctuary ✦
          </button>
        ) : (
          <div className="obs-summit-lock" aria-hidden="true">
            <span>{state.completed_levels} / {state.total_levels}</span>
          </div>
        )}
      </div>
    </section>
  );

  return (
    <main className="obs-root">
      {state.endless_unlocked ? (
        summitSection
      ) : (
        <section className="obs-hero">
          <div className="obs-hero-copy">
            <span className="auth-badge">✦ The Observatory</span>
            <h2>A calm journey to read the sky</h2>
            <p>
              Follow the winding cloud path at your own pace through short, unhurried photo studies —
              no timers, gentle guidance, and endless skies waiting at the summit.
            </p>
            <div className="obs-hero-actions">
              {nextRecommendedLevel && (
                <button
                  type="button"
                  className="btn-gold"
                  onClick={() => openLevel(nextRecommendedLevel.id)}
                  disabled={busy}
                >
                  {state.completed_levels === 0
                    ? `Begin with ${nextRecommendedLevel.cloud_name} →`
                    : `Continue: ${nextRecommendedLevel.cloud_name} →`}
                </button>
              )}
            </div>
          </div>

          <div className="obs-hero-stats">
            <div className="obs-stat-card">
              <span className="obs-stat-label">Horizons Completed</span>
              <strong className="obs-stat-val">
                {state.completed_levels} / {state.total_levels}
              </strong>
              <div className="obs-progress-track" aria-hidden="true">
                <div className="obs-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
            <div className="obs-stat-card">
              <span className="obs-stat-label">Stars Collected</span>
              <strong className="obs-stat-val">
                <span className="gold-flourish">✦</span> {state.total_stars} / {state.max_stars}
              </strong>
            </div>
          </div>
        </section>
      )}

      {state.endless_unlocked && (
        <div className="obs-revisit-heading">
          <span className="hairline" />
          <span>✦ Revisit Any Horizon ✦</span>
          <span className="hairline" />
        </div>
      )}

      <div className="obs-chapters" data-testid="observatory-chapters">
        {state.chapters.map((chapter, chapterIdx) => {
          const chDone = chapter.levels.filter((l) => l.completed).length;
          return (
            <div className="obs-chapter-block" key={chapter.id}>
              <section className={`obs-chapter-realm obs-realm-${chapterIdx + 1}`}>
                <RealmSkyArt realmIndex={chapterIdx} />

                <div className="obs-realm-header">
                  <div className="obs-realm-title-group">
                    <span className="obs-roman">{chapter.roman}</span>
                    <div>
                      <h2>{chapter.title}</h2>
                      <p className="obs-realm-sub">{chapter.subtitle}</p>
                    </div>
                  </div>
                  <span className="obs-realm-count">
                    {chDone} / {chapter.levels.length}
                  </span>
                </div>

                <div className={`obs-path-stage obs-stage-${chapter.levels.length}`}>
                  <ChapterTrailSvg levels={chapter.levels} />

                  <div className={`obs-path-nodes obs-nodes-${chapter.levels.length}`}>
                    {chapter.levels.map((level, nodeIdx) => {
                      const locked = !level.unlocked;
                      const isCurrent = nextRecommendedLevel?.id === level.id && !state.endless_unlocked;
                      return (
                        <button
                          key={level.id}
                          type="button"
                          className={[
                            "obs-node",
                            `obs-node-pos-${nodeIdx}`,
                            locked ? "is-locked" : "",
                            level.completed ? "is-complete" : "",
                            isCurrent ? "is-current" : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                          disabled={locked || busy}
                          onClick={() => openLevel(level.id)}
                          aria-label={`Level ${level.order}: ${level.cloud_name}`}
                        >
                          <div className="obs-node-crown">
                            {level.completed ? (
                              <MedallionStars earned={level.stars} total={3} />
                            ) : isCurrent ? (
                              <span className="obs-node-next-pill">✦ Next</span>
                            ) : (
                              <span className="obs-node-crown-spacer" aria-hidden="true" />
                            )}
                          </div>

                          <div className="obs-node-disc">
                            <PatternSwatch
                              classId={level.focus_cloud_id}
                              className="obs-node-swatch"
                              size={88}
                            />
                            <span className="obs-node-num-badge" aria-hidden="true">
                              {level.order}
                            </span>
                            {locked && <LockIcon />}
                          </div>

                          <div className="obs-node-caption">
                            <h3>{level.cloud_name}</h3>
                            <span className="obs-node-meta">
                              {locked
                                ? "Locked"
                                : level.completed
                                ? `Best ${level.best_score}/${level.question_count}`
                                : level.mode === "binary"
                                ? "Yes / No"
                                : "Compare"}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {(chapterIdx < state.chapters.length - 1 || !state.endless_unlocked) && (
                <div className="obs-chapter-bridge" aria-hidden="true">
                  <span className="obs-bridge-line" />
                  <span className="obs-bridge-spark">✦</span>
                  <span className="obs-bridge-line" />
                </div>
              )}
            </div>
          );
        })}

        {!state.endless_unlocked && summitSection}
      </div>
    </main>
  );
}
