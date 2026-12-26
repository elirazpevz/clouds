import { CLOUD_BY_ID, CLOUD_CATALOG } from "./cloudCatalog.js";
import { OBSERVATORY_DECK, type ObservatoryDeckCard as DeckCard } from "./data/observatoryDeck.js";
import type { ObservatoryProgressRecord } from "./db/schema.js";

export type { DeckCard };

export type ObservatoryLevelMode = "binary" | "choice";

export interface LevelDefinition {
  id: string;
  order: number;
  chapterId: string;
  mode: ObservatoryLevelMode;
  focusCloudId: number;
  distractorIds: number[];
  choiceCloudIds?: number[];
  questionCount: number;
  passScore: number;
  tagline: string;
}

export interface ChapterDefinition {
  id: string;
  roman: string;
  title: string;
  subtitle: string;
  levels: LevelDefinition[];
}

export const OBSERVATORY_CHAPTERS: ChapterDefinition[] = [
  {
    id: "chapter-1",
    roman: "I",
    title: "First Horizons",
    subtitle: "Begin gently by spotting the sky's most iconic silhouettes — simple yes or no.",
    levels: [
      {
        id: "level-1-cu",
        order: 1,
        chapterId: "chapter-1",
        mode: "binary",
        focusCloudId: 1,
        distractorIds: [2, 7, 10, 8],
        questionCount: 6,
        passScore: 4,
        tagline: "Soft flat-based puffs drifting in calm daylight",
      },
      {
        id: "level-2-ci",
        order: 2,
        chapterId: "chapter-1",
        mode: "binary",
        focusCloudId: 2,
        distractorIds: [1, 5, 7, 9],
        questionCount: 6,
        passScore: 4,
        tagline: "Silky high-altitude streaks of wind-swept ice",
      },
      {
        id: "level-3-cb",
        order: 3,
        chapterId: "chapter-1",
        mode: "binary",
        focusCloudId: 10,
        distractorIds: [1, 2, 3, 6],
        questionCount: 6,
        passScore: 4,
        tagline: "Towering storm cathedrals with glowing anvil crowns",
      },
    ],
  },
  {
    id: "chapter-2",
    roman: "II",
    title: "Soft Layers & Quilts",
    subtitle: "Notice the subtle difference between velvety blankets and rolling low-to-mid puffs.",
    levels: [
      {
        id: "level-4-st",
        order: 4,
        chapterId: "chapter-2",
        mode: "binary",
        focusCloudId: 7,
        distractorIds: [1, 2, 5, 6],
        questionCount: 6,
        passScore: 4,
        tagline: "A hushed low veil like lifted morning mist",
      },
      {
        id: "level-5-sc",
        order: 5,
        chapterId: "chapter-2",
        mode: "choice",
        focusCloudId: 5,
        distractorIds: [1, 7],
        choiceCloudIds: [1, 5, 7],
        questionCount: 6,
        passScore: 4,
        tagline: "Quilted low rolls parted by ribbons of blue",
      },
      {
        id: "level-6-ac",
        order: 6,
        chapterId: "chapter-2",
        mode: "choice",
        focusCloudId: 6,
        distractorIds: [1, 5],
        choiceCloudIds: [6, 1, 5],
        questionCount: 6,
        passScore: 4,
        tagline: "Dappled mid-sky fleets lit rose-gold from below",
      },
    ],
  },
  {
    id: "chapter-3",
    roman: "III",
    title: "High Ice & Silken Veils",
    subtitle: "Climb into the cold upper sky where sunlight softens into halos and pearlescent ripples.",
    levels: [
      {
        id: "level-7-cs",
        order: 7,
        chapterId: "chapter-3",
        mode: "binary",
        focusCloudId: 3,
        distractorIds: [1, 2, 5, 10],
        questionCount: 6,
        passScore: 4,
        tagline: "A whisper-thin milky sheet that paints 22° halos",
      },
      {
        id: "level-8-cc",
        order: 8,
        chapterId: "chapter-3",
        mode: "choice",
        focusCloudId: 4,
        distractorIds: [2, 3],
        choiceCloudIds: [4, 2, 3],
        questionCount: 6,
        passScore: 4,
        tagline: "Tiny pearled ripples shimmering in a mackerel sky",
      },
      {
        id: "level-9-as",
        order: 9,
        chapterId: "chapter-3",
        mode: "choice",
        focusCloudId: 8,
        distractorIds: [7, 3],
        choiceCloudIds: [8, 7, 3],
        questionCount: 6,
        passScore: 4,
        tagline: "Silk-toned mid-sky curtains softening the sun",
      },
    ],
  },
  {
    id: "chapter-4",
    roman: "IV",
    title: "Rain, Storms & Jet Trails",
    subtitle: "Complete your journey with deep rainy canopies and delicate aircraft ribbons.",
    levels: [
      {
        id: "level-10-ns",
        order: 10,
        chapterId: "chapter-4",
        mode: "choice",
        focusCloudId: 9,
        distractorIds: [8, 10, 7],
        choiceCloudIds: [9, 8, 10, 7],
        questionCount: 6,
        passScore: 4,
        tagline: "Deep twilight slate bringing hushed steady rain",
      },
      {
        id: "level-11-ct",
        order: 11,
        chapterId: "chapter-4",
        mode: "choice",
        focusCloudId: 11,
        distractorIds: [2, 3, 6],
        choiceCloudIds: [11, 2, 3, 6],
        questionCount: 6,
        passScore: 4,
        tagline: "Graceful condensation ribbons stitched by jets",
      },
    ],
  },
];

