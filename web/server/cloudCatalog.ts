export interface CloudCatalogEntry {
  id: number;
  code: string;
  name: string;
  latin: string;
  latin_explanation: string;
  visual_description: string;
  visual_cues: string[];
  altitude_band: string;
  altitude_range: string;
  summary: string;
  formation: string;
  weather_signal: string;
  sky_tip: string;
  pattern_key: string;
  pattern_name: string;
  accent_hex: string;
  accent_soft: string;
}

export interface ColorMoodEntry {
  key: string;
  label: string;
  subtitle: string;
  swatch_hex: string;
  order: number;
}

export const EXCLUDED_MASK_IDS = [0, 12] as const;

export const COLOR_MOODS: ColorMoodEntry[] = [
  { key: "golden_hour", label: "Golden Hour", subtitle: "Honeyed amber, warm apricot & sunlit gold", swatch_hex: "#F0B97A", order: 0 },
  { key: "blush_sunset", label: "Blush Sunset", subtitle: "Rose quartz, coral silk & soft dusk peach", swatch_hex: "#EAA3B1", order: 1 },
  { key: "lavender_dusk", label: "Lavender Dusk", subtitle: "Soft lilac, wisteria & twilight mauve", swatch_hex: "#C8B3DC", order: 2 },
  { key: "azure_day", label: "Azure Day", subtitle: "Crisp sky blue & bright afternoon light", swatch_hex: "#9CC4E4", order: 3 },
  { key: "warm_ivory", label: "Warm Ivory", subtitle: "Luminous pearl, soft cream & veiled daylight", swatch_hex: "#EDE0D2", order: 4 },
  { key: "twilight_mist", label: "Twilight Mist", subtitle: "Cool silver slate, deep blue & stormy quiet", swatch_hex: "#9DA5B8", order: 5 },
];

