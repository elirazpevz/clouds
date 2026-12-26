import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudDiagram } from "../components/CloudDiagram";
import { ObservatoryView } from "../components/ObservatoryView";
import type {
  EndlessQuestion,
  ObservatorySession,
  ObservatoryState,
} from "../lib/types";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeState(overrides: Partial<ObservatoryState> = {}): ObservatoryState {
  const clouds = [
    { id: 1, name: "Cumulus", latin: "Heap or pile", band: "Low", chapter: "chapter-1" },
    { id: 2, name: "Cirrus", latin: "Curl of hair", band: "High", chapter: "chapter-1" },
    { id: 10, name: "Cumulonimbus", latin: "Rainy heap", band: "Vertical", chapter: "chapter-1" },
    { id: 7, name: "Stratus", latin: "Spread layer", band: "Low", chapter: "chapter-2" },
    { id: 5, name: "Stratocumulus", latin: "Layered heap", band: "Low", chapter: "chapter-2" },
    { id: 6, name: "Altocumulus", latin: "Middle heap", band: "Middle", chapter: "chapter-2" },
    { id: 3, name: "Cirrostratus", latin: "Layered curl", band: "High", chapter: "chapter-3" },
    { id: 4, name: "Cirrocumulus", latin: "Heaped curl", band: "High", chapter: "chapter-3" },
    { id: 8, name: "Altostratus", latin: "Middle layer", band: "Middle", chapter: "chapter-3" },
    { id: 9, name: "Nimbostratus", latin: "Rainy layer", band: "Low–Middle", chapter: "chapter-4" },
    { id: 11, name: "Contrail", latin: "Condensation trail", band: "Anthropogenic", chapter: "chapter-4" },
  ];

  const chaptersMeta = [
    { id: "chapter-1", roman: "I", title: "First Horizons", subtitle: "Spot iconic silhouettes." },
    { id: "chapter-2", roman: "II", title: "Soft Layers & Quilts", subtitle: "Compare blankets & rolls." },
    { id: "chapter-3", roman: "III", title: "High Ice & Silken Veils", subtitle: "High crystal skies." },
    { id: "chapter-4", roman: "IV", title: "Rain, Storms & Jet Trails", subtitle: "Final skies." },
  ];

  const chapters = chaptersMeta.map((ch) => ({
    ...ch,
    levels: clouds
      .filter((c) => c.chapter === ch.id)
      .map((c) => {
        const order = clouds.findIndex((x) => x.id === c.id) + 1;
        return {
          id: `level-${order}`,
          order,
          chapter_id: ch.id,
          mode: (order <= 4 || order === 7 ? "binary" : "choice") as "binary" | "choice",
          focus_cloud_id: c.id,
          cloud_name: c.name,
          latin: c.latin,
          altitude_band: c.band,
          altitude_range: "0.5–2 km",
          tagline: `Learn ${c.name}`,
          question_count: 2,
          pass_score: 1,
          unlocked: order === 1,
          completed: false,
          stars: 0,
          best_score: 0,
          mastery_seen: 0,
          mastery_correct: 0,
        };
      }),
  }));

  chapters[0].levels[0].id = "level-1-cu";

  return {
    chapters,
    total_levels: 11,
    completed_levels: 0,
    total_stars: 0,
    max_stars: 33,
    endless_unlocked: false,
    endless: { answered: 0, correct: 0, streak: 0, best_streak: 0, accuracy_pct: 0 },
    all_clouds: clouds.map((c) => ({ id: c.id, name: c.name, latin: c.latin, altitude_band: c.band })),
    ...overrides,
  };
}

