import React from 'react';
import { ArrowRight, CheckCircle2, Download, RotateCcw, Sparkles, X } from 'lucide-react';
import { BackgroundStyle, EvaluationResult, LENS_SPECS } from '../types';
import { ViewfinderScene } from './ViewfinderScene';

interface ResultModalProps {
  result: EvaluationResult;
  bgStyle: BackgroundStyle;
  onClose: () => void;
  onRetry: () => void;
  onNextMission?: () => void;
}

export const ResultModal: React.FC<ResultModalProps> = ({
  result,
  bgStyle,
  onClose,
  onRetry,
  onNextMission,
}) => {
  const isLivePhoto = Boolean(result.capturedImageUrl);
  const showComparison = !isLivePhoto && result.passed && result.missionId !== 'free';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[398px] rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            {result.passed ? (
              <Sparkles className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-sky-400" />
            )}
            <span className="text-sm font-bold tracking-tight">{result.title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          {/* Score & Feedback */}
          <div className="flex items-center gap-3.5">
            <div
              className={`shrink-0 w-16 h-16 rounded-2xl flex flex-col items-center justify-center border ${
                result.passed
                  ? 'bg-amber-400/15 border-amber-400/40 text-amber-300'
                  : 'bg-sky-500/10 border-sky-500/30 text-sky-300'
              }`}
            >
              <span className="text-2xl font-extrabold leading-none font-mono">
                {result.score}
              </span>
              <span className="text-[10px] opacity-80 mt-0.5">/ 100</span>
            </div>
            <p className="text-xs leading-relaxed text-zinc-200">{result.feedback}</p>
          </div>

          {/* Captured Live Photo Preview */}
          {isLivePhoto && result.capturedImageUrl && (
            <div className="space-y-1.5">
              <div className="rounded-xl overflow-hidden border border-amber-400/50 bg-black">
                <img
                  src={result.capturedImageUrl}
                  alt="실제 촬영 결과"
                  className="w-full aspect-[4/3] object-cover block"
                />
                <div className="px-2.5 py-1.5 bg-zinc-950/90 flex items-center justify-between text-[10px] font-mono text-zinc-300">
                  <span className="text-amber-300 font-semibold">
                    {LENS_SPECS[result.afterState.zoom].label} ({LENS_SPECS[result.afterState.zoom].mm}mm)
                  </span>
                  <span>
                    EV {result.afterState.exposure > 0 ? `+${result.afterState.exposure.toFixed(1)}` : result.afterState.exposure.toFixed(1)} · 기울기 {result.afterState.tilt}°
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Before / After Comparison (on Mission Success) */}
          {showComparison && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                <span>Before vs After 비교</span>
                <span className="text-amber-300/90">촬영 원리 확인</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg overflow-hidden border border-zinc-700/80 bg-black">
                  <div className="aspect-[4/3] w-full">
                    <ViewfinderScene cam={result.beforeState} bgStyle={bgStyle} showGrid />
                  </div>
                  <div className="px-2 py-1 bg-zinc-950/90 flex items-center justify-between text-[10px] text-zinc-400 font-mono">
                    <span className="font-sans font-semibold text-zinc-300">Before</span>
                    <span>
                      {LENS_SPECS[result.beforeState.zoom].label} ·{' '}
                      {result.beforeState.distance.toFixed(1)}m
                    </span>
                  </div>
                </div>

                <div className="rounded-lg overflow-hidden border border-amber-400/60 bg-black shadow-[0_0_12px_rgba(251,191,36,0.15)]">
                  <div className="aspect-[4/3] w-full">
                    <ViewfinderScene cam={result.afterState} bgStyle={bgStyle} showGrid />
                  </div>
                  <div className="px-2 py-1 bg-zinc-950/90 flex items-center justify-between text-[10px] text-amber-300 font-mono">
                    <span className="font-sans font-semibold">After</span>
                    <span>
                      {LENS_SPECS[result.afterState.zoom].label} ·{' '}
                      {result.afterState.distance.toFixed(1)}m
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Breakdown Chips */}
          <div className="grid grid-cols-2 gap-1.5">
            {result.breakdown.map((item) => (
              <div
                key={item.label}
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between ${
                  item.passed
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-zinc-800/70 border-zinc-700/70 text-zinc-400'
                }`}
              >
                <span className="truncate">{item.label}</span>
                <span className="font-mono font-semibold ml-1">
                  {item.score}/{item.max}
                </span>
              </div>
            ))}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 pt-1">
            {isLivePhoto && result.capturedImageUrl ? (
              <>
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  다시 찍기
                </button>
                <a
                  href={result.capturedImageUrl}
                  download={`camsim-${Date.now()}.jpg`}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  사진 저장
                </a>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  다시 조정하기
                </button>
                {result.passed && onNextMission ? (
                  <button
                    type="button"
                    onClick={onNextMission}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
                  >
                    다음 미션
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-bold transition-colors"
                  >
                    확인
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
