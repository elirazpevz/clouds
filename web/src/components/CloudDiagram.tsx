interface Props {
  cloudId: number;
  compact?: boolean;
  className?: string;
}

const DIAGRAM_META: Record<
  number,
  { label: string; activeBands: ("high" | "mid" | "low")[]; caption: string }
> = {
  1: { label: "Cumulus sketch diagram", activeBands: ["low"], caption: "Flat base · puffy domes" },
  2: { label: "Cirrus sketch diagram", activeBands: ["high"], caption: "Thin high ice streaks" },
  3: { label: "Cirrostratus sketch diagram", activeBands: ["high"], caption: "Milky veil · 22° halo" },
  4: { label: "Cirrocumulus sketch diagram", activeBands: ["high"], caption: "Tiny pearly ripples" },
  5: { label: "Stratocumulus sketch diagram", activeBands: ["low"], caption: "Quilted rolls · sky gaps" },
  6: { label: "Altocumulus sketch diagram", activeBands: ["mid"], caption: "Mid-sky dappled puffs" },
  7: { label: "Stratus sketch diagram", activeBands: ["low"], caption: "Flat low misty layer" },
  8: { label: "Altostratus sketch diagram", activeBands: ["mid"], caption: "Dimmed frosted-glass sun" },
  9: { label: "Nimbostratus sketch diagram", activeBands: ["low", "mid"], caption: "Thick deck · steady rain" },
  10: { label: "Cumulonimbus sketch diagram", activeBands: ["low", "mid", "high"], caption: "Anvil crown · thunderstorm" },
  11: { label: "Contrail sketch diagram", activeBands: ["high"], caption: "Linear jet trail · widens if humid" },
};

