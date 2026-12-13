import React from 'react';
import { CheckCircle2, RotateCcw, Sparkles, X } from 'lucide-react';
import { CompositionEvaluation } from '../compositionScoring';

interface CompositionResultModalProps {
  evaluation: CompositionEvaluation;
  onClose: () => void;
  onRetry: () => void;
}

export const CompositionResultModal: React.FC<CompositionResultModalProps> = ({
  evaluation,
  onClose,
  onRetry,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[392px] max-h-[92dvh] overflow-y-auto rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            {evaluation.passed ? (
              <Sparkles className="w-4 h-4 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-sky-400" />
            )}
            <span className="text-sm font-bold">{evaluation.title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1 rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5">
          {/* Captured WebGL Snapshot */}
          {evaluation.snapshotUrl && (
            <div className="rounded-xl overflow-hidden border border-zinc-700/80 bg-black">
              <img
                src={evaluation.snapshotUrl}
                alt="촬영한 2.5D 구도 결과"
                className="w-full aspect-[4/3] object-cover block"
              />
            </div>
          )}

          {/* Score + Main Summary */}
          <div className="flex items-center gap-3.5">
            <div
              className={`shrink-0 w-16 h-16 rounded-2xl flex flex-col items-center justify-center border ${
                evaluation.passed
                  ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                  : 'bg-amber-400/10 border-amber-400/40 text-amber-300'
              }`}
            >
              <span className="text-2xl font-extrabold leading-none font-mono">
                {evaluation.totalScore}
              </span>
              <span className="text-[10px] opacity-80 mt-0.5">/ 100</span>
            </div>
            <p className="text-xs leading-relaxed text-zinc-200">{evaluation.summary}</p>
          </div>

          {/* Per-Criterion Breakdown + Coaching Tips */}
          <div className="space-y-2">
            {evaluation.criteria.map((c) => (
              <div
                key={c.key}
                className={`p-2.5 rounded-xl border ${
                  c.passed
                    ? 'bg-emerald-500/10 border-emerald-500/30'
                    : 'bg-zinc-800/70 border-zinc-700/70'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className={c.passed ? 'text-emerald-300' : 'text-zinc-200'}>
                    {c.label}
                  </span>
                  <span
                    className={`font-mono ${
                      c.passed ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {c.score} / {c.max}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-300 mt-1 leading-snug">{c.tip}</p>
              </div>
            ))}
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onRetry}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              다시 찍기
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors"
            >
              구도 이어서 조정
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