const MOCK_SESSION: ObservatorySession = {
  level: {
    id: "level-1-cu",
    order: 1,
    mode: "binary",
    focus_cloud_id: 1,
    cloud_name: "Cumulus",
    latin: "Heap or pile",
    latin_explanation: "From the Latin cumulus, meaning heap or pile stacked upward.",
    visual_description: "Bright white puffs with sharp domes and flat horizontal bases.",
    visual_cues: ["Flat level base", "Crisp cotton domes", "Clear blue gaps"],
    altitude_band: "Low",
    altitude_range: "0.5–2 km",
    summary: "Sculpted flat-based puffs drifting across bright skies.",
    formation: "Rising warm air thermals cool to the dew point at a uniform height.",
    sky_tip: "Look for flat bases and cotton-like tops.",
    weather_signal: "Usually calm fair weather.",
    tagline: "Soft flat-based puffs",
    question_count: 2,
    pass_score: 1,
  },
  questions: [
    {
      index: 0,
      card_id: "cu-01",
      image_url: "/api/observatory/image/cu-01",
      mode: "binary",
      prompt: "Is this Cumulus?",
      target_cloud_id: 1,
      target_cloud_name: "Cumulus",
      answer_cloud_id: 1,
      answer_cloud_name: "Cumulus",
      answer_is_yes: true,
      hint: "Flat bases and bright cotton tops.",
      explanation: "Cumulus clouds form in rising warm daytime air.",
      options: [
        { value: "yes", label: "Yes, it's Cumulus" },
        { value: "no", label: "Not Cumulus" },
      ],
    },
    {
      index: 1,
      card_id: "ci-01",
      image_url: "/api/observatory/image/ci-01",
      mode: "binary",
      prompt: "Is this Cumulus?",
      target_cloud_id: 1,
      target_cloud_name: "Cumulus",
      answer_cloud_id: 2,
      answer_cloud_name: "Cirrus",
      answer_is_yes: false,
      hint: "Silky high wisps of ice crystals.",
      explanation: "Cirrus clouds soar high and stretch into delicate feathers.",
      options: [
        { value: "yes", label: "Yes, it's Cumulus" },
        { value: "no", label: "Not Cumulus" },
      ],
    },
  ],
};

const MOCK_ENDLESS_Q: EndlessQuestion = {
  card_id: "ac-01",
  image_url: "/api/observatory/image/ac-01",
  prompt: "Which cloud type fills this sky?",
  answer_cloud_id: 6,
  answer_cloud_name: "Altocumulus",
  altitude_band: "Middle",
  latin: "Middle heap",
  hint: "Middle sky · Dappled pastel flecks.",
  explanation: "Altocumulus forms rolling fleets in the middle sky.",
  options_4: [
    { value: "1", label: "Cumulus", cloud_id: 1 },
    { value: "6", label: "Altocumulus", cloud_id: 6 },
    { value: "2", label: "Cirrus", cloud_id: 2 },
    { value: "7", label: "Stratus", cloud_id: 7 },
  ],
  options_all: makeState().all_clouds.map((c) => ({
    value: String(c.id),
    label: c.name,
    cloud_id: c.id,
  })),
};