function renderSketchArtwork(cloudId: number) {
  switch (cloudId) {
    case 1: // Cumulus
      return (
        <g className="sketch-art">
          {/* Rising thermal arrows */}
          <path d="M168 176 C168 160, 174 152, 180 144" className="sketch-arrow" />
          <path d="M174 146 L180 143 L182 150" className="sketch-arrow" />
          <path d="M276 178 C286 164, 286 156, 280 146" className="sketch-arrow" />
          <path d="M275 151 L280 145 L286 150" className="sketch-arrow" />

          {/* Back puff */}
          <path
            d="M236 138 C234 126, 244 114, 258 116 C264 100, 286 96, 298 110 C312 108, 326 118, 326 132 C326 136, 322 138, 316 138 Z"
            className="sketch-fill-soft"
          />
          <path
            d="M236 138 C234 126, 244 114, 258 116 C264 100, 286 96, 298 110 C312 108, 326 118, 326 132 C326 136, 322 138, 316 138 Z"
            className="sketch-ink"
          />

          {/* Main sculpted cumulus */}
          <path
            d="M126 146 C116 146, 112 136, 120 126 C120 110, 138 100, 154 106 C162 84, 198 78, 214 98 C228 94, 244 102, 246 118 C258 120, 266 130, 262 140 C260 144, 254 146, 248 146 Z"
            className="sketch-fill-main"
          />
          {/* Shaded base belly */}
          <path
            d="M126 146 L248 146 C254 146, 258 142, 256 138 C226 134, 160 132, 122 138 C118 142, 121 146, 126 146 Z"
            className="sketch-shade"
          />
          {/* Pencil contour & inner curl */}
          <path
            d="M126 146 C116 146, 112 136, 120 126 C120 110, 138 100, 154 106 C162 84, 198 78, 214 98 C228 94, 244 102, 246 118 C258 120, 266 130, 262 140 C260 144, 254 146, 248 146 Z"
            className="sketch-ink"
          />
          <path d="M150 112 C158 104, 174 104, 180 114" className="sketch-hatch" />
          <path d="M198 104 C206 96, 222 98, 228 110" className="sketch-hatch" />
          <text x="192" y="164" className="sketch-note">flat base</text>
          <text x="192" y="74" className="sketch-note">puffy domes</text>
        </g>
      );

    case 2: // Cirrus — graceful sweeping mare's-tail ice plumes
      return (
        <g className="sketch-art">
          {/* Gentle upper-level wind-shear arrows */}
          <path d="M104 42 C132 28, 162 24, 194 26" className="sketch-arrow" />
          <path d="M189 22 L196 26 L190 31" className="sketch-arrow" />
          <path d="M196 78 C232 82, 272 78, 308 66" className="sketch-arrow" />
          <path d="M302 64 L310 66 L305 72" className="sketch-arrow" />

          {/* Upper main mare's-tail feather plume */}
          <path
            d="M114 66 C158 58, 206 42, 250 18 C238 30, 224 41, 204 50 C236 42, 268 30, 294 18 C274 34, 248 48, 212 58 C238 52, 264 46, 286 38 C252 56, 198 68, 128 69 Z"
            className="sketch-fill-soft"
          />
          <path
            d="M114 66 C158 58, 206 42, 250 18 M126 67 C176 58, 238 42, 294 18 M142 68 C196 62, 246 52, 286 38"
            className="sketch-ink-fine"
          />
          <path
            d="M150 56 C188 46, 218 34, 238 22 M186 58 C222 48, 252 38, 276 26 M218 54 C244 46, 264 38, 278 30"
            className="sketch-hatch"
          />

          {/* Lower secondary silky wisp */}
          <path
            d="M148 80 C196 76, 246 66, 298 46 C272 64, 234 78, 184 84 C222 80, 260 72, 292 60 C258 78, 210 88, 158 84 Z"
            className="sketch-fill-soft"
          />
          <path
            d="M148 80 C196 76, 246 66, 298 46 M174 83 C218 79, 258 71, 292 60"
            className="sketch-ink-fine"
          />
          <path d="M188 74 C226 68, 258 58, 282 48" className="sketch-hatch" />

          <text x="306" y="34" className="sketch-note">ice wisps</text>
          <text x="306" y="48" className="sketch-note">wind-swept</text>
        </g>
      );

    case 3: // Cirrostratus
      return (
        <g className="sketch-art">
          {/* Glowing sun & 22° halo ring */}
          <circle cx="236" cy="58" r="14" className="sketch-sun" />
          <circle cx="236" cy="58" r="34" className="sketch-halo" />
          {/* Translucent high veil */}
          <path
            d="M84 44 C150 32, 238 28, 344 40 C362 42, 368 58, 346 66 C268 74, 166 74, 86 64 C70 60, 72 48, 84 44 Z"
            className="sketch-fill-veil"
          />
          <path d="M88 48 C170 38, 264 38, 342 46" className="sketch-hatch" />
          <path d="M96 60 C176 66, 266 64, 338 56" className="sketch-ink-fine" />
          <path d="M272 48 L302 36" className="sketch-arrow" />
          <text x="306" y="36" className="sketch-note">22° halo</text>
          <text x="118" y="84" className="sketch-note">milky ice veil</text>
        </g>
      );

    case 4: // Cirrocumulus
      return (
        <g className="sketch-art">
          {/* Delicate rows of tiny pearl cloudlets */}
          {[
            [118, 40, 14], [148, 36, 12], [176, 38, 13], [204, 35, 11], [230, 38, 14], [258, 36, 12], [286, 40, 13], [312, 38, 11],
            [130, 56, 13], [160, 54, 11], [188, 56, 12], [218, 52, 13], [246, 55, 11], [274, 54, 13], [302, 56, 11], [328, 54, 10],
            [144, 70, 11], [174, 70, 10], [202, 68, 12], [232, 70, 10], [260, 69, 12], [290, 70, 10],
          ].map(([cx, cy, rx], i) => (
            <ellipse key={i} cx={cx} cy={cy} rx={rx} ry={4.8} className="sketch-pearl" />
          ))}
          <path d="M104 82 C164 78, 250 78, 336 82" className="sketch-hatch" />
          <text x="176" y="96" className="sketch-note">tiny ripples · no shadows</text>
        </g>
      );

    case 5: // Stratocumulus
      return (
        <g className="sketch-art">
          {/* Subtle inversion cap dashed line */}
          <path d="M88 106 L360 106" className="sketch-limit" />
          <text x="278" y="100" className="sketch-note">warmer lid</text>
          {/* Rolling quilted pillows with blue gaps */}
          <path
            d="M94 148 C84 144, 86 126, 104 124 C112 112, 134 110, 146 122 C158 114, 178 118, 182 132 C188 140, 182 148, 170 148 Z"
            className="sketch-fill-main"
          />
          <path
            d="M96 148 L170 148 C178 148, 180 142, 174 139 C150 137, 114 137, 94 142 Z"
            className="sketch-shade"
          />
          <path
            d="M94 148 C84 144, 86 126, 104 124 C112 112, 134 110, 146 122 C158 114, 178 118, 182 132 C188 140, 182 148, 170 148 Z"
            className="sketch-ink"
          />

          <path
            d="M204 150 C196 144, 198 128, 214 124 C222 112, 248 112, 258 124 C272 116, 294 120, 300 132 C314 128, 326 138, 322 148 Z"
            className="sketch-fill-main"
          />
          <path
            d="M206 150 L320 148 C324 144, 318 140, 310 139 C276 138, 234 138, 206 143 Z"
            className="sketch-shade"
          />
          <path
            d="M204 150 C196 144, 198 128, 214 124 C222 112, 248 112, 258 124 C272 116, 294 120, 300 132 C314 128, 326 138, 322 148 Z"
            className="sketch-ink"
          />
          <text x="175" y="166" className="sketch-note">seams of sky</text>
        </g>
      );

    case 6: // Altocumulus
      return (
        <g className="sketch-art">
          {/* Mid-altitude dappled fleet */}
          {[
            [114, 98, 24, 10],
            [170, 92, 28, 11],
            [232, 98, 26, 10],
            [292, 90, 28, 11],
            [340, 100, 22, 9],
            [142, 116, 26, 10],
            [206, 118, 30, 11],
            [274, 114, 28, 10],
          ].map(([cx, cy, rx, ry], i) => (
            <g key={i}>
              <ellipse cx={cx} cy={cy} rx={rx} ry={ry} className="sketch-fill-main" />
              <path
                d={`M${cx - rx + 4} ${cy + 4} Q${cx} ${cy + ry + 1} ${cx + rx - 4} ${cy + 4}`}
                className="sketch-shade-line"
              />
              <ellipse cx={cx} cy={cy} rx={rx} ry={ry} className="sketch-ink-fine" />
            </g>
          ))}
          <text x="172" y="142" className="sketch-note">rounded fleets · shaded bellies</text>
        </g>
      );

    case 7: // Stratus — 3 clean separated flat ribbons with crisp outlines
      return (
        <g className="sketch-art">
          {/* Calm horizontal drift arrows */}
          <path d="M90 124 L134 124" className="sketch-arrow" />
          <path d="M129 120 L135 124 L129 128" className="sketch-arrow" />
          <path d="M312 172 L354 172" className="sketch-arrow" />
          <path d="M349 168 L355 172 L349 176" className="sketch-arrow" />

          {/* Upper thin horizontal wisp */}
          <path
            d="M214 126 C244 121, 294 121, 330 126 C338 128, 336 134, 324 134 L220 134 C208 134, 206 128, 214 126 Z"
            className="sketch-fill-soft"
          />
          <path
            d="M214 126 C244 121, 294 121, 330 126 C338 128, 336 134, 324 134 L220 134 C208 134, 206 128, 214 126 Z"
            className="sketch-ink-fine"
          />

          {/* Main broad velvety middle layer */}
          <path
            d="M90 142 C136 137, 206 136, 276 139 C316 141, 344 140, 360 144 C368 147, 364 155, 348 156 C272 159, 152 159, 96 155 C82 154, 80 145, 90 142 Z"
            className="sketch-fill-main"
          />
          <path
            d="M96 155 C152 159, 272 159, 348 156 C356 155, 360 152, 358 149 C292 151, 154 151, 88 149 C86 152, 90 154, 96 155 Z"
            className="sketch-shade"
          />
          <path d="M112 146 L336 146" className="sketch-hatch" />
          <path
            d="M90 142 C136 137, 206 136, 276 139 C316 141, 344 140, 360 144 C368 147, 364 155, 348 156 C272 159, 152 159, 96 155 C82 154, 80 145, 90 142 Z"
            className="sketch-ink"
          />

          {/* Lower thin ribbon */}
          <path
            d="M126 164 C166 161, 224 161, 266 164 C274 165, 272 171, 260 172 C222 174, 168 174, 130 172 C118 171, 118 166, 126 164 Z"
            className="sketch-fill-soft"
          />
          <path
            d="M126 164 C166 161, 224 161, 266 164 C274 165, 272 171, 260 172 C222 174, 168 174, 130 172 C118 171, 118 166, 126 164 Z"
            className="sketch-ink-fine"
          />

          <text x="148" y="130" className="sketch-note">flat low mist</text>
        </g>
      );

    case 8: // Altostratus
      return (
        <g className="sketch-art">
          {/* Dimmed frosted-glass sun */}
          <circle cx="222" cy="98" r="17" className="sketch-sun-dim" />
          {/* Broad smooth mid-sky curtain */}
          <path
            d="M80 78 C156 72, 274 72, 366 80 L366 122 C276 128, 162 128, 80 120 Z"
            className="sketch-fill-veil-mid"
          />
          <path d="M84 82 C164 76, 278 76, 362 84 M84 116 C168 122, 278 122, 362 116" className="sketch-ink-fine" />
          <path d="M100 94 L344 94 M112 108 L330 108" className="sketch-hatch" />
          <path d="M244 96 L282 88" className="sketch-arrow" />
          <text x="286" y="88" className="sketch-note">dimmed sun</text>
          <text x="116" y="140" className="sketch-note">smooth gray-silver sheet</text>
        </g>
      );

    case 9: // Nimbostratus
      return (
        <g className="sketch-art">
          {/* Steady slanted rain streaks */}
          {Array.from({ length: 16 }, (_, i) => {
            const x = 98 + i * 16.5;
            return (
              <line
                key={i}
                x1={x}
                y1={134 + (i % 3) * 6}
                x2={x - 10}
                y2={176}
                className="sketch-rain"
              />
            );
          })}
          {/* Deep brooding continuous rain deck */}
          <path
            d="M80 94 C106 80, 146 76, 176 88 C206 72, 258 72, 286 86 C318 76, 352 84, 366 100 L366 128 C332 138, 128 140, 80 130 Z"
            className="sketch-fill-storm"
          />
          <path
            d="M80 94 C106 80, 146 76, 176 88 C206 72, 258 72, 286 86 C318 76, 352 84, 366 100 L366 128 C332 138, 128 140, 80 130 Z"
            className="sketch-ink"
          />
          <path d="M100 118 C176 124, 274 124, 344 116" className="sketch-hatch" />
          <text x="164" y="68" className="sketch-note">no sun breaks</text>
        </g>
      );

    case 10: // Cumulonimbus — majestic billowing anvil storm tower
      return (
        <g className="sketch-art">
          {/* Rain curtains under storm base */}
          {Array.from({ length: 12 }, (_, i) => {
            const x = 148 + i * 11;
            return (
              <line
                key={i}
                x1={x}
                y1={154 + (i % 2) * 3}
                x2={x - 9}
                y2={178}
                className="sketch-rain"
              />
            );
          })}

          {/* Curved rising updraft arrow beside the tower */}
          <path d="M294 142 C308 122, 308 98, 292 78" className="sketch-arrow" />
          <path d="M291 85 L292 77 L299 81" className="sketch-arrow" />

          {/* Billowing anvil storm tower silhouette */}
          <path
            d="M140 152 C126 150, 124 136, 138 130 C130 116, 142 100, 158 100 C150 86, 158 70, 172 66 C142 62, 116 54, 108 42 C104 34, 114 28, 136 28 C156 26, 178 18, 206 18 C236 18, 258 24, 282 26 C310 28, 336 30, 342 38 C346 46, 326 56, 288 64 C274 68, 268 72, 262 78 C276 84, 282 100, 272 114 C286 122, 288 138, 276 146 C272 150, 266 152, 258 152 Z"
            className="sketch-fill-storm-tower"
          />

          {/* Soft right-side vertical graphite shading */}
          <path
            d="M234 58 C252 60, 260 68, 256 80 C270 88, 274 102, 266 116 C278 124, 280 138, 272 146 C268 150, 262 152, 254 152 L222 152 C230 136, 228 112, 226 88 C224 72, 226 62, 234 58 Z"
            className="sketch-shade"
          />

          {/* Dark brooding flat storm base */}
          <path
            d="M140 152 L258 152 C268 152, 276 146, 274 139 C232 135, 172 135, 132 140 C128 146, 132 151, 140 152 Z"
            className="sketch-shade-deep"
          />

          {/* Crisp ink outline */}
          <path
            d="M140 152 C126 150, 124 136, 138 130 C130 116, 142 100, 158 100 C150 86, 158 70, 172 66 C142 62, 116 54, 108 42 C104 34, 114 28, 136 28 C156 26, 178 18, 206 18 C236 18, 258 24, 282 26 C310 28, 336 30, 342 38 C346 46, 326 56, 288 64 C274 68, 268 72, 262 78 C276 84, 282 100, 272 114 C286 122, 288 138, 276 146 C272 150, 266 152, 258 152 Z"
            className="sketch-ink"
          />

          {/* Sculpted inner cauliflower puff lines & anvil sweep */}
          <path d="M168 38 C196 30, 232 30, 272 38" className="sketch-hatch" />
          <path d="M168 76 C186 68, 208 72, 218 86" className="sketch-hatch" />
          <path d="M158 104 C178 96, 202 100, 212 114" className="sketch-hatch" />
          <path d="M228 96 C244 88, 260 94, 266 106" className="sketch-hatch" />
          <path d="M148 132 C172 122, 206 124, 224 134" className="sketch-hatch" />

          {/* Crisp golden lightning bolt */}
          <polygon points="204,148 193,164 203,164 196,180 216,160 206,160" className="sketch-bolt" />

          <text x="314" y="66" className="sketch-note">anvil crown</text>
          <text x="310" y="106" className="sketch-note">updraft</text>
        </g>
      );

    case 11: // Contrail
    default:
      return (
        <g className="sketch-art">
          {/* Fresh razor-sharp contrail */}
          <path d="M84 82 L292 40" className="sketch-contrail-line" />
          {/* Tiny aircraft silhouette */}
          <g transform="translate(296 39) rotate(-11)">
            <path d="M-6 0 L8 0 L12 0 M1 0 L-3 -6 M1 0 L-3 6 M-5 0 L-8 -3 M-5 0 L-8 3" className="sketch-plane" />
          </g>
          {/* Older lingering trail spreading into wisps */}
          <path
            d="M84 64 C144 58, 214 48, 276 28 C222 40, 150 48, 84 54 Z"
            className="sketch-fill-soft"
          />
          <path d="M88 59 C152 52, 220 42, 276 28" className="sketch-hatch" />
          <text x="150" y="96" className="sketch-note">fresh sharp trail</text>
          <text x="112" y="42" className="sketch-note">older lingering trail</text>
        </g>
      );
  }
}

