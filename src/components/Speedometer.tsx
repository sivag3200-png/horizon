import React from 'react';

interface SpeedometerProps {
  speedKmh: number;
  maxSpeedKmh: number;
  isReversing?: boolean;
  isDrifting?: boolean;
}

export const Speedometer: React.FC<SpeedometerProps> = ({
  speedKmh,
  maxSpeedKmh,
  isReversing = false,
  isDrifting = false,
}) => {
  const displaySpeed = Math.round(speedKmh);
  const ratio = Math.max(0, Math.min(1, speedKmh / Math.max(180, maxSpeedKmh)));

  // 240-degree sweep from -210 deg to +30 deg
  const startAngle = -210;
  const totalSweep = 240;
  const needleAngle = startAngle + ratio * totalSweep;

  const radius = 42;
  const cx = 56;
  const cy = 54;

  const polarToCartesian = (angleDeg: number, r: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const describeArc = (startDeg: number, endDeg: number, r: number) => {
    const start = polarToCartesian(startDeg, r);
    const end = polarToCartesian(endDeg, r);
    const largeArc = endDeg - startDeg <= 180 ? '0' : '1';
    return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 1 ${end.x} ${end.y}`;
  };

  const activeEndAngle = startAngle + Math.max(0.01, ratio) * totalSweep;
  const isHighSpeedZone = !isReversing && displaySpeed >= 140;
  const needleTip = polarToCartesian(needleAngle, 32);

  return (
    <div
      className="pointer-events-none select-none flex flex-col items-center bg-slate-950/85 border border-white/12 rounded-xl px-2.5 pt-1.5 pb-2 shadow-lg"
      aria-label={`Speedometer ${isReversing ? 'Reverse ' : ''}${displaySpeed} kilometers per hour`}
    >
      <svg width="112" height="86" viewBox="0 0 112 86" className="overflow-visible">
        {/* Background track arc */}
        <path
          d={describeArc(startAngle, startAngle + totalSweep, radius)}
          fill="none"
          stroke="rgba(148, 163, 184, 0.22)"
          strokeWidth="6"
          strokeLinecap="round"
        />

        {/* High-speed zone indicator (140+ km/h) */}
        <path
          d={describeArc(startAngle + (140 / Math.max(180, maxSpeedKmh)) * totalSweep, startAngle + totalSweep, radius)}
          fill="none"
          stroke="rgba(245, 158, 11, 0.32)"
          strokeWidth="6"
          strokeLinecap="round"
        />

        {/* Active speed arc */}
        {ratio > 0.005 && (
          <path
            d={describeArc(startAngle, activeEndAngle, radius)}
            fill="none"
            stroke={isReversing ? '#38BDF8' : isDrifting ? '#FACC15' : isHighSpeedZone ? '#F59E0B' : '#EF4444'}
            strokeWidth="6"
            strokeLinecap="round"
          />
        )}

        {/* Tick marks */}
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const ang = startAngle + t * totalSweep;
          const inner = polarToCartesian(ang, 34);
          const outer = polarToCartesian(ang, 40);
          return (
            <line
              key={t}
              x1={inner.x}
              y1={inner.y}
              x2={outer.x}
              y2={outer.y}
              stroke="rgba(248, 250, 252, 0.45)"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          );
        })}

        {/* Analog Needle */}
        <line
          x1={cx}
          y1={cy}
          x2={needleTip.x}
          y2={needleTip.y}
          stroke="#F8FAFC"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="4.5" fill={isReversing ? '#38BDF8' : '#EF4444'} stroke="#F8FAFC" strokeWidth="1.5" />

        {/* Digital Readout */}
        <text
          x={cx}
          y={75}
          textAnchor="middle"
          className="font-telemetry fill-slate-50 text-[18px] font-bold"
        >
          {displaySpeed}
        </text>
        <text
          x={cx}
          y={85}
          textAnchor="middle"
          className={`text-[9px] font-semibold tracking-wider ${
            isReversing ? 'fill-sky-400' : isDrifting ? 'fill-amber-300' : 'fill-slate-400'
          }`}
        >
          {isReversing ? 'REV · km/h' : isDrifting ? 'DRIFT · km/h' : 'km/h'}
        </text>
      </svg>
    </div>
  );
};
