import { memo, useId } from 'react';
import type { ArtworkVariant } from '../domain/types';
import { sanitizeDomId } from '../utils/ui';

interface ProductArtworkProps {
  readonly variant: ArtworkVariant;
  readonly className?: string;
}

export const ProductArtwork = memo(function ProductArtwork({
  variant,
  className = '',
}: ProductArtworkProps) {
  const patternId = `grid-${sanitizeDomId(useId())}`;

  return (
    <div
      className={`relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden rounded-lg bg-art-plate ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 240 150"
        className="h-full w-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id={patternId} width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="var(--color-art-grid)" strokeWidth="0.75" />
          </pattern>
        </defs>
        <rect width="240" height="150" fill={`url(#${patternId})`} />
        {renderVariant(variant)}
      </svg>
    </div>
  );
});

function renderVariant(variant: ArtworkVariant) {
  switch (variant) {
    case 'compute-cube':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <path d="M120 28L172 56V102L120 130L68 102V56L120 28Z" fill="var(--color-art-shade)" />
          <path d="M120 28L172 56L120 84L68 56L120 28Z" fill="var(--color-art-body)" />
          <path d="M120 84V130L172 102V56L120 84Z" fill="var(--color-art-deep)" />
          <path d="M84 90H108M84 98H108M84 106H104" stroke="var(--color-ink-muted)" strokeLinecap="round" />
          <circle cx="152" cy="86" r="4.5" fill="var(--color-brand)" stroke="var(--color-brand-hover)" />
          <path d="M98 56L120 44L142 56L120 68L98 56Z" fill="var(--color-brand-soft)" stroke="var(--color-brand)" />
        </g>
      );
    case 'pocket-node':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="64" y="42" width="112" height="66" rx="14" fill="var(--color-art-body)" />
          <rect x="76" y="54" width="60" height="42" rx="6" fill="var(--color-brand-soft)" stroke="var(--color-brand)" />
          <circle cx="154" cy="68" r="5" fill="var(--color-brand)" stroke="none" />
          <rect x="148" y="84" width="14" height="6" rx="3" fill="var(--color-art-deep)" stroke="none" />
          <path d="M88 68H124M88 76H112M88 84H120" stroke="var(--color-brand-ink)" strokeLinecap="round" />
          <path d="M94 108V114M146 108V114" stroke="var(--color-ink-subtle)" strokeWidth="2.4" strokeLinecap="round" />
        </g>
      );
    case 'beam-mic':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="92" y="24" width="56" height="72" rx="28" fill="var(--color-art-body)" />
          <path d="M104 42H136M104 52H136M104 62H136M104 72H136" stroke="var(--color-ink-subtle)" strokeLinecap="round" />
          <circle cx="120" cy="84" r="4" fill="var(--color-brand)" stroke="none" />
          <path d="M80 64C80 90 100 106 120 106C140 106 160 90 160 64" fill="none" stroke="var(--color-ink-muted)" strokeWidth="2" />
          <path d="M120 106V122" stroke="var(--color-art-stroke)" strokeWidth="2.4" />
          <rect x="88" y="120" width="64" height="8" rx="4" fill="var(--color-art-deep)" />
          <circle cx="144" cy="124" r="2" fill="var(--color-negotiate)" stroke="none" />
        </g>
      );
    case 'studio-dac':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="44" y="48" width="152" height="60" rx="8" fill="var(--color-art-body)" />
          <circle cx="88" cy="78" r="19" fill="var(--color-art-shade)" />
          <circle cx="88" cy="78" r="12" fill="var(--color-art-deep)" />
          <path d="M88 66V74" stroke="var(--color-brand)" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="122" y="64" width="58" height="16" rx="3" fill="var(--color-code-bg)" />
          <path d="M128 72H148" stroke="var(--color-code-accent)" strokeWidth="2" strokeLinecap="round" />
          <circle cx="164" cy="72" r="2.2" fill="var(--color-negotiate)" stroke="none" />
          <circle cx="132" cy="92" r="4" fill="var(--color-line)" />
          <circle cx="152" cy="92" r="4" fill="var(--color-line)" />
          <rect x="166" y="88" width="12" height="8" rx="2" fill="var(--color-line-strong)" />
        </g>
      );
    case 'eink-console':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="52" y="28" width="136" height="94" rx="10" fill="var(--color-art-body)" />
          <rect x="64" y="38" width="84" height="74" rx="4" fill="var(--color-art-plate)" stroke="var(--color-line-strong)" />
          <path d="M72 52H128M72 64H116M72 78H136M72 90H112" stroke="var(--color-ink-muted)" strokeLinecap="round" />
          <rect x="72" y="98" width="38" height="8" rx="2" fill="var(--color-brand)" stroke="none" />
          <g fill="var(--color-art-shade)" stroke="var(--color-ink-subtle)" strokeWidth="1.2">
            <rect x="158" y="42" width="18" height="14" rx="3" />
            <rect x="158" y="62" width="18" height="14" rx="3" />
            <rect x="158" y="82" width="18" height="14" rx="3" fill="var(--color-negotiate-soft)" stroke="var(--color-negotiate)" />
          </g>
          <circle cx="167" cy="106" r="3" fill="var(--color-brand)" stroke="none" />
        </g>
      );
    case 'mech-board':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="34" y="44" width="172" height="68" rx="9" fill="var(--color-art-shade)" />
          <rect x="42" y="52" width="156" height="52" rx="5" fill="var(--color-art-body)" stroke="var(--color-line)" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((col) => (
            <rect key={`r1-${col}`} x={48 + col * 18} y={58} width="14" height="11" rx="2" fill="var(--color-art-plate)" stroke="var(--color-line-strong)" strokeWidth="1" />
          ))}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((col) => (
            <rect
              key={`r2-${col}`}
              x={48 + col * 18}
              y={73}
              width="14"
              height="11"
              rx="2"
              fill={col === 7 ? 'var(--color-brand)' : 'var(--color-art-plate)'}
              stroke={col === 7 ? 'var(--color-brand-hover)' : 'var(--color-line-strong)'}
              strokeWidth="1"
            />
          ))}
          <rect x="48" y="88" width="24" height="11" rx="2" fill="var(--color-art-plate)" stroke="var(--color-line-strong)" strokeWidth="1" />
          <rect x="76" y="88" width="76" height="11" rx="2" fill="var(--color-canvas)" stroke="var(--color-line-strong)" strokeWidth="1" />
          <rect x="156" y="88" width="32" height="11" rx="2" fill="var(--color-negotiate-soft)" stroke="var(--color-negotiate)" strokeWidth="1.2" />
        </g>
      );
    case 'fido-key':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="58" y="56" width="96" height="38" rx="12" fill="var(--color-art-deep)" />
          <rect x="154" y="64" width="28" height="22" rx="3" fill="var(--color-line)" />
          <path d="M164 70V80M172 70V80" stroke="var(--color-ink-subtle)" strokeWidth="1.5" />
          <circle cx="80" cy="75" r="7" fill="var(--color-surface-muted)" stroke="var(--color-line-strong)" />
          <circle cx="122" cy="75" r="11" fill="var(--color-brand-soft)" stroke="var(--color-brand)" strokeWidth="2" />
          <circle cx="122" cy="75" r="4" fill="var(--color-brand)" stroke="none" />
          <path d="M62 42L72 34M74 44L82 36" stroke="var(--color-brand)" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'privacy-cam':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="46" y="42" width="148" height="58" rx="14" fill="var(--color-art-body)" />
          <circle cx="120" cy="71" r="20" fill="var(--color-art-deep)" />
          <circle cx="120" cy="71" r="12" fill="var(--color-code-bg)" stroke="var(--color-line-strong)" />
          <circle cx="120" cy="71" r="5" fill="var(--color-brand)" stroke="none" />
          <path d="M102 60A20 20 0 0 1 138 60L120 71Z" fill="var(--color-line)" opacity="0.85" />
          <circle cx="164" cy="58" r="3" fill="var(--color-brand)" stroke="none" />
          <path d="M92 100L100 122H140L148 100" fill="var(--color-art-shade)" />
        </g>
      );
    case 'power-dock':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="40" y="52" width="160" height="46" rx="8" fill="var(--color-art-body)" />
          <rect x="54" y="68" width="18" height="12" rx="2" fill="var(--color-art-deep)" />
          <rect x="80" y="70" width="14" height="8" rx="2" fill="var(--color-art-deep)" />
          <rect x="102" y="70" width="14" height="8" rx="2" fill="var(--color-art-deep)" />
          <rect x="124" y="70" width="14" height="8" rx="2" fill="var(--color-art-deep)" />
          <rect x="150" y="64" width="38" height="20" rx="4" fill="var(--color-brand-soft)" stroke="var(--color-brand)" />
          <path d="M164 68L159 75H167L163 81" stroke="var(--color-brand)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="179" cy="74" r="2.5" fill="var(--color-negotiate)" stroke="none" />
        </g>
      );
    case 'mini-ups':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="58" y="34" width="124" height="84" rx="10" fill="var(--color-art-body)" />
          <rect x="74" y="48" width="92" height="22" rx="4" fill="var(--color-code-bg)" />
          <rect x="82" y="54" width="16" height="10" rx="1.5" fill="var(--color-brand)" stroke="none" />
          <rect x="102" y="54" width="16" height="10" rx="1.5" fill="var(--color-brand)" stroke="none" />
          <rect x="122" y="54" width="16" height="10" rx="1.5" fill="var(--color-code-accent)" stroke="none" />
          <rect x="142" y="54" width="16" height="10" rx="1.5" fill="var(--color-art-deep)" stroke="none" />
          <rect x="76" y="84" width="22" height="18" rx="3" fill="var(--color-art-shade)" />
          <rect x="108" y="84" width="22" height="18" rx="3" fill="var(--color-art-shade)" />
          <circle cx="154" cy="93" r="8" fill="var(--color-negotiate-soft)" stroke="var(--color-negotiate)" />
        </g>
      );
    case 'cable-loom':
      return (
        <g fill="none" strokeLinecap="round">
          <path d="M44 50C88 50 96 102 146 102C168 102 182 88 196 88" stroke="var(--color-brand)" strokeWidth="6" />
          <path d="M44 74C92 74 108 50 156 50C172 50 184 58 196 58" stroke="var(--color-ink-muted)" strokeWidth="5" />
          <path d="M44 98C96 98 110 74 152 74C168 74 182 74 196 74" stroke="var(--color-negotiate)" strokeWidth="5" />
          <rect x="114" y="42" width="12" height="68" rx="4" fill="var(--color-art-body)" stroke="var(--color-art-stroke)" strokeWidth="1.6" />
          <rect x="34" y="44" width="14" height="12" rx="2" fill="var(--color-line)" stroke="var(--color-art-stroke)" strokeWidth="1.4" />
          <rect x="34" y="68" width="14" height="12" rx="2" fill="var(--color-line)" stroke="var(--color-art-stroke)" strokeWidth="1.4" />
          <rect x="34" y="92" width="14" height="12" rx="2" fill="var(--color-line)" stroke="var(--color-art-stroke)" strokeWidth="1.4" />
        </g>
      );
    case 'acoustic-panel':
      return (
        <g stroke="var(--color-art-stroke)" strokeWidth="1.6" strokeLinejoin="round">
          <rect x="46" y="34" width="148" height="82" rx="8" fill="var(--color-art-deep)" />
          <rect x="54" y="42" width="132" height="66" rx="4" fill="var(--color-art-shade)" stroke="var(--color-brand)" strokeWidth="1.8" />
          {[0, 1, 2, 3, 4, 5, 6].map((idx) => (
            <line
              key={`rib-${idx}`}
              x1={70 + idx * 17}
              y1="46"
              x2={70 + idx * 17}
              y2="104"
              stroke="var(--color-art-stroke)"
              strokeWidth="4"
              strokeLinecap="round"
            />
          ))}
          <rect x="86" y="116" width="68" height="8" rx="4" fill="var(--color-line)" />
        </g>
      );
  }
}