export function CloudDiagram({ cloudId, compact = false, className }: Props) {
  const meta = DIAGRAM_META[cloudId] ?? DIAGRAM_META[1];
  const isActive = (band: "high" | "mid" | "low") => meta.activeBands.includes(band);

  return (
    <figure
      className={`cloud-diagram-frame ${compact ? "is-compact" : ""} ${className ?? ""}`.trim()}
      data-testid={`cloud-diagram-${cloudId}`}
    >
      <svg
        viewBox="0 0 420 206"
        className="cloud-diagram-svg"
        role="img"
        aria-label={`${meta.label}: ${meta.caption}`}
      >
        {/* Subtle altitude band guides */}
        <rect x="64" y="14" width="342" height="58" rx="6" className={`diagram-band ${isActive("high") ? "active" : ""}`} />
        <rect x="64" y="74" width="342" height="52" rx="6" className={`diagram-band ${isActive("mid") ? "active" : ""}`} />
        <rect x="64" y="128" width="342" height="52" rx="6" className={`diagram-band ${isActive("low") ? "active" : ""}`} />

        {/* Margin altitude labels */}
        <text x="12" y="38" className={`diagram-band-label ${isActive("high") ? "active" : ""}`}>HIGH</text>
        <text x="12" y="50" className="diagram-band-sub">6–13 km</text>
        <text x="12" y="98" className={`diagram-band-label ${isActive("mid") ? "active" : ""}`}>MID</text>
        <text x="12" y="110" className="diagram-band-sub">2–6 km</text>
        <text x="12" y="152" className={`diagram-band-label ${isActive("low") ? "active" : ""}`}>LOW</text>
        <text x="12" y="164" className="diagram-band-sub">0–2 km</text>

        {/* Hand-drawn horizon line */}
        <path
          d="M64 180 C128 176, 174 174, 224 180 C282 184, 344 174, 406 180"
          className="sketch-horizon"
        />

        {renderSketchArtwork(cloudId)}
      </svg>
      <figcaption className="cloud-diagram-caption">
        <span className="gold-flourish" aria-hidden="true">✦</span>
        <span>{meta.caption}</span>
      </figcaption>
    </figure>
  );
}
