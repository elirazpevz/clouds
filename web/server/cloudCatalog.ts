export interface CloudCatalogEntry {
  id: number;
  code: string;
  name: string;
  latin: string;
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
    id: 1, code: "Cu", name: "Cumulus", latin: "Heap or pile", altitude_band: "Low",
    altitude_range: "0.5–2 km (1,600–6,500 ft)",
    summary: "Sculpted, flat-based puffs with bright cotton-like domes drifting cleanly across open skies.",
    formation: "Warm pockets of surface air rise via daytime convection and cool to the dew point at a crisp, uniform condensation level.",
    weather_signal: "Typically a promise of fair, calm weather — though tall, booming towers hint at growing afternoon showers.",
    sky_tip: "Sunlit edges glow crisp champagne while bases take on warm lavender shadows near golden hour.",
    pattern_key: "Cu", pattern_name: "Cotton Scallops", accent_hex: "#F4B4B0", accent_soft: "#FDECE9",
  },
  {
    id: 2, code: "Ci", name: "Cirrus", latin: "Curl of hair", altitude_band: "High",
    altitude_range: "6–13 km (20,000–43,000 ft)",
    summary: "Delicate, silky filaments of ice crystals brushed softly across the highest reaches of the sky.",
    formation: "Formed entirely of ice crystals where frigid upper-tropospheric winds pull falling crystals into graceful mare's-tail streaks.",
    weather_signal: "Fair weather right now, often arriving 24–48 hours ahead of an approaching warm front.",
    sky_tip: "Because they soar so high, cirrus wisps catch the first pink of dawn and hold sunset gold long after ground dusk.",
    pattern_key: "Ci", pattern_name: "Gilded Feathers", accent_hex: "#E2C37F", accent_soft: "#FCF6E6",
  },
  {
    id: 3, code: "Cs", name: "Cirrostratus", latin: "Layered curl", altitude_band: "High",
    altitude_range: "6–13 km (20,000–43,000 ft)",
    summary: "A whisper-thin, milky veil of high ice crystals that softens sunlight without erasing shadows.",
    formation: "Slow, sweeping uplift of a broad moist air mass high in the atmosphere cools moisture into a translucent sheet of hexagonal crystals.",
    weather_signal: "A classic harbinger of steady rain or snow arriving within the next 12–24 hours.",
    sky_tip: "Look closely around the sun or moon — cirrostratus ice prisms conjure shimmering 22° halos.",
    pattern_key: "Cs", pattern_name: "Halo Rings", accent_hex: "#D5BFE6", accent_soft: "#F5EFFB",
  },
  {
    id: 4, code: "Cc", name: "Cirrocumulus", latin: "Heaped curl", altitude_band: "High",
    altitude_range: "6–12 km (20,000–39,000 ft)",
    summary: "Tiny, pearlescent ripples and delicate cloudlets arranged like shimmering scales in a mackerel sky.",
    formation: "Shallow high-altitude convection and gentle wave motion break a thin ice-crystal layer into rhythmic miniature cells.",
    weather_signal: "Fair and cool in the moment, yet often a subtle signal that a weather change is drifting closer.",
    sky_tip: "One of the rarest cloud genera — each pearly puff is smaller than the width of your pinky at arm's length.",
    pattern_key: "Cc", pattern_name: "Pearl Ripples", accent_hex: "#F2C39A", accent_soft: "#FEF2E6",
  },
  {
    id: 5, code: "Sc", name: "Stratocumulus", latin: "Layered heap", altitude_band: "Low",
    altitude_range: "0.5–2 km (1,600–6,500 ft)",
    summary: "Broad, rolling blankets of soft pillows, textured with gentle honeycombs and peeking seams of blue.",
    formation: "Weak low-level mixing beneath a temperature inversion spreads puffy convection sideways into luminous quilted decks.",
    weather_signal: "Mostly dry and tranquil, occasionally bringing a brief light drizzle or moody overcast light.",
    sky_tip: "At sunset, gaps between stratocumulus rolls act like golden stained-glass windows across the entire horizon.",
    pattern_key: "Sc", pattern_name: "Quilted Waves", accent_hex: "#EBAFA0", accent_soft: "#FCEEE9",
  },
  {
    id: 6, code: "Ac", name: "Altocumulus", latin: "Middle heap", altitude_band: "Middle",
    altitude_range: "2–6 km (6,500–20,000 ft)",
    summary: "Dappled patches and rolling fleets of rounded mid-level cloudlets, often shaded with soft dusk undersides.",
    formation: "Mid-altitude atmospheric waves or warm air riding over cooler layers condense moisture into supercooled droplets and flecks.",
    weather_signal: "Often peaceful, though towering altocumulus on a warm morning can foreshadow late-day thunderstorms.",
    sky_tip: "A flock of altocumulus lit from below is the secret behind the most unforgettable pastel pink sunsets.",
    pattern_key: "Ac", pattern_name: "Dappled Pebbles", accent_hex: "#D8A6CB", accent_soft: "#F8EEF6",
  },
  {
    id: 7, code: "St", name: "Stratus", latin: "Spread layer", altitude_band: "Low",
    altitude_range: "0–2 km (0–6,500 ft)",
    summary: "A serene, velvety veil hugging low horizons like lifted morning fog, diffusing light into soft pastels.",
    formation: "Gentle cooling of humid air near the ground or a thin marine layer condenses smoothly into a quiet, featureless deck.",
    weather_signal: "Calm skies with occasional fine mist or whisper-light drizzle.",
    sky_tip: "When stratus parts around midday, crisp beams of sun often spill cleanly across distant hills.",
    pattern_key: "St", pattern_name: "Mist Ribbons", accent_hex: "#CBB2C7", accent_soft: "#F5EFF4",
  },
  {
    id: 8, code: "As", name: "Altostratus", latin: "Middle layer", altitude_band: "Middle",
    altitude_range: "2–6 km (6,500–20,000 ft)",
    summary: "Smooth, silk-toned curtains drifting across the mid-sky, dimming the sun into a softly glowing frosted pearl.",
    formation: "Gradual, large-scale rising of warm moist air thickens and lowers a high veil into a uniform water-and-ice blanket.",
    weather_signal: "Frequently precedes persistent, gentle rain or snow later in the day.",
    sky_tip: "If the sun shines through like it's seen through frosted glass and objects lose crisp shadows, it's altostratus.",
    pattern_key: "As", pattern_name: "Silk Weave", accent_hex: "#B9B2DA", accent_soft: "#F1EFFA",
  },
  {
    id: 9, code: "Ns", name: "Nimbostratus", latin: "Rainy layer", altitude_band: "Low–Middle",
    altitude_range: "0.5–5 km (1,600–16,000 ft)",
    summary: "A deep, atmospheric canopy steeped in twilight slate and silver, bringing hushed, steady rain.",
    formation: "Continued thick uplift along a warm front saturates a deep column of air, blotting out the sun and softening ragged bases.",
    weather_signal: "Long-lasting, calm to moderate rain or snow without the dramatic thunder of cumulonimbus.",
    sky_tip: "Listen closely — beneath nimbostratus, falling rain softens every horizon into a dreamy watercolor gradient.",
    pattern_key: "Ns", pattern_name: "Golden Drizzle", accent_hex: "#9F93B8", accent_soft: "#EEEBF4",
  },
  {
    id: 10, code: "Cb", name: "Cumulonimbus", latin: "Rainy heap", altitude_band: "Vertical",
    altitude_range: "0.5–16 km (1,600–52,000 ft)",
    summary: "Cathedral-like storm towers rising cleanly from moody bases into luminous, wind-swept anvil crowns.",
    formation: "Buoyant, moist updrafts punch through the entire troposphere until spreading out beneath the stratospheric lid.",
    weather_signal: "Heavy downpours, gusty winds, dramatic lightning, and occasional hail — short-lived yet unforgettable.",
    sky_tip: "Anvil tops catch blazing amber sunlight while the valleys below slip into dramatic indigo dusk.",
    pattern_key: "Cb", pattern_name: "Anvil Sparks", accent_hex: "#DC8E9A", accent_soft: "#FAECEF",
  },
  {
    id: 11, code: "Ct", name: "Contrail", latin: "Condensation trail", altitude_band: "Anthropogenic",
    altitude_range: "8–13 km (26,000–43,000 ft)",
    summary: "Geometric ribbon-lines of ice crystals stitched gracefully across high blue or rose-tinted skies by passing aircraft.",
    formation: "Warm, humid jet exhaust mixes instantly with icy upper-tropospheric air, freezing water vapor around tiny exhaust particles.",
    weather_signal: "Trails that vanish quickly hint at dry air aloft; wide, lingering ribbons point to humid air and possible fronts.",
    sky_tip: "Late-afternoon contrails turn liquid rose-gold and slowly bloom outward like delicate painted cirrus.",
    pattern_key: "Ct", pattern_name: "Stitched Trails", accent_hex: "#D9A98C", accent_soft: "#FBF1EB",
  },
];

export const CLOUD_BY_ID = new Map(CLOUD_CATALOG.map((c) => [c.id, c]));