export const CLOUD_CATALOG: CloudCatalogEntry[] = [
  {
    id: 1,
    code: "Cu",
    name: "Cumulus",
    latin: "Heap or pile",
    latin_explanation:
      "From the Latin cumulus, meaning “heap,” “pile,” or “accumulation.” It literally describes how these clouds stack upward into distinct cotton-ball mounds rather than spreading flat.",
    visual_description:
      "Bright, detached puffy clouds with sharp, cauliflower-like rounded tops and remarkably flat, slightly shaded horizontal bases. Generous patches of clear blue sky usually separate one puff from the next.",
    visual_cues: ["Flat level base", "Crisp cotton domes", "Clear blue gaps"],
    altitude_band: "Low",
    altitude_range: "0.5–2 km (1,600–6,500 ft)",
    summary: "Sculpted, flat-based puffs with bright cotton-like domes drifting cleanly across open skies.",
    formation:
      "Sunlight warms the ground, creating rising bubbles of warm air (thermals). As each bubble lifts and cools to the dew point at the same height, water vapor condenses—explaining why every cumulus puff shares a flat base.",
    weather_signal:
      "Fair, calm weather when the puffs stay wider than they are tall. If they begin swelling steeply upward by early afternoon, keep an eye out for developing showers or thunderstorms.",
    sky_tip: "Sunlit edges glow crisp champagne while bases take on warm lavender shadows near golden hour.",
    pattern_key: "Cu",
    pattern_name: "Cotton Scallops",
    accent_hex: "#F4B4B0",
    accent_soft: "#FDECE9",
  },
  {
    id: 2,
    code: "Ci",
    name: "Cirrus",
    latin: "Curl of hair",
    latin_explanation:
      "From the Latin cirrus, meaning “curl,” “tuft,” or “ringlet of hair.” The name captures the wispy, wind-combed strands that look brushed across the sky with a fine artist's pen.",
    visual_description:
      "Thin, delicate white filaments, silky plumes, or curved “mare's-tail” hooks floating very high in an otherwise open sky. They never cast ground shadows and never blur the sun into a gray disc.",
    visual_cues: ["Hair-like white wisps", "Curved hooked streaks", "Transparent & high"],
    altitude_band: "High",
    altitude_range: "6–13 km (20,000–43,000 ft)",
    summary: "Delicate, silky filaments of ice crystals brushed softly across the highest reaches of the sky.",
    formation:
      "Up near jet-stream altitudes where temperatures stay far below freezing, moisture freezes straight into tiny ice crystals. Strong upper-level winds stretch falling crystals sideways into graceful sweeping streaks.",
    weather_signal:
      "Clear and pleasant right now, yet cirrus clouds often signal a change in weather—commonly an approaching warm front bringing thicker clouds and rain within 24–48 hours.",
    sky_tip: "Because they soar so high, cirrus wisps catch the first pink of dawn and hold sunset gold long after ground dusk.",
    pattern_key: "Ci",
    pattern_name: "Gilded Feathers",
    accent_hex: "#E2C37F",
    accent_soft: "#FCF6E6",
  },
  {
    id: 3,
    code: "Cs",
    name: "Cirrostratus",
    latin: "Layered curl",
    latin_explanation:
      "A blend of cirrus (“curl of hair,” signaling high ice-crystal clouds) and stratus (“spread out” or “layered”). Together, it means a high-altitude ice cloud stretched into a continuous sheet.",
    visual_description:
      "A whisper-thin, milky-white or translucent veil covering most or all of the sky. The sun shines clearly through it and objects on the ground still cast crisp shadows, often framed by a glowing circular halo.",
    visual_cues: ["Milky translucent veil", "Crisp ground shadows", "22° sun or moon halo"],
    altitude_band: "High",
    altitude_range: "6–13 km (20,000–43,000 ft)",
    summary: "A whisper-thin, milky veil of high ice crystals that softens sunlight without erasing shadows.",
    formation:
      "Forms when a broad, gentle layer of moist air is lifted high in the troposphere ahead of a warm front. Moisture cools uniformly into millions of microscopic hexagonal ice prisms that refract light into halos.",
    weather_signal:
      "A classic meteorological warning of steady rain or snow arriving within the next 12–24 hours—especially if the veil gradually thickens and lowers into altostratus.",
    sky_tip: "Look closely around the sun or moon — cirrostratus ice prisms conjure shimmering 22° halos.",
    pattern_key: "Cs",
    pattern_name: "Halo Rings",
    accent_hex: "#D5BFE6",
    accent_soft: "#F5EFFB",
  },
  {
    id: 4,
    code: "Cc",
    name: "Cirrocumulus",
    latin: "Heaped curl",
    latin_explanation:
      "Combines cirrus (“curl” / high ice cloud) with cumulus (“heap” or “puff”). It literally names a high, delicate sky filled with tiny ice-crystal cloudlets arranged like heaps or scales.",
    visual_description:
      "Paper-thin white sheets broken into tiny, uniform grains, ripples, or fish-scale patches—often called a “mackerel sky.” Each individual puff looks smaller than the width of your pinky finger held at arm's length and shows no dark shading underneath.",
    visual_cues: ["Tiny grain-like ripples", "Bright white, no shadows", "Pinky-width or smaller"],
    altitude_band: "High",
    altitude_range: "6–12 km (20,000–39,000 ft)",
    summary: "Tiny, pearlescent ripples and delicate cloudlets arranged like shimmering scales in a mackerel sky.",
    formation:
      "Forms high in the cold upper troposphere when gentle wind waves or shallow convection ripple through a thin ice-and-supercooled-droplet layer. They are relatively rare and often change shape within an hour.",
    weather_signal:
      "Fair and crisp in the moment, though sailors have long noted that a mackerel sky often hints at an advancing front and shifting weather over the next day or two.",
    sky_tip: "Compare puff size at arm's length: pinky-sized with no gray underside means cirrocumulus, not altocumulus.",
    pattern_key: "Cc",
    pattern_name: "Pearl Ripples",
    accent_hex: "#F2C39A",
    accent_soft: "#FEF2E6",
  },
  {
    id: 5,
    code: "Sc",
    name: "Stratocumulus",
    latin: "Layered heap",
    latin_explanation:
      "Combines stratus (“spread out layer”) with cumulus (“heap” or “puff”). That pairing perfectly captures a flat, low cloud sheet broken into wide, rolling puffy pillows.",
    visual_description:
      "Large, low, soft-edged rolls, patches, or honeycombed decks with a mix of bright white tops and soft gray undersides. Narrow seams or pockets of blue sky often peek between the broad lumpy puffs—larger than your fist at arm's length.",
    visual_cues: ["Wide lumpy gray-white rolls", "Seams of blue sky", "Larger than a fist"],
    altitude_band: "Low",
    altitude_range: "0.5–2 km (1,600–6,500 ft)",
    summary: "Broad, rolling blankets of soft pillows, textured with gentle honeycombs and peeking seams of blue.",
    formation:
      "Forms in the lower sky when weak vertical convection hits a warmer lid of air (a temperature inversion). Unable to rise higher, the puffy clouds flatten and spread sideways into a quilted blanket.",
    weather_signal:
      "Usually dry, tranquil, and mild—occasionally bringing a brief light drizzle or moody overcast afternoon, though rarely heavy rain or thunder.",
    sky_tip: "At sunset, gaps between stratocumulus rolls act like golden stained-glass windows across the entire horizon.",
    pattern_key: "Sc",
    pattern_name: "Quilted Waves",
    accent_hex: "#EBAFA0",
    accent_soft: "#FCEEE9",
  },
  {
    id: 6,
    code: "Ac",
    name: "Altocumulus",
    latin: "Middle heap",
    latin_explanation:
      "From altum (Latin for “high,” used in meteorology for middle-altitude clouds) and cumulus (“heap” or “puff”). It literally describes puffy, clustered cloudlets drifting through the mid-sky.",
    visual_description:
      "Organized fleets, waves, or mottled patches of rounded white-and-gray puffs floating noticeably higher than cumulus. Individual cloudlets are roughly thumb-sized at arm's length and visibly shaded on one side or underneath.",
    visual_cues: ["Mid-sky dappled fleets", "Thumb-sized puffs", "Soft shaded undersides"],
    altitude_band: "Middle",
    altitude_range: "2–6 km (6,500–20,000 ft)",
    summary: "Dappled patches and rolling fleets of rounded mid-level cloudlets, often shaded with soft dusk undersides.",
    formation:
      "Develops when moist mid-level air is lifted over mountains, by passing fronts, or by gentle atmospheric gravity waves, condensing supercooled water droplets into rhythmic bands and dappled patches.",
    weather_signal:
      "Often signals calm, settled skies. However, if little turret-like towers appear on a warm, humid morning, afternoon thunderstorms may be brewing.",
    sky_tip: "A flock of altocumulus lit from below is the secret behind the most unforgettable pastel pink sunsets.",
    pattern_key: "Ac",
    pattern_name: "Dappled Pebbles",
    accent_hex: "#D8A6CB",
    accent_soft: "#F8EEF6",
  },
  {
    id: 7,
    code: "St",
    name: "Stratus",
    latin: "Spread layer",
    latin_explanation:
      "From the Latin stratus, meaning “stretched,” “spread out,” or “flattened layer”—the same root as “strata” in geology. It describes a smooth, horizontal sheet blanketing the sky.",
    visual_description:
      "A low, flat, uniform gray or pearl-white deck with almost no visible bumps, ripples, or crisp edges. It closely resembles fog that has lifted just off the ground, often veiling hilltops or tall buildings.",
    visual_cues: ["Smooth featureless blanket", "Low & fog-like", "Soft muted light"],
    altitude_band: "Low",
    altitude_range: "0–2 km (0–6,500 ft)",
    summary: "A serene, velvety veil hugging low horizons like lifted morning fog, diffusing light into soft pastels.",
    formation:
      "Forms when humid air cools gently right near the Earth's surface—overnight, over cool oceans, or as warm damp air glides quietly above cold ground—condensing into a calm, flat layer.",
    weather_signal:
      "Quiet, stable weather with overcast light and occasional fine mist, light drizzle, or brief morning gloom that often burns off around midday.",
    sky_tip: "When stratus parts around midday, crisp beams of sun often spill cleanly across distant hills.",
    pattern_key: "St",
    pattern_name: "Mist Ribbons",
    accent_hex: "#CBB2C7",
    accent_soft: "#F5EFF4",
  },
  {
    id: 8,
    code: "As",
    name: "Altostratus",
    latin: "Middle layer",
    latin_explanation:
      "Combines altum (“high,” marking the middle sky band) with stratus (“spread layer”). Together, it describes a broad, smooth sheet hanging halfway up the atmosphere.",
    visual_description:
      "A featureless or faintly fibrous blue-gray to pale-silver curtain spanning most of the sky. Unlike thin cirrostratus, it dims the sun into a blurry pale disc—as if viewed through frosted glass—so ground objects lose crisp shadows.",
    visual_cues: ["Smooth blue-gray curtain", "Frosted-glass sun disc", "No crisp ground shadows"],
    altitude_band: "Middle",
    altitude_range: "2–6 km (6,500–20,000 ft)",
    summary: "Smooth, silk-toned curtains drifting across the mid-sky, dimming the sun into a softly glowing frosted pearl.",
    formation:
      "Usually develops as a high cirrostratus veil gradually lowers and thickens ahead of an advancing warm front. Broad, slow uplift saturates a deep mid-sky layer with both water droplets and ice crystals.",
    weather_signal:
      "A reliable precursor to steady, continuous rain or snow later in the day—especially as the veil grows darker, lower, and thicker toward nimbostratus.",
    sky_tip: "If the sun shines through like it's seen through frosted glass and objects lose crisp shadows, it's altostratus.",
    pattern_key: "As",
    pattern_name: "Silk Weave",
    accent_hex: "#B9B2DA",
    accent_soft: "#F1EFFA",
  },
  {
    id: 9,
    code: "Ns",
    name: "Nimbostratus",
    latin: "Rainy layer",
    latin_explanation:
      "From the Latin nimbus (“rain cloud” or “dark storm halo”) and stratus (“spread layer”). Literally, a dark, flat, continuous sheet cloud built for steady rain or snow.",
    visual_description:
      "A thick, brooding, dark-gray canopy blanketing the entire sky with no visible breaks and completely hiding the sun. Its base looks soft, low, and blurred—often smudged by curtains of steady falling rain or snow.",
    visual_cues: ["Completely hides the sun", "Uniform dark-gray deck", "Blurred rainy base"],
    altitude_band: "Low–Middle",
    altitude_range: "0.5–5 km (1,600–16,000 ft)",
    summary: "A deep, atmospheric canopy steeped in twilight slate and silver, bringing hushed, steady rain.",
    formation:
      "Forms along warm or occluded fronts when vast ribbons of moist air rise steadily and continuously, thickening altostratus downward until raindrops grow heavy enough to fall smoothly across a wide area.",
    weather_signal:
      "Long-lasting, gentle-to-moderate steady rain or snow—often for hours—without the sudden lightning, hail, or towering updrafts of cumulonimbus.",
    sky_tip: "Listen closely — beneath nimbostratus, falling rain softens every horizon into a dreamy watercolor gradient.",
    pattern_key: "Ns",
    pattern_name: "Golden Drizzle",
    accent_hex: "#9F93B8",
    accent_soft: "#EEEBF4",
  },
  {
    id: 10,
    code: "Cb",
    name: "Cumulonimbus",
    latin: "Rainy heap",
    latin_explanation:
      "Combines cumulus (“heap” or “pile”) with nimbus (“rainstorm”). It describes a massive heaped cloud that has grown tall enough to unleash heavy rain, thunder, and lightning.",
    visual_description:
      "A colossal vertical tower rising from a dark, flat, ominous base all the way to the top of the troposphere. Its upper crown flares outward into a bright white, smooth, wind-swept anvil shape with crisp cauliflower shoulders below.",
    visual_cues: ["Colossal vertical tower", "Flared anvil-shaped crown", "Dark brooding storm base"],
    altitude_band: "Vertical",
    altitude_range: "0.5–16 km (1,600–52,000 ft)",
    summary: "Cathedral-like storm towers rising cleanly from moody bases into luminous, wind-swept anvil crowns.",
    formation:
      "Strong, buoyant updrafts of warm humid air surge violently skyward—often from growing cumulus—until hitting the stable lid of the stratosphere, where ice-filled tops spread flat into a dramatic anvil.",
    weather_signal:
      "Active or imminent thunderstorms bringing intense downpours, gusty winds, lightning, thunder, and occasionally hail. Usually dramatic yet shorter-lived than nimbostratus.",
    sky_tip: "Anvil tops catch blazing amber sunlight while the valleys below slip into dramatic indigo dusk.",
    pattern_key: "Cb",
    pattern_name: "Anvil Sparks",
    accent_hex: "#DC8E9A",
    accent_soft: "#FAECEF",
  },
  {
    id: 11,
    code: "Ct",
    name: "Contrail",
    latin: "Condensation trail",
    latin_explanation:
      "Short for “condensation trail”—a modern English blend describing human-made cloud lines. (Scientifically, lingering contrails are classified as Cirrus homogenitus, Latin for “human-formed curl.”)",
    visual_description:
      "Straight, crisp white ribbon-lines drawn geometrically across high blue or pastel skies. Fresh trails look razor-sharp and narrow behind a passing jet; older ones soften, widen, and feather out into wispy cirrus-like bands.",
    visual_cues: ["Straight geometric line", "Sharp behind passing jet", "Can widen into wisps"],
    altitude_band: "Anthropogenic",
    altitude_range: "8–13 km (26,000–43,000 ft)",
    summary: "Geometric ribbon-lines of ice crystals stitched gracefully across high blue or rose-tinted skies by passing aircraft.",
    formation:
      "Hot, humid exhaust from aircraft engines mixes instantly with frigid upper-tropospheric air (below −40 °C), freezing water vapor around microscopic exhaust particles into a line of pure ice crystals.",
    weather_signal:
      "A neat built-in humidity gauge: trails that vanish quickly signal dry air and steady fair weather; trails that linger and spread wide reveal humid air aloft and possible approaching fronts.",
    sky_tip: "Late-afternoon contrails turn liquid rose-gold and slowly bloom outward like delicate painted cirrus.",
    pattern_key: "Ct",
    pattern_name: "Stitched Trails",
    accent_hex: "#D9A98C",
    accent_soft: "#FBF1EB",
  },
];

export const CLOUD_BY_ID = new Map(CLOUD_CATALOG.map((c) => [c.id, c]));