export const ALL_LEVELS: LevelDefinition[] = OBSERVATORY_CHAPTERS.flatMap((c) => c.levels);
export const LEVEL_BY_ID = new Map(ALL_LEVELS.map((l) => [l.id, l]));

const DECK: DeckCard[] = OBSERVATORY_DECK;
const CARD_BY_ID = new Map(DECK.map((c) => [c.id, c]));
const CARDS_BY_CLOUD_ID = new Map<number, DeckCard[]>();
for (const card of DECK) {
  const arr = CARDS_BY_CLOUD_ID.get(card.cloudId) ?? [];
  arr.push(card);
  CARDS_BY_CLOUD_ID.set(card.cloudId, arr);
}

export function loadObservatoryDeck(): DeckCard[] {
  return DECK;
}

export function getDeckCardById(cardId: string): DeckCard | null {
  return CARD_BY_ID.get(cardId) ?? null;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickRandom<T>(arr: T[], count: number): T[] {
  return shuffle(arr).slice(0, Math.min(count, arr.length));
}

export function buildObservatoryState(progress: ObservatoryProgressRecord) {
  let previousCompleted = true;
  let totalStars = 0;
  let completedCount = 0;

  const chapters = OBSERVATORY_CHAPTERS.map((chapter) => ({
    id: chapter.id,
    roman: chapter.roman,
    title: chapter.title,
    subtitle: chapter.subtitle,
    levels: chapter.levels.map((level) => {
      const cloud = CLOUD_BY_ID.get(level.focusCloudId)!;
      const done = progress.completedLevels[level.id];
      const completed = Boolean(done && done.stars >= 1);
      const unlocked = level.order === 1 || previousCompleted || completed;
      if (completed) {
        completedCount++;
        totalStars += done.stars;
      }
      previousCompleted = completed;

      const mastery = progress.cloudMastery[String(cloud.id)] ?? { seen: 0, correct: 0 };

      return {
        id: level.id,
        order: level.order,
        chapter_id: level.chapterId,
        mode: level.mode,
        focus_cloud_id: cloud.id,
        cloud_name: cloud.name,
        latin: cloud.latin,
        altitude_band: cloud.altitude_band,
        altitude_range: cloud.altitude_range,
        tagline: level.tagline,
        question_count: level.questionCount,
        pass_score: level.passScore,
        unlocked,
        completed,
        stars: done?.stars ?? 0,
        best_score: done?.bestScore ?? 0,
        mastery_seen: mastery.seen,
        mastery_correct: mastery.correct,
      };
    }),
  }));

  const totalLevels = ALL_LEVELS.length;
  const maxStars = totalLevels * 3;
  const endlessUnlocked = completedCount >= totalLevels;

  return {
    chapters,
    total_levels: totalLevels,
    completed_levels: completedCount,
    total_stars: totalStars,
    max_stars: maxStars,
    endless_unlocked: endlessUnlocked,
    endless: {
      answered: progress.endlessAnswered,
      correct: progress.endlessCorrect,
      streak: progress.endlessStreak,
      best_streak: progress.endlessBestStreak,
      accuracy_pct:
        progress.endlessAnswered > 0
          ? Math.round((progress.endlessCorrect / progress.endlessAnswered) * 100)
          : 0,
    },
    all_clouds: CLOUD_CATALOG.map((c) => ({
      id: c.id,
      name: c.name,
      latin: c.latin,
      altitude_band: c.altitude_band,
    })),
  };
}

export function generateLevelSession(levelId: string) {
  const level = LEVEL_BY_ID.get(levelId);
  if (!level) return null;

  const focusCloud = CLOUD_BY_ID.get(level.focusCloudId)!;
  const focusCards = CARDS_BY_CLOUD_ID.get(level.focusCloudId) ?? [];
  const half = Math.floor(level.questionCount / 2);

  let selectedCards: DeckCard[] = [];

  if (level.mode === "binary") {
    const posCards = pickRandom(focusCards, half);
    const distractorPool = level.distractorIds.flatMap((id) => CARDS_BY_CLOUD_ID.get(id) ?? []);
    const negCards = pickRandom(distractorPool, level.questionCount - posCards.length);
    selectedCards = shuffle([...posCards, ...negCards]);
  } else {
    const posCards = pickRandom(focusCards, half);
    const otherIds = (level.choiceCloudIds ?? []).filter((id) => id !== level.focusCloudId);
    const otherPool = otherIds.flatMap((id) => CARDS_BY_CLOUD_ID.get(id) ?? []);
    const negCards = pickRandom(otherPool, level.questionCount - posCards.length);
    selectedCards = shuffle([...posCards, ...negCards]);
  }

  const choiceCloudEntries = (level.choiceCloudIds ?? [level.focusCloudId])
    .map((id) => CLOUD_BY_ID.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const questions = selectedCards.map((card, idx) => {
    const actualCloud = CLOUD_BY_ID.get(card.cloudId)!;
    const isTarget = card.cloudId === level.focusCloudId;

    if (level.mode === "binary") {
      return {
        index: idx,
        card_id: card.id,
        image_url: `/api/observatory/image/${card.id}`,
        mode: "binary" as const,
        prompt: `Is this ${focusCloud.name}?`,
        target_cloud_id: focusCloud.id,
        target_cloud_name: focusCloud.name,
        answer_cloud_id: actualCloud.id,
        answer_cloud_name: actualCloud.name,
        answer_is_yes: isTarget,
        hint: actualCloud.sky_tip,
        explanation: `${actualCloud.summary} ${actualCloud.weather_signal}`,
        options: [
          { value: "yes", label: `Yes, it's ${focusCloud.name}` },
          { value: "no", label: `Not ${focusCloud.name}` },
        ],
      };
    }

    const orderedOptions = shuffle(choiceCloudEntries).map((c) => ({
      value: String(c.id),
      label: c.name,
      cloud_id: c.id,
    }));

    return {
      index: idx,
      card_id: card.id,
      image_url: `/api/observatory/image/${card.id}`,
      mode: "choice" as const,
      prompt: "Which cloud formation is drifting across this sky?",
      target_cloud_id: focusCloud.id,
      target_cloud_name: focusCloud.name,
      answer_cloud_id: actualCloud.id,
      answer_cloud_name: actualCloud.name,
      hint: actualCloud.sky_tip,
      explanation: `${actualCloud.summary} ${actualCloud.weather_signal}`,
      options: orderedOptions,
    };
  });

  return {
    level: {
      id: level.id,
      order: level.order,
      mode: level.mode,
      focus_cloud_id: focusCloud.id,
      cloud_name: focusCloud.name,
      latin: focusCloud.latin,
      latin_explanation: focusCloud.latin_explanation,
      visual_description: focusCloud.visual_description,
      visual_cues: focusCloud.visual_cues,
      altitude_band: focusCloud.altitude_band,
      altitude_range: focusCloud.altitude_range,
      summary: focusCloud.summary,
      formation: focusCloud.formation,
      sky_tip: focusCloud.sky_tip,
      weather_signal: focusCloud.weather_signal,
      tagline: level.tagline,
      question_count: level.questionCount,
      pass_score: level.passScore,
    },
    questions,
  };
}

export function generateEndlessQuestion(excludeIds: string[] = []) {
  const excluded = new Set(excludeIds);
  let pool = DECK.filter((c) => !excluded.has(c.id));
  if (pool.length === 0) pool = DECK;

  const card = pool[Math.floor(Math.random() * pool.length)];
  const answerCloud = CLOUD_BY_ID.get(card.cloudId)!;

  const distractorClouds = pickRandom(
    CLOUD_CATALOG.filter((c) => c.id !== answerCloud.id),
    3
  );
  const options4 = shuffle([answerCloud, ...distractorClouds]).map((c) => ({
    value: String(c.id),
    label: c.name,
    cloud_id: c.id,
  }));
  const optionsAll = CLOUD_CATALOG.map((c) => ({
    value: String(c.id),
    label: c.name,
    cloud_id: c.id,
  }));

  return {
    card_id: card.id,
    image_url: `/api/observatory/image/${card.id}`,
    prompt: "Which cloud type fills this sky?",
    answer_cloud_id: answerCloud.id,
    answer_cloud_name: answerCloud.name,
    altitude_band: answerCloud.altitude_band,
    latin: answerCloud.latin,
    hint: `${answerCloud.altitude_band} sky · ${answerCloud.sky_tip}`,
    explanation: `${answerCloud.summary} ${answerCloud.weather_signal}`,
    options_4: options4,
    options_all: optionsAll,
  };
}
