import React from 'react';
import { ChevronLeft, ChevronRight, ChevronUp, ChevronDown } from 'lucide-react';
import { InputState } from '../game/types';

interface TouchControlsProps {
  onControlChange: (key: keyof InputState, active: boolean) => void;
  activeInput: InputState;
  reverseEnabled?: boolean;
  isReversing?: boolean;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  onControlChange,
  activeInput,
  reverseEnabled = true,
  isReversing = false,
}) => {
  const bindHold = (key: keyof InputState) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      onControlChange(key, true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onControlChange(key, false);
    },
    onPointerCancel: () => onControlChange(key, false),
    onLostPointerCapture: () => onControlChange(key, false),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  return (
    <>
      {/* Bottom-left: Left / Right steering buttons (hold longer to drift) */}
      <div className="pointer-events-auto flex items-center gap-2.5 touch-none select-none">
        <button
          type="button"
          aria-label="Steer Left (Hold to Drift)"
          {...bindHold('left')}
          className={`w-14 h-14 sm:w-15 sm:h-15 rounded-xl border flex items-center justify-center transition-transform duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 ${
            activeInput.left
              ? 'bg-slate-100 text-slate-950 border-white shadow-md scale-95'
              : 'bg-slate-950/75 text-slate-100 border-white/15 hover:bg-slate-900/85'
          }`}
        >
          <ChevronLeft className="w-7 h-7" />
        </button>
        <button
          type="button"
          aria-label="Steer Right (Hold to Drift)"
          {...bindHold('right')}
          className={`w-14 h-14 sm:w-15 sm:h-15 rounded-xl border flex items-center justify-center transition-transform duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 ${
            activeInput.right
              ? 'bg-slate-100 text-slate-950 border-white shadow-md scale-95'
              : 'bg-slate-950/75 text-slate-100 border-white/15 hover:bg-slate-900/85'
          }`}
        >
          <ChevronRight className="w-7 h-7" />
        </button>
      </div>

      {/* Bottom-right: Brake / Reverse & Gas pedals */}
      <div className="pointer-events-auto flex items-end gap-2.5 touch-none select-none">
        <button
          type="button"
          aria-label={reverseEnabled ? 'Brake or Reverse' : 'Brake'}
          {...bindHold('brake')}
          className={`w-14 h-14 sm:w-15 sm:h-15 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-transform duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 ${
            activeInput.brake
              ? isReversing
                ? 'bg-sky-500 text-slate-950 border-sky-200 shadow-md scale-95'
                : 'bg-red-600 text-white border-red-400 shadow-md scale-95'
              : 'bg-slate-950/75 text-slate-200 border-white/15 hover:bg-slate-900/85'
          }`}
        >
          <ChevronDown className="w-5 h-5" />
          <span className="text-[10px] font-semibold tracking-wide whitespace-nowrap">
            {reverseEnabled ? 'Brk / Rev' : 'Brake'}
          </span>
        </button>
        <button
          type="button"
          aria-label="Gas"
          {...bindHold('accelerate')}
          className={`w-14 h-16 sm:w-15 sm:h-18 rounded-xl border flex flex-col items-center justify-center gap-0.5 transition-transform duration-100 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 ${
            activeInput.accelerate
              ? 'bg-emerald-500 text-slate-950 border-emerald-300 shadow-md scale-95'
              : 'bg-slate-950/75 text-slate-100 border-white/15 hover:bg-slate-900/85'
          }`}
        >
          <ChevronUp className="w-5 h-5" />
          <span className="text-[10px] font-semibold tracking-wide whitespace-nowrap">Gas</span>
        </button>
      </div>
    </>
  );
};