describe("ObservatoryView", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders all 4 chapters and 11 levels with Level 1 unlocked and others locked", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(makeState()))
    );

    render(<ObservatoryView getToken={async () => "tok"} onToast={vi.fn()} />);

    expect(await screen.findByText("A calm journey to read the sky")).toBeInTheDocument();
    expect(screen.getByText("First Horizons")).toBeInTheDocument();
    expect(screen.getByText("Soft Layers & Quilts")).toBeInTheDocument();
    expect(screen.getByText("High Ice & Silken Veils")).toBeInTheDocument();
    expect(screen.getByText("Rain, Storms & Jet Trails")).toBeInTheDocument();

    const cuCard = screen.getByRole("button", { name: /Level 1.*Cumulus/i });
    const ciCard = screen.getByRole("button", { name: /Level 2.*Cirrus/i });
    expect(cuCard).toBeEnabled();
    expect(ciCard).toBeDisabled();
    expect(screen.getByText("Open Sky Sanctuary")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enter Open Sky Sanctuary/i })).not.toBeInTheDocument();

    // Locked summit sits BELOW the chapters
    const summit = screen.getByTestId("observatory-summit");
    const chapters = screen.getByTestId("observatory-chapters");
    expect(chapters.compareDocumentPosition(summit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("plays through a level from briefing to completion and saves stars", async () => {
    const user = userEvent.setup();
    const completedState = makeState({ completed_levels: 1, total_stars: 3 });
    completedState.chapters[0].levels[0].completed = true;
    completedState.chapters[0].levels[0].stars = 3;
    completedState.chapters[0].levels[1].unlocked = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/observatory/state") return jsonResponse(makeState());
      if (url === "/api/observatory/levels/level-1-cu/session" && init?.method === "POST") {
        return jsonResponse(MOCK_SESSION);
      }
      if (url === "/api/observatory/levels/level-1-cu/complete" && init?.method === "POST") {
        return jsonResponse({
          passed: true,
          stars: 3,
          newly_unlocked_level_id: "level-2",
          unlocked_endless: false,
          state: completedState,
        });
      }
      return jsonResponse({ error: "unhandled" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ObservatoryView getToken={async () => "tok"} onToast={vi.fn()} />);
    await screen.findByText("A calm journey to read the sky");

    // Enter briefing and verify enriched field-guide sections + diagram
    await user.click(screen.getByRole("button", { name: /Begin with Cumulus/i }));
    expect(await screen.findByText("Begin Study →")).toBeInTheDocument();
    expect(screen.getByTestId("cloud-diagram-1")).toBeInTheDocument();
    expect(screen.getByText("Latin Name Explained")).toBeInTheDocument();
    expect(screen.getByText("What It Looks Like")).toBeInTheDocument();
    expect(screen.getByText("How & Where It Forms")).toBeInTheDocument();
    expect(screen.getByText("What It Reveals About Weather")).toBeInTheDocument();
    expect(screen.getByText("Flat level base")).toBeInTheDocument();
    expect(screen.getByText("Crisp cotton domes")).toBeInTheDocument();

    // Start questions
    await user.click(screen.getByRole("button", { name: "Begin Study →" }));
    expect(await screen.findByText("Is this Cumulus?")).toBeInTheDocument();

    // Toggle Study Guide sketch drawer without revealing answer
    await user.click(screen.getByRole("button", { name: /Study Guide/i }));
    expect(screen.getByTestId("cloud-diagram-1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Hide Cumulus Sketch/i }));
    expect(screen.queryByTestId("cloud-diagram-1")).not.toBeInTheDocument();

    // Hint button is removed; Study Guide diagram toggle remains
    expect(screen.queryByRole("button", { name: /Whisper a clue/i })).not.toBeInTheDocument();

    // Answer question 1 (Yes)
    await user.click(screen.getByRole("button", { name: "Yes, it's Cumulus" }));
    expect(await screen.findByText(/Beautiful eye — this is Cumulus/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Next Sky →" }));

    // Answer question 2 (Not Cumulus)
    await user.click(screen.getByRole("button", { name: "Not Cumulus" }));
    expect(await screen.findByText(/Beautiful eye — this is Cirrus/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "See Your Stars →" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/observatory/levels/level-1-cu/complete",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(await screen.findByText("Cumulus Complete")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next Level: Cirrus/i })).toBeInTheDocument();
  });

  it("supports unlocked Open Sky Sanctuary with 4-choice / 11-cloud toggle and answer saving", async () => {
    const user = userEvent.setup();
    const unlockedState = makeState({
      completed_levels: 11,
      total_stars: 33,
      endless_unlocked: true,
      endless: { answered: 0, correct: 0, streak: 0, best_streak: 0, accuracy_pct: 0 },
    });
    const updatedState = makeState({
      completed_levels: 11,
      total_stars: 33,
      endless_unlocked: true,
      endless: { answered: 1, correct: 1, streak: 1, best_streak: 1, accuracy_pct: 100 },
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/observatory/state") return jsonResponse(unlockedState);
      if (url.startsWith("/api/observatory/endless/question")) return jsonResponse(MOCK_ENDLESS_Q);
      if (url === "/api/observatory/endless/answer" && init?.method === "POST") {
        return jsonResponse({ state: updatedState });
      }
      return jsonResponse({ error: "unhandled" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ObservatoryView getToken={async () => "tok"} onToast={vi.fn()} />);
    const enterBtn = await screen.findByRole("button", { name: /Enter Open Sky Sanctuary/i });

    // Unlocked summit moves ABOVE the chapters for quick access
    const summit = screen.getByTestId("observatory-summit");
    const chapters = screen.getByTestId("observatory-chapters");
    expect(chapters.compareDocumentPosition(summit) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();

    await user.click(enterBtn);

    expect(await screen.findByText("Which cloud type fills this sky?")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Cumulus|Altocumulus|Cirrus|Stratus/i }).length).toBeGreaterThanOrEqual(4);

    // Toggle to All 11 Clouds
    await user.click(screen.getByRole("button", { name: "All 11 Clouds" }));
    expect(screen.getByRole("button", { name: "Contrail" })).toBeInTheDocument();

    // Answer correctly
    await user.click(screen.getByRole("button", { name: "Altocumulus" }));
    expect(await screen.findByText(/Lovely eye — this is Altocumulus/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/Streak: 1/i)).toBeInTheDocument();
      expect(screen.getByText(/Accuracy: 100%/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Next Random Sky →" })).toBeInTheDocument();
  });

  it("renders a unique sketchbook CloudDiagram for all 11 cloud types", () => {
    const { container } = render(
      <div>
        {Array.from({ length: 11 }, (_, idx) => (
          <CloudDiagram key={idx + 1} cloudId={idx + 1} />
        ))}
      </div>
    );
    for (let id = 1; id <= 11; id++) {
      expect(container.querySelector(`[data-testid="cloud-diagram-${id}"]`)).toBeInTheDocument();
    }
  });
});
