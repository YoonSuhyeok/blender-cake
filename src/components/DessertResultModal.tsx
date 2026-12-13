import React, { useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Heart,
  MessageCircle,
  RotateCcw,
  Send,
  Star,
  X,
} from 'lucide-react';
import { DessertEvaluation } from '../dessertOptics';
import { LENS_SPECS } from '../types';
import { DessertViewfinderScene } from './DessertViewfinderScene';

interface DessertResultModalProps {
  result: DessertEvaluation;
  onClose: () => void;
  onRetry: () => void;
  onNextStage: () => void;
}

export const DessertResultModal: React.FC<DessertResultModalProps> = ({
  result,
  onClose,
  onRetry,
  onNextStage,
}) => {
  const [previewTab, setPreviewTab] = useState<'after' | 'before'>('after');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm p-3.5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[390px] max-h-[92dvh] overflow-y-auto rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Stage Result Header */}
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 text-[10px] font-bold">
              STAGE 1
            </span>
            <span className="text-sm font-bold">{result.title}</span>
          </div>
          <div className="flex items-center gap-2">
            {/* Stars */}
            <div className="flex items-center gap-0.5">
              {[1, 2, 3].map((n) => (
                <Star
                  key={n}
                  className={`w-4 h-4 ${
                    n <= result.stars && result.passed
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-zinc-600'
                  }`}
                />
              ))}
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
        </div>

        <div className="p-3.5 space-y-3">
          {/* Instagram Feed Post Mockup Card */}
          <div className="rounded-xl overflow-hidden border border-zinc-700/70 bg-zinc-950">
            {/* Insta Profile Bar */}
            <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800/80">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-amber-400 via-rose-500 to-purple-500 p-[1.5px]">
                  <div className="w-full h-full rounded-full bg-zinc-950 flex items-center justify-center text-[10px]">
                    🍓
                  </div>
                </div>
                <div className="leading-tight">
                  <p className="text-[11px] font-bold text-zinc-100">my_insta_feed</p>
                  <p className="text-[9px] text-zinc-400">성수동 카페거리</p>
                </div>
              </div>

              {/* Before / After Switcher inside Post */}
              <div className="flex items-center gap-0.5 bg-zinc-900 p-0.5 rounded-full border border-zinc-800 text-[10px]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('before')}
                  className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                    previewTab === 'before'
                      ? 'bg-zinc-700 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Before
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('after')}
                  className={`px-2 py-0.5 rounded-full font-semibold transition-colors ${
                    previewTab === 'after'
                      ? 'bg-amber-400 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  After ({result.score}점)
                </button>
              </div>
            </div>

            {/* 4:3 Real 3D Captured Instagram Feed Frame */}
            <div className="relative w-full aspect-[4/3] bg-black overflow-hidden">
              {(previewTab === 'after' ? result.afterImageUrl : result.beforeImageUrl) ? (
                <img
                  src={previewTab === 'after' ? result.afterImageUrl : result.beforeImageUrl}
                  alt={previewTab === 'after' ? 'After 3D 촬영 결과' : 'Before 초기 상태'}
                  className="w-full h-full object-cover block"
                />
              ) : (
                <DessertViewfinderScene
                  cam={previewTab === 'after' ? result.afterState : result.beforeState}
                  className="w-full h-full block"
                />
              )}
              <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-black/70 text-[10px] font-mono text-zinc-200 border border-white/15">
                {previewTab === 'after'
                  ? `${LENS_SPECS[result.afterState.zoom].label} · ${Math.round(result.afterState.angleDeg)}° · f/${result.afterState.aperture}`
                  : `${LENS_SPECS[result.beforeState.zoom].label} · ${Math.round(result.beforeState.angleDeg)}° · f/${result.beforeState.aperture}`}
              </span>
            </div>

            {/* Insta Action Bar & Caption */}
            <div className="px-3 py-2 space-y-1">
              <div className="flex items-center justify-between text-zinc-200">
                <div className="flex items-center gap-3">
                  <Heart
                    className={`w-4 h-4 ${
                      result.passed ? 'fill-rose-500 text-rose-500' : 'text-zinc-400'
                    }`}
                  />
                  <MessageCircle className="w-4 h-4 text-zinc-300" />
                  <Send className="w-4 h-4 text-zinc-300" />
                </div>
                <Bookmark className="w-4 h-4 text-zinc-300" />
              </div>
              <p className="text-[11px] font-bold text-zinc-100">
                좋아요 {previewTab === 'after' ? result.likes : 14}개
              </p>
              <p className="text-[10.5px] text-zinc-300 leading-snug">
                <span className="font-bold text-zinc-100 mr-1">my_insta_feed</span>
                {previewTab === 'after'
                  ? result.caption
                  : '음... 카페 왔는데 케이크가 뭔가 덜 맛있어 보이네 😅 (1x 근접샷)'}
              </p>
            </div>
          </div>

          {/* Coaching Feedback */}
          <div className="px-3 py-2 rounded-xl bg-zinc-800/70 border border-zinc-700/60 text-xs text-zinc-200 leading-relaxed">
            {result.feedback}
          </div>

          {/* Score Breakdown */}
          <div className="grid grid-cols-2 gap-1.5">
            {result.breakdown.map((item) => (
              <div
                key={item.label}
                className={`px-2.5 py-1.5 rounded-lg border text-[10.5px] flex items-center justify-between ${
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
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={onRetry}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              다시 찍기
            </button>
            {result.passed ? (
              <button
                type="button"
                onClick={onNextStage}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-bold transition-colors"
              >
                Stage 2 도전
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-bold transition-colors"
              >
                구도 다시 잡기
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
